'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const C = require('../../src/engine/captions');
test('reads SRT and WebVTT, with tags, short times and missing blank lines', () => {
  const s = C.parse('\ufeff1\r\n00:00:01,500 --> 00:00:03,000\r\n<i>Hello</i> {\\an8}there\r\nline two\r\n\r\n2\r\n00:01:00,000 --> 00:01:02,000\r\nBye\r\n3\r\n00:01:03,000 --> 00:01:04,000\r\nLast');
  assert.deepEqual(s, [{ s: 1.5, e: 3, text: 'Hello there\nline two' }, { s: 60, e: 62, text: 'Bye' }, { s: 63, e: 64, text: 'Last' }]);
  assert.deepEqual(C.parse('WEBVTT\n\nNOTE x\n\nid\n00:02.000 --> 00:03.250 align:start\nA &amp; <v Bob>B</v>'), [{ s: 2, e: 3.25, text: 'A & B' }]);
  assert.deepEqual(C.parse(C.format(s)), s);
});
test('finds the English file first, and never confuses other files', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'hp-cap-')), v = path.join(d, 'My.Show 1.mp4');
  assert.equal(await C.find(v), null);
  fs.writeFileSync(path.join(d, 'My.Show 1.srt'), Buffer.from('1\n00:00:00,000 --> 00:00:01,000\ncaf\xe9', 'latin1'));
  const f = await C.find(v); assert.equal(path.basename(f.file), 'My.Show 1.srt'); assert.equal((await C.read(f.file))[0].text, 'café');
  await C.write(v, [{ s: 0, e: 1, text: 'ភាសា' }]); const g = await C.find(v);
  assert.equal(path.basename(g.file), 'My.Show 1.en.srt'); assert.equal((await C.read(g.file))[0].text, 'ភាសា');
  fs.rmSync(d, { recursive: true });
});
test('tidies automatic captions', () => {
  const long = 'This is a long sentence that keeps going for a while, and then it carries on with even more words until nobody could read it at once.';
  const t = C.tidy([{ s: 0, e: 8, text: long }, { s: 9, e: 10, text: '[Music]' }, { s: 10, e: 11, text: 'Thank you.' }, { s: 11, e: 12, text: 'Thank you.' }, { s: 12, e: 13, text: 'Thank you.' }, { s: 20, e: 20.2, text: 'Go!' }]);
  assert.equal(t.slice(0, -2).map(c => c.text).join(' '), long); assert.ok(t.every(c => c.text.length <= 84));
  assert.equal(t.filter(c => c.text === 'Thank you.').length, 1); assert.ok(!t.some(c => /Music/.test(c.text)));
  assert.ok(t.at(-1).e >= 21.2); for (let i = 1; i < t.length; i++) assert.ok(t[i].s >= t[i - 1].e - 1e-6);
});
test('finds the cue for a time', () => { const c = [{ s: 1, e: 2 }, { s: 3, e: 4 }]; assert.deepEqual([0, 1, 2.5, 3, 9].map(t => C.at(c, t)), [-1, 0, 0, 1, 1]); });
test('speech is cut at pauses and cues land on the spoken words', () => {
  const T = require('../../src/engine/transcribe'), w = s => Math.round(s / 0.02), rms = new Float32Array(w(60)).fill(0.0003);
  for (const [a, b] of [[3, 5], [10, 15.6], [21.5, 23.2], [30, 58]]) rms.fill(0.1, w(a), w(b));
  rms.fill(0.02, w(45), w(45.4));
  const on = T.speechMap(rms), c = T.chunks(rms, on);
  assert.ok(c.every(x => x.to - x.from <= w(28))); assert.ok(Math.abs(c[0].from - w(2.8)) < 3);
  assert.ok(c.some(x => Math.abs(x.to - w(45.2)) <= 12), 'cut at the quiet moment'); assert.ok(Math.abs(c.at(-1).to - w(58)) < 3);
  const near = (x, s, e) => assert.ok(Math.abs(x.s - s) < 0.05 && Math.abs(x.e - e) < 0.3, JSON.stringify(x));
  near(T.snap({ s: 0, e: 10.1 }, on, 0, on.length), 3, 5.1); near(T.snap({ s: 10.2, e: 21.6 }, on, 0, on.length), 10, 15.7); near(T.snap({ s: 15.6, e: 23.3 }, on, 0, on.length), 21.5, 23.3);
  assert.deepEqual(T.chunks(new Float32Array(500), T.speechMap(new Float32Array(500))), []);
});
