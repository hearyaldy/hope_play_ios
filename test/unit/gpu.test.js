'use strict';
const test = require('node:test'), assert = require('node:assert');
const { probeGpu, encoderChain, videoArgs, decodeArgs } = require('../../src/engine/gpu');
test('uses what works on this PC, the CPU last', () => {
  assert.deepEqual(encoderChain('h264_nvenc', ['h264_nvenc', 'hevc_nvenc']), ['h264_nvenc', 'libx264']);
  assert.deepEqual(encoderChain('h264_nvenc', ['h264_amf']), ['h264_amf', 'libx264']);
  assert.deepEqual(encoderChain('hevc_nvenc', ['h264_nvenc']), ['h264_nvenc', 'libx264']);
  assert.deepEqual(encoderChain('h264_nvenc', []), ['libx264']);
  assert.deepEqual(encoderChain('libx264', ['h264_nvenc']), ['libx264']);
  assert.deepEqual(encoderChain('h264_nvenc'), ['h264_nvenc', 'h264_amf', 'h264_qsv', 'libx264']);
});
test('HEVC has no B-frames, which older cards cannot make', () => {
  const bf = c => { const a = videoArgs({}, { num: 25, den: 1 }, c); return a[a.indexOf('-bf') + 1]; };
  assert.equal(bf('hevc_nvenc'), '0'); assert.equal(bf('h264_nvenc'), '2');
});
test('decoding: graphics card, or two threads for ordinary HD, or all threads for heavy pictures', () => {
  assert.deepEqual(decodeArgs({ width: 1920, height: 1080, fps: '30/1' }, 'cuda'), ['-hwaccel', 'cuda']);
  assert.deepEqual(decodeArgs({ width: 1920, height: 1080, fps: '30000/1001' }, ''), ['-threads', '2']);
  for (const i of [{ width: 3840, height: 2160, fps: '25/1' }, { width: 1920, height: 1080, fps: '50/1' }, {}]) assert.deepEqual(decodeArgs(i, ''), []);
});
test('an old NVIDIA driver: the older FFmpeg does the encoding', async () => {
  const { ffmpeg, older } = require('../../src/engine/tools').findTools();
  if (!older) return;
  // A program that always fails stands in for the main FFmpeg.
  const g = await probeGpu(process.execPath, older), real = await probeGpu(ffmpeg, older);
  if (real.encoders.includes('h264_nvenc')) { assert.deepEqual(g.encoders, ['h264_nvenc']); assert.equal(g.exe.h264_nvenc, older); assert.deepEqual(real.exe, {}); }
  assert.ok(g.errors.h264_nvenc);
});
