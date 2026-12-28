'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { timedOn, automaticOn, titleOf, isProgramme, usesProgrammes } = require('../../src/engine/overlays');
const { Automation } = require('../../src/engine/automation');
const { Channel } = require('../../src/engine/channel');
const { adaptGraphic } = require('../../src/main/graphic-files');
const CG = require('../../src/cg/draw');
const at = (d, h, m = 0, s = 0) => new Date(2027, 0, d, h, m, s).getTime();   // 1 January 2027 is a Friday

test('a timed overlay repeats inside its window', () => {
  const g = { trigger: 'timed', from: '18:00', to: '22:00', every: 15, show: 20 };
  for (const [time, on] of [[at(1, 17, 59, 59), false], [at(1, 18), true], [at(1, 18, 0, 19), true], [at(1, 18, 0, 20), false], [at(1, 18, 15), true], [at(1, 21, 45, 5), true], [at(1, 22), false]]) assert.equal(timedOn(g, time), on, new Date(time).toString());
  assert.equal(timedOn({ ...g, every: 0 }, at(1, 20, 7, 33)), true);
  assert.equal(timedOn({}, at(1, 3)), true);
});
test('a window past midnight belongs to the day and date it began', () => {
  const g = { from: '23:00', to: '01:00', every: 0, days: [5] };
  assert.equal(timedOn(g, at(1, 23, 30)), true);
  assert.equal(timedOn(g, at(2, 0, 30)), true);
  assert.equal(timedOn(g, at(2, 1)), false);
  assert.equal(timedOn(g, at(2, 23, 30)), false);
  assert.equal(timedOn(g, at(1, 0, 30)), false);
  const dated = { from: '23:00', to: '01:00', fromDate: '2027-01-01', toDate: '2027-01-01' };
  assert.deepEqual([at(1, 0, 30), at(1, 23), at(2, 0, 59), at(2, 23)].map(t => timedOn(dated, t)), [false, true, true, false]);
});
test('an announcement shows before the end of a long enough programme', () => {
  const g = { trigger: 'end', before: 60, show: 10, minLength: 5, elements: [{ runs: [{ text: '{next-programme}' }] }] };
  const on = (left, extra = {}, next = true) => automaticOn(g, { now: 0, next, clip: { kind: 'main', ad: false, played: 0, left, length: 1800, ...extra } });
  assert.deepEqual([61, 60, 51, 50, 5].map(x => on(x)), [false, true, true, false, false]);
  assert.equal(on(55, { length: 120 }), false);
  assert.equal(on(55, { ad: true }), false);
  assert.equal(on(55, { kind: 'filler' }), false);
  assert.equal(on(55, {}, false), false, 'nothing to announce');
  assert.equal(automaticOn({ trigger: 'end', before: 60, show: 10 }, { now: 0, next: false, clip: { kind: 'main', left: 55, length: 100 } }), true);
});
test('a removed title never becomes another name', () => {
  const g = { titles: [{ id: 'a', line1: 'Ann' }, { id: 'b', line1: 'Bo', line2: 'Host' }] };
  assert.equal(titleOf(g).line1, 'Ann');
  assert.deepEqual(titleOf(g, 'b'), { line1: 'Bo', line2: 'Host', line3: '' });
  assert.equal(titleOf(g, 'gone'), null);
  assert.equal(titleOf({}, 'a'), null);
});
test('coming programmes leave out ads, promos, filler and the rest of a clip', () => {
  const file = (id, x = {}) => ({ id, type: 'file', title: id, info: { duration: 60 }, ...x });
  const a = new Automation({ playlists: [{ id: 'l', items: [file('one'), file('promo', { category: 'Promo' }), { id: 'x', type: 'block', blockId: 'ads' }, file('two'), file('spot', { isAd: true }), file('three')], loop: false, next: false }], blocks: [{ id: 'ads', kind: 'ad', clips: [file('ad1'), file('ad2')] }] });
  a.plan(at(1, 12)).commit();
  const full = a.project(at(1, 12), 60, { kind: 'main', entryId: a.cursor, position: 0 }, { full: true, steps: 400, enough: r => r.filter(isProgramme).length >= 2 });
  assert.deepEqual(full.starts.filter(isProgramme).map(x => [x.title, x.at - at(1, 12)]), [['two', 240000], ['three', 360000]]);
});
test('title and programme values are drawn', () => {
  const data = { date: new Date(), line1: 'Ann', programmes: [{ title: 'News', at: at(1, 20) }, { title: 'Film', at: at(1, 20, 30) }] };
  assert.equal(CG.fill('{line1}/{line2}', data), 'Ann/');
  assert.equal(CG.fill('{next-programme-time} {next-programme}', data), '20:00 News');
  assert.equal(CG.fill('{programmes}', data), '20:00  News\n20:30  Film');
  assert.equal(CG.fill('{next-programme}', { date: new Date() }), '');
  assert.equal(usesProgrammes({ elements: [{ runs: [{ text: '{programmes}' }] }] }), true);
  assert.equal(usesProgrammes({ elements: [{ runs: [{ text: '{next}' }] }, { type: 'shape' }] }), false);
});
function channel(graphics) {
  const sent = [], logs = [];
  const c = Object.create(Channel.prototype);
  Object.assign(c, { cfg: { graphics }, fmt: { w: 16, h: 16, num: 25, den: 1 }, gfx: new Map(), manual: new Map(), manualEnd: new Map(), titles: new Map(), programmes: [], wanted: '', frame: 0, cur: null, live: null, send: m => sent.push(m), log: (l, t) => logs.push(t), caption() {} });
  c.go = () => { c.frame++; c.compose(null); for (const s of c.gfx.values()) s.layers.set('x', {}); return c.gfx.get('g'); };
  return { c, sent, logs };
}
test('a new title waits for the old one to fade out', () => {
  const { c, sent, logs } = channel([{ id: 'g', name: 'Names', fade: .2, titles: [{ id: 'a', line1: 'Ann' }, { id: 'b', line1: 'Bo' }] }]);
  c.showGraphic('g', true, { title: 'a' });
  for (let i = 0; i < 10; i++) c.go();
  assert.equal(c.gfx.get('g').level, 1);
  c.showGraphic('g', true, { title: 'b' });
  let s = c.go(); assert.equal(s.values.line1, 'Ann'); assert.ok(s.level < 1);
  for (let i = 0; i < 12; i++) s = c.go();
  assert.equal(s.values.line1, 'Bo'); assert.equal(s.level, 1);
  assert.deepEqual(sent.map(m => m.values.g?.line1), ['Ann', undefined, 'Bo']);
  c.showGraphic('g', false); c.showGraphic('g', true, { title: 'gone' });
  assert.equal(c.manual.get('g'), false); assert.equal(logs.length, 1);
});
test('a timed Show ends by itself, and Hide ends only this showing of an automatic graphic', () => {
  const g = { id: 'g', name: 'G', trigger: 'timed', every: 10, show: 30 }, { c } = channel([g]);
  const manual = { ...g, trigger: 'manual' }; c.cfg.graphics = [manual];
  c.showGraphic('g', true, { seconds: 5 });
  assert.equal(c.graphicOn(manual, Date.now()), true);
  assert.equal(c.graphicOn(manual, Date.now() + 6000), false);
  c.cfg.graphics = [g];
  assert.equal(c.graphicOn(g, at(1, 12, 0, 5)), true);
  c.showGraphic('g', false);
  assert.equal(c.graphicOn(g, at(1, 12, 0, 6)), false);
  assert.equal(c.graphicOn(g, at(1, 12, 1)), false);
  assert.equal(c.graphicOn(g, at(1, 12, 10)), true);
});
test('a graphic placed on a clip shows at its moment, with its own title', () => {
  const g = { id: 'g', name: 'Names', fade: 0, trigger: 'manual', hideInAds: true, titles: [{ id: 'a', line1: 'Ann' }, { id: 'b', line1: 'Bo' }] }, { c, sent } = channel([g]);
  const item = { clipGraphics: [{ id: '1', graphic: 'g', title: 'b', at: 20, seconds: 5 }, { id: '2', graphic: 'g', title: 'gone', at: 40, seconds: 5 }] };
  // Trimmed to start at 10 s, and resumed 4 s into that.
  const play = () => { c.cur = { plan: { kind: 'main', ad: true, offset: 4, clip: { in: 10 }, entry: { item } }, src: { played: 0, remaining: 60, span: 60 } }; }, to = t => { c.cur.src.played = (t - 14) * 25; };
  play(); const on = t => { to(t); return c.graphicOn(g); };
  assert.deepEqual([14, 19.9, 20, 24.9, 25, 41].map(on), [false, false, true, true, false, false]);
  to(21); c.go(); c.go(); assert.equal(sent.at(-1).values.g.line1, 'Bo');
  c.showGraphic('g', false);                                          // Hide ends this showing, and the next time it is back
  assert.equal(on(22), false); play(); assert.equal(on(22), true);
  c.showGraphic('g', true, { title: 'a' }); c.go(); c.go(); c.go(); assert.equal(c.gfx.get('g').values.line1, 'Ann');   // by hand comes first
  c.manual.clear();
  item.graphicsOverride = false; assert.equal(on(22), false); item.graphicsOverride = { g: false }; assert.equal(on(22), false); delete item.graphicsOverride;
  c.cur.plan.kind = 'filler'; assert.equal(on(22), false);
  c.live = { item: { ...item, joined: 15 }, startedAt: Date.now() - 6000 }; assert.equal(c.graphicOn(g), true);
  c.live.startedAt = Date.now() - 1000; assert.equal(c.graphicOn(g), false);
});
test('a copy has its own IDs and the size of its channel', () => {
  const g = { id: 'g', titles: [{ id: 't', line1: 'Ann' }], elements: [{ id: 'e', x: 192, y: 108, w: 960, h: 540, size: 54, runs: [{ text: 'x' }] }] };
  const x = adaptGraphic(structuredClone(g), { width: 1920, height: 1080 }, { width: 1280, height: 720 });
  assert.deepEqual([x.elements[0].x, x.elements[0].h, x.elements[0].size], [128, 360, 36]);
  assert.ok(x.id !== 'g' && x.elements[0].id !== 'e' && x.titles[0].id !== 't'); assert.equal(x.titles[0].line1, 'Ann');
});
