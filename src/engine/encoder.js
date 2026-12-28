'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { videoArgs, encoderChain } = require('./gpu');
const { FlvParser, FLV_HEADER, writeTag } = require('./flv');

const redact = (s, t) => [t.key, t.passphrase, t.url].filter(x => x && x.length > 3).reduce((a, k) => a.split(k).join('***'), String(s));

// Both formats are given in full, so nothing needs analysing. FFmpeg 8 otherwise waits for seconds of sound.
const KNOWN = ['-probesize', '32', '-analyzeduration', '0'];
const rawInput = fmt => [
  '-hide_banner', '-loglevel', 'error',
  ...KNOWN, '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-colorspace', 'bt709',
  '-s', `${fmt.w}x${fmt.h}`, '-r', `${fmt.num}/${fmt.den}`, '-i', 'pipe:0',
  ...KNOWN, '-f', 's16le', '-ar', '48000', '-ac', '2', '-i', 'pipe:3', '-map', '0:v', '-map', '1:a'
];

// An ffmpeg process fed with composed raw frames. Restarts itself when it dies.
class RawFeed {
  constructor({ ffmpeg, args, fmt, pool, onStdout, onState, log, name }) {
    Object.assign(this, { ffmpeg, argsFor: args, fmt, pool, onStdout, onState, log, name });
    this.pending = 0; this.dropped = 0; this.tries = 0; this.closed = false; this.err = '';
    this.start();
  }
  start() {
    this.pending = 0; this.accepted = 0; this.startedAt = Date.now();
    const p = this.proc = spawn(typeof this.ffmpeg === 'function' ? this.ffmpeg() : this.ffmpeg, this.argsFor(), { stdio: ['pipe', this.onStdout ? 'pipe' : 'ignore', 'pipe', 'pipe'], windowsHide: true });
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
    this.pending++; this.accepted++;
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

const HARD = 'Encoding on the CPU';
// One encode per channel, shared by all of that channel's streaming targets.
class Encoder {
  // `queue`: hold the output until the channel switches to this encoder. `origin`: channel time of its first frame, in ms.
  constructor({ ffmpeg, cfg, fmt, pool, log, onTag, gpu, origin = 0, queue = false }) {
    this.origin = origin; this.queue = queue ? [] : null; this.kbps = cfg.videoKbps || 6000;
    this.gopFrames = Math.max(1, Math.round((cfg.gop || 2) * fmt.num / fmt.den));
    const want = cfg.codec || 'h264_nvenc', chain = encoderChain(want, gpu && gpu.encoders);
    this.codec = chain.shift();
    if (this.codec === 'libx264' && want !== 'libx264') log('warn', `${HARD}: no graphics card encoder works on this PC${gpu && gpu.errors[want] ? ` (${gpu.errors[want]})` : ''}. This uses much more processor time`);
    else if (this.codec !== want) log('info', `Encoding with ${this.codec}, because ${want} does not work on this PC`);
    this.feed = new RawFeed({
      ffmpeg: () => (gpu && gpu.exe && gpu.exe[this.codec]) || ffmpeg, fmt, pool, log, name: 'Encoder',
      args: () => [...rawInput(fmt), ...videoArgs(cfg, fmt, this.codec),
        '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
        '-c:a', 'aac', '-b:a', `${cfg.audioKbps || 160}k`, '-flush_packets', '1', '-f', 'flv', '-flvflags', 'no_duration_filesize', 'pipe:1'],
      onStdout: () => { onTag(null, this); const parser = new FlvParser(t => onTag(t, this)); return d => { this.bytes += d.length; parser.push(d); }; },
      onState: (s, err, quick, all) => {
        this.state = s;
        if (s === 'error' && quick && chain.length && /nvenc|cuda|amf|qsv|mfx|vpl|d3d11|encoder/i.test(all)) {
          this.codec = chain.shift();
          log('warn', `${this.codec === 'libx264' ? `${HARD}: the` : 'The'} graphics card encoder failed (${err}). Now using ${this.codec === 'libx264' ? 'the processor, which has much more work to do' : this.codec}`);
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
    this.slowAt = 0; this.warnedAt = 0;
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
    this.state = 'connecting'; this.wait = true; this.sent = 0; this.base = 0; this.shift = 0; this.lastTs = 0;
    this.lastSize = 0; this.lastMove = Date.now(); this.startedAt = Date.now();
    let args;
    try { args = this.output(); } catch (e) { this.fail(e.message); return; }
    const p = this.proc = spawn(this.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-progress', 'pipe:1', '-stats_period', '1',
      '-fflags', 'nobuffer', '-analyzeduration', '1000000', '-f', 'flv', '-i', 'pipe:0', '-map', '0', '-c', 'copy', '-flush_packets', '1', '-y', ...args],
    { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    p.stdin.on('error', () => {});
    p.stdin._writev = null;                       // one packet per write: otherwise all waiting data goes as one block, and `link` cannot tell how fast it leaves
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
  // The connection takes less than the encoder makes, so part of the video had to be left out.
  tooSlow() {
    const now = this.slowAt = Date.now();
    if (now - this.warnedAt < 60000) return;
    this.warnedAt = now;
    this.log('warn', `Slow connection: target "${this.target.name}" cannot keep up, so viewers miss some video (${this.lost} ${this.lost === 1 ? 'time' : 'times'} so far). Lower the video bitrate or check the internet connection`);
  }
  get slow() { return this.slowAt > 0 && Date.now() - this.slowAt < 60000; }
  // Bytes the connection has taken, and bytes still waiting for it.
  get link() { const p = this.proc, queued = p ? p.stdin.writableLength : 0; return { id: this.target.id, out: Math.max(0, this.sent - queued), queued }; }
  // A new encoder carries on exactly where the last one stopped.
  newHeaders() {
    if (this.wait || !this.proc || this.proc.stdin.destroyed) return;
    for (const h of this.headers()) this.put(h.type, this.lastTs, h.body);
  }
  put(type, ts, body) { const b = writeTag(type, ts, body); this.sent += b.length; this.proc.stdin.write(b); }
  encoderReset() { if (!this.wait) { this.wait = true; this.shift = this.lastTs + 40; } }
  tag(t) {
    const p = this.proc;
    if (!p || p.stdin.destroyed || t.header || t.type === 18) return;
    if (!this.wait && p.stdin.writableLength > 8e6) { this.wait = true; this.shift = this.lastTs + 40; this.lost++; this.tooSlow(); }
    if (this.wait) {
      if (!t.key || p.stdin.writableLength > 1e6) return;
      this.wait = false; this.base = t.ts;
      for (const h of this.headers()) this.put(h.type, this.shift, h.body);
    }
    if (t.ts < this.base) return;
    this.lastTs = Math.max(this.lastTs, t.ts - this.base + this.shift);
    this.put(t.type, t.ts - this.base + this.shift, t.body);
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
