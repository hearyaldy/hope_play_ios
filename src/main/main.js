'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage, powerSaveBlocker, screen, Menu } = require('electron');
const { fork, execFile, spawn } = require('child_process');
const { randomUUID } = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PlaylistBackups, inspectMedia } = require('./playlist-tools');
const { Store, newChannel, migrate } = require('./store');
const { Session } = require('./session');
const update = require('./update');
const { forecast, outlook } = require('./outlook');
const { preflight } = require('./preflight');
const { THEMES, themed } = require('./themes');
const { saveTargets, readTargets } = require('./target-files');
const { saveGraphics, readGraphics, adaptGraphic } = require('./graphic-files');
const { findTools } = require('../engine/tools');
const { probe } = require('../engine/probe');
const { probeGpu } = require('../engine/gpu');
const captions = require('../engine/captions');
const { Captioner } = require('../engine/captioner');

const MEDIA = ['mp4', 'mov', 'mkv', 'avi', 'mxf', 'ts', 'm2ts', 'mpg', 'mpeg', 'webm', 'wmv', 'flv', 'm4v', 'vob', 'mp3', 'wav', 'aac', 'm4a', 'flac', 'ogg', 'png', 'jpg', 'jpeg', 'webp', 'bmp'];
const nodeEnv = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
const captioner = new Captioner({ dir: process.env.HOPE_PLAY_MODELS || path.join(__dirname, '../../models'), tools: () => tools, onChange: done => ui('captions', { ...captioner.state(), done }), log: (level, text) => log('', level, text) });
let multiview, playlistBackups;
function sendMonitor(event, data) {
  if (multiview && !multiview.isDestroyed()) multiview.webContents.send(event, data);
}
function monitorChannels() {
  if (multiview) sendMonitor('monitor:list', store.data.channels.map(({ id, name, color }) => ({ id, name, color })));
}
function look() {
  const { theme, density } = store.data.settings, name = Object.hasOwn(THEMES, theme) ? theme : 'standard', dir = path.join(__dirname, '../ui');
  return { theme: name, density: ['compact', 'large'].includes(density) ? density : 'standard',
    css: name === 'standard' ? null : Object.fromEntries(fs.readdirSync(dir).filter(f => f.endsWith('.css')).map(f => [f, themed(fs.readFileSync(path.join(dir, f), 'utf8'), name)])) };
}
let session, recovery = [], updateFile = null, updating = false;
// Channels that would not come back the way they are now.
const updateProblems = () => store.data.channels.flatMap(c => { const s = engines.get(c.id)?.last; return s?.liveId ? [c.name + ' is showing a live input. End it first.'] : s?.playing && s.paused ? [c.name + ' is paused. Resume or stop it first.'] : []; });
// Where every channel is, for the start after the update.
async function placesNow() {
  const all = await Promise.all([...engines].map(async ([id, e]) => {
    const s = e.last || {}, p = await e.planState(), c = p?.current, main = c?.kind === 'main' ? { id: c.entryId, offset: c.position } : p?.resume;
    return [id, { at: Date.now(), onAir: !!s.onAir, playing: !!(p ? p.playing : s.playing), listId: p?.listId || s.listId, cursor: main?.id || p?.cursor || s.cursor || null, position: main ? main.offset : null }];
  }));
  return Object.fromEntries(all.filter(([, x]) => x.onAir || x.playing));
}
function shutDown(wait) {
  quitting = true;
  captioner.cancel();
  if (store.timer) store.flush();
  deskFlush(); if (desk && !desk.isDestroyed()) desk.hide();
  engines.forEach(x => x.close()); win.hide();
  setTimeout(async () => { await playlistBackups.pending; app.exit(0); }, wait);
}
const planning = new Map(), outlookLog = new Map();
let store, desk, win, cg, tools, gpu, quitting = false;
const engines = new Map();

const ui = (ch, data) => { if (win && !win.isDestroyed()) win.webContents.send(ch, data); if (ch === 'preview' || ch === 'status') sendMonitor(ch, data); };
const toCg = (ch, data) => { if (cg && !cg.isDestroyed()) cg.webContents.send(ch, data); };
const channel = id => store.data.channels.find(c => c.id === id);

// ---------- channel engines ----------
class Engine {
  constructor(cfg, restore) { this.id = cfg.id; this.restarts = 0; this.start(cfg, restore); }
  start(cfg, restore) {
    const p = this.proc = fork(path.join(__dirname, '../engine/channel.js'), [], { serialization: 'advanced', env: nodeEnv, execPath: process.execPath, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
    this.born = Date.now(); this.ids = [];
    p.on('message', m => { if (this.proc === p) this.message(m); });
    p.on('exit', () => {
      if (this.proc !== p || this.closed) return;
      const last = this.last; this.proc = null;
      this.restarts = Date.now() - this.born > 60000 ? 1 : this.restarts + 1;
      log(this.id, 'error', 'The channel stopped unexpectedly. Restarting it');
      setTimeout(() => { if (!this.closed) this.start(channel(this.id), last); }, Math.min(10000, 300 * 2 ** this.restarts));
    });
    this.post({ t: 'init', config: cfg, env: { ffmpeg: tools.ffmpeg, gpu, sdiFfmpeg: store.data.settings.sdiFfmpeg || '' } });
    this.post({ t: 'watch', on: this.watched }); this.post({ t: 'listen', on: !!this.heard });
    if (restore) this.resume(restore, cfg);
    else if (cfg.autoStart) { this.post({ t: 'cmd', cmd: 'onAir', on: true }); this.post({ t: 'cmd', cmd: 'play' }); }
  }
  // Back to what a channel was doing before it was interrupted.
  resume(restore, cfg) {
    if (restore.onAir) this.post({ t: 'cmd', cmd: 'onAir', on: true });
    if (restore.playing && restore.at) this.post({ t: 'cmd', cmd: 'catchUp', was: restore });
    else if (restore.playing) this.post(restore.cursor && !((cfg.playlists || []).find(l => l.id === restore.listId) || {}).clock ? { t: 'cmd', cmd: 'jump', id: restore.cursor } : { t: 'cmd', cmd: 'play' });
  }
  planState() {
    const token = randomUUID();
    return new Promise(ok => { const t = setTimeout(() => { planning.delete(token); ok(null); }, 2000); planning.set(token, s => { clearTimeout(t); planning.delete(token); ok(s); }); this.post({ t: 'planState', token }); });
  }
  post(m) { if (this.proc && this.proc.connected) this.proc.send(m, () => {}); }
  message(m) {
    if (m.t === 'status') { this.last = m; session.update(this.id, m); this.remember(m.listId); ui('status', { id: this.id, ...m }); toCg('cg:data', { id: this.id, now: m.title, next: m.next, remaining: m.remaining, at: m.at, programmes: m.programmes }); updatePower(); }
    else if (m.t === 'planState') planning.get(m.token)?.(m.state);
    else if (m.t === 'preview') ui('preview', { id: this.id, w: m.w, h: m.h, rgba: m.rgba });
    else if (m.t === 'sound') ui('sound', { id: this.id, pcm: m.pcm });
    else if (m.t === 'inputPreview') ui('inputPreview', { id: this.id, input: m.input, w: m.w, h: m.h, rgba: m.rgba });
    else if (m.t === 'clean') ui('clean', { id: this.id, w: m.w, h: m.h, rgba: m.rgba });
    else if (m.t === 'log') log(this.id, m.level, m.text, m.at);
    else if (m.t === 'caption') { const c = channel(this.id); if (c) toCg('cg:caption', { id: this.id, text: m.text, sig: m.sig, style: c.captions || {}, format: c.format }); }
    else if (m.t === 'graphics') { this.ids = m.ids; this.values = m.values || {}; this.artwork(); }
    else if (m.t === 'asrun') asRun(this.id, m.row);
  }
  remember(listId) { const c = channel(this.id); if (c && listId && c.activeId !== listId) { c.activeId = listId; store.save(); } }
  artwork() {
    const c = channel(this.id);
    if (c) toCg('cg:show', { id: this.id, name: c.name, format: c.format, graphics: c.graphics.filter(g => this.ids.includes(g.id)).map(g => ({ ...g, values: this.values?.[g.id] })) });
  }
  close() { this.closed = true; this.post({ t: 'close' }); toCg('cg:show', { id: this.id, graphics: [] }); }
}
let power = null;
function updatePower() {
  const busy = [...engines.values()].some(e => e.last && (e.last.onAir || e.last.playing));
  if (busy && power === null) power = powerSaveBlocker.start('prevent-app-suspension');
  else if (!busy && power !== null) { powerSaveBlocker.stop(power); power = null; }
}

// ---------- logs ----------
const day = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const safe = s => String(s).replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 60) || 'channel';
const logDir = () => path.join(app.getPath('userData'), 'logs');
function append(file, header, line) {
  try { fs.mkdirSync(logDir(), { recursive: true }); const f = path.join(logDir(), file); fs.appendFileSync(f, (fs.existsSync(f) ? '' : header) + line); } catch (e) { console.error(e.message); }
}
function log(id, level, text, at = Date.now()) {
  const c = channel(id);
  ui('log', { id, level, text, at });
  append(`${day(at)}_events.log`, '', `${new Date(at).toLocaleTimeString('en-GB')} [${c ? c.name : 'app'}] ${level}: ${text}\r\n`);
}
function asRun(id, r) {
  const c = channel(id), t = x => new Date(x).toLocaleTimeString('en-GB');
  const q = v => { let s = String(v); if (/^[=+@-]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
  append(`${day(r.start)}_asrun_${safe(c ? c.name : id)}.csv`, '\ufeffStart,End,Seconds,Type,Title,Status,File,Category\r\n',
    [t(r.start), t(r.end), ((r.end - r.start) / 1000).toFixed(1), r.kind, r.title, r.status, r.file, r.category || ''].map(q).join(',') + '\r\n');
  ui('asrun', { id, ...r });
}

// ---------- media ----------
async function addPaths(paths) {
  const files = [];
  const walk = (p, depth) => {
    let s; try { s = fs.statSync(p); } catch (e) { return; }
    if (s.isDirectory()) { if (depth < 3) fs.readdirSync(p).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).forEach(n => walk(path.join(p, n), depth + 1)); }
    else if (MEDIA.includes(path.extname(p).slice(1).toLowerCase()) && files.length < 5000) files.push(p);
  };
  paths.filter(p => typeof p === 'string').forEach(p => walk(p, 0));
  const clips = new Array(files.length), errors = []; let next = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < files.length) {
      const i = next++, f = files[i];
      try {
        const info = await probe(tools.ffprobe, f);
        clips[i] = { id: randomUUID(), type: 'file', title: path.basename(f, path.extname(f)), path: f, info, ...(info.image ? { duration: 10 } : {}) };
      } catch (e) { errors.push(`${path.basename(f)}: ${e.message}`); }
    }
  }));
  return { clips: clips.filter(Boolean), errors };
}
// One small picture from a video, for the trim sheet. Low priority, so it never competes with a channel on air.
function mediaFrame({ path: p, at, height }) {
  if (!MEDIA.includes(path.extname(String(p)).slice(1).toLowerCase()) || !(at >= 0)) throw new Error('Not a media file');
  const H = Math.max(32, Math.min(720, Math.round(height / 2) * 2 || 72));
  return new Promise(ok => {
    const c = execFile(tools.ffmpeg, ['-v', 'error', '-threads', '2', '-ss', Number(at).toFixed(3), '-i', p, '-frames:v', '1', '-an', '-sn', '-vf', `scale=trunc(${H}*dar/2)*2:${H}`, '-pix_fmt', 'yuvj420p', '-c:v', 'mjpeg', '-q:v', '4', '-f', 'image2pipe', '-'], { encoding: 'buffer', windowsHide: true, timeout: 15000, maxBuffer: 8e6 }, (e, out) => ok(e ? null : out));
    try { os.setPriority(c.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) { /* already finished */ }
  });
}
async function readPlaylist(file) {
  const text = fs.readFileSync(file, 'utf8');
  if (/\.m3u8?$/i.test(file)) {
    return addPaths(text.split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#')).map(l => path.resolve(path.dirname(file), l)));
  }
  const j = JSON.parse(text);
  if (!Array.isArray(j.items)) throw new Error('This is not a playlist file');
  const clean = x => ({ ...x, id: randomUUID() });
  const blockIds = new Map((j.blocks || []).map(b => [b.id, randomUUID()]));
  return {
    clips: j.items.map(i => ({ ...clean(i), ...(i.type === 'block' ? { blockId: blockIds.get(i.blockId) } : {}) })).filter(i => i.type !== 'block' || i.blockId),
    blocks: (j.blocks || []).map(b => ({ ...b, id: blockIds.get(b.id), clips: b.clips.map(clean) })), errors: [], loop: j.loop, next: j.next, ...(j.clock ? { clock: true, startAt: j.startAt } : {}), file, mtime: fs.statSync(file).mtimeMs
  };
}

// ---------- playlist editor window ----------
// It may only use these calls. Playlists reach a channel through the main window, never directly.
const library = require('./library');
let libraryWatch;
const DESK_CALLS = new Set(['look', 'playlist:inspect', 'library:list', 'library:watch', 'library:hash', 'library:history', 'desk:init', 'desk:channels', 'desk:save', 'desk:send', 'folder:list', 'media:info', 'media:add', 'media:pick', 'media:frame', 'pick:folder', 'playlist:open', 'playlist:save']);
const deskFile = () => path.join(app.getPath('userData'), 'editor.json'), sending = new Map(), infos = new Map();
let deskState = null, deskTimer = null;
function deskLoad() { if (!deskState) { try { deskState = JSON.parse(fs.readFileSync(deskFile(), 'utf8')); } catch (e) { deskState = {}; } } return deskState; }
function deskFlush() { clearTimeout(deskTimer); if (deskTimer === null) return; deskTimer = null; try { fs.writeFileSync(deskFile() + '.tmp', JSON.stringify(deskState)); fs.renameSync(deskFile() + '.tmp', deskFile()); } catch (e) { log('', 'error', `The playlist editor draft could not be saved: ${e.message}`); } }
function deskShow() {
  if (desk && !desk.isDestroyed()) { if (desk.isMinimized()) desk.restore(); desk.focus(); return; }
  desk = page({ width: 1500, height: 900, minWidth: 1100, minHeight: 640, backgroundColor: '#15171a', title: 'Playlist editor - Hope Play', icon: path.join(__dirname, '../../assets/icon.ico') }, '../ui/desk.html', 'preload.js');
  desk.on('closed', () => { libraryWatch?.close(); deskFlush(); desk = null; });
}
const deskChannels = () => ({
  settings: Object.fromEntries(['categories', 'monitorOutput', 'monitorVolume'].map(k => [k, store.data.settings[k]])),
  channels: store.data.channels.map(c => { const s = (engines.get(c.id) || {}).last || {}; return { id: c.id, name: c.name, playlists: c.playlists, blocks: c.blocks, inputs: c.inputs.map(i => ({ id: i.id, name: i.name })), playing: s.playing ? s.listId : null }; })
});
async function folderList(dir) {
  let all; try { all = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (e) { throw new Error(`This folder cannot be opened: ${dir}`); }
  const by = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }), ok = all.filter(e => !/^[.$]|^System Volume Information$/.test(e.name)), up = path.dirname(dir);
  return { path: dir, parent: up === dir ? null : up, folders: ok.filter(e => e.isDirectory()).sort(by).map(e => ({ name: e.name, path: path.join(dir, e.name) })), files: ok.filter(e => e.isFile() && MEDIA.includes(path.extname(e.name).slice(1).toLowerCase())).sort(by).slice(0, 3000).map(e => ({ name: path.basename(e.name, path.extname(e.name)), path: path.join(dir, e.name) })) };
}
async function mediaInfo(p) {
  const key = p + '|' + (await fs.promises.stat(p)).mtimeMs; if (!infos.has(key)) { infos.set(key, await probe(tools.ffprobe, p)); if (infos.size > 5000) infos.delete(infos.keys().next().value); }
  return infos.get(key);
}

function editableChannel(id) {
  const c = channel(id);
  if (!c) throw Error('Channel no longer exists.');
  if (c.operatorLocked) throw Error(c.name + ' is locked. Unlock it before making changes.');
  return c;
}
const handlers = {
  'desk:show': deskShow,
  'desk:init': () => ({ ...deskChannels(), state: deskLoad() }),
  'desk:channels': deskChannels,
  'desk:save': s => { Object.assign(deskLoad(), s); if (deskTimer === null) deskTimer = setTimeout(deskFlush, 500); },
  'desk:send': m => new Promise((ok, no) => { const token = randomUUID(), t = setTimeout(() => { sending.delete(token); no(new Error('The main window did not answer. Nothing may have been sent, so check the channel.')); }, 8000); sending.set(token, r => { clearTimeout(t); sending.delete(token); if (r.error) no(new Error(r.error)); else ok(r); }); ui('incoming', { ...m, token }); }),
  'desk:done': r => { const f = sending.get(r.token); if (f) f(r); },
  // Everything the About page shows. The developer and version come from package.json.
  about: () => new Promise(ok => execFile(tools.ffmpeg || 'ffmpeg', ['-version'], { windowsHide: true, timeout: 5000 }, (e, o) => ok({ version: app.getVersion(), developer: require('../../package.json').author, electron: process.versions.electron, ffmpeg: ((/^ffmpeg version (\S+)/.exec(o || '') || [])[1] || '').replace(/-www\.gyan\.dev$/, '') }))),
  'library:list': roots => library.catalogue(roots, MEDIA),
  'library:history': () => library.playbackHistory(logDir()),
  'library:hash': file => library.fingerprint(file, MEDIA),
  'library:watch': roots => {
    libraryWatch?.close();
    libraryWatch = library.watchFolders(roots, failed => {
      if (desk && !desk.isDestroyed()) desk.webContents.send('library:changed', failed);
    });
    return libraryWatch.failed;
  },
  'folder:list': folderList,
  'media:info': mediaInfo,
  'update:pick': async (a, w) => {
    if (!app.isPackaged) throw new Error('Updates only work in an installed Hope Play.');
    const r = await dialog.showOpenDialog(w, { title: 'Choose the new Hope Play setup file', filters: [{ name: 'Hope Play setup', extensions: ['exe'] }], properties: ['openFile'] });
    if (r.canceled) return null;
    updateFile = null; const file = r.filePaths[0], version = await update.inspect(file); updateFile = { file, version };
    return { name: path.basename(file), version, current: app.getVersion(), newer: update.compare(version, app.getVersion()), problems: updateProblems(), onAir: store.data.channels.filter(c => engines.get(c.id)?.last?.onAir).map(c => c.name) };
  },
  'update:start': async () => {
    if (!updateFile || updating || quitting) throw new Error('Choose the setup file again.');
    const problems = updateProblems(); if (problems.length) throw new Error(problems.join(' '));
    updating = true;
    try {
      const exe = process.execPath, dir = app.getPath('userData');
      update.folderReady(path.dirname(exe), updateFile.file);
      await update.launch({ setup: updateFile.file, exe, args: process.argv.slice(1), dir });
      const places = await placesNow();
      log('', 'info', `Closing to update from ${app.getVersion()} to ${updateFile.version}`);
      update.go(dir);
      session.forUpdate({ from: app.getVersion(), to: updateFile.version }, places);
      shutDown(Object.values(places).some(x => x.onAir) ? 3000 : 400);
      return true;
    } catch (e) { updating = false; throw e; }
  },
  init: () => ({ updated: session.updated, version: app.getVersion(), recovery, channels: store.data.channels, settings: store.data.settings, tools, platform: process.platform, warning: store.warning, last: Object.fromEntries([...engines].map(([k, e]) => [k, e.last])) }),
  'monitor:show': () => {
    if (multiview) { multiview.show(); multiview.focus(); return; }
    multiview = page({ title: 'Hope Play Multiview', width: 1280, height: 820, minWidth: 640, minHeight: 480, backgroundColor: '#101620' }, '../ui/multiview.html', 'preload.js');
    multiview.webContents.on('did-finish-load', monitorChannels);
    multiview.on('closed', () => { multiview = null; });
  },
  preflight: async id => {
    const c = channel(id), now = Date.now(), state = await engines.get(id)?.planState();
    const others = store.data.channels.filter(x => x.id !== id && engines.get(x.id)?.last?.onAir);
    return preflight(c, { ...tools, gpu, sdiFfmpeg: store.data.settings.sdiFfmpeg, others, now, forecast: forecast(c, state, now) });
  },
  // Time with nothing to play until the end of tomorrow. `record` also writes news to the event log.
  'schedule:outlook': async ({ id, record } = {}) => {
    const result = [];
    for (const c of store.data.channels.filter(x => !id || x.id === id)) {
      const e = engines.get(c.id), days = outlook(c, await e?.planState(), !!e?.last?.onAir, Date.now());
      result.push({ id: c.id, days });
      const next = days.find(x => x.day === 'Tomorrow'), note = next ? day(next.gaps[0].from) + next.gaps.map(g => g.from + '-' + g.to).join() : '';
      if (record && note !== (outlookLog.get(c.id) || '')) { outlookLog.set(c.id, note); if (note) log(c.id, 'warn', `Tomorrow has ${Math.ceil(next.seconds / 60)} minutes with nothing to play, first at ${new Date(next.gaps[0].from).toLocaleTimeString('en-GB')}`); }
    }
    return result;
  },
  recover: ids => {
    for (const x of recovery) if (Array.isArray(ids) && ids.includes(x.id) && channel(x.id)) { log(x.id, 'info', 'Returning to air after an unexpected stop'); engines.get(x.id)?.resume(x.was, channel(x.id)); }
    if (!Array.isArray(ids) || !ids.length) session.settle();
    else for (const x of recovery) if (!ids.includes(x.id)) session.drop(x.id);
    recovery = [];
  },
  'channel:add': () => { const c = newChannel(store.data.channels.length + 1); store.data.channels.push(c); monitorChannels(); store.save(); engines.set(c.id, new Engine(c)); return c; },
  'channel:lock': ({ id, locked }) => {
    const c = channel(id);
    if (!c) throw Error('Channel no longer exists.');
    c.operatorLocked = !!locked; store.save();
    log(id, 'info', locked ? 'Operator locked channel' : 'Operator unlocked channel');
    return true;
  },
  'channel:remove': id => { editableChannel(id); const e = engines.get(id); if (e) e.close(); engines.delete(id); store.data.channels = store.data.channels.filter(c => c.id !== id); monitorChannels(); store.save(); },
  'channel:patch': ({ id, patch }) => {
    const c = editableChannel(id);
    const reformat = patch.format && JSON.stringify(patch.format) !== JSON.stringify(c.format);
    if (patch.playlists || patch.blocks) playlistBackups.save(c);
    Object.assign(c, patch, { id }); if (patch.name || 'color' in patch) monitorChannels(); store.save();
    const e = engines.get(id);
    if (reformat) { e.close(); engines.set(id, new Engine({ ...c, autoStart: false })); engines.get(id).watched = e.watched; return; }
    e.post({ t: 'config', config: c });
    if (patch.graphics || patch.name) e.artwork();
    return true;
  },
  'targets:save': async ({ id, password }) => {
    const c = channel(id);
    if (!c) throw Error('Channel no longer exists.');
    const targets = c.targets;
    const result = await dialog.showSaveDialog(win, {
      defaultPath: safe(c.name) + '.hptargets', filters: [{ name: 'Hope Play targets', extensions: ['hptargets'] }]
    });
    if (result.canceled) return false;
    if (path.extname(result.filePath).toLowerCase() !== '.hptargets') throw Error('Save with the .hptargets extension.');
    await saveTargets(result.filePath, targets, password);
    return true;
  },
  'targets:read': ({ file, password }) => readTargets(file, password),
  'graphics:save': async ({ id, graphicId }) => {
    const c = channel(id);
    const graphics = graphicId ? c.graphics.filter(g => g.id === graphicId) : c.graphics;
    if (!graphics.length) throw Error('No graphics to save.');
    const name = graphicId ? graphics[0].name : c.name;
    const r = await dialog.showSaveDialog(win, { defaultPath: safe(name) + '.hpgraphics',
      filters: [{ name: 'Hope Play graphics', extensions: ['hpgraphics'] }] });
    if (r.canceled) return false;
    if (path.extname(r.filePath).toLowerCase() !== '.hpgraphics') throw Error('Save with the .hpgraphics extension.');
    await saveGraphics(r.filePath, graphics, c.format);
    return true;
  },
  'graphics:load': async id => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'],
      filters: [{ name: 'Hope Play graphics', extensions: ['hpgraphics'] }] });
    if (r.canceled) return null;
    return readGraphics(r.filePaths[0], path.join(app.getPath('userData'), 'graphic-images'), channel(id).format);
  },
  // Copies of one graphic, sized for each of the chosen channels.
  'graphics:adapt': ({ id, graphicId, to }) => {
    const c = channel(id), g = c?.graphics.find(x => x.id === graphicId);
    if (!g) throw Error('The graphic no longer exists.');
    return Object.fromEntries(to.map(channel).filter(Boolean).map(t => [t.id, adaptGraphic(structuredClone(g), c.format, t.format)]));
  },
  cmd: ({ channel: target, ...m }) => { editableChannel(target); const e = engines.get(target); if (e) e.post({ ...m, t: 'cmd' }); },
  listen: ids => engines.forEach((e, k) => { const on = ids.includes(k); if (on !== !!e.heard) { e.heard = on; e.post({ t: 'listen', on }); } }),
  watch: id => engines.forEach((e, k) => { e.watched = k === id; e.post({ t: 'watch', on: e.watched }); }),
  'media:pick': async (images, on = win) => {
    const r = await dialog.showOpenDialog(on, { properties: images ? ['openFile'] : ['openFile', 'multiSelections'], filters: [{ name: images ? 'Pictures' : 'Media', extensions: images ? ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'] : MEDIA }] });
    if (r.canceled) return images ? null : { clips: [], errors: [] };
    return images ? r.filePaths[0] : addPaths(r.filePaths);
  },
  'media:add': addPaths,
  'playlist:inspect': paths => inspectMedia(tools.ffprobe, paths),
  'playlist:versions': id => playlistBackups.versions(id),
  'playlist:recover': ({ id, token, index }) => playlistBackups.read(id, token, index),
  'media:frame': mediaFrame,
  'pick:folder': async (x, on = win) => { const r = await dialog.showOpenDialog(on, { properties: ['openDirectory', 'createDirectory'] }); return r.canceled ? null : r.filePaths[0]; },
  'pick:file': async ({ name, extensions }) => { const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name, extensions }] }); return r.canceled ? null : r.filePaths[0]; },
  'group:save': async ({ name, playlists, blocks }) => {
    const { groupData } = require('./playlist-groups');
    const r = await dialog.showSaveDialog(win, { defaultPath: safe(name) + '.mcgroup', filters: [{ name: 'Playlist group', extensions: ['mcgroup'] }] });
    if (r.canceled) return null;
    fs.writeFileSync(r.filePath + '.part', JSON.stringify(groupData(name, playlists, blocks)));
    fs.renameSync(r.filePath + '.part', r.filePath);
    return path.basename(r.filePath);
  },
  'group:load': async () => {
    const { restoreGroup } = require('./playlist-groups');
    const r = await dialog.showOpenDialog(win, { filters: [{ name: 'Playlist group', extensions: ['mcgroup'] }] });
    if (r.canceled) return null;
    const g = restoreGroup(JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8')));
    const clips = g.playlists.flatMap(l => l.items).concat(g.blocks.flatMap(b => b.clips));
    g.missing = clips.filter(i => i.type === 'file' && !fs.existsSync(i.path)).length;
    return g;
  },
  'playlist:open': async (given, on = win) => {
    let file = given;
    if (!file) { const r = await dialog.showOpenDialog(on, { filters: [{ name: 'Playlists', extensions: ['mcpl', 'm3u', 'm3u8'] }] }); if (r.canceled) return null; file = r.filePaths[0]; }
    const l = await readPlaylist(file), lost = l.clips.concat(l.blocks ? l.blocks.flatMap(b => b.clips) : []).filter(i => i.type === 'file' && !fs.existsSync(i.path));
    if (lost.length) l.errors.push(`${lost.length} media ${lost.length === 1 ? 'file is' : 'files are'} missing, for example ${path.basename(lost[0].path)}`);
    return { ...l, name: path.basename(file, path.extname(file)) };
  },
  // With a file: save over it. Without: ask where. "changed" means someone else has written the file since.
  'playlist:save': async ({ name, items, blocks, loop, next, clock, startAt, file, mtime, force }, on = win) => {
    if (file && !force && fs.existsSync(file) && Math.abs(fs.statSync(file).mtimeMs - mtime) > 1) return { changed: true };
    const r = file ? { filePath: file } : await dialog.showSaveDialog(on, { defaultPath: `${safe(name)}.mcpl`, filters: [{ name: 'Playlist', extensions: ['mcpl'] }] });
    if (r.canceled) return null;
    const used = new Set(items.map(i => i.blockId));
    const part = `${r.filePath}.part`;
    fs.writeFileSync(part, JSON.stringify({ version: 1, loop, next, ...(clock ? { clock, startAt } : {}), items, blocks: blocks.filter(b => used.has(b.id)) }, null, 1)); fs.renameSync(part, r.filePath);
    return { file: r.filePath, mtime: fs.statSync(r.filePath).mtimeMs, name: path.basename(r.filePath, path.extname(r.filePath)) };
  },
  devices: () => new Promise(ok => {
    const mac = process.platform === 'darwin';
    const args = mac ? ['-hide_banner', '-f', 'avfoundation', '-list_devices', 'true', '-i', ''] : ['-hide_banner', '-list_devices', 'true', '-f', 'dshow', '-i', 'dummy'];
    execFile(tools.ffmpeg, args, { windowsHide: true, timeout: 10000 }, (e, o, err) => {
      if (mac) {
        const s = String(err), names = block => [...block.matchAll(/\[\d+\] (.+)/g)].map(m => m[1].trim());
        const [, vid = '', aud = ''] = /video devices:([\s\S]*?)(?:AVFoundation audio devices:([\s\S]*))?$/.exec(s) || [];
        ok({ video: names(vid), audio: names(aud) });
      } else {
        const f = t => [...String(err).matchAll(new RegExp(`"([^"]+)" \\((?:[^)]*, )?${t}`, 'g'))].map(m => m[1]);
        ok({ video: f('video'), audio: f('audio') });
      }
    });
  }),
  addresses: () => Object.values(os.networkInterfaces()).flat().filter(a => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')).map(a => a.address),
  'ndi:find': () => new Promise(ok => execFile(process.execPath, [path.join(__dirname, '../engine/ndi.js')], { env: nodeEnv, windowsHide: true, timeout: 10000 }, (e, o) => { try { ok(JSON.parse(o)); } catch (x) { ok({ sources: [], error: 'The NDI search failed' }); } })),
  'image:read': readImage,
  look,
  settings: s => {
    Object.assign(store.data.settings, s); store.save();
    if ('theme' in s || 'density' in s) for (const w of [win, desk, multiview]) if (w && !w.isDestroyed()) w.webContents.send('look', look());
    const t = findTools(store.data.settings.ffmpegDir);
    const changed = t.ffmpeg !== tools.ffmpeg; tools = t;
    return { tools, restart: changed || 'sdiFfmpeg' in s };
  },
  'ffmpeg:recheck': () => { tools = findTools(store.data.settings.ffmpegDir); return { tools }; },
  // Runs "brew install ffmpeg" for someone without it, rather than sending them to a terminal.
  // Homebrew itself is not installed here: that needs a shell script run with the user watching it,
  // which an app prompt should not do silently.
  'ffmpeg:install': () => new Promise((resolve, reject) => {
    if (process.platform !== 'darwin') { reject(new Error('Installing FFmpeg from here only works on macOS.')); return; }
    const brew = ['/opt/homebrew/bin/brew', '/usr/local/bin/brew'].find(p => fs.existsSync(p));
    if (!brew) { reject(new Error('Homebrew was not found. Install it from brew.sh, then try again.')); return; }
    const proc = spawn(brew, ['install', 'ffmpeg'], { env: process.env });
    proc.stdout.on('data', d => ui('ffmpegInstall', String(d)));
    proc.stderr.on('data', d => ui('ffmpegInstall', String(d)));
    proc.on('error', reject);
    proc.on('close', code => {
      tools = findTools(store.data.settings.ffmpegDir);
      if (code === 0 && tools.ffmpeg) resolve({ tools });
      else reject(new Error('The install did not finish. Install FFmpeg yourself and set its folder in Settings.'));
    });
  }),
  'captions:status': async paths => ({ ...captioner.state(), files: Object.fromEntries(await Promise.all(paths.map(async p => { const f = await captions.find(p); return [p, f ? path.basename(f.file) : '']; }))) }),
  'captions:make': ({ clips, force }) => captioner.add(clips, force),
  'captions:cancel': p => captioner.cancel(p),
  'captions:read': async p => { const f = await captions.find(p); return f ? { file: path.basename(f.file), cues: await captions.read(f.file) } : { file: '', cues: [] }; },
  'captions:write': async ({ path: p, cues }) => {
    if (!MEDIA.includes(path.extname(p).slice(1).toLowerCase())) throw new Error('Not a media file');
    const ok = cues.filter(c => Number.isFinite(c.s) && Number.isFinite(c.e) && c.e > c.s && String(c.text).trim()).map(c => ({ s: c.s, e: c.e, text: String(c.text).replace(/\n\s*\n/g, '\n').trim() })).sort((a, b) => a.s - b.s);
    return path.basename(await captions.write(p, ok));
  },
  'report:save': async date => {
    const html = await require('./report').dailyReport(logDir(), date);
    const result = await dialog.showSaveDialog(win, { defaultPath: 'Hope Play ' + date + '.html',
      filters: [{ name: 'Daily report', extensions: ['html'] }] });
    if (result.canceled) return false;
    await fs.promises.writeFile(result.filePath, html);
    return true;
  },
  'monitor:gpu': () => new Promise(resolve => {
    execFile('nvidia-smi', ['--query-gpu=utilization.gpu', '--format=csv,noheader,nounits'],
      { timeout: 3500, windowsHide: true }, (err, out) => {
        const values = err ? [] : out.trim().split(/\s+/).filter(x => /^\d+$/.test(x)).map(Number);
        resolve(values.length ? Math.max(...values) : null);
      });
  }),
  'logs:open': () => { fs.mkdirSync(logDir(), { recursive: true }); return shell.openPath(logDir()); }
};
// os.freemem() counts macOS's reclaimable disk cache as used, not free, so it reads as "almost
// full" even on an idle Mac. vm_stat's own page counts give the memory actually tied up: active,
// wired (can't be paged out) and what the compressor holds, the same pages Activity Monitor's
// memory view counts as used.
function macMemoryUsed(out) {
  const pageSize = Number((/page size of (\d+) bytes/.exec(out) || [])[1]) || 4096;
  const pages = label => Number((new RegExp(`${label}:\\s+(\\d+)`).exec(out) || [])[1]) || 0;
  return (pages('Pages active') + pages('Pages wired down') + pages('Pages occupied by compressor')) * pageSize;
}
// Load and free space for the status bar.
let cpuWas = null;
async function system() {
  const t = os.cpus().reduce((a, c) => { const s = Object.values(c.times).reduce((x, y) => x + y, 0); return { all: a.all + s, idle: a.idle + c.times.idle }; }, { all: 0, idle: 0 });
  const cpu = cpuWas && t.all > cpuWas.all ? Math.round(100 * (1 - (t.idle - cpuWas.idle) / (t.all - cpuWas.all))) : null;
  cpuWas = t;
  const roots = new Set(store.data.channels.flatMap(c => c.targets || []).filter(x => x.type === 'file' && x.enabled !== false && x.url).map(x => path.parse(path.resolve(x.url)).root));
  const recording = new Set(roots);
  roots.add(path.parse(app.getPath('userData')).root);
  const disks = await Promise.all([...roots].map(async root => { try { const s = await fs.promises.statfs(root); return { root, total: s.blocks * s.bsize, free: s.bavail * s.bsize }; } catch (e) { return { root, free: null }; } }));
  for (const d of disks) d.recording = recording.has(d.root);
  let memory = Math.round(100 * (1 - os.freemem() / os.totalmem()));
  if (process.platform === 'darwin') {
    try { memory = Math.round(100 * macMemoryUsed(await new Promise((ok, no) => execFile('vm_stat', [], (e, o) => e ? no(e) : ok(o)))) / os.totalmem()); } catch (e) { /* keep the freemem-based estimate */ }
  }
  ui('system', { cpu, memory, disks });
}
function readImage(p) {
  if (!/\.(png|jpe?g|webp|bmp|gif)$/i.test(String(p))) throw new Error('Not a supported picture');
  if (fs.statSync(p).size > 60e6) throw new Error('The picture is larger than 60 MB');
  return fs.readFileSync(p);
}

function page(opts, file, preload) {
  const w = new BrowserWindow({ ...opts, webPreferences: { preload: path.join(__dirname, preload), contextIsolation: true, sandbox: true, backgroundThrottling: false } });
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', e => e.preventDefault());
  w.loadFile(path.join(__dirname, file));
  return w;
}

function createCg() {
  cg = page({ show: false, width: 200, height: 100 }, '../cg/cg.html', 'preload-cg.js');
  cg.webContents.on('did-finish-load', () => engines.forEach(e => e.ids && e.ids.length && e.artwork()));
  cg.webContents.on('render-process-gone', () => { if (!quitting) { log('', 'error', 'Graphics renderer restarted'); cg.destroy(); createCg(); } });
}

app.setAppUserModelId('HopePlay.Playout');
try { migrate(app.getPath('userData')); } catch (e) { console.error('Could not bring over the old settings:', e.message); }
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    if (process.platform === 'darwin') app.dock.setIcon(path.join(__dirname, '../../assets/icon.png'));
    store = new Store(app.getPath('userData'), {
      available: () => safeStorage.isEncryptionAvailable(),
      encrypt: s => safeStorage.encryptString(s).toString('base64'), decrypt: s => safeStorage.decryptString(Buffer.from(s, 'base64'))
    });
    tools = findTools(store.data.settings.ffmpegDir);
    gpu = await probeGpu(tools.ffmpeg, tools.older);
    log('', 'info', `Video on this PC: encoding with ${gpu.encoders.join(', ') || 'the processor only'}; decoding on ${{ cuda: 'the graphics card (NVIDIA)', d3d11va: 'the graphics card (Direct3D)' }[gpu.decode] || 'the processor'}${gpu.exe.h264_nvenc ? '. The NVIDIA driver is old, so an older FFmpeg does the encoding. Update to a 580 series driver when you can' : ''}${gpu.errors.h264_nvenc && !gpu.encoders.length ? `. NVIDIA: ${gpu.errors.h264_nvenc}` : ''}`);
    const own = (w, e) => w && !w.isDestroyed() && e.senderFrame === w.webContents.mainFrame;
    ipcMain.handle('monitor:displays', e => {
      if (!own(multiview, e)) throw Error('Not allowed');
      return screen.getAllDisplays().map(({ id, label, size }) => ({ id, label, size, primary: id === screen.getPrimaryDisplay().id }));
    });
    ipcMain.handle('monitor:fullscreen', (e, id) => {
      if (!own(multiview, e)) throw Error('Not allowed');
      if (multiview.isFullScreen()) { multiview.setFullScreen(false); return false; }
      const display = screen.getAllDisplays().find(d => d.id === id);
      if (!display) throw Error('Display disconnected. Reopen multiview.');
      if (multiview.isMaximized()) multiview.unmaximize();
      multiview.setBounds(display.workArea);
      multiview.setFullScreen(true);
      return true;
    });
    for (const [k, f] of Object.entries(handlers)) ipcMain.handle(k, (e, a) => { if (own(win, e)) return f(a, win); if (own(desk, e) && DESK_CALLS.has(k)) return f(a, desk); if (own(multiview, e) && k === 'look') return f(); throw new Error('Not allowed'); });
    ipcMain.on('cg:sprites', (e, m) => { if (!own(cg, e)) return; const en = engines.get(m.channel); if (en) en.post(m.caption !== undefined ? { t: 'sprites', caption: m.caption, sig: m.sig, layer: m.layer } : { t: 'sprites', id: m.id, layers: m.layers, replace: m.replace }); });
    ipcMain.handle('cg:image', (e, p) => { if (!own(cg, e)) throw new Error('Not allowed'); return readImage(p); });
    ipcMain.handle('cg:text', (e, p) => { if (!own(cg, e) || !/\.(txt|csv|md)$/i.test(String(p))) throw new Error('Not allowed'); return fs.promises.readFile(p, 'utf8').then(s => s.slice(0, 20000)); });
    ipcMain.on('cg:error', (e, m) => { if (own(cg, e)) log(m.channel, 'warn', m.text); });
    playlistBackups = new PlaylistBackups(path.join(app.getPath('userData'), 'playlist-backups'), text => {
      log('', 'error', text); ui('backup:error', text);
    });
    createCg();
    win = page({ width: 1480, height: 920, minWidth: 1180, minHeight: 700, backgroundColor: '#15171a', title: 'Hope Play', icon: path.join(__dirname, '../../assets/icon.ico') }, '../ui/index.html', 'preload.js');
    win.webContents.on('render-process-gone', (e, d) => { if (!quitting) { log('', 'error', `The control window stopped (${d.reason}). Opening it again. Channels were not affected`); win.reload(); } });
    session = new Session(app.getPath('userData'));
    const back = [];
    for (const c of store.data.channels) {
      const was = session.pending.get(c.id), auto = was && (session.updated || (c.autoRecover && !session.looping));
      if (was && !auto && !c.autoStart) recovery.push({ id: c.id, name: c.name, at: session.stoppedAt, was });
      if (auto) back.push(c.id);
      engines.set(c.id, new Engine(c, auto ? was : undefined));
    }
    if (session.updated) {
      const { from, to, at } = session.updated, done = app.getVersion() === to;
      log('', done ? 'info' : 'error', done ? `Updated from ${from} to ${to}. Hope Play was closed for ${Math.round((Date.now() - at) / 1000)} seconds` : `The update to ${to} was not installed. This is still ${app.getVersion()}. See update.log in ${app.getPath('userData')}`);
    } else if (back.length) session.recovered();
    for (const id of back) log(id, session.updated ? 'info' : 'warn', session.updated ? 'Continuing after the update' : 'Returned to air by itself after an unexpected stop');
    for (const id of session.pending.keys()) if (!channel(id)) session.drop(id);
    setInterval(() => session.beat(), 30000);
    setInterval(system, 2000);
    win.on('close', e => {
      if (quitting) return;
      if (updating) { e.preventDefault(); return; }                 // it closes by itself in a moment
      const live = [...engines.values()].filter(x => x.last && x.last.onAir).map(x => (channel(x.id) || {}).name);
      if (live.length && dialog.showMessageBoxSync(win, { type: 'warning', buttons: ['Stay on air', 'Stop and close'], defaultId: 0, cancelId: 0, message: `${live.join(', ')} ${live.length > 1 ? 'are' : 'is'} on air`, detail: 'Closing the app stops all streams.' }) === 0) { e.preventDefault(); return; }
      e.preventDefault(); session.end(); shutDown(live.length ? 3000 : 400);
    });
  });
}
