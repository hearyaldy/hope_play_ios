'use strict';
const { spawn } = require('child_process');
const { redact } = require('./encoder');
const { decodeArgs } = require('./gpu');
const { frameSize, blackFrame, previewRGBA } = require('./frames');

// RTMP inputs may have the stream key in a field of its own.
const isRtmp = u => /^rtmp/i.test(u || '');
const liveUrl = c => { const u = String(c.url || '').trim(), k = String(c.key || '').trim(); return isRtmp(u) && k ? `${u.replace(/\/+$/, '')}/${k}` : u; };

// Decodes one clip or live input to raw frames and 48 kHz stereo s16 audio.
// take(n) returns {video, audio}, null when data is late, or 'end'.
class FFSource {
  constructor({ ffmpeg, clip, fmt, pool, offset = 0, live = false, loudnorm = false, hw = '', log = () => {} }) {
    Object.assign(this, { ffmpeg, clip, fmt, pool, offset, live, loudnorm, hw, log });
    this.size = frameSize(fmt.w, fmt.h);
    this.info = clip.info || {};
    this.guarded = live && !!clip.listen && isRtmp(clip.url) && !!clip.key;   // we check the sender's key
    this.still = !live && !!this.info.image;
    this.noVideo = !live && !this.still && this.info.hasVideo === false;
    this.noAudio = live ? clip.hasAudio === false : this.still || this.info.hasAudio === false;
    const span = this.still ? (clip.duration || 10) : (clip.out || this.info.duration || 0) - (clip.in || 0);
    this.span = live ? 0 : Math.max(0, span - offset);
    this.ahead = Math.min(40, Math.max(10, Math.floor(130e6 / this.size)));     // frames kept ready while on air: 1.6 s at 1080p25
    this.totalFrames = Math.round(this.span * fmt.num / fmt.den);
    this.played = 0; this.last = null; this.black = null; this.failed = false; this.closed = false; this.err = '';
    this.lastData = 0; this.retry = null;
    this.reset(); this.spawn();
  }
  reset() {
    if (this.vq) this.vq.forEach(f => this.pool.put(f));
    if (this.cur) this.pool.put(this.cur);
    this.vq = []; this.cur = null; this.fill = 0; this.aq = []; this.aBytes = 0; this.got = 0;
    this.vEOF = this.noVideo; this.aEOF = this.noAudio; this.primed = false;
  }
  args() {
    const { clip, fmt, live } = this, a = ['-hide_banner', '-loglevel', this.guarded ? 'level+warning' : 'error', '-nostdin'];
    const tin = (clip.in || 0) + this.offset;
    if (live) {
      const u = liveUrl(clip);
      if (clip.type === 'capture') {
        if (process.platform === 'darwin') a.push('-f', 'avfoundation', '-rtbufsize', '256M', '-pixel_format', 'uyvy422', '-i', `${clip.videoDevice || 'none'}:${clip.audioDevice || 'none'}`);
        else {
          const dev = [clip.videoDevice && `video=${clip.videoDevice}`, clip.audioDevice && `audio=${clip.audioDevice}`].filter(Boolean).join(':');
          a.push('-f', 'dshow', '-rtbufsize', '256M', '-i', dev);
        }
      } else {
        a.push('-fflags', '+genpts+discardcorrupt', '-analyzeduration', '1500000', '-probesize', '3000000');
        if (/^rtmp/i.test(u) && clip.listen) a.push('-listen', '1');
        if (/^rtsp/i.test(u)) a.push('-rtsp_transport', 'tcp');
        a.push('-i', u);
      }
    } else {
      if (tin > 0) a.push('-ss', tin.toFixed(3));
      if (!this.still && this.span > 0 && clip.out) a.push('-t', this.span.toFixed(3));
      if (!this.noVideo && !this.still) a.push(...decodeArgs(this.info, this.hw));
      a.push('-i', clip.path);
    }
    if (!this.noVideo) {
      a.push('-map', '0:V:0', '-vf',
        `yadif=deint=interlaced,scale=${fmt.w}:${fmt.h}:force_original_aspect_ratio=decrease:force_divisible_by=2:out_color_matrix=bt709:out_range=tv,` +
        `pad=${fmt.w}:${fmt.h}:(ow-iw)/2:(oh-ih)/2,setsar=1,${this.still ? '' : `fps=${fmt.num}/${fmt.den}:start_time=0,`}format=yuv420p`);
      if (this.still) a.push('-frames:v', '1');
      a.push('-fps_mode', 'passthrough', '-f', 'rawvideo', 'pipe:1');
    }
    if (!this.noAudio) {
      const gain = Number(clip.gain) || 0;
      a.push('-map', '0:a:0', '-af', [
        this.loudnorm && !live ? 'loudnorm=I=-23:TP=-2:LRA=11' : '', gain ? `volume=${gain}dB` : '',
        'aresample=48000:async=1000:first_pts=0', 'aformat=sample_fmts=s16:channel_layouts=stereo'
      ].filter(Boolean).join(','), '-f', 's16le', 'pipe:3');
    }
    return a;
  }
  spawn() {
    if (this.noVideo && this.noAudio) { this.failed = true; this.err = 'Nothing to play'; return; }
    const p = this.proc = spawn(this.ffmpeg, this.args(), { stdio: ['ignore', 'pipe', 'pipe', 'pipe'], windowsHide: true });
    const [, out, errs, aud] = p.stdio;
    const mine = f => (...x) => { if (this.proc === p) f(...x); };
    out.on('data', mine(c => this.onVideo(c)));
    out.on('end', mine(() => { this.vEOF = true; this.flow(); }));
    aud.on('data', mine(c => { this.aq.push(c); this.aBytes += c.length; if (this.live && this.noVideo) this.lastData = Date.now(); this.flow(); }));
    aud.on('end', mine(() => { this.aEOF = true; this.flow(); }));
    out.on('error', () => {}); aud.on('error', () => {});
    let tail = '';
    errs.on('data', d => {
      tail = (tail + d).slice(-1500);
      // FFmpeg's RTMP server lets a wrong stream key in with only a warning, so refuse it here.
      if (this.guarded && this.proc === p && /Unexpected stream/.test(tail)) {
        this.proc = null; p.kill(); this.refused();
      }
    });
    p.on('error', mine(e => { this.err = e.message; this.onExit(-1); }));
    p.on('close', mine(code => { this.err = tail.trim().split(/\r?\n/).filter(x => !x.includes('[warning]')).slice(-2).join(' ').replace(/\[(error|fatal)\] /g, ''); this.onExit(code); }));
  }
  refused() {
    if (this.closed) return;
    this.reset(); this.lastData = 0;
    this.log('warn', `Live input "${this.clip.name}": refused a sender with the wrong stream key`);
    this.retry = setTimeout(() => { if (!this.closed) { this.reset(); this.spawn(); } }, 1000);
  }
  onExit(code) {
    if (this.closed) return;
    this.vEOF = this.aEOF = true;
    if (this.live) {
      this.reset();                                  // never play leftovers after a lost signal
      if (/matches no streams/i.test(this.err) && !this.noAudio && this.clip.hasAudio !== false) this.noAudio = true;
      if (this.err) this.log('warn', `Live input "${this.clip.name}": ${redact(this.err, { key: this.clip.key })}`);
      this.retry = setTimeout(() => { if (!this.closed) { this.reset(); this.spawn(); } }, 1000);
    } else if (code && this.got) {
      // Drain already decoded frames before handing recovery to the channel.
      this.decodeError = true;
    } else if (!this.got && !(this.noVideo && this.aBytes)) {
      if (this.hw && !this.still && !this.noVideo) { this.hw = ''; this.reset(); this.spawn(); }     // the graphics card could not: try the CPU once
      else this.failed = true;
    }
  }
  onVideo(chunk) {
    const now = Date.now();
    // After a dropout, buffer again before showing anything (also ignores the decoder's final flush).
    if (this.live && this.primed && now - this.lastData > 700) { this.primed = false; this.vq.splice(0).forEach(f => this.pool.put(f)); this.pull(this.aBytes); }
    this.lastData = now;
    let i = 0;
    while (i < chunk.length) {
      if (!this.cur) { this.cur = this.pool.get(); this.fill = 0; }
      const n = Math.min(chunk.length - i, this.size - this.fill);
      chunk.copy(this.cur, this.fill, i, i + n);
      i += n; this.fill += n;
      if (this.fill === this.size) { this.vq.push(this.cur); this.cur = null; this.got++; }
    }
    this.flow();
  }
  // Backpressure. Video keeps flowing past its target if audio is behind, since both come
  // from one process and stopping video would then starve audio forever.
  flow() {
    if (!this.proc) return;
    const fb = 48000 * 4 * this.fmt.den / this.fmt.num;
    if (this.live) {
      if (this.vq.length > 20) {
        const drop = this.vq.length - 6;
        this.vq.splice(0, drop).forEach(f => this.pool.put(f));
        this.pull(Math.min(this.aBytes, Math.round(drop * fb / 4) * 4));
      }
      if (this.aBytes > fb * 40) this.pull(Math.round((this.aBytes - fb * 8) / 4) * 4);
      return;
    }
    const audioOk = this.aEOF || this.aBytes > fb * 3;
    const [, v, , a] = this.proc.stdio;
    const holdV = (this.vq.length >= (this.played ? this.ahead : 10) && audioOk) || this.vq.length >= 90;
    if (holdV !== v.isPaused()) holdV ? v.pause() : v.resume();
    const holdA = this.aBytes > 192000 * 6 && (this.vq.length > 2 || this.vEOF);
    if (holdA !== a.isPaused()) holdA ? a.pause() : a.resume();
  }
  pull(n) {
    const out = Buffer.alloc(n);
    let o = 0;
    while (o < n && this.aq.length) {
      const c = this.aq[0], k = Math.min(c.length, n - o);
      c.copy(out, o, 0, k); o += k; this.aBytes -= k;
      if (k === c.length) this.aq.shift(); else this.aq[0] = c.subarray(k);
    }
    return out;
  }
  get ready() {
    if (this.failed) return true;
    if (this.live) return this.vq.length >= 5;
    return (this.vq.length >= 3 || this.vEOF) && (this.aEOF || this.aBytes >= 24000 || this.vq.length >= 90);
  }
  get connected() { return this.live && Date.now() - this.lastData < 1500; }
  get remaining() { return Math.max(0, (this.totalFrames - this.played) * this.fmt.den / this.fmt.num); }
  // Latest picture of a live input, whether or not it is on air.
  thumb(pw, ph) {
    const f = this.vq[this.vq.length - 1] || this.last;
    return f && this.connected ? previewRGBA(f, this.fmt.w, this.fmt.h, pw, ph) : null;
  }
  take(samples) {
    if (this.failed) return 'end';
    if (!this.primed) { if (!this.ready) return null; this.primed = true; }
    const need = samples * 4;
    if (this.still) {
      if (this.played >= this.totalFrames) return 'end';
      if (this.vq.length) this.last = this.vq.shift();
      if (!this.last) return this.vEOF ? 'end' : null;
      this.played++;
      return { video: this.last, audio: Buffer.alloc(need) };
    }
    const vDone = this.vEOF && !this.vq.length, aDone = this.aEOF && this.aBytes < need;
    if (!this.live && vDone && aDone) return 'end';
    if (!this.vq.length && !vDone) return null;
    if (this.aBytes < need && !this.aEOF && this.vq.length < (this.live ? 10 : 90)) return null;
    if (this.live && vDone) return null;
    if (this.vq.length) { if (this.last) this.pool.put(this.last); this.last = this.vq.shift(); }
    if (!this.last) this.last = this.black = this.black || blackFrame(this.fmt.w, this.fmt.h);
    const audio = this.pull(need);
    this.played++;
    this.flow();
    return { video: this.last, audio };
  }
  close() {
    if (this.closed) return;
    this.closed = true; clearTimeout(this.retry);
    const p = this.proc; this.proc = null;
    if (p) { p.stdio.forEach(s => s && s.destroy()); p.kill('SIGKILL'); }
    this.reset();
    if (this.last) this.pool.put(this.last);
    this.last = null;
  }
}
module.exports = { FFSource };
