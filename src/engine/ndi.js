'use strict';
const fs = require('fs');
const path = require('path');
const { uyvyToI420, uyvyThumb } = require('./frames');

let api = null, loadError = '';
const NOW = 9223372036854775807n;                    // NDIlib_send_timecode_synthesize

function findLibrary() {
  const dirs = ['NDI_RUNTIME_DIR_V6', 'NDI_RUNTIME_DIR_V5', 'NDILIB_REDIST_FOLDER'].map(k => process.env[k]).filter(Boolean);
  if (process.platform === 'darwin') {
    dirs.push('/Library/NDI Runtime/lib/macOS', '/usr/local/lib', '/opt/homebrew/lib');
    return dirs.map(d => path.join(d, 'libndi.dylib')).find(f => fs.existsSync(f));
  }
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  dirs.push(path.join(pf, 'NDI', 'NDI 6 Runtime', 'v6'), path.join(pf, 'NDI', 'NDI 6 Tools', 'Runtime'), path.join(pf, 'NDI', 'NDI 5 Runtime', 'v5'));
  return dirs.map(d => path.join(d, 'Processing.NDI.Lib.x64.dll')).find(f => fs.existsSync(f));
}

function load() {
  if (api) return api;
  if (loadError) throw new Error(loadError);
  try {
    const file = findLibrary();
    if (!file) throw new Error('NDI runtime is not installed');
    const koffi = require('koffi'), lib = koffi.load(file);
    const src = koffi.struct('NDI_source', { name: 'const char *', url: 'const char *' });
    koffi.struct('NDI_send_create', { name: 'const char *', groups: 'const char *', clock_video: 'bool', clock_audio: 'bool' });
    koffi.struct('NDI_recv_create', { source: src, color: 'int', bandwidth: 'int', fields: 'bool', name: 'const char *' });
    koffi.struct('NDI_find_create', { local: 'bool', groups: 'const char *', ips: 'const char *' });
    koffi.struct('NDI_video', {
      xres: 'int', yres: 'int', fourcc: 'uint32', rateN: 'int', rateD: 'int', aspect: 'float', format: 'int',
      timecode: 'int64', data: 'void *', stride: 'int', metadata: 'void *', timestamp: 'int64'
    });
    koffi.struct('NDI_audio16', { rate: 'int', channels: 'int', samples: 'int', timecode: 'int64', level: 'int', data: 'void *' });
    koffi.struct('NDI_audio', {
      rate: 'int', channels: 'int', samples: 'int', timecode: 'int64', data: 'void *', stride: 'int', metadata: 'void *', timestamp: 'int64'
    });
    const f = s => lib.func(s);
    api = {
      koffi, src,
      init: f('bool NDIlib_initialize()'),
      sendCreate: f('void *NDIlib_send_create(const NDI_send_create *c)'),
      sendDestroy: f('void NDIlib_send_destroy(void *s)'),
      sendVideo: f('void NDIlib_send_send_video_v2(void *s, const NDI_video *v)'),
      sendAudio: f('void NDIlib_util_send_send_audio_interleaved_16s(void *s, const NDI_audio16 *a)'),
      connections: f('int NDIlib_send_get_no_connections(void *s, uint32 timeout)'),
      findCreate: f('void *NDIlib_find_create_v2(const NDI_find_create *c)'),
      findWait: f('bool NDIlib_find_wait_for_sources(void *f, uint32 ms)'),
      findGet: f('void *NDIlib_find_get_current_sources(void *f, _Out_ uint32 *n)'),
      findDestroy: f('void NDIlib_find_destroy(void *f)'),
      recvCreate: f('void *NDIlib_recv_create_v3(const NDI_recv_create *c)'),
      recvDestroy: f('void NDIlib_recv_destroy(void *r)'),
      recvCapture: f('int NDIlib_recv_capture_v2(void *r, _Out_ NDI_video *v, _Out_ NDI_audio *a, void *m, uint32 ms)'),
      recvFreeVideo: f('void NDIlib_recv_free_video_v2(void *r, const NDI_video *v)'),
      recvFreeAudio: f('void NDIlib_recv_free_audio_v2(void *r, const NDI_audio *a)')
    };
    if (!api.init()) throw new Error('This CPU cannot run NDI');
    return api;
  } catch (e) { api = null; loadError = e.message; throw e; }
}

const I420 = Buffer.from('I420').readUInt32LE(0), UYVY = Buffer.from('UYVY').readUInt32LE(0);

class NdiOutput {
  constructor(name, fmt) {
    this.n = load(); this.fmt = fmt;
    this.h = this.n.sendCreate({ name, groups: null, clock_video: false, clock_audio: false });
    if (!this.h) throw new Error(`NDI could not create "${name}". Is the name already in use?`);
  }
  send(video, audio) {
    const f = this.fmt;
    this.n.sendAudio(this.h, { rate: 48000, channels: 2, samples: audio.length / 4, timecode: NOW, level: 20, data: audio });
    this.n.sendVideo(this.h, {
      xres: f.w, yres: f.h, fourcc: I420, rateN: f.num, rateD: f.den, aspect: f.w / f.h, format: 1,
      timecode: NOW, data: video, stride: f.w, metadata: null, timestamp: 0n
    });
  }
  get viewers() { return this.n.connections(this.h, 0); }
  close() { if (this.h) this.n.sendDestroy(this.h); this.h = null; }
}

const stampMs = f => f.timestamp && BigInt(f.timestamp) < NOW ? Number(BigInt(f.timestamp) / 1000n) / 10 : Date.now();
const DELAY = 100;                                    // ms of buffering, absorbs network jitter

// Same interface as a live FFSource. Picture and sound are lined up by the sender's
// timestamps. (NDI's own frame sync delays sound by a varying 50 to 110 ms.)
class NdiSource {
  constructor({ clip, fmt, pool }) {
    const n = this.n = load();
    Object.assign(this, { clip, fmt, pool, live: true, played: 0, failed: false, err: '', remaining: 0 });
    this.r = n.recvCreate({ source: { name: clip.url, url: null }, color: 1, bandwidth: 100, fields: false, name: 'Hope Play' });
    if (!this.r) throw new Error('NDI could not open the source');
    this.step = 1000 * fmt.den / fmt.num;
    this.vq = []; this.shown = null; this.last = null; this.lastData = 0; this.clock = null; this.newest = 0; this.taken = 0;
    this.aq = []; this.aLen = 0; this.aT = 0;         // queued sound: chunks, samples, time of the first sample
    this.timer = setInterval(() => this.pump(), 8);
  }
  get connected() { return Date.now() - this.lastData < 1000; }
  get ready() { return this.connected; }
  pump() {
    if (!this.r) return;
    for (let i = 0; i < 40; i++) {
      const v = {}, a = {}, kind = this.n.recvCapture(this.r, v, a, null, 0);
      if (kind === 1) {
        if (v.data && v.fourcc === UYVY && v.xres > 1 && v.yres > 1) {
          this.newest = stampMs(v); this.lastData = Date.now();
          this.vq.push({ v, t: this.newest });
        } else this.n.recvFreeVideo(this.r, v);
      } else if (kind === 2) { try { this.sound(a); } finally { this.n.recvFreeAudio(this.r, a); } }
      else if (kind !== 4 && kind !== 3) break;
    }
    if (Date.now() - this.taken > 500) this.clock = null;         // on standby: keep only what a cut needs
    const keep = this.clock === null ? this.newest - DELAY : this.newest - 1000;
    while (this.vq.length > 1 && this.vq[1].t <= keep) this.n.recvFreeVideo(this.r, this.vq.shift().v);
    if (this.clock === null && this.aLen && this.aT < keep - 20) this.pull(Math.round((keep - 20 - this.aT) * 48));
  }
  sound(a) {
    if (!a.data || !a.samples || !a.rate) return;
    const f = new Float32Array(this.n.koffi.view(a.data, a.stride * a.channels)), right = a.channels > 1 ? a.stride / 4 : 0;
    const n = Math.round(a.samples * 48000 / a.rate), k = a.rate / 48000, out = new Int16Array(n * 2);
    // NDI level 1.0 is +4 dBu, with 20 dB of headroom above it.
    const put = x => Math.max(-32768, Math.min(32767, Math.round(x * 3276.7)));
    for (let i = 0; i < n; i++) {
      const x = i * k, j = Math.min(a.samples - 1, x | 0), j2 = Math.min(a.samples - 1, j + 1), w = x - j;
      out[i * 2] = put(f[j] * (1 - w) + f[j2] * w);
      out[i * 2 + 1] = put(f[right + j] * (1 - w) + f[right + j2] * w);
    }
    const t = stampMs(a);
    if (!this.aLen) this.aT = t;
    const gap = t - (this.aT + this.aLen / 48);
    if (Math.abs(gap) > 1000) { this.aq = []; this.aLen = 0; this.aT = t; }
    else if (gap > 40) { const z = Math.round(gap * 48); this.aq.push(new Int16Array(z * 2)); this.aLen += z; }
    else if (gap < -40) this.aT += gap;
    this.aq.push(out); this.aLen += n;
    if (this.aLen > 96000) this.pull(this.aLen - 96000);
  }
  pull(n) {
    const out = new Int16Array(n * 2); let o = 0;
    while (o < n && this.aq.length) {
      const c = this.aq[0], m = Math.min(c.length / 2, n - o);
      out.set(c.subarray(0, m * 2), o * 2); o += m;
      if (m === c.length / 2) this.aq.shift(); else this.aq[0] = c.subarray(m * 2);
    }
    this.aLen -= o; this.aT += o / 48;
    return out;
  }
  thumb(pw, ph) {
    const q = this.vq[this.vq.length - 1];
    if (!q || !this.connected) return null;
    return uyvyThumb(new Uint8Array(this.n.koffi.view(q.v.data, q.v.stride * q.v.yres)), q.v.stride, q.v.xres, q.v.yres, pw, ph);
  }
  take(samples) {
    this.taken = Date.now(); this.pump();
    if (!this.connected || !this.vq.length) { this.clock = null; return null; }
    if (this.clock === null) this.clock = Math.max(this.vq[0].t, this.newest - DELAY);
    else this.clock += this.step;
    // Follow the sender's clock a frame at a time if it runs faster or slower than ours.
    const lag = this.newest - this.clock;
    if (lag > DELAY + 100 + this.step) this.clock += this.step;
    else if (lag < -this.step) this.clock -= this.step;
    while (this.vq.length > 1 && this.vq[1].t <= this.clock + this.step / 4) this.n.recvFreeVideo(this.r, this.vq.shift().v);
    const q = this.vq[0], v = q.v;
    if (this.shown !== q) {
      if (!this.last) this.last = this.pool.get();
      uyvyToI420(new Uint8Array(this.n.koffi.view(v.data, v.stride * v.yres)), v.stride, v.xres, v.yres, this.last, this.fmt.w, this.fmt.h);
      this.shown = q;
    }
    const off = this.clock - this.aT;
    let audio;
    if (this.aLen && off > 25) this.pull(Math.min(this.aLen, Math.round(off * 48)));
    if (this.aLen && off < -25) {                                  // sound starts later than this frame
      const z = Math.min(samples, Math.round(-off * 48));
      audio = new Int16Array(samples * 2); audio.set(this.pull(samples - z), z * 2);
    } else audio = this.pull(samples);
    this.played++;
    return { video: this.last, audio: Buffer.from(audio.buffer) };
  }
  close() {
    if (!this.r) return;
    clearInterval(this.timer);
    this.vq.forEach(q => this.n.recvFreeVideo(this.r, q.v)); this.vq = [];
    this.n.recvDestroy(this.r); this.r = null;
    if (this.last) this.pool.put(this.last);
    this.last = null;
  }
}

function findSources(ms = 2500) {
  const n = load(), f = n.findCreate({ local: true, groups: null, ips: null });
  const end = Date.now() + ms;
  while (Date.now() < end) n.findWait(f, Math.max(1, end - Date.now()));
  const c = [0], p = n.findGet(f, c);
  const list = c[0] ? n.koffi.decode(p, n.koffi.array(n.src, c[0])).map(s => s.name) : [];
  n.findDestroy(f);
  return list;
}

module.exports = { NdiOutput, NdiSource, findSources, findLibrary };
if (require.main === module) {
  try { process.stdout.write(JSON.stringify({ sources: findSources() })); }
  catch (e) { process.stdout.write(JSON.stringify({ error: e.message, sources: [] })); }
}
