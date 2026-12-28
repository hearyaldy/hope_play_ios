'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { groupData, restoreGroup } = require('../../src/main/playlist-groups');
const { Automation } = require('../../src/engine/automation');
const { playlistDates, nextFixed, dayCoverage } = require('../../src/ui/plan');

test('monthly and custom groups use inclusive calendar days', () => {
  const month = m => playlistDates({ what: 'month', month: m });
  assert.equal(month('2027-01').length, 31);
  assert.equal(month('2028-02').at(-1), '2028-02-29');
  assert.equal(month('2027-02').length, 28);
  assert.equal(playlistDates({ fromDate: '2027-01-01', toDate: '2027-01-30' }).length, 30);
  assert.deepEqual(playlistDates({ fromDate: '2026-12-31', toDate: '2027-01-01' }), ['2026-12-31', '2027-01-01']);
});
const daily = n => {
  const date = '2027-01-0' + n;
  return { id: date, name: date, days: [new Date(2027, 0, n).getDay()], startAt: '06:00:00',
    fromDate: date, toDate: date, loop: true, clock: true, items: [{ type: 'file', id: 'clip' + n, path: 'video.mp4', info: { duration: 600 } }] };
};
test('day coverage reports short, full, overfilled and interrupted days', () => {
  const l = daily(1), check = () => dayCoverage(l, [], l.fromDate);
  assert.equal(check().short, 85800);
  assert.equal(check().repeats, true);
  l.items[0].info.duration = 86400;
  assert.equal(check().short, 0);
  assert.equal(check().over, 0);
  l.items.push({ type: 'live', duration: 300 });
  assert.equal(check().over, 300);
  l.items[1].startAt = '05:00:00';
  assert.equal(check().cuts, 1);
  assert.equal(check().short, 3300);
  l.items[1].disabled = true;
  assert.equal(check().short, 0);
});
test('group round trip detaches file paths and remaps shared break references', () => {
  const lists = [daily(1), daily(2)];
  for (const l of lists) {
    l.file = 'original.mcpl';
    l.items.push({ type: 'block', id: 'break' + l.id, blockId: 'b' });
  }
  const saved = JSON.stringify(groupData('January', lists, [{ id: 'b', clips: [daily(3).items[0]] }, { id: 'unused' }]));
  const g = restoreGroup(JSON.parse(saved));
  assert.equal(g.blocks.length, 1);
  assert.deepEqual(g.playlists.map(l => l.fromDate), lists.map(l => l.fromDate));
  for (const l of g.playlists) {
    assert.equal(l.group, 'January');
    assert.equal(l.file, undefined);
    assert.equal(l.items[1].blockId, g.blocks[0].id);
    assert.notEqual(l.id, l.name);
  }
  assert.notEqual(g.playlists[0].groupId, restoreGroup(JSON.parse(saved)).playlists[0].groupId);
  assert.throws(() => restoreGroup({ ...JSON.parse(saved), blocks: [] }));
});
test('daily lists switch once, expire, and do not repeat next week', () => {
  const at = (n, hour = 6) => new Date(2027, 0, n, hour).getTime();
  const c = { playlists: [{ id: 'base', items: [] }, daily(1), daily(2), { ...daily(3), items: [] }] };
  const a = new Automation({ items: [] });
  a.setConfig(c, at(2, 5));
  assert.equal(a.listId, daily(1).id);
  assert.equal(a.due(at(2) - 1, at(2))[0].ref, daily(2).id);
  a.setList(daily(2).id);
  assert.equal(a.due(at(3) - 1, at(3))[0].action, 'stop');
  assert.equal(a.scheduledList(at(8)), null);
  assert.equal(nextFixed(c, { listId: 'base' }, at(-15)).at, at(1));
  assert.equal(nextFixed(c, { listId: 'base' }, at(8)), null);
});
