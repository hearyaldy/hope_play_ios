'use strict';
// Notices when a channel on air has had no sound for a while.
const QUIET = 33, LIMIT = 10;                          // peak under -60 dB, for 10 s
class Silence {
  constructor() { this.since = 0; this.on = false; }
  // peak of this frame (0 to 32768), whether silence matters now, time in ms -> 'start', 'end' or ''
  step(peak, active, now, seconds = LIMIT) {
    if (!seconds || !active || peak >= QUIET) { const was = this.on; this.since = 0; this.on = false; return was ? 'end' : ''; }
    if (!this.since) this.since = now;
    if (!this.on && now - this.since >= seconds * 1000) { this.on = true; return 'start'; }
    return '';
  }
  seconds(now) { return this.on ? Math.round((now - this.since) / 1000) : 0; }
}
module.exports = { Silence, LIMIT };
