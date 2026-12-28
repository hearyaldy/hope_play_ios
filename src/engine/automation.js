'use strict';
// Decides what plays next. Pure logic: no timers, files or processes, so it can be unit tested.

const DAY = 86400;
function dateKey(d) {
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}
function scheduledOn(l, d) {
  return l.days?.includes(d.getDay()) && (!l.fromDate ||
    (dateKey(d) >= l.fromDate && dateKey(d) <= l.toDate && l.items.some(i => !i.disabled)));
}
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
// Seconds an entry takes up in the running order. A live item without a length lasts until the next fixed time.
const lengthOf = c => c.type === 'live' ? c.duration || Infinity : c.info && c.info.image ? c.duration || 10 : Math.max(0, (c.out || (c.info && c.info.duration) || 0) - (c.in || 0));
const crosses = (sec, last, now) => { const t = atToday(sec, now); return last < t && t <= now; };

class Automation {
  constructor(cfg) {
    this.cursor = null; this.cursorIndex = 0; this.insert = []; this.resume = null;
    this.fillerIndex = 0; this.aired = new Map(); this.failed = new Map();
    this.selection = [];
    this.listId = null; this.join = true;             // join: a playlist that follows the clock is picked up at the current time
    this.setConfig(cfg);
  }
  // cfg has named playlists, or just {items, loop} for a single one.
  setConfig(cfg, now = Date.now()) {
    this.cfg = cfg;
    const lists = cfg.playlists;
    if (lists && !lists.some(l => l.id === this.listId)) {
      const first = this.listId === null, pick = first && (this.scheduledList(now) || lists.find(l => l.id === cfg.activeId && !l.fromDate)?.id);
      const had = !first;
      const fallback = lists.find(l => !l.fromDate);
      this.listId = (lists.find(l => l.id === pick) || fallback || lists[0] || {}).id || null;
      if (had) { this.selection = []; this.cursor = null; this.cursorIndex = 0; this.resume = null; }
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
      for (let back = 0; back <= (l.fromDate ? 1 : 7); back++) {
        const d = new Date(now); d.setDate(d.getDate() - back);
        const t = atToday(sec, d.getTime());
        if (t > now) continue;
        if (scheduledOn(l, d)) {
          if (t > at || (t === at && l.fromDate)) { at = t; best = l.id; }
          break;
        }
        if (l.fromDate) break;
      }
    }
    return best;
  }
  // Change the playlist on air. The next plan() starts at its top, or at the current time if it follows the clock.
  setList(id, join = true) {
    const l = (this.cfg.playlists || []).find(x => x.id === id);
    if (!l) return false;
    this.selection = [];
    this.listId = id; this.active = l; this.cursor = null; this.cursorIndex = 0; this.resume = null; this.join = join;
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
    const previous = this.list || [];
    this.list = this.expand(this.active.items);
    const available = new Set(this.list.map(e => e.id));
    this.selection = this.selection.filter(id => available.has(id));
    // A skip can remove the current entry and several earlier entries together.
    const oldIndex = previous.findIndex(e => e.id === this.cursor);
    if (oldIndex >= 0 && !available.has(this.cursor)) {
      this.cursorIndex = previous.slice(0, oldIndex).filter(e => available.has(e.id)).length;
    }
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
  // ---------- playlists that follow the PC clock ----------
  // The most recent time this playlist's day began.
  dayStart(now) {
    const sec = parseTime(this.active.startAt || '00:00:00') || 0, t = atToday(sec, now);
    if (t <= now) return t;
    const d = new Date(now); d.setDate(d.getDate() - 1);
    return atToday(sec, d.getTime());
  }
  nextDayStart(now) {
    const d = new Date(this.dayStart(now)); d.setDate(d.getDate() + 1);
    return atToday(parseTime(this.active.startAt || '00:00:00') || 0, d.getTime());
  }
  // Every entry with the time it is due today, counted from the start of the day. A fixed start leaves
  // a gap before it, or cuts what was planned over it (unless it waits for the clip before it).
  timetable(now) {
    const start = this.dayStart(now), out = []; let t = start, fixed = false;
    for (const e of this.list) {
      const sec = e.first ? parseTime(e.item.startAt) : null;
      if (sec !== null) {
        fixed = true;
        let f = atToday(sec, start);
        if (f < start) { const d = new Date(start); d.setDate(d.getDate() + 1); f = atToday(sec, d.getTime()); }
        if (f > t || t === Infinity) t = f;
        else if (e.item.startMode !== 'soft' && t - f < DAY * 500) { t = f; while (out.length && out[out.length - 1].at >= f) out.pop(); }
      }
      if (out.length) out[out.length - 1].end = Math.min(out[out.length - 1].end, t);
      const end = t + lengthOf(e.clip) * 1000;
      out.push({ e, at: t, end }); t = end;
    }
    return { start, end: t, fixed, slots: out };
  }
  // What should be on air at this moment: {slot, offset}, {until} in a gap, or null after the end.
  locate(now) {
    const { start, end, fixed, slots } = this.timetable(now);
    if (!slots.length) return null;
    let t = now;
    if (t >= end && this.active.loop && !fixed && end > start) t = start + (now - start) % (end - start);
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      if (t < s.at) return { until: s.at };
      if (t >= s.end) continue;
      // Whole seconds, so that a clip prepared ahead of time is the one that gets used. Skip a last sliver.
      if (s.end - t < 2000 && slots[i + 1] && slots[i + 1].at === s.end) return { slot: slots[i + 1], offset: 0 };
      return { slot: s, offset: t - s.at < 1000 ? 0 : Math.floor((t - s.at) / 1000) };
    }
    return null;
  }
  // The clip for the current time, or null if this playlist is over for today.
  onClock(now) {
    const l = this.locate(now);
    if (!l) return this.follow(now) || this.filler(now, this.nextDayStart(now));
    if (l.until) return this.filler(now, l.until);
    const { slots } = this.timetable(now), at = slots.findIndex(s => s.e === l.slot.e);
    let e = l.slot.e, offset = l.offset;
    if (this.isBad(e.clip.id, now)) { const x = slots.slice(at + 1).find(s => !this.isBad(s.e.clip.id, now)); if (!x) return this.filler(now, 0); e = x.e; offset = 0; }
    if (e.clip.type === 'live' && e.clip.duration && offset) e = { ...e, clip: { ...e.clip, duration: Math.max(1, e.clip.duration - offset), joined: offset } };
    const p = this.main(e, offset, now);
    return { ...p, commit: () => {
      for (const s of slots.slice(0, at)) if (s.e.first) this.aired.set(s.e.item.id, s.at);
      this.cursor = e.id; this.cursorIndex = this.list.findIndex(x => x.id === e.id); this.resume = null; this.join = false;
      if (e.first) this.aired.set(e.item.id, now);
    } };
  }
  filler(now, until) {
    const f = this.cfg.filler || {}, clips = f.enabled ? (f.clips || []).filter(c => !this.isBad(c.id, now)) : [];
    if (!clips.length) return until ? { kind: 'wait', until, commit() {} } : null;
    const n = this.fillerIndex % clips.length;
    return { kind: 'filler', clip: clips[n], offset: 0, until, commit: () => { this.fillerIndex = n + 1; } };
  }
  plan(now, bypassLoop = false) {
    while (this.insert.length && this.isBad(this.insert[0].clip.id, now)) this.insert.shift();
    if (this.insert.length) {
      const x = this.insert[0];
      return { kind: 'insert', clip: x.clip, offset: 0, ad: x.ad, commit: () => { this.insert.shift(); } };
    }
    if (this.resume) {
      const r = this.resume, e = this.list.find(x => x.id === r.id);
      if (e && !this.isBad(e.clip.id, now)) return this.main(e, r.offset, now);
    }
    if (this.selection.length) {
      while (this.selection.length) {
        const entry = this.list.find(e => e.id === this.selection[0]);
        if (entry && !this.isBad(entry.clip.id, now)) {
          const p = this.main(entry, 0, now);
          return { ...p, commit: () => { this.selection.shift(); p.commit(); } };
        }
        this.selection.shift();
      }
    }
    if (this.join && this.active.clock && this.list.length) return this.onClock(now);
    const current = this.list.find(e => e.id === this.cursor);
    if (!bypassLoop && current?.item.loopGroup) {
      const group = this.list.filter(e => e.item.loopGroup === current.item.loopGroup);
      const start = group.indexOf(current) + 1;
      const repeat = group.slice(start).concat(group.slice(0, start)).find(e => !this.isBad(e.clip.id, now));
      if (repeat) return this.main(repeat, 0, now);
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
      if (!e || (l.fromDate && !scheduledOn(l, new Date(now)))) continue;
      const t = this.fixedStart(e, now);
      if (t) return this.filler(now, t);
      return { ...this.main(e, 0, now), commit: () => { this.setList(l.id, false); this.main(this.list.find(x => x.id === e.id), 0, now).commit(); } };
    }
    return null;
  }
  main(e, offset, now) {
    return {
      kind: 'main', clip: e.clip, entry: e, offset, ad: e.ad,
      commit: () => {
        this.cursor = e.id; this.cursorIndex = this.list.indexOf(e); this.resume = null; this.join = false;
        if (e.first) this.aired.set(e.item.id, now);
      }
    };
  }
  // Project the next three actual starts without committing anything on air.
  // Use the same planner for queued clips, repeats, ad breaks and day changes.
  comingUp(now, remaining = 0, current = null) {
    return this.project(now, remaining, current).starts.map(({ title, kind, at }) => ({ title, kind, at }));
  }
  // `full` goes on to the horizon, or until `enough(starts)`, and also gives the times with nothing on screen, `until` where the forecast ends.
  project(now, remaining = 0, current = null, { full = false, horizon = 86400000, steps = 64, enough } = {}) {
    const a = Object.assign(Object.create(Automation.prototype), this, {
      insert: this.insert.slice(), selection: this.selection.slice(), aired: new Map(this.aired),
      failed: new Map(this.failed)
    });
    const result = [], gaps = [], last = now + horizon;
    let time = now, end = now + remaining * 1000, empty = null, stopped = false;
    const done = until => {
      if (empty !== null && until > empty) gaps.push({ from: empty, to: until });
      return { starts: result, gaps, until };
    };
    const nextEvent = () => {
      let next = Infinity;
      const consider = clock => {
        const sec = parseTime(clock);
        if (sec === null) return;
        const at = atToday(sec, time);
        if (at > time && at < next) next = at;
      };
      for (const e of a.cfg.events || []) if (e.enabled !== false && !e.action?.startsWith('graphic')) consider(e.time);
      for (const l of a.cfg.playlists || []) if (l.days?.length || l === a.active && l.clock) consider(l.startAt || '00:00:00');
      for (const e of a.list) if (e.first && e.item.startAt && e.item.startMode !== 'soft') consider(e.item.startAt);
      const tomorrow = new Date(time); tomorrow.setHours(24, 0, 0, 0);
      return Math.min(next, tomorrow.getTime());
    };
    for (let step = 0; step < steps && (full ? !enough?.(result) : result.length < 3); step++) {
      const eventAt = nextEvent();
      if (full && Math.min(eventAt, end) >= last) return done(last);
      if (eventAt <= end) {
        if (eventAt > last) break;
        const elapsed = (eventAt - time) / 1000;
        if (current) current = { ...current, position: current.position + elapsed };
        time = eventAt;
        for (const e of a.due(time - 1, time)) {
          const cut = e.mode !== 'after' || !current;
          if (e.action === 'stop') {
            if (!full) return done(time);
            stopped = true; current = null; end = Infinity; a.selection = [];
            if (empty === null) empty = time;
            continue;
          }
          // After a stop only these start the channel again. A playlist change just chooses what comes next.
          if (stopped) {
            if (e.fixed || !['play', 'block', 'item', 'live', 'playlist'].includes(e.action)) continue;
            if (e.action === 'playlist') { a.setList(e.ref, e.mode !== 'after'); continue; }
            if (e.action === 'play') { a.join = true; end = time; }
            if (e.action === 'block' && a.playBlock(e.ref, { resume: false })) end = time;
            if (e.action === 'item' && a.jump(e.ref)) end = time;
            if (e.action !== 'live') { stopped = end > time; continue; }
          }
          if (e.action === 'live') {
            const input = a.cfg.inputs?.find(x => x.id === e.ref);
            if (input) {
              result.push({ title: input.name, kind: 'Live', at: time, clip: { type: 'live', inputId: input.id } });
              return done(time);
            }
          }
          if (e.action === 'block') {
            if (a.playBlock(e.ref, { resume: cut && e.after === 'resume', current }) && cut) end = time;
          } else if (e.action === 'item' && a.jump(e.ref) && cut) end = time;
          else if (e.action === 'playlist' || e.action === 'newDay') {
            if (a.setList(e.ref || a.listId, cut) && cut) { a.insert = []; end = time; }
          }
        }
        if (time < end) continue;
      }
      time = end;
      const queued = a.selection.length && !a.insert.length && !a.resume;
      const p = a.plan(time);
      if (!p) {
        // During an idle gap the engine still dispatches scheduled breaks and switches.
        if (empty === null) empty = time;
        current = null; end = Infinity; continue;
      }
      if (!p.clip) {
        if (!(p.until > time)) break;
        if (empty === null) empty = time;
        current = null; end = p.until; continue;
      }
      p.commit();
      if (empty !== null) { if (time > empty) gaps.push({ from: empty, to: time }); empty = null; }
      const kind = p.ad ? 'Ad' : p.kind === 'insert' ? 'Break' : p.kind === 'filler' ? 'Filler' :
        p.clip.type === 'live' ? 'Live' : queued ? 'Queued' : p.offset ? 'Resume' : '';
      result.push({ title: p.clip.title || p.clip.path || 'Untitled', kind, at: time, clip: p.clip, itemId: p.entry?.item.id });
      current = { kind: p.kind, entryId: p.entry?.id, position: p.offset || 0 };
      const span = lengthOf(p.clip) - (p.offset || 0);
      end = Math.min(p.until || Infinity, time + Math.max(0, span) * 1000);
    }
    return done(time);
  }

  // The clip after the one on air, for "next" captions and preloading.
  peekTitle(now) { const p = this.plan(now); return p && p.clip ? p.clip.title : ''; }

  // After the app was closed for a while: what would be on air by now. `was` is {at, listId, cursor, position}, with position null if the cursor's clip had ended.
  catchUp(was, now) {
    if (this.scheduledList(was.at) !== this.scheduledList(now)) return;       // another playlist started meanwhile, and is already chosen
    if (!this.setList(was.listId) || this.active.clock) return;
    let i = this.list.findIndex(e => e.id === was.cursor), left = (was.position || 0) + Math.max(0, now - was.at) / 1000;
    if (i < 0) return;
    for (let steps = 0; steps < 5000; steps++) {
      const e = this.list[i], length = was.position === null && !steps ? 0 : lengthOf(e.clip);
      if (e.clip.type === 'live' && length) { this.resume = { id: e.id, offset: 0 }; return; }
      if (left < length - 1) { this.resume = { id: e.id, offset: left < 1 ? 0 : Math.floor(left) }; return; }
      left = Math.max(0, left - length); this.cursor = e.id; this.cursorIndex = i;
      i++;
      if (i === this.list.length) { if (!this.active.loop) return; i = 0; }
      // Fixed starts and loops of clips are left to plan().
      if (e.item.loopGroup || (this.list[i].first && this.list[i].item.startAt)) return;
    }
  }
  jump(entryOrItemId) {
    const find = list => list.find(x => x.id === entryOrItemId) || list.find(x => x.item.id === entryOrItemId);
    let e = find(this.list);
    if (!e) {                                                   // it may be in another playlist
      const l = (this.cfg.playlists || []).find(x => find(this.expand(x.items)));
      if (!l) return false;
      this.setList(l.id); e = find(this.list);
    }
    this.selection = [];
    this.insert = []; this.resume = { id: e.id, offset: 0 };
    return true;
  }
  playSelected(listId, ids) {
    const list = this.cfg.playlists?.find(l => l.id === listId);
    if (!list || !Array.isArray(ids)) return false;
    const wanted = new Set(ids);
    const entries = this.expand(list.items).filter(e => wanted.has(e.item.id));
    if (!entries.length) return false;
    this.setList(listId, false);
    this.insert = [];
    this.selection = entries.map(e => e.id);
    return true;
  }
  // Queue a block. `current` is what is on air now: {kind, entryId, position}.
  playBlock(blockId, { resume = true, current = null } = {}) {
    const b = (this.cfg.blocks || []).find(x => x.id === blockId);
    if (!b || !b.clips.length) return false;
    this.insert.push(...b.clips.map(clip => ({ clip, blockId, ad: b.kind === 'ad' })));
    if (resume && this.active.clock) this.join = true;       // back to whatever is due by then
    else if (resume && current && current.kind === 'main' && current.entryId) this.resume = { id: current.entryId, offset: current.position };
    return true;
  }
  // Everything whose clock time falls in (last, now].
  due(last, now) {
    const out = [];
    if (now <= last || now - last > 60000) return out;
    const day = new Date(now).getDay();
    const dueLists = (this.cfg.playlists || []).filter(l => {
      const s = parseTime(l.startAt || '00:00:00');
      return s !== null && scheduledOn(l, new Date(now)) && crosses(s, last, now);
    });
    const winner = dueLists.findLast(l => l.fromDate) || dueLists[0];
    if (winner && winner.id !== this.listId) out.push({ action: 'playlist', ref: winner.id, mode: winner.switchMode || 'cut', time: winner.startAt || '00:00:00', name: `Playlist ${winner.name}` });
    const anchor = parseTime(this.active.startAt || '00:00:00') || 0;
    const rollover = this.active.clock && crosses(anchor, last, now);
    if (rollover && this.active.toDate && dateKey(new Date(now)) > this.active.toDate && !out.length) {
      const ref = this.scheduledList(now);
      out.push(ref ? { action: 'playlist', ref, mode: 'cut', fixed: true } : { action: 'stop', fixed: true });
    }
    const newDay = rollover && !out.length;
    if (newDay) out.push({ action: 'newDay', mode: this.active.switchMode || 'cut', fixed: true });
    for (const e of this.cfg.events || []) {
      const s = parseTime(e.time);
      if (e.enabled !== false && s !== null && (!e.days || !e.days.length || e.days.includes(day)) && crosses(s, last, now)) out.push(e);
    }
    if (!newDay && !out.some(e => e.action === 'playlist' || e.action === 'stop')) for (const e of this.upcoming()) {
      if (!e.first || !e.item.startAt || e.item.startMode === 'soft') continue;
      const s = parseTime(e.item.startAt);
      if (s !== null && crosses(s, last, now)) out.push({ action: 'item', ref: e.item.id, mode: 'cut', fixed: true });
    }
    return out;
  }
}
module.exports = { Automation, parseTime, atToday, crosses };
