'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage, powerSaveBlocker, Menu } = require('electron');
const { fork, execFile } = require('child_process');
const { randomUUID } = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Store, newChannel, migrate } = require('./store');
const { findTools } = require('../engine/tools');
const { probe } = require('../engine/probe');
const captions = require('../engine/captions');
const { Captioner } = require('../engine/captioner');

const MEDIA = ['mp4', 'mov', 'mkv', 'avi', 'mxf', 'ts', 'm2ts', 'mpg', 'mpeg', 'webm', 'wmv', 'flv', 'm4v', 'vob', 'mp3', 'wav', 'aac', 'm4a', 'flac', 'ogg', 'png', 'jpg', 'jpeg', 'webp', 'bmp'];
const nodeEnv = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
const captioner = new Captioner({ dir: process.env.HOPE_PLAY_MODELS || path.join(__dirname, '../../models'), tools: () => tools, onChange: done => ui('captions', { ...captioner.state(), done }), log: (level, text) => log('', level, text) });
let store, desk, win, cg, tools, quitting = false;
const engines = new Map();

const ui = (ch, data) => { if (win && !win.isDestroyed()) win.webContents.send(ch, data); };
const toCg = (ch, data) => { if (cg && !cg.isDestroyed()) cg.webContents.send(ch, data); };
const channel = id => store.data.channels.find(c => c.id === id);

// ---------- channel engines ----------
class Engine {
  constructor(cfg) { this.id = cfg.id; this.restarts = 0; this.start(cfg); }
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
    this.post({ t: 'init', config: cfg, env: { ffmpeg: tools.ffmpeg, sdiFfmpeg: store.data.settings.sdiFfmpeg || '' } });
    this.post({ t: 'watch', on: this.watched }); this.post({ t: 'listen', on: !!this.heard });
    if (restore) {
      if (restore.onAir) this.post({ t: 'cmd', cmd: 'onAir', on: true });
      if (restore.playing) this.post(restore.cursor ? { t: 'cmd', cmd: 'jump', id: restore.cursor } : { t: 'cmd', cmd: 'play' });
    } else if (cfg.autoStart) { this.post({ t: 'cmd', cmd: 'onAir', on: true }); this.post({ t: 'cmd', cmd: 'play' }); }
  }
  post(m) { if (this.proc && this.proc.connected) this.proc.send(m, () => {}); }
  message(m) {
    if (m.t === 'status') { this.last = m; this.remember(m.listId); ui('status', { id: this.id, ...m }); toCg('cg:data', { id: this.id, now: m.title, next: m.next, remaining: m.remaining, at: m.at }); updatePower(); }
    else if (m.t === 'preview') ui('preview', { id: this.id, w: m.w, h: m.h, rgba: m.rgba });
    else if (m.t === 'sound') ui('sound', { id: this.id, pcm: m.pcm });
    else if (m.t === 'inputPreview') ui('inputPreview', { id: this.id, input: m.input, w: m.w, h: m.h, rgba: m.rgba });
    else if (m.t === 'clean') ui('clean', { id: this.id, w: m.w, h: m.h, rgba: m.rgba });
    else if (m.t === 'log') log(this.id, m.level, m.text, m.at);
    else if (m.t === 'caption') { const c = channel(this.id); if (c) toCg('cg:caption', { id: this.id, text: m.text, sig: m.sig, style: c.captions || {}, format: c.format }); }
    else if (m.t === 'graphics') { this.ids = m.ids; this.artwork(); }
    else if (m.t === 'asrun') asRun(this.id, m.row);
  }
  remember(listId) { const c = channel(this.id); if (c && listId && c.activeId !== listId) { c.activeId = listId; store.save(); } }
  artwork() {
    const c = channel(this.id);
    if (c) toCg('cg:show', { id: this.id, name: c.name, format: c.format, graphics: c.graphics.filter(g => this.ids.includes(g.id)) });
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
    blocks: (j.blocks || []).map(b => ({ ...b, id: blockIds.get(b.id), clips: b.clips.map(clean) })), errors: [], loop: j.loop, next: j.next, file, mtime: fs.statSync(file).mtimeMs
  };
}

// ---------- playlist editor window ----------
// It may only use these calls. Playlists reach a channel through the main window, never directly.
const DESK_CALLS = new Set(['desk:init', 'desk:channels', 'desk:save', 'desk:send', 'folder:list', 'media:info', 'media:add', 'media:pick', 'media:frame', 'pick:folder', 'playlist:open', 'playlist:save']);
const deskFile = () => path.join(app.getPath('userData'), 'editor.json'), sending = new Map(), infos = new Map();
let deskState = null, deskTimer = null;
function deskLoad() { if (!deskState) { try { deskState = JSON.parse(fs.readFileSync(deskFile(), 'utf8')); } catch (e) { deskState = {}; } } return deskState; }
function deskFlush() { clearTimeout(deskTimer); if (deskTimer === null) return; deskTimer = null; try { fs.writeFileSync(deskFile() + '.tmp', JSON.stringify(deskState)); fs.renameSync(deskFile() + '.tmp', deskFile()); } catch (e) { log('', 'error', `The playlist editor draft could not be saved: ${e.message}`); } }
function deskShow() {
  if (desk && !desk.isDestroyed()) { if (desk.isMinimized()) desk.restore(); desk.focus(); return; }
  desk = page({ width: 1500, height: 900, minWidth: 1100, minHeight: 640, backgroundColor: '#15171a', title: 'Playlist editor - Hope Play', icon: path.join(__dirname, '../../assets/icon.ico') }, '../ui/desk.html', 'preload.js');
  desk.on('closed', () => { deskFlush(); desk = null; });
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

const handlers = {
  'desk:show': deskShow,
  'desk:init': () => ({ ...deskChannels(), state: deskLoad() }),
  'desk:channels': deskChannels,
  'desk:save': s => { Object.assign(deskLoad(), s); if (deskTimer === null) deskTimer = setTimeout(deskFlush, 500); },
  'desk:send': m => new Promise((ok, no) => { const token = randomUUID(), t = setTimeout(() => { sending.delete(token); no(new Error('The main window did not answer. Nothing may have been sent, so check the channel.')); }, 8000); sending.set(token, r => { clearTimeout(t); sending.delete(token); if (r.error) no(new Error(r.error)); else ok(r); }); ui('incoming', { ...m, token }); }),
  'desk:done': r => { const f = sending.get(r.token); if (f) f(r); },
  // Everything the About page shows. The developer and version come from package.json.
  about: () => new Promise(ok => execFile(tools.ffmpeg || 'ffmpeg', ['-version'], { windowsHide: true, timeout: 5000 }, (e, o) => ok({ version: app.getVersion(), developer: require('../../package.json').author, electron: process.versions.electron, ffmpeg: ((/^ffmpeg version (\S+)/.exec(o || '') || [])[1] || '').replace(/-www\.gyan\.dev$/, '') }))),
  'folder:list': folderList,
  'media:info': mediaInfo,
  init: () => ({ channels: store.data.channels, settings: store.data.settings, tools, platform: process.platform, warning: store.warning, last: Object.fromEntries([...engines].map(([k, e]) => [k, e.last])) }),
  'channel:add': () => { const c = newChannel(store.data.channels.length + 1); store.data.channels.push(c); store.save(); engines.set(c.id, new Engine(c)); return c; },
  'channel:remove': id => { const e = engines.get(id); if (e) e.close(); engines.delete(id); store.data.channels = store.data.channels.filter(c => c.id !== id); store.save(); },
  'channel:patch': ({ id, patch }) => {
    const c = channel(id); if (!c) return;
    const reformat = patch.format && JSON.stringify(patch.format) !== JSON.stringify(c.format);
    Object.assign(c, patch, { id }); store.save();
    const e = engines.get(id);
    if (reformat) { e.close(); engines.set(id, new Engine({ ...c, autoStart: false })); engines.get(id).watched = e.watched; return; }
    e.post({ t: 'config', config: c });
    if (patch.graphics || patch.name) e.artwork();
  },
  cmd: ({ channel: target, ...m }) => { const e = engines.get(target); if (e) e.post({ ...m, t: 'cmd' }); },
  listen: ids => engines.forEach((e, k) => { const on = ids.includes(k); if (on !== !!e.heard) { e.heard = on; e.post({ t: 'listen', on }); } }),
  watch: id => engines.forEach((e, k) => { e.watched = k === id; e.post({ t: 'watch', on: e.watched }); }),
  'media:pick': async (images, on = win) => {
    const r = await dialog.showOpenDialog(on, { properties: images ? ['openFile'] : ['openFile', 'multiSelections'], filters: [{ name: images ? 'Pictures' : 'Media', extensions: images ? ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'] : MEDIA }] });
    if (r.canceled) return images ? null : { clips: [], errors: [] };
    return images ? r.filePaths[0] : addPaths(r.filePaths);
  },
  'media:add': addPaths,
  'media:frame': mediaFrame,
  'pick:folder': async (x, on = win) => { const r = await dialog.showOpenDialog(on, { properties: ['openDirectory', 'createDirectory'] }); return r.canceled ? null : r.filePaths[0]; },
  'pick:file': async ({ name, extensions }) => { const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name, extensions }] }); return r.canceled ? null : r.filePaths[0]; },
  'playlist:open': async (given, on = win) => {
    let file = given;
    if (!file) { const r = await dialog.showOpenDialog(on, { filters: [{ name: 'Playlists', extensions: ['mcpl', 'm3u', 'm3u8'] }] }); if (r.canceled) return null; file = r.filePaths[0]; }
    const l = await readPlaylist(file), lost = l.clips.concat(l.blocks ? l.blocks.flatMap(b => b.clips) : []).filter(i => i.type === 'file' && !fs.existsSync(i.path));
    if (lost.length) l.errors.push(`${lost.length} media ${lost.length === 1 ? 'file is' : 'files are'} missing, for example ${path.basename(lost[0].path)}`);
    return { ...l, name: path.basename(file, path.extname(file)) };
  },
  // With a file: save over it. Without: ask where. "changed" means someone else has written the file since.
  'playlist:save': async ({ name, items, blocks, loop, next, file, mtime, force }, on = win) => {
    if (file && !force && fs.existsSync(file) && Math.abs(fs.statSync(file).mtimeMs - mtime) > 1) return { changed: true };
    const r = file ? { filePath: file } : await dialog.showSaveDialog(on, { defaultPath: `${safe(name)}.mcpl`, filters: [{ name: 'Playlist', extensions: ['mcpl'] }] });
    if (r.canceled) return null;
    const used = new Set(items.map(i => i.blockId));
    const part = `${r.filePath}.part`;
    fs.writeFileSync(part, JSON.stringify({ version: 1, loop, next, items, blocks: blocks.filter(b => used.has(b.id)) }, null, 1)); fs.renameSync(part, r.filePath);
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
  settings: s => {
    Object.assign(store.data.settings, s); store.save();
    const t = findTools(store.data.settings.ffmpegDir);
    const changed = t.ffmpeg !== tools.ffmpeg; tools = t;
    return { tools, restart: changed || 'sdiFfmpeg' in s };
  },
  'captions:status': async paths => ({ ...captioner.state(), files: Object.fromEntries(await Promise.all(paths.map(async p => { const f = await captions.find(p); return [p, f ? path.basename(f.file) : '']; }))) }),
  'captions:make': ({ clips, force }) => captioner.add(clips, force),
  'captions:cancel': p => captioner.cancel(p),
  'captions:read': async p => { const f = await captions.find(p); return f ? { file: path.basename(f.file), cues: await captions.read(f.file) } : { file: '', cues: [] }; },
  'captions:write': async ({ path: p, cues }) => {
    if (!MEDIA.includes(path.extname(p).slice(1).toLowerCase())) throw new Error('Not a media file');
    const ok = cues.filter(c => Number.isFinite(c.s) && Number.isFinite(c.e) && c.e > c.s && String(c.text).trim()).map(c => ({ s: c.s, e: c.e, text: String(c.text).replace(/\n\s*\n/g, '\n').trim() })).sort((a, b) => a.s - b.s);
    return path.basename(await captions.write(p, ok));
  },
  'logs:open': () => { fs.mkdirSync(logDir(), { recursive: true }); return shell.openPath(logDir()); }
};
// Load and free space for the status bar.
let cpuWas = null;
async function system() {
  const t = os.cpus().reduce((a, c) => { const s = Object.values(c.times).reduce((x, y) => x + y, 0); return { all: a.all + s, idle: a.idle + c.times.idle }; }, { all: 0, idle: 0 });
  const cpu = cpuWas && t.all > cpuWas.all ? Math.round(100 * (1 - (t.idle - cpuWas.idle) / (t.all - cpuWas.all))) : null;
  cpuWas = t;
  const roots = new Set(store.data.channels.flatMap(c => c.targets || []).filter(x => x.type === 'file' && x.enabled !== false && x.url).map(x => path.parse(path.resolve(x.url)).root));
  const disks = await Promise.all([...roots].map(async root => { try { const s = await fs.promises.statfs(root); return { root, free: s.bavail * s.bsize }; } catch (e) { return { root, free: null }; } }));
  ui('system', { cpu, memory: Math.round(100 * (1 - os.freemem() / os.totalmem())), disks });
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
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    store = new Store(app.getPath('userData'), {
      available: () => safeStorage.isEncryptionAvailable(),
      encrypt: s => safeStorage.encryptString(s).toString('base64'), decrypt: s => safeStorage.decryptString(Buffer.from(s, 'base64'))
    });
    tools = findTools(store.data.settings.ffmpegDir);
    const own = (w, e) => w && !w.isDestroyed() && e.senderFrame === w.webContents.mainFrame;
    for (const [k, f] of Object.entries(handlers)) ipcMain.handle(k, (e, a) => { if (own(win, e)) return f(a, win); if (own(desk, e) && DESK_CALLS.has(k)) return f(a, desk); throw new Error('Not allowed'); });
    ipcMain.on('cg:sprites', (e, m) => { if (!own(cg, e)) return; const en = engines.get(m.channel); if (en) en.post(m.caption !== undefined ? { t: 'sprites', caption: m.caption, sig: m.sig, layer: m.layer } : { t: 'sprites', id: m.id, layers: m.layers, replace: m.replace }); });
    ipcMain.handle('cg:image', (e, p) => { if (!own(cg, e)) throw new Error('Not allowed'); return readImage(p); });
    ipcMain.handle('cg:text', (e, p) => { if (!own(cg, e) || !/\.(txt|csv|md)$/i.test(String(p))) throw new Error('Not allowed'); return fs.promises.readFile(p, 'utf8').then(s => s.slice(0, 20000)); });
    ipcMain.on('cg:error', (e, m) => { if (own(cg, e)) log(m.channel, 'warn', m.text); });
    createCg();
    win = page({ width: 1480, height: 920, minWidth: 1180, minHeight: 700, backgroundColor: '#15171a', title: 'Hope Play', icon: path.join(__dirname, '../../assets/icon.ico') }, '../ui/index.html', 'preload.js');
    for (const c of store.data.channels) engines.set(c.id, new Engine(c));
    setInterval(system, 2000);
    win.on('close', e => {
      if (quitting) return;
      const live = [...engines.values()].filter(x => x.last && x.last.onAir).map(x => (channel(x.id) || {}).name);
      if (live.length && dialog.showMessageBoxSync(win, { type: 'warning', buttons: ['Stay on air', 'Stop and close'], defaultId: 0, cancelId: 0, message: `${live.join(', ')} ${live.length > 1 ? 'are' : 'is'} on air`, detail: 'Closing the app stops all streams.' }) === 0) { e.preventDefault(); return; }
      e.preventDefault(); quitting = true;
      captioner.cancel();
      if (store.timer) store.flush();
      deskFlush(); if (desk && !desk.isDestroyed()) desk.hide();
      engines.forEach(x => x.close()); win.hide();
      setTimeout(() => app.exit(0), live.length ? 3000 : 400);
    });
  });
}
