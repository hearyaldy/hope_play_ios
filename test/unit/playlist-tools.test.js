'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const { PlaylistBackups, inspectMedia } = require('../../src/main/playlist-tools');
const { fillDay, dayCoverage, playlistSummary } = require('../../src/ui/plan');
const date = '2027-01-02';
test('summary counts enabled rows and finds only shared scheduled starts', () => {
  const current = list([clip(20, { in: 5 }), clip(120, { disabled: true }), { type: 'live', duration: 5 },
    { type: 'block', blockId: 'b' }]);
  const weekly = { id: 'weekly', days: [6], startAt: '6:00' };
  const candidates = [current, weekly, { ...weekly, days: [] }, { ...weekly, days: [0] },
    { ...weekly, startAt: '06:00:01' }, list([]), { ...list([clip(2)]), fromDate: '2027-01-09', toDate: '2027-01-09' }];
  const summary = playlistSummary(current, candidates, [{ id: 'b', clips: [clip(10)] }]);
  assert.deepEqual(summary, { seconds: 30, enabled: 3, skipped: 1, live: 1, breaks: 1, loop: undefined, conflicts: [weekly] });
});
let id = 0;
const uid = () => 'test-' + (++id);
const clip = (seconds, extra = {}) => ({ type: 'file', id: uid(), path: 'file.mp4', info: { duration: seconds }, ...extra });
const list = items => ({ id: uid(), name: 'Morning', startAt: '06:00:00', days: [6], fromDate: date, toDate: date, clock: true, items });

test('auto-fill inserts before fixed starts and across midnight without changing source media', () => {
  const a = clip(300), b = clip(85500, { startAt: '06:10:00' });
  const l = list([a, b]), source = clip(400);
  const x = dayCoverage(l, [], date);
  assert.equal(x.short, 600);
  assert.deepEqual(x.gaps.map(g => g.before), [1, 2]);
  const plan = fillDay(l, [], date, [source], true, uid);
  assert.equal(plan.coverage.short, 0);
  assert.equal(plan.coverage.over, 0);
  assert.equal(plan.coverage.cuts, 0);
  assert.equal(plan.items[2], b);
  assert.equal(plan.added[0].out, 300);
  assert.equal(plan.added[1].out, 300);
  assert.notEqual(plan.added[0].id, plan.added[1].id);
  assert.equal(source.out, undefined);
  assert.deepEqual(l.items, [a, b]);
});
test('auto-fill handles limited sources, stills, disabled items, blocks and invalid schedules', () => {
  const l = list([{ type: 'block', blockId: 'b' }, clip(300, { disabled: true })]);
  const blocks = [{ id: 'b', clips: [clip(86385)] }];
  const picture = clip(0, { duration: 10, info: { image: true } });
  const plan = fillDay(l, blocks, date, [picture], false, uid);
  assert.equal(plan.coverage.short, 5);
  assert.equal(fillDay(l, blocks, date, [picture], true, uid).added[1].duration, 5);
  assert.equal(fillDay(l, blocks, date, [clip(0)], true, uid).added.length, 0);
  assert.equal(fillDay(l, blocks, date, [picture], true, uid, 1).added.length, 1);
  assert.throws(() => fillDay(l, [], date, [picture], true, uid));
  assert.throws(() => fillDay(list([clip(20, { loopGroup: 'g' })]), [], date, [], false, uid));
  assert.throws(() => fillDay(list([clip(500),clip(100,{startAt:'06:01:00'})]), [], date, [], false, uid));
});
test('backups persist and recover a detached copy, preserving blocks and enforcing retention', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hope-versions-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const errors = [], store = new PlaylistBackups(root, e => errors.push(e), 2);
  const l = list([clip(100), { id: 'break', type: 'block', blockId: 'b' }]);
  const c = { name: 'Test', id: 'channel', targets: [{ key: 'secret' }], playlists: [l], blocks: [{ id: 'b', clips: [clip(10)] }] };
  for (const name of ['First', 'Second', 'Third']) store.save({ ...c, playlists: [{ ...l, name }] });
  await store.pending;
  const restarted = new PlaylistBackups(root, e => errors.push(e)), versions = await restarted.versions(c.id);
  assert.deepEqual(errors, []);
  assert.equal(versions.length, 2);
  assert.deepEqual(await restarted.versions('other'), []);
  assert.equal((await restarted.read(c.id, versions[0].token))[0].name, 'Third');
  const recovered = await restarted.read(c.id, versions[0].token, 0);
  assert.deepEqual(recovered.list.days, []);
  assert.equal(recovered.list.fromDate, undefined);
  assert.notEqual(recovered.list.id, l.id);
  assert.equal(recovered.list.items[1].blockId, recovered.blocks[0].id);
  assert.notEqual(recovered.blocks[0].id, 'b');
  await assert.rejects(restarted.read(c.id, '../playout.json'));
});
test('health scan reports missing paths once', async () => {
  const reports = await inspectMedia('', ['missing-hope-test-file.mp4', 'missing-hope-test-file.mp4']);
  assert.equal(reports.length, 1);
  assert.match(reports[0].error, /Missing/);
});
