'use strict';
// One broadcast channel. Runs as its own process and is driven by messages from the app.
const { Silence } = require('./silence');
const { FramePool, frameSize, blackFrame, makeSprite, blendSprite, blendTicker, previewRGBA } = require('./frames');
const { FFSource } = require('./source');
const { Automation } = require('./automation');
const captions = require('./captions');
const { Encoder, Sender, RawFeed, sdiArgs } = require('./encoder');

const RATES = { '23.976': [24000, 1001], 24: [24, 1], 25: [25, 1], '29.97': [30000, 1001], 30: [30, 1], 50: [50, 1], '59.94': [60000, 1001], 60: [60, 1] };
const ENC_TYPES = new Set(['rtmp', 'srt', 'udp', 'file']);
const stable = o => JSON.stringify(o);

class Channel {
  constructor(cfg, env, send) {
    this.env = env; this.send = send; this.cfg = cfg;
    const [num, den] = RATES[cfg.format.fps] || [25, 1];
    this.fmt = { w: cfg.format.width, h: cfg.format.height, num, den };
    this.pool = new FramePool(frameSize(this.fmt.w, this.fmt.h));
    this.black = blackFrame(this.fmt.w, this.fmt.h);
    this.auto = new Automation(cfg);
    this.playing = false; this.onAir = false; this.paused = false;
    this.cur = null;                 // {src, plan, startedAt}
    this.pre = new Map();            // preloaded sources by clip key
    this.live = null;                // {input, src, lostAt, item}
    this.liveArmed = new Map();      // inputId -> {src, sig}
    this.gfx = new Map();            // graphicId -> {level, layers, born}
    this.manual = new Map();         // graphicId -> forced on/off
    this.wanted = '';
    this.caps = new Map();           // media path -> {file, mtime, cues, checked}
    this.capArt = new Map();         // caption text -> {layer, asked}
    this.encoder = null; this.senders = new Map(); this.raws = new Map(); this.headers = {};
    this.frame = 0; this.dropped = 0; this.late = 0; this.meter = [0, 0]; this.silence = new Silence(); this.heard = []; this.hold = null; this.holdSince = 0;
    this.lastClock = Date.now(); this.t0 = process.hrtime.bigint(); this.nPrev = 0; this.failStreak = 0;
    this.syncInputs();
    this.timer = setInterval(() => this.pump(), 5);
    this.slow = setInterval(() => this.housekeeping(), 250);
  }
  log = (level, text) => this.send({ t: 'log', level, text, at: Date.now() });

  // ---------- configuration ----------
  setConfig(cfg) {
    if (stable(cfg.captions) !== stable(this.cfg.captions)) this.capArt.clear();
    this.cfg = cfg; this.auto.setConfig(cfg);
    this.syncInputs(); this.syncOutputs();
    for (const id of [...this.manual.keys()]) if (!(cfg.graphics || []).some(g => g.id === id)) this.manual.delete(id);
  }
  syncInputs() {
    const want = new Map((this.cfg.inputs || []).filter(i => i.armed).map(i => [i.id, i]));
    for (const [id, a] of this.liveArmed) {
      const i = want.get(id);
      if (i && stable(i) === a.sig) continue;
      if (this.live && this.live.src === a.src) { if (i) continue; this.endLive('resume'); }
      a.src.close(); this.liveArmed.delete(id);
    }
    for (const [id, i] of want) if (!this.liveArmed.has(id)) this.arm(i);
  }
  arm(input) {
    try {
      const src = input.type === 'ndi' ? new (require('./ndi').NdiSource)({ clip: input, fmt: this.fmt, pool: this.pool })
        : new FFSource({ ffmpeg: this.env.ffmpeg, clip: input, fmt: this.fmt, pool: this.pool, live: true, log: this.log });
      const a = { src, sig: stable(input) };
      this.liveArmed.set(input.id, a);
      return a;
    } catch (e) { this.log('error', `Live input "${input.name}": ${e.message}`); return null; }
  }
  syncOutputs() {
    const targets = this.onAir ? (this.cfg.targets || []).filter(t => t.enabled !== false) : [];
    const enc = targets.filter(t => ENC_TYPES.has(t.type)), sig = stable(this.cfg.encode);
    if (this.encoder && (!enc.length || this.encSig !== sig)) {
      this.encoder.close(); this.encoder = null;
      this.senders.forEach(s => s.close()); this.senders.clear(); this.headers = {};
    }
    if (enc.length && !this.encoder) {
      this.encSig = sig;
      this.encoder = new Encoder({
        ffmpeg: this.env.ffmpeg, cfg: this.cfg.encode, fmt: this.fmt, pool: this.pool, log: this.log,
        onTag: t => {
          if (!t) { this.headers = {}; this.senders.forEach(s => s.encoderReset()); return; }
          if (t.header) this.headers[t.type === 9 ? 'v' : 'a'] = t;
          else if (t.type === 18 && !this.headers.v) this.headers.m = t;
          this.senders.forEach(s => s.tag(t));
        }
      });
    }
    const sync = (map, list, make) => {
      const want = new Map(list.map(t => [t.id, t]));
      for (const [id, o] of map) if (!want.has(id) || stable(want.get(id)) !== o.sig) { o.close(); map.delete(id); }
      for (const t of list) if (!map.has(t.id)) {
        try { const o = make(t); o.sig = stable(t); map.set(t.id, o); }
        catch (e) {
          this.log('error', `Target "${t.name}": ${e.message}`);
          map.set(t.id, { sig: stable(t), state: 'error', err: e.message, close() {}, dead: true });
        }
      }
    };
    sync(this.senders, enc, target => new Sender({ ffmpeg: this.env.ffmpeg, target, log: this.log, headers: () => [this.headers.m, this.headers.v, this.headers.a].filter(Boolean) }));
    sync(this.raws, targets.filter(t => !ENC_TYPES.has(t.type)), t => {
      if (t.type === 'ndi') { const o = new (require('./ndi').NdiOutput)(t.url || t.name, this.fmt); o.state = 'live'; return o; }
      if (t.type !== 'sdi') throw new Error(`Unknown target type ${t.type}`);
      if (!this.env.sdiFfmpeg) throw new Error('SDI needs an FFmpeg build with DeckLink support. Set its path in Settings.');
      const o = new RawFeed({ ffmpeg: this.env.sdiFfmpeg, args: sdiArgs(this.fmt, t.url), fmt: this.fmt, pool: this.pool, log: this.log, name: `Target "${t.name}"`, onState: (s, err) => { o ? (o.state = s === 'running' ? 'live' : 'retrying') : 0; if (o) o.err = err || ''; } });
      o.state = 'live';
      return o;
    });
  }

  // ---------- playlist control ----------
  keyOf(p) { const c = p.clip; return [c.id, c.path, c.in || 0, c.out || 0, c.gain || 0, c.duration || 0, Math.round((p.offset || 0) * 1000)].join('|'); }
  open(p) {
    const key = this.keyOf(p);
    let s = this.pre.get(key);
    if (s) { this.pre.delete(key); return s; }
    return this.makeSource(p);
  }
  makeSource(p) { return new FFSource({ ffmpeg: this.env.ffmpeg, clip: p.clip, fmt: this.fmt, pool: this.pool, offset: p.offset || 0, loudnorm: this.cfg.loudnorm, log: this.log }); }
  preload(p) {
    if (!p || !p.clip || p.clip.type === 'live' || this.pre.size > 3) return null;
    this.loadCaptions(p.clip.path);
    const key = this.keyOf(p);
    if (!this.pre.has(key)) this.pre.set(key, this.makeSource(p));
    return key;
  }
  position() { return this.cur && this.cur.src ? (this.cur.plan.offset || 0) + this.cur.src.played * this.fmt.den / this.fmt.num : 0; }
  current() { return this.cur ? { kind: this.cur.plan.kind, entryId: this.cur.plan.entry && this.cur.plan.entry.id, position: this.position() } : null; }

  asRun(status) {
    const c = this.cur;
    if (!c || !c.plan.clip || c.logged) return;
    c.logged = true;
    if (c.src && !c.src.played && status !== 'error') return;
    this.send({ t: 'asrun', row: { start: c.startedAt, end: Date.now(), kind: c.plan.ad ? 'ad' : c.plan.kind, title: c.plan.clip.title, file: c.plan.clip.path || '', category: c.plan.clip.category || '', status } });
  }
  drop(status) { if (this.cur) { this.asRun(status); if (this.cur.src) this.cur.src.close(); this.cur = null; } }
  next(status = 'cut') {
    this.paused = false;
    // Keep the last picture on screen until the new source has its first frame.
    if (this.cur && this.cur.src && this.cur.src.last) { this.keep(this.cur.src.last); }
    this.drop(status);
    if (!this.playing) return;
    const p = this.auto.plan(Date.now());
    if (!p) { this.cur = null; this.idle = true; return; }
    this.idle = false; p.commit();
    if (p.kind === 'wait') { this.cur = { plan: p, src: null, startedAt: Date.now() }; return; }
    if (p.clip.type === 'live') { this.takeLive(p.clip.inputId, p.clip); return; }
    this.cur = { plan: p, src: this.open(p), startedAt: Date.now() };
  }
  keep(frame) { if (!this.hold) this.hold = this.pool.get(); frame.copy(this.hold); this.holdSince = Date.now(); }
  play() { if (this.playing) return; this.playing = true; this.lastClock = Date.now(); this.next(); }
  stop() {
    this.playing = false; this.paused = false; this.drop('stopped');
    if (this.live) this.endLive('none');
    this.pre.forEach(s => s.close()); this.pre.clear(); this.holdSince = 0;
  }
  // Hold the picture and mute until play is pressed. Fixed times and events still cut in.
  pause(on) { this.paused = !!on && this.playing && !this.live && !!(this.cur && this.cur.src); }
  restart() {
    const c = this.cur;
    if (!this.playing || this.live || !c || !c.src) return;
    if (c.src.last) this.keep(c.src.last);
    const plan = { ...c.plan, offset: 0 };
    this.drop('restarted'); this.paused = false;
    this.cur = { plan, src: this.open(plan), startedAt: Date.now() };
  }
  playlistOn(id, mode) {
    if (id === this.auto.listId && mode === 'after') return;
    if (!this.auto.setList(id)) return;
    this.liveResume = null;
    if (mode === 'after' || !this.playing || this.live) return;
    this.auto.insert = []; this.next();
  }
  jump(id) {
    if (!this.auto.jump(id)) return false;
    if (this.live) { this.endLive('none'); }
    this.playing = true; this.next(); return true;
  }
  block(id, mode, after) {
    const cut = mode !== 'after' || !this.playing;
    const cur = this.live ? null : this.current();
    if (!this.auto.playBlock(id, { resume: cut && after !== 'next', current: cur })) return;
    if (!cut) return;
    if (this.live) this.endLive('none');
    this.playing = true; this.next();
  }
  takeLive(inputId, item = null) {
    const input = (this.cfg.inputs || []).find(i => i.id === inputId);
    if (!input) { this.log('error', 'That live input no longer exists'); if (item) { this.auto.markFailed(item.id, Date.now()); this.next('error'); } return; }
    if (this.live && this.live.input.id === inputId) return;
    this.paused = false;
    if (this.live) this.finishLive('cut');
    const a = this.liveArmed.get(inputId) || this.arm(input);
    if (!a) { if (item) { this.auto.markFailed(item.id, Date.now()); this.next('error'); } return; }
    if (!item && this.cur) {
      const c = this.current();
      if (c.kind === 'main') this.liveResume = { id: c.entryId, offset: c.position };
      if (this.cur.src && this.cur.src.last) this.keep(this.cur.src.last);
      this.drop('live cut');
    } else this.liveResume = null;
    this.live = { input, src: a.src, item, startedAt: Date.now(), lostAt: 0, wasPlaying: this.playing };
  }
  finishLive(status) {
    const l = this.live; this.live = null;
    if (!l) return null;
    if (l.src.last && !l.lostAt) this.keep(l.src.last);
    this.send({ t: 'asrun', row: { start: l.startedAt, end: Date.now(), kind: 'live', title: l.item ? l.item.title : l.input.name, file: '', status } });
    if (!l.input.armed) { const a = this.liveArmed.get(l.input.id); if (a) { a.src.close(); this.liveArmed.delete(l.input.id); } }
    return l;
  }
  endLive(mode, status = 'complete') {
    const l = this.finishLive(status);
    if (!l) return;
    if (mode === 'resume' && this.liveResume) this.auto.resume = this.liveResume;
    this.liveResume = null;
    if (mode !== 'none' && this.playing) this.next();
  }
  cmd(m) {
    switch (m.cmd) {
      case 'play': if (this.paused) this.paused = false; else this.play(); break;
      case 'pause': this.pause(m.on); break;
      case 'restart': this.restart(); break;
      case 'playlist': this.playlistOn(m.id, m.mode); if (m.play && !this.playing) this.play(); break;
      case 'stop': this.stop(); break;
      case 'next': if (this.live) this.endLive('next'); else if (this.playing) this.next('skipped'); break;
      case 'jump': this.jump(m.id); break;
      case 'block': this.block(m.id, m.mode, m.after); break;
      case 'live': this.takeLive(m.id); break;
      case 'endLive': this.endLive(m.mode || 'resume'); break;
      case 'onAir': this.onAir = !!m.on; this.syncOutputs(); break;
      case 'clean': this.wantClean = true; break;
      case 'graphic': this.manual.set(m.id, !!m.on); break;
      case 'retry': { const s = this.senders.get(m.id); if (s) { s.close(); this.senders.delete(m.id); this.syncOutputs(); } break; }
    }
  }
  event(e) {
    if (!e.fixed) this.log('info', `Schedule: ${e.name || e.action} at ${e.time}`);
    if (e.action === 'item') { if (e.mode === 'after' && this.playing) { this.auto.jump(e.ref); } else this.jump(e.ref); }
    else if (e.action === 'playlist') this.playlistOn(e.ref, e.mode);
    else if (e.action === 'block') this.block(e.ref, e.mode, e.after);
    else if (e.action === 'live') this.takeLive(e.ref);
    else if (e.action === 'endLive') this.endLive('resume');
    else if (e.action === 'graphicOn') this.manual.set(e.ref, true);
    else if (e.action === 'graphicOff') this.manual.set(e.ref, false);
    else if (e.action === 'play') this.play();
    else if (e.action === 'stop') this.stop();
  }

  // ---------- frame loop ----------
  pump() {
    const { num, den } = this.fmt, el = Number(process.hrtime.bigint() - this.t0) / 1e9;
    let due = Math.floor(el * num / den) - this.frame;
    if (due > num / den * 2) {                       // PC slept or was overloaded: skip rather than race
      const skip = due - 1; this.frame += skip; this.late += skip; due = 1;
      this.log('warn', `The PC fell behind. Skipped ${skip} frames`);
    }
    for (let i = 0; i < Math.min(due, 3); i++) this.render();
  }
  samples() { const s = n => Math.floor(n * 48000 * this.fmt.den / this.fmt.num); return s(this.frame + 1) - s(this.frame); }
  render() {
    const now = Date.now(), n = this.samples();
    const due = this.auto.due(this.lastClock, now);
    this.lastClock = Math.max(this.lastClock, now) - now > 60000 ? now : Math.max(this.lastClock, now);
    for (const e of due) { if (e.fixed && (!this.playing || this.live)) continue; this.event(e); }
    let got = null;
    if (this.live) got = this.liveFrame(n, now);
    else if (this.playing) got = this.clipFrame(n, now);
    const out = this.pool.get();
    if (got) { got.video.copy(out); this.holdSince = 0; }
    else if (this.holdSince && this.hold && now - this.holdSince < 1000) this.hold.copy(out);
    else this.black.copy(out);
    const audio = got ? got.audio : Buffer.alloc(n * 4);
    if (this.wantClean) {
      this.wantClean = false;
      const pw = 960, ph = Math.round(pw * this.fmt.h / this.fmt.w);
      this.send({ t: 'clean', w: pw, h: ph, rgba: Buffer.from(previewRGBA(out, this.fmt.w, this.fmt.h, pw, ph).buffer) });
    }
    this.compose(out);
    this.output(out, audio);
    this.frame++;
  }
  clipFrame(n, now) {
    if (this.cur && this.cur.plan.until && now >= this.cur.plan.until) this.next('complete');
    if (this.paused && this.cur && this.cur.src && this.cur.src.last) return { video: this.cur.src.last, audio: Buffer.alloc(n * 4) };
    if (!this.cur && !(this.idle && this.frame % 10)) this.next();
    for (let i = 0; i < 2 && this.cur && this.cur.src; i++) {
      const f = this.cur.src.take(n);
      if (f !== 'end') return f;
      if (this.cur.src.failed || !this.cur.src.played) {
        this.log('error', `Cannot play "${this.cur.plan.clip.title}": ${this.cur.src.err || 'no picture or sound'}. Skipped`);
        this.auto.markFailed(this.cur.plan.clip.id, now);
        this.next('error');
      } else this.next('complete');
    }
    return null;
  }
  liveFrame(n, now) {
    const l = this.live, f = l.src.take(n);
    if (l.item && l.item.duration && now - l.startedAt >= l.item.duration * 1000) { this.endLive('next'); return f && f !== 'end' ? null : null; }
    if (f && f !== 'end') { l.lostAt = 0; return f; }
    if (!l.lostAt) l.lostAt = now;
    if (!this.holdSince && l.src.last) this.keep(l.src.last);
    const limit = Number(l.input.returnAfter) || 0;
    if (limit && now - l.lostAt > limit * 1000 && this.playing) {
      this.log('warn', `Live input "${l.input.name}" lost for ${limit} s. Back to the playlist`);
      this.endLive(l.item ? 'next' : 'resume', 'signal lost');
    }
    return null;
  }

  // ---------- graphics ----------
  graphicOn(g) {
    const m = this.manual.get(g.id), c = this.cur;
    if (g.hideInAds && c && !this.live && (c.plan.ad)) return false;
    if (m !== undefined && !(g.trigger === 'clip' && m === false)) return m;
    if (g.trigger === 'always') return true;
    if (g.trigger === 'clip' && c && c.plan.kind === 'main' && c.src) {
      const t = c.src.played * this.fmt.den / this.fmt.num, d = Number(g.delay) || 0;
      return m !== false && t >= d && t < d + (Number(g.show) || 8);
    }
    return false;
  }
  compose(out) {
    const { w, h, num, den } = this.fmt, fps = num / den;
    for (const g of this.cfg.graphics || []) {
      const on = this.graphicOn(g);
      let s = this.gfx.get(g.id);
      if (on && !s) this.gfx.set(g.id, s = { level: 0, layers: new Map(), born: -1, on });
      if (!s) continue;
      s.on = on;
      if (on && !s.layers.size) continue;                       // artwork still being drawn
      const step = 1 / Math.max(1, (g.fade === undefined ? 0.4 : Number(g.fade)) * fps);
      s.level = Math.max(0, Math.min(1, s.level + (on ? step : -step)));
      if (!on && s.level === 0) { this.gfx.delete(g.id); continue; }
      if (s.born < 0) s.born = this.frame;
      for (const l of s.sorted || []) {
        if (l.kind === 'ticker') blendTicker(out, w, h, l.sprite, l.clip, (this.frame - s.born) * l.speed / fps, l.gap, s.level * l.opacity, l.rightward);
        else blendSprite(out, w, h, l.sprite, l.x, l.y, s.level * l.opacity);
      }
    }
    this.caption(out);
    const wanted = stable([...this.gfx].filter(([, s]) => s.on).map(([id]) => id));
    if (wanted !== this.wanted) { this.wanted = wanted; this.send({ t: 'graphics', ids: JSON.parse(wanted) }); }
  }
  // ---------- captions ----------
  // Looks for a caption file beside the clip, and again every 2 s so edits show on air.
  async loadCaptions(file) {
    if (!file || !(this.cfg.captions && this.cfg.captions.on)) return;
    const now = Date.now(); let c = this.caps.get(file);
    if (c && now - c.checked < 2000) return;
    if (!c) { this.caps.set(file, c = { file: '', mtime: 0, cues: [] }); if (this.caps.size > 12) this.caps.delete(this.caps.keys().next().value); }
    c.checked = now;
    try {
      const f = await captions.find(file);
      if (!f) { c.file = ''; c.cues = []; c.mtime = 0; } else if (f.file !== c.file || f.mtime !== c.mtime) { const cues = await captions.read(f.file); Object.assign(c, f, { cues }); }
    } catch (e) { this.log('warn', `Captions for ${file}: ${e.message}`); }
  }
  caption(out) {
    const o = this.cfg.captions, c = this.cur;
    if (!o || !o.on || this.live || !c || !c.src || !c.src.played || !c.plan.clip) return;
    const f = this.caps.get(c.plan.clip.path);
    if (!f || !f.cues.length) return;
    const t = (c.plan.clip.in || 0) + this.position(), i = captions.at(f.cues, t), now = Date.now();
    // Draw this one and the next two ahead of time, so they appear on the exact frame.
    for (let k = Math.max(0, i); k < Math.min(f.cues.length, i + 3); k++) {
      const text = f.cues[k].text, a = this.capArt.get(text);
      if (a && (a.layer || now - a.asked < 1500)) continue;
      this.capArt.set(text, { asked: now, layer: null }); if (this.capArt.size > 16) this.capArt.delete(this.capArt.keys().next().value);
      this.send({ t: 'caption', text, sig: stable(o) });
    }
    if (i < 0 || t >= f.cues[i].e) return;
    const l = (this.capArt.get(f.cues[i].text) || {}).layer;
    if (l) blendSprite(out, this.fmt.w, this.fmt.h, l.sprite, l.x, l.y, 1);
  }
  captionArt({ caption, sig, layer }) {
    if (!layer || sig !== stable(this.cfg.captions)) return;
    this.capArt.set(caption, { asked: 0, layer: { x: layer.x, y: layer.y, sprite: makeSprite(layer.rgba, layer.w, layer.h) } });
  }
  sprites({ id, layers, replace }) {
    const s = this.gfx.get(id);
    if (!s) return;
    if (replace) s.layers.clear();
    for (const l of layers) {
      if (l.empty) { s.layers.delete(l.id); continue; }
      const old = s.layers.get(l.id);
      s.layers.set(l.id, { ...l, rgba: null, sprite: l.rgba ? makeSprite(l.rgba, l.w, l.h) : old && old.sprite });
    }
    s.sorted = [...s.layers.values()].filter(l => l.sprite).sort((a, b) => a.order - b.order);
  }

  // ---------- output ----------
  output(frame, audio) {
    let l = 0, r = 0;
    const pcm = new Int16Array(audio.buffer, audio.byteOffset, audio.length >> 1);
    for (let i = 0; i < pcm.length; i += 2) { const a = Math.abs(pcm[i]), b = Math.abs(pcm[i + 1]); if (a > l) l = a; if (b > r) r = b; }
    this.meter = [Math.max(this.meter[0], l), Math.max(this.meter[1], r)];
    const hush = this.silence.step(Math.max(l, r), this.onAir && !this.paused, Date.now());
    if (hush) this.log(hush === 'start' ? 'warn' : 'info', hush === 'start' ? 'On air with no sound for 10 seconds' : 'The sound is back');
    if (this.listen) { this.heard.push(Buffer.from(audio)); if (this.heard.length > 1) { this.send({ t: 'sound', pcm: Buffer.concat(this.heard) }); this.heard = []; } }
    if (this.frame % Math.max(1, Math.round(this.fmt.num / this.fmt.den / 8)) === 0 && this.env.preview !== false) {
      const pw = this.watched ? 480 : 240, ph = Math.round(pw * this.fmt.h / this.fmt.w);
      this.send({ t: 'preview', w: pw, h: ph, rgba: Buffer.from(previewRGBA(frame, this.fmt.w, this.fmt.h, pw, ph).buffer) });
    }
    let refs = 1;
    const release = () => { if (--refs === 0) this.pool.put(frame); };
    for (const o of this.raws.values()) {
      if (o.dead) continue;
      if (o.write) { refs++; o.write(frame, audio, release); }
      else { try { o.send(frame, audio); } catch (e) { this.log('error', `NDI: ${e.message}`); o.dead = true; o.state = 'error'; o.err = e.message; } }
    }
    if (this.encoder) { refs++; this.encoder.write(frame, audio, release); }
    release();
  }

  // ---------- housekeeping ----------
  housekeeping() {
    const now = Date.now();
    this.tickN = (this.tickN || 0) + 1;
    if (this.tickN % 4 === 0) this.senders.forEach(s => s.watch && s.watch());
    if (this.watched) for (const [id, a] of this.liveArmed) {
      const w = 160, h = Math.round(w * this.fmt.h / this.fmt.w / 2) * 2, px = a.src.thumb(w, h);
      if (px) this.send({ t: 'inputPreview', input: id, w, h, rgba: Buffer.from(px.buffer) });
    }
    if (this.cur && this.cur.plan.clip) this.loadCaptions(this.cur.plan.clip.path);
    // Get the next clips decoding before they are needed so cuts are seamless.
    const keep = new Set();
    if (this.playing && !this.live) {
      const c = this.cur, left = !c ? 0 : c.plan.until ? (c.plan.until - now) / 1000 : Infinity;
      const own = c && c.src ? (c.src.totalFrames ? c.src.remaining : c.src.vEOF ? 0 : Infinity) : Infinity;
      if (Math.min(left, own) < 4) keep.add(this.preload(this.auto.plan(!c ? now : left < own ? c.plan.until : now + own * 1000)));
    }
    for (const e of this.auto.due(now, now + 4000)) {
      if (e.mode === 'after') continue;
      if (e.action === 'item') {
        const x = this.auto.list.find(i => i.id === e.ref || i.item.id === e.ref);
        if (x) keep.add(this.preload({ clip: x.clip, offset: 0 }));
      } else if (e.action === 'block') {
        const b = (this.cfg.blocks || []).find(x => x.id === e.ref);
        if (b && b.clips[0]) keep.add(this.preload({ clip: b.clips[0], offset: 0 }));
      }
    }
    for (const [k, s] of this.pre) if (!keep.has(k)) { s.close(); this.pre.delete(k); }
    this.status(now);
  }
  status(now) {
    const c = this.cur, p = c && c.plan, l = this.live;
    const nextP = this.playing ? this.auto.plan(now) : null;
    const after = this.playing && nextP && nextP.kind === 'main' ? nextP.clip.title : (this.playing && this.auto.upcoming()[0] ? this.auto.upcoming()[0].clip.title : '');
    const targets = {};
    for (const [id, s] of [...this.senders, ...this.raws]) targets[id] = { state: s.state, err: s.err || '', kbps: s.kbps || 0, lost: s.lost || 0, viewers: s.viewers };
    const inputs = {};
    for (const [id, a] of this.liveArmed) inputs[id] = !!a.src.connected;
    const db = v => v ? Math.round(200 * Math.log10(v / 32768)) / 10 : -90;
    this.send({
      t: 'status', at: now, playing: this.playing, paused: this.paused, listId: this.auto.listId, onAir: this.onAir,
      kind: l ? 'live' : p ? (p.ad ? 'ad' : p.kind) : '', title: l ? (l.item ? l.item.title : l.input.name) : p && p.clip ? p.clip.title : '',
      clipId: p && p.clip ? p.clip.id : l && l.item ? l.item.id : '', entryId: p && p.entry ? p.entry.id : '', cursor: this.auto.cursor, liveId: l ? l.input.id : '', liveLost: !!(l && l.lostAt),
      position: this.position(), remaining: c && c.src ? c.src.remaining : p && p.until ? Math.max(0, (p.until - now) / 1000) : 0,
      duration: c && c.src ? c.src.span + (p.offset || 0) : 0, until: p ? p.until || 0 : 0, next: after,
      graphics: JSON.parse(this.wanted || '[]'), manual: Object.fromEntries(this.manual), targets, inputs,
      codec: this.encoder ? this.encoder.codec : '', dropped: this.encoder ? this.encoder.feed.dropped : 0, late: this.late, meter: this.meter.map(db), silent: this.silence.seconds(now)
    });
    this.meter = [0, 0];
  }
  close() {
    clearInterval(this.timer); clearInterval(this.slow);
    this.stop(); this.onAir = false; this.syncOutputs();
    this.liveArmed.forEach(a => a.src.close());
  }
}

module.exports = { Channel, RATES };

if (process.send) {
  let ch = null;
  const send = m => { if (process.connected) process.send(m, () => {}); };
  const quit = () => { if (ch) ch.close(); ch = null; setTimeout(() => process.exit(0), 3200).unref(); process.disconnect && process.connected && process.disconnect(); };
  process.on('message', m => {
    try {
      if (m.t === 'init') ch = new Channel(m.config, m.env, send);
      else if (!ch) return;
      else if (m.t === 'config') ch.setConfig(m.config);
      else if (m.t === 'cmd') ch.cmd(m);
      else if (m.t === 'sprites') m.caption !== undefined ? ch.captionArt(m) : ch.sprites(m);
      else if (m.t === 'watch') ch.watched = m.on;
      else if (m.t === 'listen') { ch.listen = m.on; ch.heard = []; }
      else if (m.t === 'close') quit();
    } catch (e) { send({ t: 'log', level: 'error', text: `Channel error: ${e.message}`, at: Date.now() }); }
  });
  process.on('disconnect', quit);
  process.on('uncaughtException', e => { send({ t: 'log', level: 'error', text: `Channel crashed: ${e.stack}`, at: Date.now() }); setTimeout(() => process.exit(1), 100); });
}
