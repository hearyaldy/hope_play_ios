'use strict';
const test = require('node:test'), assert = require('node:assert');
const { Channel } = require('../../src/engine/channel'), { FFSource } = require('../../src/engine/source'), { FramePool, frameSize } = require('../../src/engine/frames');
const W = 64, H = 36, SIZE = frameSize(W, H);
// A channel with a source that gives a grey picture, or nothing when `slow`.
function channel(t) {
  const logs = [], shown = [], c = new Channel({ id: 'c', format: { width: W, height: H, fps: 25 }, encode: {}, playlists: [], targets: [], graphics: [], blocks: [], inputs: [], events: [] }, {}, m => { if (m.t === 'log') logs.push(m.text); });
  clearInterval(c.timer); clearInterval(c.slow); t.after(() => c.close());
  c.output = (frame, audio) => shown.push({ y: frame[0], sound: audio.some(Boolean) });
  const src = { played: 0, last: null, slow: false, close() {}, take(n) { if (this.slow) return null; this.played++; this.last = Buffer.alloc(SIZE, 120); return { video: this.last, audio: Buffer.alloc(n * 4, 1) }; } };
  c.playing = true; c.cur = { plan: { kind: 'main', clip: { title: 'Show' } }, src, startedAt: Date.now() };
  return { c, src, logs, shown };
}
test('a late picture is held instead of going black, and is counted', t => {
  const { c, src, shown } = channel(t);
  c.render(); src.slow = true; for (let i = 0; i < 50; i++) c.render();
  assert.ok(shown.every(x => x.y === 120), 'no black frame'); assert.equal(shown.at(-1).sound, false); assert.equal(c.late, 50);
  src.slow = false; c.render(); assert.equal(c.late, 50); assert.equal(shown.at(-1).sound, true);
});
test('late frames are logged once in 30 seconds, not one by one', t => {
  const { c, src, logs } = channel(t), real = Date.now; t.after(() => { Date.now = real; });
  c.render(); src.slow = true; c.render(); c.render(); assert.equal(logs.length, 0);
  src.slow = false; Date.now = () => real() + 31000; c.render(); c.render();
  assert.equal(logs.length, 1); assert.match(logs[0], /^2 late frames in 30 seconds, from "Show"/);
});
test('a clip that stays stuck is still reported as an emergency', t => {
  const { c, src } = channel(t), real = Date.now; t.after(() => { Date.now = real; });
  c.render(); src.slow = true; c.render(); Date.now = () => real() + 2000; c.render(); assert.equal(c.trouble, 'blank');
});
test('the last clip stays while the next one opens slowly, but not for ever', t => {
  const { c, src, shown } = channel(t), real = Date.now; t.after(() => { Date.now = real; });
  c.render(); c.keep(src.last); c.cur = { ...c.cur, src: { played: 0, last: null, close() {}, take: () => null } };
  Date.now = () => real() + 3000; c.render(); assert.equal(shown.at(-1).y, 120); assert.equal(c.late, 0);
  Date.now = () => real() + 6000; c.render(); assert.equal(shown.at(-1).y, 16);
});
test('a picture from a live input that was lost does not come back while the next clip opens', t => {
  const { c, src, shown } = channel(t);
  c.render(); c.keep(src.last); c.holdSince = Date.now() - 2000; c.cur = { ...c.cur, startedAt: Date.now(), src: { played: 0, last: null, close() {}, take: () => null } };
  c.render(); assert.equal(shown.at(-1).y, 16);
});
test('stopping goes to black at once', t => { const { c, shown } = channel(t); c.render(); c.stop(); c.render(); assert.equal(shown.at(-1).y, 16); });
test('more pictures are kept ready once a clip is on air, within a memory limit', () => {
  const make = (w, h) => { const s = new FFSource({ clip: { info: { hasVideo: false, hasAudio: false } }, fmt: { w, h, num: 25, den: 1 }, pool: new FramePool(1) }); s.close(); return s; };
  assert.equal(make(1920, 1080).ahead, 40); assert.equal(make(3840, 2160).ahead, 10);
  const s = make(1920, 1080), pipe = () => ({ on: false, isPaused() { return this.on; }, pause() { this.on = true; }, resume() { this.on = false; } }), v = pipe();
  s.proc = { stdio: [null, v, null, pipe()] }; s.aEOF = true; s.vq = Array(12).fill(0);
  s.flow(); assert.equal(v.on, true); s.played = 1; s.flow(); assert.equal(v.on, false); s.vq = Array(40).fill(0); s.flow(); assert.equal(v.on, true); s.proc = null;
});
