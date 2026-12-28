'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { Automation } = require('../../src/engine/automation'), { Session } = require('../../src/main/session'), { compare, inspect } = require('../../src/main/update');
const at = (h, m = 0, s = 0) => new Date(2026, 11, 24, h, m, s).getTime();
const clip = (id, x = {}) => ({ id, type: 'file', title: id, path: id + '.mp4', info: { duration: 60 }, ...x });
const list = (id, items, x = {}) => ({ id, name: id, days: [], startAt: '00:00:00', loop: false, next: false, items, ...x });
// What is on air after being closed from `was.at` until `now`.
const after = (playlists, was, now) => { const a = new Automation({ playlists }); a.catchUp({ listId: 'l', cursor: 'a', position: 0, ...was }, now); const p = a.plan(now); return p && p.clip ? [p.clip.id, p.offset] : p && p.kind; };
const abc = [clip('a'), clip('b'), clip('c')];

test('versions are compared by number', () => {
  assert.ok(compare('0.10.0', '0.9.3') > 0); assert.ok(compare('0.9.2', '0.9.3') < 0); assert.equal(compare('1.0.0', '1.0.0'), 0);
});
test('a playlist goes on as if time had not stopped', () => {
  const l = [list('l', abc)];
  assert.deepEqual(after(l, { at: at(10), position: 10 }, at(10, 0, 30)), ['a', 40]);
  assert.deepEqual(after(l, { at: at(10), position: 10 }, at(10, 1, 30)), ['b', 40]);
  assert.equal(after(l, { at: at(10), position: 10 }, at(10, 5)), null, 'it ended meanwhile');
  assert.deepEqual(after([list('l', abc, { loop: true })], { at: at(10), position: 10 }, at(10, 3)), ['a', 10]);
  assert.deepEqual(after(l, { at: at(10), position: null }, at(10, 0, 20)), ['b', 20], 'the clip had already ended');
  assert.deepEqual(after(l, { at: at(10), position: 10 }, at(9)), ['a', 10], 'a clock set back does not rewind');
});
test('trims, skipped clips and the next playlist are respected', () => {
  assert.deepEqual(after([list('l', [clip('a', { in: 10, out: 40 }), clip('b', { disabled: true }), clip('c')])], { at: at(10) }, at(10, 0, 45)), ['c', 15]);
  assert.deepEqual(after([list('l', [clip('a')], { next: true }), list('m', [clip('x')])], { at: at(10) }, at(10, 5)), ['x', 0]);
});
test('fixed starts, repeated clips and empty clips do not confuse it', () => {
  const p = after([list('l', [clip('a'), clip('b', { startAt: '10:30:00' })])], { at: at(10) }, at(10, 5)); assert.ok(p === null || p === 'wait', 'waits for the fixed start: ' + p);
  assert.deepEqual(after([list('l', [clip('a', { loopGroup: 'g' }), clip('b')])], { at: at(10) }, at(10, 5)), ['a', 0]);
  after([list('l', [clip('a', { info: { duration: 0 } })], { loop: true })], { at: at(10) }, at(10, 5));
  assert.deepEqual(after([list('l', abc)], { at: at(10), cursor: 'gone' }, at(10, 5)), ['a', 0]);
});
test('a playlist that follows the clock joins what is due, and a new day wins', () => {
  assert.deepEqual(after([list('l', abc, { clock: true, startAt: '10:00:00' })], { at: at(10, 0, 5), position: 5 }, at(10, 2, 15)), ['c', 15]);
  const every = [0, 1, 2, 3, 4, 5, 6];
  assert.deepEqual(after([list('l', abc, { days: every, startAt: '08:00:00', loop: true }), list('m', [clip('x')], { days: every, startAt: '10:00:00', clock: true })], { at: at(9, 59, 50) }, at(10, 0, 40)), ['x', 40]);
});
test('closing for an update is not a crash, and is only trusted for a while', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-update-')); t.after(() => fs.rmSync(dir, { recursive: true }));
  const places = { one: { at: 1000, onAir: true, playing: true }, two: { at: 1000, onAir: false, playing: true } }, up = { from: '1.0.0', to: '1.1.0' };
  let s = new Session(dir, 500); s.forUpdate(up, places, 1000); s.update('one', { onAir: false, playing: false });
  s = new Session(dir, 60000);
  assert.deepEqual(s.updated, { ...up, at: 1000 }); assert.deepEqual([...s.pending.keys()], ['one', 'two']);
  s = new Session(dir, 61000); assert.equal(s.updated, null, 'only the first start after it'); assert.deepEqual([...s.pending.keys()], ['one'], 'and then a person is asked');
  s.forUpdate(up, places, 1000); s = new Session(dir, 1000 + 3600000);
  assert.equal(s.updated, null); assert.deepEqual([...s.pending.keys()], ['one']);
});
test('other programs are refused as an update', { skip: process.platform !== 'win32' && 'the update mechanism is Windows-only' }, async () => {
  await assert.rejects(inspect(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'notepad.exe')), /not a Hope Play setup/);
  await assert.rejects(inspect('Q:\\none.exe'));
});
