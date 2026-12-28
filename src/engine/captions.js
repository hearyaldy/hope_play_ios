'use strict';
// Caption files: reading, writing, finding them beside a video, and tidying automatic ones.
const fs = require('fs');
const path = require('path');

const sec = t => { const p = t.replace(',', '.').split(':').map(Number); return p.reduce((a, x) => a * 60 + x, 0); };
const stamp = s => { const ms = Math.max(0, Math.round(s * 1000)), p = (n, l = 2) => String(n).padStart(l, '0'); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };
const TIME = /^\s*((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})\s*-->\s*((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})/;
const ENT = { amp: '&', lt: '<', gt: '>', nbsp: ' ', quot: '"' };

function decode(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { return new TextDecoder('windows-1252').decode(buf); }
}
// SRT and WebVTT -> [{s, e, text}] in time order.
function parse(text) {
  const cues = [], lines = String(text).replace(/^\ufeff/, '').split(/\r\n|\r|\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = TIME.exec(lines[i]);
    if (!m) continue;
    const body = [];
    while (++i < lines.length && lines[i].trim() && !TIME.test(lines[i])) body.push(lines[i]);
    if (i < lines.length && TIME.test(lines[i])) { if (/^\s*\d+\s*$/.test(body[body.length - 1] || '')) body.pop(); i--; }
    const t = body.join('\n').replace(/\{\\[^}]*\}/g, '').replace(/<\/?[a-z][^>]*>|<\d[\d:.]*>/gi, '').replace(/&(\w+);/g, (x, k) => ENT[k] || x).trim();
    const s = sec(m[1]), e = sec(m[2]);
    if (t && e > s) cues.push({ s, e, text: t });
  }
  return cues.sort((a, b) => a.s - b.s);
}
const format = cues => cues.map((c, i) => `${i + 1}\r\n${stamp(c.s)} --> ${stamp(c.e)}\r\n${c.text.replace(/\s*\n\s*/g, '\r\n')}\r\n`).join('\r\n');

const base = media => media.slice(0, media.length - path.extname(media).length);
const own = media => `${base(media)}.en.srt`;                         // the file Hope Play writes
const candidates = media => [own(media), `${base(media)}.en.vtt`, `${base(media)}.srt`, `${base(media)}.vtt`];
async function find(media) {
  for (const f of candidates(media)) { try { const s = await fs.promises.stat(f); if (s.isFile() && s.size < 5e6) return { file: f, mtime: s.mtimeMs }; } catch (e) { /* not there */ } }
  return null;
}
const read = async file => parse(decode(await fs.promises.readFile(file)));
async function write(media, cues) {
  const f = own(media), tmp = `${f}.tmp`;
  await fs.promises.writeFile(tmp, '\ufeff' + format(cues)); await fs.promises.rename(tmp, f);
  return f;
}

// Cut a long sentence into readable pieces, at punctuation where possible.
function pieces(text, max) {
  const out = []; let t = text.replace(/\s+/g, ' ').trim();
  while (t.length > max) {
    let at = -1; const head = t.slice(0, max + 1);
    for (const m of head.matchAll(/[.!?,;:]["')]?\s/g)) if (m.index > max * 0.4) at = m.index + m[0].length;
    if (at < 0) at = head.lastIndexOf(' ');
    if (at < 1) at = max;
    if (t.length - at < 12) { const mid = t.lastIndexOf(' ', Math.floor(t.length / 2)); if (mid > 0) at = mid; }
    out.push(t.slice(0, at).trim()); t = t.slice(at).trim();
  }
  if (t) out.push(t);
  return out;
}
// Speech recognition gives long lines, sound descriptions and, on music, endless repeats.
// Credits that Whisper invents over music or silence.
const MADE_UP = /amara\.org|^(subtitles?|captions?|translated) by\b|^thanks for watching! please subscribe|^the$/i;
function tidy(cues, max = 84) {
  const out = []; let same = 0;
  for (const c of cues) {
    const text = c.text.replace(/\s+/g, ' ').trim();
    if (!text || MADE_UP.test(text) || /^[\s\[(*♪♫][^\])]*[\])*♪♫]$/.test(text) || !/[\p{L}\p{N}]/u.test(text)) continue;
    same = out.length && out[out.length - 1].raw === text ? same + 1 : 0;
    if (same) { if (same < 2 && c.s - out[out.length - 1].e < 1) out[out.length - 1].e = c.e; continue; }
    const parts = pieces(text, max), total = parts.reduce((a, p) => a + p.length, 0);
    let s = c.s;
    for (const p of parts) { const e = s + (c.e - c.s) * p.length / total; out.push({ s, e, text: p, raw: text }); s = e; }
  }
  return out.map((c, i) => {                                          // long enough to read, if there is room
    const room = i + 1 < out.length ? out[i + 1].s : Infinity;
    return { s: c.s, e: Math.max(c.e, Math.min(room, c.s + Math.max(1.2, c.text.length / 20))), text: c.text };
  }).filter(c => c.e > c.s);
}
function at(cues, t) {                                                // index of the last cue that has started
  let lo = 0, hi = cues.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (cues[m].s <= t) lo = m + 1; else hi = m; }
  return lo - 1;
}
module.exports = { parse, format, find, read, write, own, tidy, at };
