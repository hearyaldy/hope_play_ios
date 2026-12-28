'use strict';
const test = require('node:test'), assert = require('node:assert');
const { Automation, parseTime } = require('../../src/engine/automation');
const clip = (id, x = {}) => ({ id, title: id, path: id + '.mp4', info: { duration: 60 }, ...x });
const at = (h, m = 0, s = 0) => new Date(2026, 11, 24, h, m, s).getTime();
const run = (a, now, n) => Array.from({ length: n }, () => { const p = a.plan(now); if (!p) return null; p.commit(); return p.clip ? p.clip.id : p.kind; });

test('plays in order, stops at the end, or loops', () => {
  assert.deepEqual(run(new Automation({ items: [clip('a'), clip('b')] }), at(10), 3), ['a', 'b', null]);
  assert.deepEqual(run(new Automation({ loop: true, items: [clip('a'), clip('b')] }), at(10), 5), ['a', 'b', 'a', 'b', 'a']);
});
test('skips disabled and failed clips without spinning', () => {
  const a = new Automation({ loop: true, items: [clip('a'), clip('b', { disabled: true }), clip('c')] });
  a.markFailed('c', at(10));
  assert.deepEqual(run(a, at(10), 2), ['a', 'a']);
  a.markFailed('a', at(10));
  assert.equal(a.plan(at(10)), null);
  assert.equal(a.plan(at(10, 1)).clip.id, 'c');
});
test('ad block items expand inside the playlist', () => {
  const a = new Automation({ blocks: [{ id: 'B', kind: 'ad', clips: [clip('x'), clip('y')] }], items: [clip('a'), { id: 'i', type: 'block', blockId: 'B' }, clip('b')] });
  a.plan(at(10)).commit();
  assert.equal(a.plan(at(10)).ad, true);
  assert.deepEqual(run(a, at(10), 3), ['x', 'y', 'b']);
});
test('inserted block then resumes the interrupted clip where it stopped', () => {
  const a = new Automation({ blocks: [{ id: 'B', kind: 'ad', clips: [clip('x')] }], items: [clip('a'), clip('b')] });
  a.plan(at(10)).commit();
  a.playBlock('B', { resume: true, current: { kind: 'main', entryId: 'a', position: 12.5 } });
  assert.deepEqual(run(a, at(10), 1), ['x']);
  const p = a.plan(at(10)); p.commit();
  assert.equal(p.clip.id, 'a'); assert.equal(p.offset, 12.5);
  assert.deepEqual(run(a, at(10), 1), ['b']);
});
test('fixed start: filler until the time, then the item; late items play at once', () => {
  const cfg = { items: [clip('a'), clip('n', { startAt: '12:00:00' })], filler: { enabled: true, clips: [clip('f1'), clip('f2')] } };
  const a = new Automation(cfg);
  assert.deepEqual(run(a, at(11, 50), 3), ['a', 'f1', 'f2']);
  assert.equal(a.plan(at(11, 50)).until, at(12));
  assert.deepEqual(run(a, at(12), 1), ['n']);
  const late = new Automation(cfg);
  assert.deepEqual(run(late, at(12, 20), 2), ['a', 'n']);
});
test('a looped fixed item waits for the next day instead of repeating', () => {
  const a = new Automation({ loop: true, items: [clip('n', { startAt: '12:00:00' })] });
  a.plan(at(12)).commit();
  const p = a.plan(at(12, 5));
  assert.equal(p.kind, 'wait'); assert.equal(p.until, at(12) + 86400e3);
});
test('fixed start works across midnight', () => {
  const a = new Automation({ items: [clip('n', { startAt: '00:10' })] });
  const p = a.plan(at(23, 50));
  assert.equal(p.kind, 'wait'); assert.equal(p.until, new Date(2026, 11, 25, 0, 10).getTime());
});
test('events fire once, on the right days; hard fixed items cut, soft ones do not', () => {
  const day = new Date(at(12)).getDay();
  const a = new Automation({
    items: [clip('a'), clip('h', { startAt: '12:00:00' }), clip('s', { startAt: '12:00:00', startMode: 'soft' })],
    events: [{ time: '12:00:00', action: 'block', ref: 'B', days: [day] }, { time: '12:00:00', action: 'stop', days: [(day + 1) % 7] }, { time: '12:00:00', action: 'stop', enabled: false }]
  });
  const d = a.due(at(12) - 20, at(12) + 20);
  assert.deepEqual(d.map(e => e.ref), ['B', 'h']);
  assert.equal(a.due(at(12) + 20, at(12) + 60).length, 0);
  assert.equal(a.due(at(11), at(13)).length, 0);
});
test('editing the list while on air keeps the position', () => {
  const a = new Automation({ items: [clip('a'), clip('b'), clip('c')] });
  run(a, at(10), 2);
  a.setConfig({ items: [clip('z'), clip('a'), clip('b'), clip('c')] });
  assert.equal(a.plan(at(10)).clip.id, 'c');
  a.setConfig({ items: [clip('z'), clip('a'), clip('c')] });
  assert.equal(a.plan(at(10)).clip.id, 'c');
});
test('time parsing', () => {
  assert.equal(parseTime('01:02:03'), 3723); assert.equal(parseTime('9:30'), 34200);
  for (const s of ['24:00', '10:60', 'x', '', null]) assert.equal(parseTime(s), null);
});
