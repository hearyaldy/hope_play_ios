'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), net = require('node:net');
const { outlook, forecast, gapsByDay } = require('../../src/main/outlook');
const { Session } = require('../../src/main/session');
const { preflight, reachable, folderProblem } = require('../../src/main/preflight');
const HOUR = 3600;
const at = (d, h, m = 0) => new Date(2027, 0, d, h, m).getTime();           // 1 January 2027 is a Friday
let n = 0;
const clip = (seconds, extra = {}) => ({ id: 'c' + ++n, type: 'file', title: 'Clip ' + n, path: 'X:\\' + n + '.mp4', info: { duration: seconds, hasVideo: true }, ...extra });
const dated = (d, items, extra = {}) => ({ id: 'day' + d, name: 'Day ' + d, days: [new Date(2027, 0, d).getDay()], fromDate: '2027-01-0' + d, toDate: '2027-01-0' + d, startAt: '06:00:00', clock: true, loop: false, next: false, items, ...extra });
const hours = days => days.map(x => [x.day, ...x.gaps.map(g => [new Date(g.from).getHours(), (g.to - g.from) / 3600000])]);
const playing = (listId, extra = {}) => ({ playing: true, listId, cursor: null, cursorIndex: 0, insert: [], selection: [], resume: null, join: true, aired: new Map(), current: null, remaining: 0, ...extra });

test('full days have no gaps, and a short tomorrow is found', () => {
  const now = at(1, 12), full = [dated(1, [clip(24 * HOUR)]), dated(2, [clip(24 * HOUR)])];
  assert.deepEqual(outlook({ playlists: full }, playing('day1'), true, now), []);
  const short = [dated(1, [clip(24 * HOUR)]), dated(2, [clip(10 * HOUR)])];
  assert.deepEqual(hours(outlook({ playlists: short }, playing('day1'), true, now)), [['Tomorrow', [16, 8]]]);
  short[1].loop = true;
  assert.deepEqual(outlook({ playlists: short }, playing('day1'), true, now), []);
});
test('a missing or empty tomorrow leaves the channel stopped', () => {
  const now = at(1, 12), day1 = dated(1, [clip(24 * HOUR)]);
  for (const lists of [[day1], [day1, dated(2, [])]]) assert.deepEqual(hours(outlook({ playlists: lists }, playing('day1'), true, now)), [['Tomorrow', [6, 18]]]);
  const c = { playlists: [day1, { id: 'manual', items: [clip(60)], loop: true, days: [] }], events: [{ action: 'play', time: '09:00:00' }] };
  assert.deepEqual(hours(outlook(c, playing('day1'), true, now)), [['Tomorrow', [6, 3], [9, 15]].slice(0, 2)]);
});
test('a gap before a fixed start counts, filler covers it', () => {
  const now = at(1, 12), lists = [dated(1, [clip(24 * HOUR)]), dated(2, [clip(2 * HOUR), clip(22 * HOUR, { startAt: '09:00:00' })])];
  assert.deepEqual(hours(outlook({ playlists: lists }, playing('day1'), true, now)), [['Tomorrow', [8, 1]]]);
  assert.deepEqual(outlook({ playlists: lists, filler: { enabled: true, clips: [clip(600)] } }, playing('day1'), true, now), []);
});
test('only channels that are on air or scheduled are judged, and today only while playing', () => {
  const now = at(1, 12);
  assert.deepEqual(outlook({ playlists: [{ id: 'a', items: [], days: [] }] }, null, false, now), []);
  const lists = [dated(1, [clip(1 * HOUR)]), dated(2, [clip(24 * HOUR)])];
  assert.ok(!outlook({ playlists: lists }, null, false, now).some(x => x.day === 'Today'));
  assert.ok(outlook({ playlists: lists }, playing('day1'), true, now).some(x => x.day === 'Today'));
});
test('the forecast starts from the clip on air and leaves the state alone', () => {
  const now = at(1, 12), a = clip(HOUR), b = clip(HOUR), c = { playlists: [{ id: 'l', items: [a, b], loop: false, next: false }] };
  const state = playing('l', { cursor: a.id, join: false, remaining: 600, current: { kind: 'main', entryId: a.id, position: 3000 } });
  const f = forecast(c, state, now);
  assert.deepEqual(f.starts.map(s => [s.title, s.at - now]), [[b.title, 600000]]);
  assert.deepEqual(f.gaps, [{ from: now + 4200000, to: at(3, 0) }]);
  assert.equal(state.cursor, a.id);
  assert.equal(state.aired.size, 0);
});
test('a live input without an end is not called a gap', () => {
  const now = at(1, 12), c = { playlists: [{ id: 'l', items: [clip(HOUR)], loop: false, next: false }], inputs: [{ id: 'cam', name: 'Cam' }], events: [{ action: 'live', ref: 'cam', time: '12:30:00' }] };
  assert.deepEqual(outlook(c, playing('l'), true, now), []);
});
test('two days of short items are forecast quickly', () => {
  const items = Array.from({ length: 1000 }, () => clip(20)), t = process.hrtime.bigint();
  const f = forecast({ playlists: [{ id: 'l', items, loop: true }] }, playing('l'), at(1, 0));
  assert.equal(f.starts.length, 8640);
  assert.ok(Number(process.hrtime.bigint() - t) / 1e6 < 1500, 'took ' + Number(process.hrtime.bigint() - t) / 1e6 + ' ms');
});
test('gaps are split at midnight and tiny ones are ignored', () => {
  assert.deepEqual(hours(gapsByDay([{ from: at(1, 23), to: at(2, 1) }, { from: at(2, 5), to: at(2, 5) + 9000 }], at(1, 12))), [['Today', [23, 1]], ['Tomorrow', [0, 1]]]);
});

const temp = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'hope-safety-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
test('an interrupted session is told from a normal close', t => {
  const dir = temp(t), live = { onAir: true, playing: true, listId: 'l', cursor: 'a' };
  let s = new Session(dir);
  assert.equal(s.pending.size, 0);
  s.update('one', live); s.update('two', { ...live, onAir: false });
  s = new Session(dir);                                                         // no end(): it crashed
  assert.deepEqual([...s.pending.keys()], ['one']);
  assert.deepEqual(s.pending.get('one'), live);
  s.update('one', { ...live, onAir: false });                                   // still off air, waiting for the answer
  s = new Session(dir);
  assert.equal(s.pending.size, 1, 'a second crash before the answer keeps the question');
  s.update('one', live); assert.equal(s.pending.size, 0);
  s.end(); s.update('one', { ...live, cursor: 'b' });
  assert.equal(new Session(dir).pending.size, 0);
});
test('staying off air is remembered, and crashing straight after recovery is noticed', t => {
  const dir = temp(t), live = { onAir: true, playing: true };
  let s = new Session(dir); s.update('one', live);
  s = new Session(dir); s.settle();
  assert.equal(new Session(dir).pending.size, 0);
  s = new Session(dir); s.update('one', live); s = new Session(dir); assert.equal(s.looping, false);
  s.recovered(); s.update('one', { ...live, cursor: 'x' });
  s = new Session(dir); assert.equal(s.looping, true);
  fs.writeFileSync(path.join(dir, 'session.json'), '{"clean":');
  assert.equal(new Session(dir).pending.size, 0);
});

const good = { ffmpeg: 'ffmpeg', ffprobe: 'missing-ffprobe', gpu: { encoders: ['h264_nvenc'] } };
const texts = (issues, level) => issues.filter(x => x.level === level).map(x => x.text);
test('preflight finds target problems without showing keys', async t => {
  const dir = temp(t), server = net.createServer(s => s.end()); await new Promise(r => server.listen(0, '127.0.0.1', r)); t.after(() => server.close());
  const up = `rtmp://127.0.0.1:${server.address().port}/live`;
  assert.equal(await reachable(up), true);
  const targets = [{ type: 'rtmp', name: 'Good', url: up, key: 'secretkey1' }, { type: 'rtmp', name: 'Twice', url: up + '/', key: 'secretkey1' }, { type: 'rtmp', name: 'No key', url: up },
    { type: 'rtmp', name: 'Down', url: 'rtmp://127.0.0.1:1/live', key: 'secretkey2' }, { type: 'file', name: 'Drive', url: process.platform === 'win32' ? 'Q:\\none\\here' : '/Volumes/none-here/clip' }, { type: 'file', name: 'Later', url: path.join(dir, 'made', 'later') }, { type: 'srt', name: 'Off', url: '', enabled: false }];
  const issues = await preflight({ targets, encode: { codec: 'h264_nvenc', videoKbps: 1, audioKbps: 1 } }, { ...good, forecast: { starts: [], gaps: [], until: 0 }, others: [{ name: 'Other', targets: [{ type: 'rtmp', url: up }] }] });
  const errors = texts(issues, 'error');
  assert.ok(errors.some(x => /^Twice: another target/.test(x)));
  assert.ok(errors.some(x => /^No key: Other is already on air/.test(x)));
  assert.ok(errors.some(x => /^Down: the server does not answer/.test(x)));
  assert.ok(errors.some(x => /^Drive: the recording folder (is on a drive that is not available|cannot be written to)/.test(x)));
  assert.ok(errors.some(x => /^Nothing to play/.test(x)));
  assert.ok(texts(issues, 'warn').some(x => /^No key: no stream key/.test(x)));
  assert.ok(!issues.some(x => /^(Good|Later|Off)/.test(x.text)));
  assert.ok(!JSON.stringify(issues).includes('secretkey'));
  assert.equal(fs.existsSync(path.join(dir, 'made')), false);
  assert.equal(await folderProblem(dir), '');
  assert.ok((await preflight({ targets: [] }, { ...good, forecast: { starts: [], gaps: [], until: 0 } })).some(x => x.text === 'No enabled target'));
});
test('preflight checks what plays first more strictly than what plays later', async () => {
  const now = at(1, 12), a = clip(HOUR), b = clip(HOUR), far = clip(30 * HOUR), c = { playlists: [{ id: 'l', items: [a, b, clip(10 * HOUR), far], loop: false, next: false }] };
  const issues = await preflight(c, { ...good, now, forecast: forecast(c, null, now) });
  assert.ok(texts(issues, 'error').some(x => x.includes(a.title) && x.includes('Missing')));
  assert.equal(issues.find(x => x.text.includes(b.title)).level, 'warn');
  assert.equal(issues.find(x => x.text.includes(b.title)).itemId, b.id);
  assert.ok(texts(issues, 'warn').some(x => /after the next 4 hours/.test(x)));
  const short = { playlists: [{ id: 'l', items: [a], loop: false, next: false }] };
  assert.ok(texts(await preflight(short, { ...good, now, forecast: forecast(short, null, now) }), 'warn').some(x => x.startsWith('Nothing to play from 13:00:00')));
  assert.deepEqual(issues.map(x => x.level), [...issues].map(x => x.level).sort((x, y) => ['error', 'warn', 'note'].indexOf(x) - ['error', 'warn', 'note'].indexOf(y)));
});
