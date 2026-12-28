'use strict';
const test = require('node:test'), assert = require('node:assert');
const { airTime } = require('../../src/ui/plan');
const on = seconds => airTime({ onAir: true, airSince: 1000, at: 1000 + seconds * 1000 });

test('time on air counts hours, minutes, seconds and days', () => {
  assert.equal(on(0), '00:00:00'); assert.equal(on(59.9), '00:00:59');
  assert.equal(on(3661), '01:01:01'); assert.equal(on(86399), '23:59:59');
  assert.equal(on(86400), '1d 00:00:00'); assert.equal(on(12 * 86400 + 3723), '12d 01:02:03');
});
test('time on air is empty off air and before the first status', () => {
  assert.equal(airTime({}), ''); assert.equal(airTime({ onAir: false, airSince: 0, at: 5000 }), '');
});
test('a clock set back does not give a negative time', () => assert.equal(on(-60), '00:00:00'));
