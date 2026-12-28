'use strict';
// Chooses the video bitrate from how well the targets' connections keep up. Pure logic, no timers.
// Lowers soon after data starts to pile up, and raises in small steps after a quiet time. A raise that
// fails makes the next quiet time longer, so the picture does not keep going up and down.
const SETTLE = 8000, QUIET = 60000, QUIET_MAX = 900000, WINDOW = 6000;
class RateControl {
  constructor({ full, floor = 1500, audio = 160, on = true }) {
    Object.assign(this, { full, audio, on, floor: Math.min(full, Math.max(300, floor)) });
    this.rate = full; this.changedAt = -Infinity; this.quiet = QUIET; this.failedAt = Infinity;            // failedAt: the bitrate that was too much last time
    this.links = new Map();
  }
  // links: [{ id, out, queued }]: bytes taken by the connection since it opened, and bytes still waiting.
  // Gives the new bitrate, or null to leave it.
  step(now, links) {
    if (!this.on) return null;
    let worst = 0, limit = Infinity;
    const seen = new Set();
    for (const l of links) {
      seen.add(l.id);
      let h = this.links.get(l.id);
      if (!h || l.out < h[h.length - 1].out) this.links.set(l.id, h = []);
      h.push({ now, out: l.out, queued: l.queued });
      while (h.length > 2 && now - h[1].now >= WINDOW) h.shift();
      const late = l.queued * 8 / (this.rate + this.audio) / 1000, first = h[0], dt = now - first.now;
      worst = Math.max(worst, late);
      if (late > 2 && dt >= 3000 && l.queued > first.queued) limit = Math.min(limit, (l.out - first.out) * 8 / dt);
    }
    for (const id of this.links.keys()) if (!seen.has(id)) this.links.delete(id);
    if (now - this.changedAt < SETTLE) return null;
    if (limit < Infinity) {
      // Data leaves in bursts, so one measurement can be far too low: halve at most, then look again.
      const to = Math.max(this.floor, Math.floor(Math.max(this.rate * 0.5, Math.min(this.rate * 0.8, limit * 0.85 - this.audio)) / 100) * 100);
      if (to >= this.rate) return null;
      if (this.rate >= this.failedAt) this.quiet = Math.min(QUIET_MAX, this.quiet * 2);
      this.failedAt = Math.min(this.failedAt, this.rate);
      return this.set(to, now);
    }
    if (!links.length || worst >= 0.5) return null;
    const calm = now - this.changedAt;
    if (this.rate >= this.failedAt && calm >= 120000) { this.failedAt = Infinity; this.quiet = QUIET; }      // it works now
    if (this.rate < this.full) {
      const to = Math.min(this.full, Math.ceil(Math.max(this.rate * 1.15, this.rate + 200) / 100) * 100);
      if (calm >= (to >= this.failedAt ? this.quiet : QUIET)) return this.set(to, now);
    }
    return null;
  }
  // The encoder now runs at the chosen bitrate: judge the connection afresh from here.
  applied(now) { this.changedAt = now; this.links.clear(); }
  set(rate, now) { this.rate = rate; this.changedAt = now; return rate; }
}
module.exports = { RateControl };
