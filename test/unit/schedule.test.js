'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { fillDay, dayCoverage } = require('../../src/ui/plan');
const { planDate, patternDates, scheduledPlays, listRepeats, planCopies, makeTemplate, addDays } = require('../../src/ui/schedule');
let n = 0;
const uid = () => 'id-' + (++n);
const HOUR = 3600;
const clip = (file, seconds, extra = {}) => ({ type: 'file', id: uid(), title: file, path: 'C:\\Media\\' + file, info: { duration: seconds, hasVideo: true }, ...extra });
const day = (date, items, extra = {}) => ({ id: uid(), name: date, fromDate: date, toDate: date, days: [new Date(date + 'T12:00:00').getDay()], startAt: '06:00:00', loop: true, clock: true, items, ...extra });

test('patterns pick weekdays every week or every other week', () => {
  // 1 January 2027 is a Friday.
  assert.deepEqual(patternDates({ from: '2027-01-01', to: '2027-01-17', days: [0, 5] }), ['2027-01-01', '2027-01-03', '2027-01-08', '2027-01-10', '2027-01-15', '2027-01-17']);
  assert.deepEqual(patternDates({ from: '2027-01-01', to: '2027-01-31', days: [5], every: 2 }), ['2027-01-01', '2027-01-15', '2027-01-29']);
  assert.deepEqual(patternDates({ from: '2027-01-10', to: '2027-01-01', days: [5] }), []);
  assert.equal(patternDates({ from: '2028-01-01', to: '2028-12-31', days: [0, 1, 2, 3, 4, 5, 6] }).length, 366);
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});
test('a playlist is judged on its date, next weekday, or today', () => {
  assert.equal(planDate({ fromDate: '2027-02-02' }, '2027-01-01'), '2027-02-02');
  assert.equal(planDate({ days: [0] }, '2027-01-01'), '2027-01-03');
  assert.equal(planDate({ days: [] }, '2027-01-01'), '2027-01-01');
});
test('repeats are found inside a day and across days, but not for ads or stills', () => {
  const one = day('2027-01-01', [clip('a.mp4', HOUR), clip('b.mp4', HOUR), clip('A.MP4', HOUR), clip('ad.mp4', 30, { isAd: true }), clip('ad.mp4', 30, { isAd: true }),
    clip('still.png', 10, { info: { image: true } }), clip('still.png', 10, { info: { image: true } })]);
  const two = day('2027-01-02', [clip('b.mp4', HOUR)]);
  const lists = [one, two];
  assert.deepEqual(listRepeats(one, one.fromDate, lists, [], 2).map(r => r.title), ['a.mp4', 'A.MP4']);
  assert.equal(listRepeats(one, one.fromDate, lists, [], 1).length, 0);          // exactly one hour apart is allowed
  assert.equal(listRepeats(two, two.fromDate, lists, [], 22).length, 0);         // ends 08:00, starts 06:00: 22 hours
  const across = listRepeats(two, two.fromDate, lists, [], 23);
  assert.equal(across.length, 1);
  assert.equal(across[0].other.list, one);
  assert.equal(listRepeats(one, one.fromDate, lists, [], 0).length, 0);
});
test('repeats look inside blocks and respect takeovers and scheduling priority', () => {
  const blocks = [{ id: 'show', kind: 'block', clips: [clip('a.mp4', HOUR), clip('b.mp4', HOUR)] }, { id: 'ads', kind: 'ad', clips: [clip('a.mp4', 30)] }];
  const morning = day('2027-01-01', [{ id: 'x', type: 'block', blockId: 'show' }, { id: 'y', type: 'block', blockId: 'ads' }, clip('late.mp4', HOUR)]);
  const evening = day('2027-01-01', [clip('late.mp4', HOUR)], { startAt: '07:30:00' });
  const plays = scheduledPlays([morning, evening], blocks, '2027-01-01', '2027-01-01');
  assert.deepEqual(plays.map(p => p.title), ['a.mp4', 'b.mp4', 'late.mp4']);
  assert.equal(plays[1].end, plays[2].start);
  const weekly = { id: 'w', days: [5], startAt: '06:00', items: [clip('w.mp4', 60)] }, empty = day('2027-01-01', []);
  assert.deepEqual(scheduledPlays([morning, weekly, empty], blocks, '2027-01-01', '2027-01-01').map(p => p.title), ['a.mp4', 'b.mp4', 'late.mp4']);
  assert.equal(listRepeats(weekly, '2027-01-01', [morning, weekly], blocks, 5).length, 0);
});
test('auto-fill keeps the same file apart, here and on the day before', () => {
  const list = day('2027-01-02', [clip('fixed.mp4', 21 * HOUR)]);
  const pool = ['a.mp4', 'b.mp4', 'c.mp4'].map(f => clip(f, HOUR / 2));
  const free = fillDay(list, [], list.fromDate, pool, true, uid);
  assert.deepEqual(free.added.map(i => i.title), ['a.mp4', 'b.mp4', 'c.mp4', 'a.mp4', 'b.mp4', 'c.mp4']);
  assert.equal(free.avoided, 0);
  const spaced = fillDay(list, [], list.fromDate, pool, true, uid, 2000, { hours: 1, plays: [] });
  assert.equal(spaced.added.length, 6);                                          // three half hours: exactly an hour apart
  const tight = fillDay(list, [], list.fromDate, pool, true, uid, 2000, { hours: 2, plays: [] });
  assert.equal(tight.added.length, 3);
  assert.equal(tight.avoided, 1);
  assert.equal(tight.coverage.short, 1.5 * HOUR);
  const day1 = day('2027-01-01', [clip('x.mp4', 23 * HOUR), clip('a.mp4', HOUR)]);
  const other = fillDay(list, [], list.fromDate, pool, false, uid, 2000, { hours: 48, plays: scheduledPlays([day1], [], '2027-01-01', '2027-01-01') });
  assert.deepEqual(other.added.map(i => i.title), ['b.mp4', 'c.mp4']);
  const after = { ...list, items: other.items };
  assert.equal(listRepeats(after, after.fromDate, [day1, after], [], 48).length, 0);
});
const copy = x => planCopies({ blocks: [], playlists: [], makeId: uid, name: d => 'Day ' + d, group: 'G', groupId: 'g', ...x });
test('copies fill empty days, keep or replace full ones, and never touch the source or the playing day', () => {
  const source = day('2027-01-01', [clip('a.mp4', 60, { loopGroup: 'L' }), clip('b.mp4', 60, { loopGroup: 'L' })], { switchMode: 'after', loop: false, next: true });
  const empty = day('2027-01-02', [], { name: 'Empty' }), full = day('2027-01-03', [clip('old.mp4', 60)]), playing = day('2027-01-04', [clip('live.mp4', 60)]);
  const evening = day('2027-01-05', [clip('eve.mp4', 60)], { startAt: '18:00:00' });
  const playlists = [source, empty, full, playing, evening], before = structuredClone(playlists);
  const dates = ['2027-01-05', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05'];
  const kept = copy({ playlists, source, dates, playingId: playing.id });
  assert.deepEqual([kept.added, kept.filled, kept.replaced, kept.kept, kept.busy], [['2027-01-05'], ['2027-01-02'], [], ['2027-01-03'], ['2027-01-01', '2027-01-04']]);
  assert.equal(kept.changed, 2);
  assert.equal(kept.playlists[1].id, empty.id);
  assert.equal(kept.playlists[1].name, 'Empty');
  assert.equal(kept.playlists[2], full);
  assert.equal(kept.playlists[4], evening);                                      // another start time is not in the way
  const added = kept.playlists.at(-1);
  assert.deepEqual([added.name, added.startAt, added.switchMode, added.loop, added.next, added.days, added.clock], ['Day 2027-01-05', '06:00:00', 'after', false, true, [2], true]);
  assert.equal(added.items[0].loopGroup, added.items[1].loopGroup);
  assert.notEqual(added.items[0].loopGroup, 'L');
  assert.notEqual(added.items[0].id, source.items[0].id);
  const replaced = copy({ playlists, source, dates, playingId: playing.id, replace: true });
  assert.deepEqual(replaced.replaced, ['2027-01-03']);
  assert.equal(replaced.playlists[2].id, full.id);
  assert.equal(replaced.playlists[3], playing);
  assert.deepEqual(playlists, before);
});
test('templates are independent copies and bring back a deleted break', () => {
  const blocks = [{ id: 'b', name: 'Break', kind: 'ad', clips: [clip('ad.mp4', 30)] }, { id: 'unused', clips: [] }];
  const list = day('2027-01-01', [clip('a.mp4', 60), { id: 'x', type: 'block', blockId: 'b' }]);
  const t = makeTemplate(list, blocks, 'Weekday', 't');
  assert.equal(t.fromDate, undefined);
  assert.deepEqual(t.blocks.map(b => b.id), ['b']);
  list.items[0].title = 'changed'; blocks[0].name = 'New name';
  assert.equal(t.items[0].title, 'a.mp4');
  const same = copy({ source: t, dates: ['2027-01-08'], blocks });
  assert.equal(same.blocks, blocks);                                             // the channel's current break wins
  const back = copy({ source: t, dates: ['2027-01-08'], blocks: [] });
  assert.equal(back.blocks[0].name, 'Break');
  assert.equal(dayCoverage(back.playlists[0], back.blocks, '2027-01-08').used, 90000);
});
