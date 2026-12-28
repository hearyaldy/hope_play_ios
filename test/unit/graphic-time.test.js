'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const CG = require('../../src/cg/draw');

test('clock and weekday update across local midnight', () => {
  const before = { date: new Date(2026, 11, 24, 23, 59, 59) };
  const after = { date: new Date(2026, 11, 25, 0, 0, 0) };
  const layer = { runs: [{ text: '{weekday} {time}' }] };
  assert.equal(CG.dynamicKey(layer, before), 'Thursday 23:59:59');
  assert.equal(CG.dynamicKey(layer, after), 'Friday 00:00:00');
  assert.equal(CG.fill('{time-short} on {weekday}', after), '00:00 on Friday');
});
