'use strict';
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const SECRET = ['key', 'passphrase'];

const newList = (name, x = {}) => ({ id: randomUUID(), name, days: [], startAt: '00:00:00', switchMode: 'cut', loop: true, items: [], ...x });
// Channels saved before named playlists had a single list.
function upgrade(c) {
  if (Array.isArray(c.playlists) && c.playlists.length) return false;
  c.playlists = [newList('Playlist 1', { items: c.items || [], loop: c.loop !== false })];
  delete c.items; delete c.loop;
  return true;
}
const newChannel = n => ({
  id: randomUUID(), name: `Channel ${n}`, format: { width: 1920, height: 1080, fps: '25' },
  encode: { codec: 'h264_nvenc', videoKbps: 6000, audioKbps: 160, gop: 2 },
  playlists: [newList('Playlist 1')], loudnorm: false, autoStart: false, blocks: [], events: [], inputs: [], targets: [], graphics: [],
  filler: { enabled: false, clips: [] }
});

// Settings file with stream keys encrypted by Windows, written atomically with one backup.
class Store {
  constructor(dir, crypt) {
    this.file = path.join(dir, 'playout.json'); this.crypt = crypt; this.timer = null; this.warning = '';
    this.data = this.load();
  }
  load() {
    for (const f of [this.file, this.file + '.bak']) {
      if (!fs.existsSync(f)) continue;
      try {
        const d = JSON.parse(fs.readFileSync(f, 'utf8'));
        if (!Array.isArray(d.channels)) throw new Error('no channels');
        if (d.channels.map(upgrade).some(Boolean)) fs.copyFileSync(f, path.join(path.dirname(f), 'playout-before-playlists.json'));
        for (const c of d.channels) for (const t of [...(c.targets || []), ...(c.inputs || [])]) for (const k of SECRET) {
          if (t[k] && t[k].enc) { try { t[k] = this.crypt.decrypt(t[k].enc); } catch (e) { t[k] = ''; this.warning = 'Some stream keys could not be decrypted on this PC. Enter them again.'; } }
        }
        if (f !== this.file) this.warning = 'The settings file was damaged. The previous version was restored.';
        return d;
      } catch (e) {
        this.warning = `Could not read the settings (${e.message}).`;
        try { fs.copyFileSync(f, `${f}.damaged`); } catch (x) { /* best effort */ }
      }
    }
    return { settings: {}, channels: [newChannel(1)] };
  }
  save() { clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), 300); }
  flush() {
    clearTimeout(this.timer); this.timer = null;
    const seal = t => {
      const o = { ...t };
      for (const k of SECRET) if (o[k]) o[k] = this.crypt.available() ? { enc: this.crypt.encrypt(o[k]) } : o[k];
      return o;
    };
    const out = JSON.stringify({ ...this.data, channels: this.data.channels.map(c => ({ ...c, targets: (c.targets || []).map(seal), inputs: (c.inputs || []).map(seal) })) }, null, 1);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file + '.tmp', out);
    if (fs.existsSync(this.file)) fs.copyFileSync(this.file, this.file + '.bak');
    fs.renameSync(this.file + '.tmp', this.file);
  }
}
// The app used to be called MultiCast Playout. Bring its settings along once; the old folder is
// left as it is. "Local State" holds the key that decrypts the stream keys.
function migrate(dir) {
  const old = path.join(path.dirname(dir), 'MultiCast Playout');
  if (path.basename(dir) !== 'Hope Play' || fs.existsSync(path.join(dir, 'playout.json')) || !fs.existsSync(path.join(old, 'playout.json'))) return;
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['Local State', 'logs', 'playout.json']) if (fs.existsSync(path.join(old, f))) fs.cpSync(path.join(old, f), path.join(dir, f), { recursive: true });
}
module.exports = { migrate, Store, newChannel };
