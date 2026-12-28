'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Automation } = require('../../src/engine/automation');
const clip = (id, duration = 60) => ({ id, type: 'file', title: id, info: { duration } });
const at = (h,m,s = 0) => new Date(2027, 0, 1, h, m, s).getTime();
const now = at(12,0);
const items = ['a','b','c','d'].map(x => clip(x));
const config = { playlists: [{ id: 'one', items, loop: true }], blocks: [{ id: 'ads', kind: 'ad', clips: [clip('spot',15)] }] };
test('predicts a scheduled ad cut and interrupted clip without consuming the live queue', () => {
  const a = new Automation({ ...config, events: [{ time: '12:00:10', action: 'block', mode: 'cut', after: 'resume', ref: 'ads' }] });
  a.playSelected('one',['a','c']); a.plan(now).commit();
  const forecast = a.comingUp(now, 60, { kind:'main', entryId:'a', position:0 });
  assert.deepEqual(forecast.map(x => [x.title,x.kind,x.at-now]), [['spot','Ad',10000],['a','Resume',25000],['c','Queued',75000]]);
  assert.deepEqual(a.selection,['c']); assert.deepEqual(a.insert,[]);
  assert.equal(a.cursor,'a'); assert.equal(a.resume,null);
});
test('fixed switches override loop forecasts at the scheduled boundary', () => {
  const a = new Automation({ ...config, playlists:[...config.playlists,{id:'two', days:[5],startAt:'12:00:30',items:[clip('other')],next:false}] });
  a.setList('one'); a.plan(now).commit();
  assert.deepEqual(a.comingUp(now,60).map(x=>x.title),['other']);
  assert.equal(a.listId,'one');
});
test('a queued break follows the current clip and precedes the next', () => {
  const a = new Automation(config);
  a.plan(now).commit(); a.playBlock('ads',{resume:false});
  assert.deepEqual(a.comingUp(now,20).map(x=>x.title),['spot','b','c']);
  assert.equal(a.insert.length,1);
});
