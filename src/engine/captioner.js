'use strict';
// Makes English captions from speech, one clip at a time, in a separate low-priority process.
// Uses Whisper inside FFmpeg: it writes English down and translates other languages to English.
const { fork } = require('child_process');
const fs = require('fs');
const path = require('path');
const captions = require('./captions');

const LANGS = ['auto', 'en', 'ms', 'km', 'zh', 'th', 'vi'];

class Captioner {
  constructor({ dir, tools, onChange = () => {}, log = () => {} }) { Object.assign(this, { dir, tools, onChange, log }); this.queue = []; this.job = null; this.failed = new Map(); }
  model() {
    try {
      const f = fs.readdirSync(this.dir), pick = f.filter(n => /^ggml-(?!silero).*\.bin$/.test(n)).sort((a, b) => fs.statSync(path.join(this.dir, b)).size - fs.statSync(path.join(this.dir, a)).size)[0];
      return pick ? path.join(this.dir, pick) : null;
    } catch (e) { return null; }
  }
  state() {
    const j = this.job;
    return { model: !!this.model(), jobs: [...(j ? [{ path: j.path, title: j.title, state: 'working', progress: j.progress }] : []), ...this.queue.map(q => ({ path: q.path, title: q.title, state: 'waiting' })), ...[...this.failed].map(([p, f]) => ({ path: p, title: f.title, state: 'error', error: f.error }))] };
  }
  // Clips that already have captions are left alone unless `force` is set.
  async add(clips, force) {
    let n = 0;
    for (const c of clips) {
      if (!c.path || (this.job && this.job.path === c.path) || this.queue.some(q => q.path === c.path)) continue;
      if (!force && await captions.find(c.path)) continue;
      this.failed.delete(c.path); n++;
      this.queue.push({ path: c.path, title: c.title, lang: LANGS.includes(c.lang) ? c.lang : 'auto', force, progress: 0 });
    }
    this.onChange(); this.next();
    return n;
  }
  cancel(p) {
    this.queue = p ? this.queue.filter(q => q.path !== p) : []; if (p) this.failed.delete(p); else this.failed.clear();
    if (this.job && (!p || this.job.path === p)) { this.job.cancelled = true; if (this.job.proc && this.job.proc.connected) this.job.proc.send('cancel'); }
    this.onChange();
  }
  async next() {
    if (this.job || !this.queue.length) return;
    const j = this.job = this.queue.shift(), t0 = Date.now(); this.onChange();
    try {
      const m = this.model();
      if (!m) throw new Error('The speech model is missing');
      let cues;
      try { cues = await this.run(j, m, true); }
      catch (e) {
        if (j.cancelled || e.input) throw e;
        this.log('warn', `Captions for "${j.title}" could not use the graphics card (${e.message}). Trying the processor, which is slower`);
        cues = await this.run(j, m, false);
      }
      if (!j.cancelled) {
        if (!cues.length) throw new Error('No speech was found');
        if (!j.force && await captions.find(j.path)) throw new Error('A caption file appeared meanwhile, so it was left alone');
        try { await captions.write(j.path, cues); } catch (e) { throw new Error(`The caption file could not be saved beside the video (${e.code || e.message})`); }
        this.log('info', `Captions ready for "${j.title}": ${cues.length} ${cues.length === 1 ? 'line' : 'lines'} in ${Math.round((Date.now() - t0) / 1000)} s`);
      }
    } catch (e) { if (!j.cancelled) { this.failed.set(j.path, { title: j.title, error: e.message }); this.log('error', `Captions for "${j.title}": ${e.message}`); } }
    this.job = null; this.onChange(j.path); this.next();
  }
  run(j, m, gpu) {
    return new Promise((ok, no) => {
      const p = j.proc = fork(path.join(__dirname, 'transcribe.js'), [], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, execPath: process.execPath, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
      let done = false; const end = f => { if (!done) { done = true; f(); if (p.connected) p.disconnect(); } };
      p.on('message', r => {
        if (r.progress !== undefined) { if (r.progress !== j.progress) { j.progress = r.progress; this.onChange(); } }
        else if (r.cues) end(() => ok(r.cues)); else end(() => no(Object.assign(new Error(r.error), { input: r.input })));
      });
      p.on('error', e => end(() => no(e)));
      p.on('exit', () => end(() => j.cancelled ? ok([]) : no(new Error('The speech process stopped'))));
      p.send({ ffmpeg: this.tools().speech || this.tools().ffmpeg, file: j.path, model: m, lang: j.lang, gpu });
    });
  }
}
module.exports = { Captioner };
