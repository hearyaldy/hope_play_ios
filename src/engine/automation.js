'use strict';
// Decides what plays next. Pure logic: no timers, files or processes, so it can be unit tested.

const DAY = 86400;
function parseTime(s) {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(s || '').trim());
  if (!m) return null;
  const t = +m[1] * 3600 + +m[2] * 60 + +(m[3] || 0);
  return +m[1] < 24 && +m[2] < 60 && +(m[3] || 0) < 60 ? t : null;
}
function atToday(sec, now) {
  const d = new Date(now); d.setHours(0, 0, 0, 0);
  d.setHours(Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60);
  return d.getTime();
}
const crosses = (sec, last, now) => { const t = atToday(sec, now); return last < t && t <= now; };

class Automation {
  constructor(cfg) {
    this.cursor = null; this.cursorIndex = 0; this.insert = []; this.resume = null;
    this.fillerIndex = 0; this.aired = new Map(); this.failed = new Map();
    this.listId = null;
    this.setConfig(cfg);
  }
  // cfg has named playlists, or just {items, loop} for a single one.
  setConfig(cfg, now = Date.now()) {
    this.cfg = cfg;
    const lists = cfg.playlists;
    if (lists && !lists.some(l => l.id === this.listId)) {
      const first = this.listId === null, pick = first && (this.scheduledList(now) || cfg.activeId);
      const had = !first;
      this.listId = (lists.find(l => l.id === pick) || lists[0] || {}).id || null;
      if (had) { this.cursor = null; this.cursorIndex = 0; this.resume = null; }
    }
    this.active = lists ? lists.find(l => l.id === this.listId) || { items: [] } : cfg;
    this.build();
    this.insert = this.insert.filter(x => !x.blockId || (cfg.blocks || []).some(b => b.id === x.blockId));
  }
  // The playlist whose day and start time came round most recently.
  scheduledList(now) {
    let best = null, at = -Infinity;
    for (const l of this.cfg.playlists || []) {
      const sec = parseTime(l.startAt || '00:00:00');
      if (!l.days || !l.days.length || sec === null) continue;
      for (let back = 0; back <= 7; back++) {
        const d = new Date(now); d.setDate(d.getDate() - back);
        const t = atToday(sec, d.getTime());
        if (l.days.includes(d.getDay()) && t <= now) { if (t > at) { at = t; best = l.id; } break; }
      }
    }
    return best;
  }
  // Change the playlist on air. The next plan() starts at its top.
  setList(id) {
    const l = (this.cfg.playlists || []).find(x => x.id === id);
    if (!l) return false;
    this.listId = id; this.active = l; this.cursor = null; this.cursorIndex = 0; this.resume = null;
    this.build();
    return true;
  }
  expand(items) {
    const cfg = this.cfg, list = [];
    for (const item of items || []) {
      if (item.disabled) continue;
      if (item.type === 'block') {
        const b = (cfg.blocks || []).find(x => x.id === item.blockId);
        (b ? b.clips : []).forEach((clip, i) => list.push({ id: `${item.id}/${clip.id}`, item, clip, first: i === 0, ad: b.kind === 'ad' }));
      } else list.push({ id: item.id, item, clip: item, first: true, ad: !!item.isAd });
    }
    return list;
  }
  build() {
    this.list = this.expand(this.active.items);
    const i = this.list.findIndex(e => e.id === this.cursor);
    if (i >= 0) this.cursorIndex = i;
  }
  markFailed(clipId, now) { this.failed.set(clipId, now); }
  isBad(clipId, now) { const t = this.failed.get(clipId); return t !== undefined && now - t < 30000; }

  // Entries after the cursor, in play order. Wraps round when looping.
  upcoming() {
    if (!this.list.length) return [];
    const i = this.list.findIndex(e => e.id === this.cursor);
    const start = this.cursor === null ? 0 : i >= 0 ? i + 1 : Math.min(this.cursorIndex, this.list.length);
    const out = this.list.slice(start);
    return this.active.loop ? out.concat(this.list.slice(0, start)) : out;
  }
  // When a fixed-time entry should start, or 0 for "straight away".
  fixedStart(e, now) {
    const sec = e.first ? parseTime(e.item.startAt) : null;
    if (sec === null) return 0;
    const today = atToday(sec, now);
    if (today > now) {
      const prev = today - DAY * 1000;
      // More than 12 h ahead means we are late for the previous occurrence, unless it already aired.
      return today - now <= DAY * 500 || (this.aired.get(e.item.id) || 0) >= prev ? today : 0;
    }
    if ((this.aired.get(e.item.id) || 0) >= today) return today + DAY * 1000;
    return now - today <= DAY * 500 ? 0 : today + DAY * 1000;
  }
  filler(now, until) {
    const f = this.cfg.filler || {}, clips = f.enabled ? (f.clips || []).filter(c => !this.isBad(c.id, now)) : [];
    if (!clips.length) return until ? { kind: 'wait', until, commit() {} } : null;
    const n = this.fillerIndex % clips.length;
    return { kind: 'filler', clip: clips[n], offset: 0, until, commit: () => { this.fillerIndex = n + 1; } };
  }
  plan(now) {
    while (this.insert.length && this.isBad(this.insert[0].clip.id, now)) this.insert.shift();
    if (this.insert.length) {
      const x = this.insert[0];
      return { kind: 'insert', clip: x.clip, offset: 0, ad: x.ad, commit: () => { this.insert.shift(); } };
    }
    if (this.resume) {
      const r = this.resume, e = this.list.find(x => x.id === r.id);
      if (e && !this.isBad(e.clip.id, now)) return this.main(e, r.offset, now);
    }
    for (const e of this.upcoming()) {
      if (this.isBad(e.clip.id, now)) continue;
      const t = this.fixedStart(e, now);
      return t ? this.filler(now, t) : this.main(e, 0, now);
    }
    return this.follow(now) || this.filler(now, 0);
  }
  // At the end of a playlist that neither loops nor stops: the next one that has something to play.
  follow(now) {
    const lists = this.cfg.playlists || [], at = lists.indexOf(this.active);
    if (at < 0 || this.active.loop || this.active.next === false || !this.list.length) return null;
    for (let i = 1; i < lists.length; i++) {
      const l = lists[(at + i) % lists.length], e = this.expand(l.items).find(x => !this.isBad(x.clip.id, now));
      if (!e) continue;
      const t = this.fixedStart(e, now);
      if (t) return this.filler(now, t);
      return { ...this.main(e, 0, now), commit: () => { this.setList(l.id); this.main(this.list.find(x => x.id === e.id), 0, now).commit(); } };
    }
    return null;
  }
  main(e, offset, now) {
    return {
      kind: 'main', clip: e.clip, entry: e, offset, ad: e.ad,
      commit: () => {
        this.cursor = e.id; this.cursorIndex = this.list.indexOf(e); this.resume = null;
        if (e.first) this.aired.set(e.item.id, now);
      }
    };
  }
  // The clip after the one on air, for "next" captions and preloading.
  peekTitle(now) { const p = this.plan(now); return p && p.clip ? p.clip.title : ''; }

  jump(entryOrItemId) {
    const find = list => list.find(x => x.id === entryOrItemId) || list.find(x => x.item.id === entryOrItemId);
    let e = find(this.list);
    if (!e) {                                                   // it may be in another playlist
      const l = (this.cfg.playlists || []).find(x => find(this.expand(x.items)));
      if (!l) return false;
      this.setList(l.id); e = find(this.list);
    }
    this.insert = []; this.resume = { id: e.id, offset: 0 };
    return true;
  }
  // Queue a block. `current` is what is on air now: {kind, entryId, position}.
  playBlock(blockId, { resume = true, current = null } = {}) {
    const b = (this.cfg.blocks || []).find(x => x.id === blockId);
    if (!b || !b.clips.length) return false;
    this.insert.push(...b.clips.map(clip => ({ clip, blockId, ad: b.kind === 'ad' })));
    if (resume && current && current.kind === 'main' && current.entryId) this.resume = { id: current.entryId, offset: current.position };
    return true;
  }
  // Everything whose clock time falls in (last, now].
  due(last, now) {
    const out = [];
    if (now <= last || now - last > 60000) return out;
    const day = new Date(now).getDay();
    for (const l of this.cfg.playlists || []) {
      const s = parseTime(l.startAt || '00:00:00');
      if (l.days && l.days.includes(day) && s !== null && l.id !== this.listId && crosses(s, last, now)) out.push({ action: 'playlist', ref: l.id, mode: l.switchMode || 'cut', time: l.startAt || '00:00:00', name: `Playlist ${l.name}` });
    }
    for (const e of this.cfg.events || []) {
      const s = parseTime(e.time);
      if (e.enabled !== false && s !== null && (!e.days || !e.days.length || e.days.includes(day)) && crosses(s, last, now)) out.push(e);
    }
    for (const e of this.upcoming()) {
      if (!e.first || !e.item.startAt || e.item.startMode === 'soft') continue;
      const s = parseTime(e.item.startAt);
      if (s !== null && crosses(s, last, now)) out.push({ action: 'item', ref: e.item.id, mode: 'cut', fixed: true });
    }
    return out;
  }
}
module.exports = { Automation, parseTime, atToday, crosses };
