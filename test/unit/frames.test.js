'use strict';
const test = require('node:test'), assert = require('node:assert');
const F = require('../../src/engine/frames');
const { FlvParser, FLV_HEADER, writeTag } = require('../../src/engine/flv');
const solid = (w, h, r, g, b, a) => { const o = Buffer.alloc(w * h * 4); for (let i = 0; i < o.length; i += 4) o.set([r, g, b, a], i); return o; };
const near = (x, y, d = 2) => assert.ok(Math.abs(x - y) <= d, `${x} vs ${y}`);

test('opaque, transparent and half sprites blend to the right values', () => {
  const W = 64, H = 32, f = F.blackFrame(W, H);
  F.blendSprite(f, W, H, F.makeSprite(solid(8, 8, 255, 255, 255, 255), 8, 8), 4, 4);
  near(f[4 * W + 4], 235); assert.equal(f[4 * W + 3], 16); assert.equal(f[4 * W + 12], 16); assert.equal(f[12 * W + 4], 16);
  F.blendSprite(f, W, H, F.makeSprite(solid(8, 8, 255, 255, 255, 128), 8, 8), 20, 4);
  near(f[4 * W + 20], 126, 3);
  F.blendSprite(f, W, H, F.makeSprite(solid(8, 8, 255, 0, 0, 255), 8, 8), 40, 8);
  near(f[8 * W + 40], 63); near(f[W * H + 4 * 32 + 20], 102); near(f[W * H * 5 / 4 + 4 * 32 + 20], 240);
  const p = F.previewRGBA(f, W, H, W, H), i = (10 * W + 42) * 4;
  near(p[i], 255, 4); near(p[i + 1], 0, 4); near(p[i + 2], 0, 4);
});
test('sprites partly or fully off screen never write outside the frame', () => {
  const W = 64, H = 32, s = F.makeSprite(solid(40, 20, 255, 255, 255, 255), 40, 20);
  for (const [x, y] of [[-30, -10], [50, 26], [-41, 0], [64, 32], [-7, 5], [31, -19]]) {
    const f = F.blackFrame(W, H);
    F.blendSprite(f, W, H, s, x, y);
    let n = 0; for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (f[j * W + i] > 200) n++;
    const yy = (y >> 1) << 1;
    const e = Math.max(0, Math.min(W, x + 40) - Math.max(0, x)) * Math.max(0, Math.min(H, yy + 20) - Math.max(0, yy));
    assert.equal(n, e);
  }
});
test('ticker enters from the edge, stays in its window and repeats', () => {
  const W = 64, H = 32, s = F.makeSprite(solid(20, 8, 255, 255, 255, 255), 20, 8), clip = { x: 10, y: 8, w: 40, h: 8 };
  const row = (pos, rev) => { const f = F.blackFrame(W, H); F.blendTicker(f, W, H, s, clip, pos, 10, 1, rev); return Array.from(f.subarray(8 * W, 9 * W), v => v > 200); };
  const lit = r => r.reduce((a, v, i) => v ? a.concat(i) : a, []);
  assert.equal(lit(row(0)).length, 0);
  assert.deepEqual(lit(row(5)), [45, 46, 47, 48, 49]);
  assert.deepEqual(lit(row(5, true)), [10, 11, 12, 13, 14]);
  assert.deepEqual(row(100), row(130));
  assert.ok(lit(row(1e6)).every(i => i >= 10 && i < 50));
});
test('UYVY conversion copies and letterboxes', () => {
  const src = new Uint8Array(32 * 16 * 2); for (let i = 0; i < src.length; i += 2) { src[i] = 100; src[i + 1] = 200; }
  const a = Buffer.alloc(32 * 16 * 1.5); F.uyvyToI420(src, 64, 32, 16, a, 32, 16);
  assert.ok(a.subarray(0, 512).every(v => v === 200)); assert.ok(a.subarray(512).every(v => v === 100));
  const b = Buffer.alloc(64 * 64 * 1.5); F.uyvyToI420(src, 64, 32, 16, b, 64, 64);
  assert.equal(b[0], 16); near(b[32 * 64 + 32], 200); assert.equal(b[63 * 64], 16);
});
test('FLV survives any chunking and long timestamps', () => {
  const tags = [[9, 0, Buffer.from([0x17, 0, 1, 2])], [9, 40, Buffer.from([0x17, 1, 9])], [8, 0x1234567, Buffer.alloc(300, 7)], [9, 80, Buffer.from([0x27, 1])], [9, 90, Buffer.from([0x91, 1])]];
  const all = Buffer.concat([FLV_HEADER, ...tags.map(t => writeTag(...t))]);
  for (const n of [1, 7, 64, 9999]) {
    const got = []; const p = new FlvParser(t => got.push(t));
    for (let i = 0; i < all.length; i += n) p.push(all.subarray(i, i + n));
    assert.deepEqual(got.map(t => [t.type, t.ts, t.body]), tags);
    assert.deepEqual(got.map(t => [t.header, t.key]), [[true, false], [false, true], [false, false], [false, false], [false, true]]);
  }
});
