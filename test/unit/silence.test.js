'use strict';
const test = require('node:test'), assert = require('node:assert');
const { Silence } = require('../../src/engine/silence');
test('warns once after 10 s without sound, and clears when sound returns', () => {
  const s = new Silence(), ev = []; let t = 1000;
  for (let i = 0; i < 300; i++, t += 40) { const e = s.step(5, true, t); if (e) ev.push([e, t]); }
  assert.deepStrictEqual(ev, [['start', 11000]]); assert.equal(s.seconds(21000), 20);
  assert.equal(s.step(3000, true, t), 'end'); assert.equal(s.seconds(t), 0);
});
test('short gaps, being paused and being off air do not count', () => {
  const s = new Silence(); let t = 1000;
  for (let i = 0; i < 1000; i++, t += 40) assert.equal(s.step(i % 200 === 199 ? 900 : 0, true, t), '');
  for (let i = 0; i < 1000; i++, t += 40) assert.equal(s.step(0, false, t), '');
  assert.equal(s.step(0, true, t), ''); assert.equal(s.step(0, true, t + 9900), ''); assert.equal(s.step(0, true, t + 10000), 'start');
});
