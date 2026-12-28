'use strict';
// Checks before going on air. Reads only: nothing is created, started or changed.
const fs = require('node:fs/promises'), path = require('node:path'), net = require('node:net');
const { inspectMedia } = require('./playlist-tools');
const { gapsByDay } = require('./outlook');
const AHEAD = 4 * 3600000, PROBE = 20;
const exists = file => fs.stat(file).then(s => s.isFile(), () => false);
const time = t => new Date(t).toLocaleTimeString('en-GB');
const span = s => { const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return h ? `${h} h ${m} min` : m ? `${m} min` : `${s} s`; };

function reachable(url, ms = 3000) {
  let u; try { u = new URL(url); } catch { return Promise.resolve(false); }
  return new Promise(ok => {
    const s = net.connect({ host: u.hostname.replace(/^\[|\]$/g, ''), port: Number(u.port) || (u.protocol === 'rtmps:' ? 443 : 1935) });
    const done = yes => { s.destroy(); ok(yes); };
    s.setTimeout(ms, () => done(false)); s.once('connect', () => done(true)); s.once('error', () => done(false));
  });
}
// The recorder makes its own folder, so look at the nearest one that is there.
async function folderProblem(dir) {
  let at = path.resolve(dir);
  while (!(await fs.stat(at).catch(() => null))) { const up = path.dirname(at); if (up === at) return 'is on a drive that is not available'; at = up; }
  return fs.access(at, fs.constants.W_OK).then(() => '', () => 'cannot be written to');
}
const address = t => [t.type, String(t.url || '').replace(/\/+$/, '').toLowerCase(), t.key || ''].join('|');

async function checkTargets(c, others, { sdiFfmpeg }, add) {
  const targets = (c.targets || []).filter(t => t.enabled !== false), seen = new Set();
  if (!targets.length) add('error', 'Targets', 'No enabled target');
  const busy = new Map(others.flatMap(o => (o.targets || []).filter(t => t.enabled !== false).map(t => [address(t), o.name])));
  await Promise.all(targets.map(async t => {
    const say = (level, text) => add(level, 'Targets', `${t.name}: ${text}`), id = address(t);
    if (['rtmp', 'srt', 'udp', 'file'].includes(t.type) && !String(t.url || '').trim()) return say('error', t.type === 'file' ? 'no folder is set' : 'no address is set');
    if (t.type === 'rtmp' || t.type === 'srt') {
      if (seen.has(id)) say('error', 'another target sends to the same address and key');
      else if (busy.has(id)) say('error', `${busy.get(id)} is already on air with the same address and key`);
      seen.add(id);
    }
    if (t.type === 'rtmp') {
      if (!/^rtmps?:\/\/[^/]+/i.test(t.url)) return say('error', 'the address must start with rtmp:// or rtmps://');
      if (!t.key) say('warn', 'no stream key. Most services need one');
      if (!await reachable(t.url)) say('error', 'the server does not answer. Check the address and the internet connection');
    } else if (t.type === 'sdi' && !sdiFfmpeg) say('error', 'SDI needs FFmpeg with DeckLink support, chosen in Settings');
    else if (t.type === 'file') {
      const problem = await folderProblem(t.url);
      if (problem) return say('error', `the recording folder ${problem}`);
      const s = await fs.statfs(path.parse(path.resolve(t.url)).root).catch(() => null);
      if (!s) return;
      const kbps = (c.encode?.videoKbps || 0) + (c.encode?.audioKbps || 0), hours = kbps ? s.bavail * s.bsize * 8 / 1000 / kbps / 3600 : Infinity;
      if (hours < 1) say('error', `space for only ${Math.round(hours * 60)} minutes of recording`);
      else if (hours < 24) say('warn', `space for about ${Math.floor(hours)} hours of recording`);
    }
  }));
}
async function checkProgrammes(c, forecast, { ffprobe }, now, add) {
  const say = (level, text, itemId) => add(level, 'Programmes', text, itemId);
  if (!forecast.starts.length) return say('error', 'Nothing to play. Add programmes or choose another playlist');
  const soon = forecast.starts.filter(s => s.at < now + AHEAD), first = new Map();
  for (const s of soon) {
    if (s.clip.type === 'live') { if (!(c.inputs || []).some(i => i.id === s.clip.inputId)) say('error', `${time(s.at)} ${s.title}: the live input was deleted`, s.itemId); }
    else if (!first.has(s.clip.path)) first.set(s.clip.path, s);
  }
  const files = [...first.keys()], reports = await inspectMedia(ffprobe, files.slice(0, PROBE));
  for (const f of files.slice(PROBE)) if (!await exists(f)) reports.push({ file: f, error: 'Missing media file' });
  const start = forecast.starts[0].at;
  for (const r of reports) {
    const s = first.get(r.file), clip = s.clip, end = clip.out || r.info?.duration;
    const problem = r.error || (!r.info || r.info.image ? '' : (clip.in || 0) >= end || end > r.info.duration + .05 ? 'the trim points are outside the file' : '');
    if (problem) say(s.at === start ? 'error' : 'warn', `${time(s.at)} ${s.title}: ${problem}`, s.itemId);
  }
  const names = new Map((c.graphics || []).map(g => [g.id, g])), told = new Set();
  for (const s of soon) for (const e of s.clip.clipGraphics || []) {
    const g = names.get(e.graphic); if (told.has(s.itemId) || g && (!e.title || g.titles?.some(t => t.id === e.title))) continue;
    told.add(s.itemId); say('warn', `${time(s.at)} ${s.title}: a graphic placed on this clip ${g ? 'lost its title' : 'is not on this channel'}, so it will not show`, s.itemId);
  }
  const later = [...new Set(forecast.starts.filter(s => s.at >= now + AHEAD && s.clip.path && !first.has(s.clip.path)).map(s => s.clip.path))];
  let lost = 0; for (const f of later) if (!await exists(f)) lost++;
  if (lost) say('warn', `${lost} media ${lost === 1 ? 'file is' : 'files are'} missing after the next 4 hours. Use Health to find them`);
  const near = forecast.gaps.filter(g => g.from < now + AHEAD && Math.min(g.to, now + AHEAD) - g.from >= 10000);
  for (const g of near.slice(0, 3)) say('warn', g.to >= forecast.until ? `Nothing to play from ${time(g.from)}` : `Nothing to play from ${time(g.from)} to ${time(g.to)}`);
  if (!near.length) for (const x of gapsByDay(forecast.gaps, now)) say('note', `${x.day}: ${span(x.seconds)} with nothing to play, first at ${time(x.gaps[0].from)}`);
}
async function checkSafety(c, { gpu }, add) {
  const say = (level, text) => add(level, 'Safety', text);
  if (!c.standby?.path) say('note', 'No emergency standby video is set. A clip that fails is skipped');
  else if (!await exists(c.standby.path)) say('warn', 'The emergency standby video is missing');
  if (c.filler?.enabled) { let lost = 0; for (const x of c.filler.clips || []) if (x.path && !await exists(x.path)) lost++; if (lost) say('warn', `${lost} filler ${lost === 1 ? 'clip is' : 'clips are'} missing`); }
  const graphics = c.graphics || [];
  if (!graphics.some(g => g.trigger === 'emergency')) say('note', 'No emergency graphic is set. The picture is black when nothing can play');
  for (const g of graphics) for (const e of g.elements || []) if (e.type === 'image' && !e.hidden && !await exists(e.src)) { say('warn', `Graphic ${g.name}: a picture is missing`); break; }
  if (c.encode?.codec !== 'libx264' && !gpu?.encoders?.length) say('note', 'No graphics card can encode, so the processor does the work');
}
async function preflight(c, { forecast, others = [], now = Date.now(), ...env }) {
  const issues = [], add = (level, area, text, itemId) => issues.push({ level, area, text, itemId });
  if (!env.ffmpeg) add('error', 'Computer', 'FFmpeg was not found. Set its folder in Settings');
  await Promise.all([checkTargets(c, others, env, add), env.ffmpeg && checkProgrammes(c, forecast, env, now, add), checkSafety(c, env, add)]);
  const rank = { error: 0, warn: 1, note: 2 };
  return issues.sort((a, b) => rank[a.level] - rank[b.level]);
}
module.exports = { preflight, reachable, folderProblem };
