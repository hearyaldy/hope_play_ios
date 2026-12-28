'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { FlvParser, FLV_HEADER, writeTag } = require('./flv');

const redact = (s, t) => [t.key, t.passphrase, t.url].filter(x => x && x.length > 3).reduce((a, k) => a.split(k).join('***'), String(s));

function videoArgs(e, fmt, codec) {
  const g = Math.max(1, Math.round((e.gop || 2) * fmt.num / fmt.den)), b = `${e.videoKbps || 6000}k`;
  const rate = ['-b:v', b, '-maxrate', b, '-bufsize', `${(e.videoKbps || 6000) * 2}k`, '-g', `${g}`, '-bf', '2'];
  if (/nvenc/.test(codec)) return ['-c:v', codec, '-preset', 'p4', '-tune', 'hq', '-rc', 'cbr', '-no-scenecut', '1', '-strict_gop', '1', ...rate];
  return ['-c:v', 'libx264', '-preset', e.x264Preset || 'veryfast', '-sc_threshold', '0', '-keyint_min', `${g}`, ...rate, '-minrate', b, '-x264-params', 'nal-hrd=cbr'];
}

const rawInput = fmt => [
  '-hide_banner', '-loglevel', 'error',
  '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-colorspace', 'bt709',
  '-s', `${fmt.w}x${fmt.h}`, '-r', `${fmt.num}/${fmt.den}`, '-i', 'pipe:0',
  '-f', 's16le', '-ar', '48000', '-ac', '2', '-i', 'pipe:3', '-map', '0:v', '-map', '1:a'
];

// An ffmpeg process fed with composed raw frames. Restarts itself when it dies.
class RawFeed {
  constructor({ ffmpeg, args, fmt, pool, onStdout, onState, log, name }) {
    Object.assign(this, { ffmpeg, argsFor: args, fmt, pool, onStdout, onState, log, name });
    this.pending = 0; this.dropped = 0; this.tries = 0; this.closed = false; this.err = '';
    this.start();
  }
  start() {
    this.pending = 0; this.startedAt = Date.now();
    const p = this.proc = spawn(this.ffmpeg, this.argsFor(), { stdio: ['pipe', this.onStdout ? 'pipe' : 'ignore', 'pipe', 'pipe'], windowsHide: true });
    p.stdin.on('error', () => {}); p.stdio[3].on('error', () => {});
    let tail = '', done = false;
    p.stderr.on('data', d => { tail = (tail + d).slice(-1500); });
    if (this.onStdout) { const h = this.onStdout(); p.stdout.on('data', d => { if (this.proc === p) h(d); }); }
    const end = msg => {
      if (done || this.closed || this.proc !== p) return;
      done = true; this.proc = null; 
      const lines = tail.trim().split(/\r?\n/);        // the first line names the cause, later ones are generic
      this.err = (msg || lines[0] || 'stopped').replace(/^\[([\w#]+)[^\]]*\]\s*/, '$1: ');
      const quick = Date.now() - this.startedAt < 8000;
      this.tries = quick ? this.tries + 1 : 1;
      this.onState('error', this.err, quick, tail);
      this.log('error', `${this.name}: ${this.err}`);
      this.timer = setTimeout(() => this.start(), Math.min(15000, 500 * 2 ** this.tries));
    };
    p.on('error', e => end(e.message)); p.on('close', () => end());
    this.onState('running');
  }
  // `release` is always called exactly once, when the frame buffer can be reused.
  write(video, audio, release) {
    const p = this.proc;
    if (!p || p.stdin.destroyed || this.pending > 2 * this.fmt.num / this.fmt.den) { if (p) this.dropped++; release(); return; }
    this.pending++;
    p.stdin.write(video, () => { if (this.proc === p) this.pending--; release(); });
    p.stdio[3].write(audio);
  }
  close() {
    this.closed = true; clearTimeout(this.timer);
    const p = this.proc; this.proc = null;
    if (!p) return;
    p.stdin.end(); p.stdio[3].end();
    const k = setTimeout(() => p.kill('SIGKILL'), 3000);
    p.on('close', () => clearTimeout(k));
  }
}

// One encode per channel, shared by all of that channel's streaming targets.
class Encoder {
  constructor({ ffmpeg, cfg, fmt, pool, log, onTag }) {
    this.codec = cfg.codec || 'h264_nvenc';
    this.feed = new RawFeed({
      ffmpeg, fmt, pool, log, name: 'Encoder',
      args: () => [...rawInput(fmt), ...videoArgs(cfg, fmt, this.codec), '-pix_fmt', 'yuv420p',
        '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
        '-c:a', 'aac', '-b:a', `${cfg.audioKbps || 160}k`, '-flush_packets', '1', '-f', 'flv', '-flvflags', 'no_duration_filesize', 'pipe:1'],
      onStdout: () => { onTag(null); const parser = new FlvParser(onTag); return d => { this.bytes += d.length; parser.push(d); }; },
      onState: (s, err, quick, all) => {
        this.state = s;
        if (s === 'error' && quick && /nvenc/.test(this.codec) && /nvenc|cuda/i.test(all)) {
          log('warn', `Graphics card encoder failed (${err}). Using the CPU encoder (H.264) instead.`);
          this.codec = 'libx264';
        }
      }
    });
    this.bytes = 0;
  }
  write(v, a, r) { this.feed.write(v, a, r); }
  close() { this.feed.close(); }
}

// Delivers the encoded stream to one target. Each target has its own process, so a dead
// server only affects itself. Reconnects with increasing delays.
class Sender {
  constructor({ ffmpeg, target, log, headers }) {
    Object.assign(this, { ffmpeg, target, log, headers });
    this.state = 'connecting'; this.err = ''; this.tries = 0; this.kbps = 0; this.lost = 0; this.closed = false; this.since = 0;
    this.start();
  }
  output() {
    const t = this.target;
    if (t.type === 'rtmp') {
      const u = t.key ? `${t.url.replace(/\/+$/, '')}/${t.key}` : t.url;
      return ['-f', 'flv', '-flvflags', 'no_duration_filesize', u];
    }
    if (t.type === 'file') {
      fs.mkdirSync(t.url, { recursive: true });
      const d = new Date(), z = n => String(n).padStart(2, '0');
      const stamp = `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`;
      return ['-f', 'mpegts', path.join(t.url, `${(t.name || 'record').replace(/[^\w-]+/g, '_')}-${stamp}.ts`)];
    }
    const mux = t.muxKbps ? ['-muxrate', `${t.muxKbps}k`] : [];
    let u = t.url;
    const add = (k, v) => { if (!new RegExp(`[?&]${k}=`).test(u)) u += `${u.includes('?') ? '&' : '?'}${k}=${encodeURIComponent(v)}`; };
    add('pkt_size', 1316);
    if (t.type === 'srt') {
      add('mode', t.mode || 'caller');
      add('latency', (t.latency || 200) * 1000);             // ffmpeg takes microseconds
      if (t.passphrase) { add('passphrase', t.passphrase); add('pbkeylen', 16); }
      if (t.streamId) add('streamid', t.streamId);
    }
    return ['-f', 'mpegts', '-mpegts_flags', '+resend_headers', ...mux, u];
  }
  start() {
    this.state = 'connecting'; this.wait = true; this.base = 0; this.shift = 0; this.lastTs = 0;
    this.lastSize = 0; this.lastMove = Date.now(); this.startedAt = Date.now();
    let args;
    try { args = this.output(); } catch (e) { this.fail(e.message); return; }
    const p = this.proc = spawn(this.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-progress', 'pipe:1', '-stats_period', '1',
      '-fflags', 'nobuffer', '-analyzeduration', '1000000', '-f', 'flv', '-i', 'pipe:0', '-map', '0', '-c', 'copy', '-flush_packets', '1', '-y', ...args],
    { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    p.stdin.on('error', () => {});
    let tail = '', done = false;
    p.stderr.on('data', d => { tail = (tail + d).slice(-1500); });
    p.stdout.on('data', d => { if (this.proc === p) this.progress(String(d)); });
    const end = m => { if (!done && this.proc === p && !this.closed) { done = true; this.fail(m || tail.trim().split(/\r?\n/).slice(-2).join(' ') || 'connection closed'); } };
    p.on('error', e => end(e.message)); p.on('close', () => end());
    p.stdin.write(FLV_HEADER);
  }
  progress(s) {
    const m = [...s.matchAll(/total_size=(\d+)/g)].pop();
    if (!m) return;
    const size = +m[1], now = Date.now();
    if (size > this.lastSize) {
      this.kbps = Math.round((size - this.lastSize) * 8 / Math.max(200, now - this.lastMove));
      this.lastSize = size; this.lastMove = now;
      if (this.state !== 'live') { this.state = 'live'; this.since = now; this.err = ''; this.log('info', `Target "${this.target.name}" is live`); }
    }
  }
  fail(msg) {
    this.proc = null; this.kbps = 0; this.err = redact(msg, this.target);
    this.tries = this.state === 'live' && Date.now() - this.since > 30000 ? 1 : this.tries + 1;
    this.state = 'retrying';
    const delay = Math.min(30, 2 ** this.tries);
    this.log('error', `Target "${this.target.name}": ${this.err}. Retrying in ${delay} s`);
    this.timer = setTimeout(() => { if (!this.closed) this.start(); }, delay * 1000);
  }
  // Called once a second. An SRT listener legitimately waits for ever for its receiver.
  watch() {
    const waits = this.target.type === 'srt' && this.target.mode === 'listener' && this.state !== 'live';
    if (this.proc && !waits && !this.wait && Date.now() - this.lastMove > 15000) { const p = this.proc; this.fail('no data accepted for 15 s'); p.kill('SIGKILL'); }
  }
  encoderReset() { if (!this.wait) { this.wait = true; this.shift = this.lastTs + 40; } }
  tag(t) {
    const p = this.proc;
    if (!p || p.stdin.destroyed || t.header || t.type === 18) return;
    if (!this.wait && p.stdin.writableLength > 8e6) { this.wait = true; this.shift = this.lastTs + 40; this.lost++; }
    if (this.wait) {
      if (!t.key || p.stdin.writableLength > 1e6) return;
      this.wait = false; this.base = t.ts;
      for (const h of this.headers()) p.stdin.write(writeTag(h.type, this.shift, h.body));
    }
    if (t.ts < this.base) return;
    this.lastTs = Math.max(this.lastTs, t.ts - this.base + this.shift);
    p.stdin.write(writeTag(t.type, t.ts - this.base + this.shift, t.body));
  }
  close() {
    this.closed = true; clearTimeout(this.timer);
    const p = this.proc; this.proc = null;
    if (!p) return;
    p.stdin.end();
    const k = setTimeout(() => p.kill('SIGKILL'), 2500);
    p.on('close', () => clearTimeout(k));
  }
}

const sdiArgs = (fmt, device) => () => [...rawInput(fmt), '-pix_fmt', 'uyvy422', '-c:a', 'pcm_s16le', '-ar', '48000', '-f', 'decklink', device];

module.exports = { Encoder, Sender, RawFeed, sdiArgs, rawInput, redact };
