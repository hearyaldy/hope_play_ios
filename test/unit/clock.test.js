'use strict';
const test = require('node:test'), assert = require('node:assert');
const { Automation } = require('../../src/engine/automation');
const H = 3600, clip = (id, dur, x = {}) => ({ id, title: id, path: id + '.mp4', info: { duration: dur }, ...x });
const at = (h, m = 0, s = 0, day = 24) => new Date(2026, 11, day, h, m, s).getTime();
const make = (items, x = {}, cfg = {}) => new Automation({ playlists: [{ id: 'L', name: 'L', days: [], startAt: '00:00:00', clock: true, loop: true, items, ...x }], activeId: 'L', ...cfg });
const day = [clip('night', 6 * H), clip('morning', 6 * H), clip('noon', 6 * H), clip('evening', 6 * H)];

test('joins a 24-hour playlist at the current time, inside the right clip', () => {
  const a = make(day), p = a.plan(at(13, 30));
  assert.equal(p.clip.id, 'noon'); assert.equal(p.offset, 1.5 * H);
  p.commit();
  const n = a.plan(at(18)); assert.equal(n.clip.id, 'evening'); assert.equal(n.offset, 0);
});
test('a day that starts at 06:00 runs past midnight', () => {
  const p = make(day, { startAt: '06:00:00' }).plan(at(2));
  assert.equal(p.clip.id, 'evening'); assert.equal(p.offset, 2 * H);
});
test('without the option a playlist still starts at the top', () => {
  const p = make(day, { clock: false }).plan(at(13)); assert.equal(p.clip.id, 'night'); assert.equal(p.offset, 0);
});
test('fixed starts shape the timetable: gaps wait, overruns are cut', () => {
  const items = [clip('a', H), clip('b', 2 * H, { startAt: '10:00:00' }), clip('c', H, { startAt: '11:00:00' })];
  const w = make(items).plan(at(5)); assert.equal(w.kind, 'wait'); assert.equal(w.until, at(10));
  assert.equal(make(items).plan(at(10, 30)).offset, 1800);
  const c = make(items).plan(at(11, 10)); assert.equal(c.clip.id, 'c'); assert.equal(c.offset, 600);
});
test('a short playlist repeats through the day; one that stops waits for tomorrow', () => {
  const two = [clip('a', H), clip('b', H)];
  const p = make(two).plan(at(3, 15)); assert.equal(p.clip.id, 'b'); assert.equal(p.offset, 900);
  const s = make(two, { loop: false, next: false }).plan(at(3)); assert.equal(s.kind, 'wait'); assert.equal(s.until, at(0, 0, 0, 25));
});
test('an ad break returns to what is due, not to where the clip stopped', () => {
  const a = make(day, {}, { blocks: [{ id: 'B', kind: 'ad', clips: [clip('x', 60)] }] });
  a.plan(at(13)).commit();
  a.playBlock('B', { resume: true, current: { kind: 'main', entryId: 'noon', position: H } });
  a.plan(at(13)).commit();
  const p = a.plan(at(13, 1)); assert.equal(p.clip.id, 'noon'); assert.equal(p.offset, H + 60);
});
test('choosing a clip by hand plays that clip from its start', () => {
  const a = make(day); a.jump('morning');
  const p = a.plan(at(20)); assert.equal(p.clip.id, 'morning'); assert.equal(p.offset, 0); p.commit();
  assert.equal(a.plan(at(20)).clip.id, 'noon');
});
test('the day starts again once, at its start time', () => {
  const a = make(day, { startAt: '06:00:00' }); a.plan(at(5)).commit();
  assert.deepEqual(a.due(at(6) - 20, at(6) + 20).map(e => e.action), ['newDay']);
  assert.equal(a.due(at(6) + 20, at(6) + 60).length, 0);
});
test('a missing file at the current time goes to the next good one', () => {
  const a = make(day); a.markFailed('noon', at(13)); assert.equal(a.plan(at(13)).clip.id, 'evening');
});
test('an empty playlist does not spin', () => assert.equal(make([]).plan(at(13)), null));
