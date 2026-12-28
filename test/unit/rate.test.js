'use strict';
const test = require('node:test'), assert = require('node:assert');
const { RateControl } = require('../../src/engine/rate');
// A connection that takes `cap(t)` kbps, fed by an encoder at the chosen bitrate. Gives [seconds, bitrate] for each change.
function simulate(c, cap, secs) {
  let out = 0, queued = 0, worst = 0; const changes = [];
  for (let t = 0; t < secs; t++) {
    queued += (c.rate + c.audio) * 125; const n = Math.min(queued, cap(t) * 125); queued -= n; out += n; worst = Math.max(worst, queued);
    const r = c.step(t * 1000, [{ id: 'a', out, queued }]); if (r) changes.push([t, r]);
  }
  return { changes, queued, worst };
}
test('a good connection is left alone', () => assert.deepEqual(simulate(new RateControl({ full: 6000 }), () => 20000, 3600).changes, []));
test('a slow connection is matched before 8 MB pile up and video is skipped', () => {
  const c = new RateControl({ full: 6000 }), r = simulate(c, () => 3000, 50);
  assert.ok(r.changes[0][0] < 12, `first change at ${r.changes[0]}`); assert.ok(c.rate + 160 < 3000 && c.rate >= 2000, `${c.rate}`); assert.ok(r.worst < 8e6); assert.ok(r.queued < 1e5);
});
test('it returns to the full bitrate in steps when the connection recovers', () => {
  const c = new RateControl({ full: 6000 }); simulate(c, t => t < 60 ? 3000 : 20000, 1500); assert.equal(c.rate, 6000);
});
test('failed raises become rarer', () => {
  const c = new RateControl({ full: 6000 }), r = simulate(c, () => 3000, 7200), late = r.changes.filter(x => x[0] > 3600).length;
  assert.ok(late <= 12, `${late} changes in the second hour`); assert.ok(r.worst < 8e6);
});
test('never below the lowest setting, and off means fixed', () => {
  const c = new RateControl({ full: 6000, floor: 2500 }); simulate(c, () => 1000, 100); assert.equal(c.rate, 2500);
  assert.deepEqual(simulate(new RateControl({ full: 6000, on: false }), () => 1000, 100).changes, []);
});
