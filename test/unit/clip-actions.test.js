'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { Automation } = require('../../src/engine/automation');
const { Channel } = require('../../src/engine/channel');
const items = ['a','b','c','d'].map(id => ({ type: 'file', id, title: id, info: { duration: 60 } }));
const config = clips => ({ playlists: [{ id: 'one', items: clips, next: false }] });
function take(auto, bypass = false) {
  const p = auto.plan(Date.now(), bypass);
  p?.commit();
  return p?.clip.id;
}
test('playing a non-contiguous selection advances only on commit, then continues', () => {
  const a = new Automation(config(items));
  assert.ok(a.playSelected('one', ['c','a']));
  assert.equal(a.plan(Date.now()).clip.id, 'a');
  assert.deepEqual([take(a), take(a), take(a)], ['a','c','d']);
  a.playSelected('one', ['a','c']);
  a.jump('b');
  assert.equal(take(a), 'b');
  assert.equal(a.selection.length, 0);
});
test('clip loop repeats in playlist order and Next can bypass it', () => {
  const a = new Automation(config(items.map(i => ['a','c'].includes(i.id) ? { ...i, loopGroup: 'pair' } : i)));
  assert.deepEqual([take(a), take(a), take(a), take(a, true)], ['a','c','a','b']);
  a.setConfig(config(items.map(i => i.id === 'b' ? { ...i, loopGroup: 'solo' } : i)));
  assert.equal(take(a), 'b');
  a.setConfig(config(items));
  assert.equal(take(a), 'c');
});
test('bulk skip handles previous rows and the current clip without losing the next one', () => {
  const a = new Automation(config(items));
  a.playSelected('one', ['b','c','d']);
  assert.equal(take(a), 'b');
  a.setConfig(config(items.map(i => ({ ...i, disabled: i.id !== 'd' }))));
  assert.equal(take(a), 'd');
  const b = new Automation(config(items));
  take(b); take(b);
  b.setConfig(config(items.map(i => ({ ...i, disabled: ['a','b'].includes(i.id) }))));
  assert.equal(take(b), 'c');
});
test('captions and graphics overrides are scoped to the playing entry', () => {
  const channel = Object.create(Channel.prototype);
  const item = { graphicsOverride: false, captionsOverride: true };
  Object.assign(channel, { cfg: {}, manual: new Map(), manualEnd: new Map(), programmes: [], cur: { plan: { entry: { item } } } });
  const logo = { id: 'logo', trigger: 'always' };
  assert.equal(channel.captionsOn(item), true);
  assert.equal(channel.captionsOn({}), false);
  assert.equal(channel.graphicOn(logo), false);
  item.graphicsOverride = { logo: true };
  channel.manual.set('logo', false);
  assert.equal(channel.graphicOn(logo), true);
  channel.cur.plan.entry.item = {};
  assert.equal(channel.graphicOn(logo), false);
  channel.cfg.captions = { on: true };
  assert.equal(channel.captionsOn({ captionsOverride: false }), false);
  assert.equal(channel.captionsOn({}), true);
});
