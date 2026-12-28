'use strict';
// Remembers which channels were on air, so that a crash or power cut can be told from a normal close.
const fs = require('node:fs'), path = require('node:path');
const LOOP = 120000, UPDATE = 1800000;
class Session {
  constructor(dir, now = Date.now()) {
    this.file = path.join(dir, 'session.json');
    let old = null;
    try { old = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { /* first start, or written half way */ }
    const channels = old && !old.clean && old.channels && typeof old.channels === 'object' ? old.channels : {};
    // Closed for an update a short while ago: carry on without asking. Much later, a person decides.
    this.updated = old?.update && now >= old.at && now - old.at < UPDATE ? { ...old.update, at: old.at } : null;
    this.pending = new Map(Object.entries(channels).filter(([, x]) => x?.onAir || (this.updated && x?.playing)));
    this.stoppedAt = old?.at || 0;
    // It stopped again straight after returning by itself: ask a person this time.
    this.looping = !!old?.recoveredAt && this.stoppedAt - old.recoveredAt < LOOP;
    this.data = { clean: false, at: now, channels: Object.fromEntries(this.pending) };
    this.write();
  }
  write() {
    try { fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.data)); fs.renameSync(this.file + '.tmp', this.file); } catch { /* the broadcast matters more */ }
  }
  // Called for every status. Writes only when something changed. Until answered, an interrupted channel stays on record.
  update(id, { onAir, playing, listId, cursor }) {
    if (this.closed || this.data.clean || (this.pending.has(id) && !onAir)) return;
    this.pending.delete(id);
    const next = { onAir: !!onAir, playing: !!playing, listId, cursor };
    if (JSON.stringify(next) === JSON.stringify(this.data.channels[id])) return;
    this.data.channels[id] = next; this.data.at = Date.now(); this.write();
  }
  beat() { if (!this.closed && Object.values(this.data.channels).some(x => x.onAir)) { this.data.at = Date.now(); this.write(); } }
  recovered() { this.data.recoveredAt = Date.now(); this.write(); }
  settle() { for (const id of this.pending.keys()) delete this.data.channels[id]; this.pending.clear(); this.write(); }
  drop(id) { this.pending.delete(id); delete this.data.channels[id]; this.write(); }
  // Closing on purpose, to come back. `channels` says where each one was.
  forUpdate(update, channels, now = Date.now()) { this.closed = true; this.data = { clean: false, at: now, update, channels }; this.write(); }
  end() { this.data.clean = true; this.write(); }
}
module.exports = { Session };
