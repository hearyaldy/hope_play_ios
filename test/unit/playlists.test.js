'use strict';
const test = require('node:test'), assert = require('node:assert');
const { Automation } = require('../../src/engine/automation');
const P = require('../../src/ui/plan');
const clip = (id, x = {}) => ({ id, type: 'file', title: id, path: id, info: { duration: 60 }, ...x });
// 24 December 2026 is a Thursday (4).
const at = (d, h, m = 0, s = 0) => new Date(2026, 11, d, h, m, s).getTime();
const cfg = () => ({ playlists: [
  { id: 'thu', name: 'Thursday', days: [4], startAt: '06:00:00', loop: true, items: [clip('t1'), clip('t2')] },
  { id: 'fri', name: 'Friday', days: [5], startAt: '06:00:00', loop: false, next: false, items: [clip('f1')] },
  { id: 'x', name: 'Extra', days: [], loop: false, items: [clip('x1'), clip('x2')] }], activeId: 'x' });
const make = (c, now) => { const a = new Automation({ items: [] }); a.setConfig(c, now); return a; };

test('starts on the playlist scheduled for now, across midnight and the week', () => {
  assert.equal(make(cfg(), at(24, 10)).listId, 'thu');
  assert.equal(make(cfg(), at(25, 3)).listId, 'thu');
  assert.equal(make(cfg(), at(25, 6)).listId, 'fri');
  assert.equal(make(cfg(), at(23, 12)).listId, 'fri');
  const c = cfg(); c.playlists.forEach(l => { l.days = []; });
  assert.equal(make(c, at(24, 10)).listId, 'x');
});
test('switches at the day change once, and the new list starts at its top', () => {
  const a = make(cfg(), at(24, 10));
  a.plan(at(24, 10)).commit(); a.plan(at(24, 10)).commit();
  const d = a.due(at(25, 6) - 20, at(25, 6) + 20);
  assert.deepEqual(d.map(e => [e.action, e.ref, e.mode]), [['playlist', 'fri', 'cut']]);
  a.setList('fri');
  assert.equal(a.due(at(25, 6) - 20, at(25, 6) + 20).length, 0);
  const p = a.plan(at(25, 6)); assert.equal(p.clip.id, 'f1'); p.commit();
  assert.equal(a.plan(at(25, 6)), null);
});
test('jumping to a clip in another playlist changes the playlist', () => {
  const a = make(cfg(), at(24, 10));
  assert.ok(a.jump('x2')); assert.equal(a.listId, 'x'); assert.equal(a.plan(at(24, 10)).clip.id, 'x2');
  assert.equal(a.jump('nope'), false); assert.equal(a.listId, 'x');
});
test('editing or deleting playlists keeps going safely', () => {
  const a = make(cfg(), at(24, 10)); a.plan(at(24, 10)).commit();
  const c = cfg(); c.playlists[1].items.push(clip('f2')); a.setConfig(c, at(24, 10));
  assert.equal(a.plan(at(24, 10)).clip.id, 't2');
  c.playlists.shift(); a.setConfig(c, at(24, 10));
  assert.equal(a.listId, 'fri'); assert.equal(a.plan(at(24, 10)).clip.id, 'f1');
  a.setConfig({ playlists: [] }, at(24, 10)); assert.equal(a.plan(at(24, 10)), null);
});
test('planned start and end times follow the clip on air', () => {
  const now = at(24, 10), items = [clip('a'), clip('b', { disabled: true }), clip('c'), clip('d', { startAt: '10:05:00' })];
  const s = { playing: true, entryId: 'a', cursor: 'a', position: 20, remaining: 40, listId: 'L' };
  const p = P.planTimes({ items, blocks: [], loop: false }, s, now);
  assert.deepEqual([p.get('a').at, p.get('a').end], [now - 20000, now + 40000]);
  assert.ok(!p.has('b')); assert.equal(p.get('c').at, now + 40000); assert.equal(p.get('c').end, now + 100000);
  assert.equal(p.get('d').at, at(24, 10, 5)); assert.match(p.get('d').note, /gap/);
  assert.equal(P.playlistLeft({ items, blocks: [] }, s), 40 + 60 + 60);
});
test('next fixed point is the soonest of items, events, playlists and ad breaks', () => {
  const now = at(24, 10), c = cfg();
  c.blocks = [{ id: 'B', name: 'Ads', kind: 'ad', clips: [clip('q')] }]; c.graphics = []; c.inputs = [];
  c.events = [{ time: '09:00:00', days: [], action: 'block', ref: 'B' }, { time: '11:00:00', days: [5], action: 'block', ref: 'B' }];
  let n = P.nextFixed(c, { listId: 'thu' }, now); assert.deepEqual([n.label, n.at], ['Friday', at(25, 6)]);
  c.events.push({ time: '10:30:00', days: [4], action: 'block', ref: 'B' });
  n = P.nextFixed(c, { listId: 'thu' }, now); assert.deepEqual([n.label, n.at], ['Ads', at(24, 10, 30)]);
  c.playlists[0].items.push({ id: 'ib', type: 'block', blockId: 'B' });
  n = P.nextFixed(c, { listId: 'thu', playing: true, entryId: 't2', cursor: 't2', remaining: 30, position: 30 }, now);
  assert.deepEqual([n.label, n.at], ['Ads', now + 30000]);
});

test('at the end: play again, go to the next playlist with something to play, or stop', () => {
  const c = id => ({ id, type: 'file', title: id, path: id, info: { duration: 5 } }), now = new Date(2026, 0, 1, 12).getTime();
  const make = (one, two = {}) => new Automation({ activeId: 'a', playlists: [{ id: 'a', items: [c('a1'), c('a2')], ...one }, { id: 'e', items: [] }, { id: 'b', items: [c('b1')], ...two }] });
  const go = (x, n) => { const o = []; for (let i = 0; i < n; i++) { const p = x.plan(now); if (!p) { o.push('-'); break; } o.push(p.clip.title); p.commit(); } return o.join(); };
  assert.equal(go(make({ loop: true }), 4), 'a1,a2,a1,a2');
  const x = make({ loop: false }, { loop: false }); assert.equal(go(x, 5), 'a1,a2,b1,a1,a2'); assert.equal(x.listId, 'a');
  const y = make({ loop: false }, { loop: true }); assert.equal(go(y, 5), 'a1,a2,b1,b1,b1'); assert.equal(y.listId, 'b');
  assert.equal(go(make({ loop: false, next: false }), 5), 'a1,a2,-');
  const z = make({ loop: false }); z.plan(now).commit(); z.plan(now).commit(); z.plan(now); assert.equal(z.listId, 'a', 'looking ahead must not switch');
  assert.equal(go(new Automation({ activeId: 'a', playlists: [{ id: 'a', loop: false, items: [c('a1')] }] }), 3), 'a1,-');
});

test('dragging puts the picked items where the line shows', () => {
  const l = [...'abcde'].map(id => ({ id })), go = (pick, i) => P.moveTo(l, new Set(pick), i).map(x => x.id).join('');
  assert.equal(go('a', 5), 'bcdea'); assert.equal(go('e', 0), 'eabcd'); assert.equal(go('b', 4), 'acdbe'); assert.equal(go('b', 1), 'abcde'); assert.equal(go('b', 2), 'abcde');
  assert.equal(go('ad', 3), 'bcade'); assert.equal(go('bd', 0), 'bdace'); assert.equal(go('abcde', 2), 'abcde');
});

test('a fixed start cuts what is before it, and the times after it follow from there', () => {
  const c = (id, x) => ({ id, type: 'file', info: { duration: 600 }, ...x }), at = (hh, m, s = 0) => new Date(2026, 0, 1, hh, m, s).getTime();
  const go = items => P.planTimes({ items, blocks: [], loop: false }, { start: at(6, 0) }, at(3, 0));
  let p = go([c('a'), c('b'), c('n', { startAt: '06:15:00' }), c('z')]);
  assert.equal(p.get('b').end, at(6, 15)); assert.equal(p.get('n').at, at(6, 15)); assert.equal(p.get('n').cut, 300); assert.equal(p.get('z').at, at(6, 25));
  p = go([c('a'), c('b'), c('n', { startAt: '06:05:00' })]); assert.equal(p.get('a').end, at(6, 5)); assert.equal(p.get('b').lost, true);
  p = go([c('a'), c('n', { startAt: '06:20:00' })]); assert.equal(p.get('n').gap, 600);
  p = go([c('a'), c('n', { startAt: '06:05:00', startMode: 'soft' })]); assert.equal(p.get('n').at, at(6, 10)); assert.equal(p.get('n').cut, 0);
});
