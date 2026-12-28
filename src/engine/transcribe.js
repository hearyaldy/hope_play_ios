'use strict';
// Speech in one file -> English cues. Runs as its own process (see captioner.js).
// 1. Decode to 16 kHz mono and measure loudness every 20 ms.
// 2. Cut into chunks of up to 28 s at pauses, leaving out silence, each padded to the same length.
// 3. Whisper (in FFmpeg) turns each chunk into English, translating where needed.
// 4. Move the times back to the file, onto the real start and end of speech.
const { spawn } = require('child_process');
const { randomUUID } = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const captions = require('./captions');

const RATE = 16000, WIN = 320, W = WIN / RATE, SLOT = 28, SLOT_WIN = SLOT / W;
const esc = s => s.replace(/\\/g, '/').replace(/([':\\])/g, '\\$1').replace(/([\\'[\],;])/g, '\\$1');

// Loudness per window -> which windows hold sound worth listening to.
function speechMap(rms) {
  const sorted = Float32Array.from(rms).sort(), floor = sorted[Math.floor(sorted.length * 0.1)] || 0, loud = sorted[Math.floor(sorted.length * 0.95)] || 0;
  const limit = Math.max(0.002, Math.min(floor * 2.5, loud * 0.12)), on = new Uint8Array(rms.length);
  for (let i = 0; i < rms.length; i++) on[i] = rms[i] > limit ? 1 : 0;
  // Close gaps under 0.3 s, then drop clicks under 0.1 s.
  const runs = (v, min, set) => { for (let i = 0; i < on.length;) { let j = i; while (j < on.length && on[j] === on[i]) j++; if (on[i] === v && j - i < min && i > 0 && j < on.length) on.fill(set, i, j); i = j; } };
  runs(0, 15, 1); runs(1, 5, 0);
  return on;
}
// -> [{from, to}] in windows. Starts at speech and never crosses a pause of 2 s once it has 6 s.
function chunks(rms, on) {
  const out = []; let i = 0;
  while (i < on.length) {
    while (i < on.length && !on[i]) i++;
    if (i >= on.length) break;
    const from = Math.max(0, i - 10), max = from + SLOT_WIN - 25; let to = 0, quiet = 0, last = i;
    for (let j = i; j < Math.min(on.length, max); j++) {
      if (on[j]) { quiet = 0; last = j; } else if (++quiet >= 100 && last - from > 300) { to = last + 1; break; }
    }
    if (!to) {
      if (max >= on.length) to = last + 1;
      else {                                          // full: cut at the quietest quarter second of the last 10 s
        let best = Infinity; to = max;
        for (let j = max - 500; j < max - 12; j++) { let s = 0; for (let k = 0; k < 12; k++) s += rms[j + k]; if (s < best) { best = s; to = j + 6; } }
      }
    }
    out.push({ from, to: Math.min(on.length, Math.max(to, i + 1)) }); i = Math.max(to, i + 1);
  }
  return out;
}
// Put a cue on the speech it belongs to.
function snap(c, on, lo, hi) {
  const at = t => Math.max(lo, Math.min(hi - 1, Math.floor(t / W))); let s = at(c.s), e = at(c.e);
  if (on[s]) { let b = s; while (b > lo && s - b < 25 && on[b - 1]) b--; if (b === lo || !on[b - 1]) s = b; } else while (s < e && !on[s]) s++;
  let x = s; while (x < e && on[x]) x++;               // a short tail of the line before does not count
  if (x - s < 15 && x < e) { let n = x; while (n < e && !on[n]) n++; if (n < e - 15) s = n; }
  if (on[e]) { let b = e; while (b > s && on[b - 1]) b--; if (e - b < 15 && b > s + 15) { e = b - 1; } }
  while (e > s && !on[e]) e--;
  return { ...c, s: s * W, e: Math.max((s + 10) * W, (e + 1) * W + 0.25) };
}

async function transcribe({ ffmpeg, file, model, lang = 'auto', gpu = true, onProgress = () => {}, procs = new Set() }) {
  const start = (args, opt) => { const p = spawn(ffmpeg, ['-hide_banner', '-nostdin', '-v', 'error', ...args], { windowsHide: true, ...opt }); procs.add(p); p.err = ''; p.stderr.on('data', d => { p.err = (p.err + d).slice(-2000); }); p.done = new Promise((ok, no) => { p.on('error', no); p.on('close', code => { procs.delete(p); ok(code); }); }); try { os.setPriority(p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) { /* not essential */ } return p; };
  const pcmFile = path.join(os.tmpdir(), `hope-play-${randomUUID()}.pcm`), out = pcmFile.replace(/pcm$/, 'srt');
  try {
    const dec = start(['-i', file, '-map', '0:a:0', '-vn', '-af', 'aresample=16000:async=1000:first_pts=0,pan=mono|c0=0.5*c0+0.5*c1', '-ac', '1', '-f', 's16le', '-y', pcmFile], { stdio: ['ignore', 'ignore', 'pipe'] });
    if (await dec.done) { const e = new Error(/matches no streams/i.test(dec.err) ? 'This clip has no sound' : dec.err.trim().split(/\r?\n/).pop() || 'The sound could not be read'); e.input = true; throw e; }
    const fd = fs.openSync(pcmFile, 'r'), size = fs.fstatSync(fd).size, n = Math.floor(size / 2 / WIN), rms = new Float32Array(n), buf = Buffer.alloc(WIN * 2 * 500);
    for (let i = 0; i < n; i += 500) {
      const got = fs.readSync(fd, buf, 0, buf.length, i * WIN * 2), pcm = new Int16Array(buf.buffer, buf.byteOffset, got >> 1);
      for (let k = 0; k < 500 && i + k < n; k++) { let s = 0; for (let j = k * WIN; j < (k + 1) * WIN; j++) s += pcm[j] * pcm[j]; rms[i + k] = Math.sqrt(s / WIN) / 32768; }
    }
    const on = speechMap(rms), list = chunks(rms, on);
    if (!list.length) return [];
    const w = `model=${esc(model)}:language=${lang}:translate=true:use_gpu=${gpu}:queue=${SLOT}:format=srt:destination=${esc(out)}`;
    const p = start(['-progress', 'pipe:1', '-f', 's16le', '-ar', '16000', '-ac', '1', '-i', 'pipe:0', '-af', `asetnsamples=n=1600,aformat=sample_fmts=fltp:channel_layouts=mono,whisper=${w}`, '-f', 'null', '-'].filter(x => x), { stdio: ['pipe', 'pipe', 'pipe'] });
    p.stdin.on('error', () => {});
    p.stdout.on('data', d => { const t = [...String(d).matchAll(/out_time_us=(\d+)/g)].pop(); if (t) onProgress(Math.min(99, Math.round(t[1] / 1e4 / (list.length * SLOT)))); });
    for (const c of list) {
      const slot = Buffer.alloc(SLOT * RATE * 2);
      fs.readSync(fd, slot, 0, Math.min(slot.length, (c.to - c.from) * WIN * 2), c.from * WIN * 2);
      if (p.exitCode !== null) break;
      if (!p.stdin.write(slot)) await Promise.race([new Promise(r => p.stdin.once('drain', r)), p.done]);
    }
    p.stdin.end(); const code = await p.done; fs.closeSync(fd);
    if (code) throw new Error(p.err.trim().split(/\r?\n/).pop() || `FFmpeg stopped with code ${code}`);
    const cues = [];
    for (const q of fs.existsSync(out) ? await captions.read(out) : []) {
      const k = Math.floor((q.s + 0.02) / SLOT), c = list[k];
      if (!c) continue;
      const s = c.from * W + q.s - k * SLOT, e = Math.min(c.to * W, c.from * W + q.e - k * SLOT);
      if (s < c.to * W - 0.05) cues.push(snap({ s, e: Math.max(e, s + 0.1), text: q.text }, on, c.from, c.to));
    }
    for (let i = 1; i < cues.length; i++) { if (cues[i].s < cues[i - 1].s) cues[i].s = cues[i - 1].s + 0.1; cues[i - 1].e = Math.max(cues[i - 1].s + 0.05, Math.min(cues[i - 1].e, cues[i].s)); }
    return captions.tidy(cues);
  } finally { for (const f of [pcmFile, out]) try { fs.rmSync(f, { force: true }); } catch (e) { /* still open: Windows clears its temp folder */ } }
}
module.exports = { transcribe, speechMap, chunks, snap };

if (process.send) {
  const procs = new Set(), quit = () => { procs.forEach(p => p.kill()); setTimeout(() => process.exit(0), 300); };
  process.on('disconnect', quit);
  process.on('message', async m => {
    if (m === 'cancel') return quit();
    try { process.send({ cues: await transcribe({ ...m, procs, onProgress: progress => process.send({ progress }) }) }); }
    catch (e) { process.send({ error: e.message, input: !!e.input }); }
  });
}
