'use strict';
// Sample the final limited-range Y plane. Compare successive half-second samples.
class PictureWatch {
  constructor() {
    this.reference = new Uint8Array(32 * 18);
    this.state = '';
    this.next = 0;
  }
  step(frame, width, height, active, now, { black = 5, freeze = 15 } = {}) {
    const previous = this.state;
    if (!active || (!black && !freeze)) {
      this.state = ''; this.since = null; this.dark = null; this.next = 0;
    } else {
      if (now < this.next && now > this.next - 500) return;
      this.next = now + 500;
      let lit = 0, changed = 0, n = 0;
      for (let y = 0; y < 18; y++) {
        const row = Math.floor((y + .5) * height / 18) * width;
        for (let x = 0; x < 32; x++) {
          const v = frame[row + Math.floor((x + .5) * width / 32)];
          if (v > 24) lit++;
          if (Math.abs(v - this.reference[n]) > 3) changed++;
          this.reference[n++] = v;
        }
      }
      const dark = lit <= 5;
      if (dark !== this.dark || (!dark && changed > 3)) this.since = now;
      this.dark = dark;
      const limit = dark ? black : freeze;
      this.state = limit && now - this.since >= limit * 1000 ? (dark ? 'Black screen' : 'Frozen picture') : '';
    }
    if (previous !== this.state) return this.state || 'Picture alert cleared';
  }
}
module.exports = { PictureWatch };
