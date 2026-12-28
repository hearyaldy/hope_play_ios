'use strict';
// Timing sums for the control window. Pure functions, unit tested.
const clipLen = c => c.type === 'live' ? c.duration || 0 : c.info && c.info.image ? c.duration || 10 : Math.max(0, (c.out || (c.info && c.info.duration) || 0) - (c.in || 0));
const isTime = s => /^([01]?\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(String(s || '').trim());
const itemLen = (i, blocks) => {
  if (i.type !== 'block') return clipLen(i);
  const b = (blocks || []).find(x => x.id === i.blockId);
  return b ? b.clips.reduce((a, c) => a + clipLen(c), 0) : 0;
};
const gapText = s => { const t = Math.round(s); return `${t >= 3600 ? Math.floor(t / 3600) + ':' : ''}${String(Math.floor(t / 60) % 60).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
const onDay = (time, base) => { const [h, m, s = 0] = time.split(':').map(Number), d = new Date(base); d.setHours(h, m, s, 0); return d.getTime(); };
// Next time a clock time comes round after `now`, on the given days (none = every day).
function nextTime(time, days, now, list) {
  if (!isTime(time)) return null;
  const base = list?.fromDate ? Math.max(now, new Date(list.fromDate + 'T00:00:00').getTime()) : now;
  const limit = list?.toDate ? new Date(list.toDate + 'T23:59:59').getTime() : Infinity;
  for (let i = 0; i <= 7; i++) {
    const d = new Date(base); d.setDate(d.getDate() + i);
    const t = onDay(time, d);
    if (t > limit) return null;
    if (t > now && (!days || !days.length || days.includes(d.getDay()))) return t;
  }
  return null;
}
function localDate(d) {
  return [String(d.getFullYear()).padStart(4, '0'), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}
function playlistDates({ what, month, fromDate, toDate }) {
  const first = what === 'month' ? month + '-01' : fromDate;
  const d = new Date(first + 'T12:00:00');
  const dates = [];
  while (Number.isFinite(d.getTime())) {
    const key = localDate(d);
    if (what === 'month' ? key.slice(0, 7) !== month : key > toDate) break;
    dates.push(key);
    if (dates.length > 366) break;
    d.setDate(d.getDate() + 1);
  }
  return dates;
}
// Scheduled time within one broadcast day before any repeats or filler.
function dayCoverage(list, blocks, date) {
  const base = new Date(date + 'T12:00:00'), start = onDay(list.startAt || '00:00:00', base);
  base.setDate(base.getDate() + 1);
  const end = onDay(list.startAt || '00:00:00', base);
  let cursor = start, fixed = false, cuts = 0;
  const ranges = [], interruptions = [];
  for (const [index, item] of list.items.entries()) {
    if (item.disabled) continue;
    if (isTime(item.startAt)) {
      fixed = true;
      let at = onDay(item.startAt, start);
      if (at < start) at = onDay(item.startAt, base);
      if (at < cursor && item.startMode !== 'soft') {
        cuts++; interruptions.push(at);
        while (ranges.length && ranges.at(-1)[0] >= at) ranges.pop();
        if (ranges.length) ranges.at(-1)[1] = Math.min(at, ranges.at(-1)[1]);
        cursor = at;
      } else cursor = Math.max(cursor, at);
    }
    const next = cursor + itemLen(item, blocks) * 1000;
    ranges.push([cursor, next, index]); cursor = next;
  }
  const used = ranges.reduce((sum, [a, b]) => sum + Math.max(0, Math.min(b, end) - a), 0);
  const gaps = [];
  let edge = start;
  for (const [a, b, before] of ranges) {
    if (a > edge && edge < end) gaps.push({ start: edge, end: Math.min(a, end), before });
    edge = Math.max(edge, b);
  }
  if (edge < end) gaps.push({ start: edge, end, before: list.items.length });
  return { start, end, ranges, gaps, interruptions, used, short: Math.round((end - start - used) / 1000), over: Math.round(Math.max(0, cursor - end) / 1000), cuts, repeats: list.loop && !fixed && used > 0 };
}
// Plan insertions without editing either the channel or the files on disk.
// `spacing` ({hours, plays}) keeps the same file apart from its other plays, on this day and the days around it.
function fillDay(list, blocks, date, source, repeat, makeId, limit = 2000, spacing) {
  const coverage = dayCoverage(list, blocks, date);
  if (coverage.cuts || list.items.some(i => !i.disabled && (i.loopGroup || !itemLen(i, blocks)))) {
    throw new Error('Resolve cut-ins, clip loops and unknown lengths before auto-fill.');
  }
  const pool = source.filter(i => i.type === 'file' && Number.isFinite(clipLen(i)) && clipLen(i) >= 0.1);
  const inserts = new Map(), added = [];
  const used = new Set(), plays = new Map(), apart = spacing?.hours > 0 ? spacing.hours * 3600000 : 0;
  const fileKey = path => path.replaceAll('/', '\\').toLowerCase();
  const played = (key, start, end) => { if (!plays.has(key)) plays.set(key, []); plays.get(key).push({ start, end }); };
  if (apart) for (const p of spacing.plays) played(p.key, p.start, p.end);
  const tooClose = (clip, start, end) => apart && !clip.info.image &&
    (plays.get(fileKey(clip.path)) || []).some(p => start - p.end < apart && p.start - end < apart);
  let trimmed = 0, next = 0, avoided = 0;
  for (const gap of coverage.gaps) {
    let left = (gap.end - gap.start) / 1000, cursor = gap.start;
    const clips = [];
    while (left >= 0.04 && pool.length && added.length < limit) {
      let candidate, held = false;
      for (let n = 0; n < pool.length && !candidate; n++) {
        const at = (next + n) % pool.length, clip = pool[at];
        if (!repeat && used.has(at)) continue;
        if (tooClose(clip, cursor, cursor + Math.min(clipLen(clip), left) * 1000)) { held = true; continue; }
        candidate = clip; used.add(at); next = at + 1;
      }
      if (!candidate) { if (held) avoided++; break; }
      const length = clipLen(candidate);
      const copy = { ...candidate, id: makeId() };
      if (length > left) {
        if (copy.info.image) copy.duration = left;
        else copy.out = (copy.in || 0) + left;
        trimmed++;
      }
      clips.push(copy); added.push(copy);
      const taken = Math.min(length, left);
      if (apart) played(fileKey(copy.path), cursor, cursor + taken * 1000);
      cursor += taken * 1000; left -= taken;
    }
    inserts.set(gap.before, clips);
  }
  const items = list.items.flatMap((item, i) => [...(inserts.get(i) || []), item]).concat(inserts.get(list.items.length) || []);
  return { items, added, trimmed, avoided, coverage: dayCoverage({ ...list, items }, blocks, date) };
}
// The most recent time a daily start time came round.
const dayStart = (time, now) => { const t = onDay(time, now); if (t <= now) return t; const d = new Date(now); d.setDate(d.getDate() - 1); return onDay(time, d); };
// Seconds left in the item on air, counting the rest of an ad break.
function itemLeft(item, blocks, s) {
  let left = s.remaining || 0;
  if (item.type === 'block') {
    const b = (blocks || []).find(x => x.id === item.blockId), k = b ? b.clips.findIndex(x => s.entryId.endsWith('/' + x.id)) : -1;
    if (k >= 0) left += b.clips.slice(k + 1).reduce((a, x) => a + clipLen(x), 0);
  }
  return left;
}
// Where the playlist is: index of the item on air (-1 if something else is on air) and the next index.
function whereIs(items, s) {
  const id = x => x ? x.split('/')[0] : null;
  const on = items.findIndex(i => i.id === id(s.entryId));
  if (on >= 0) return { on, next: on + 1 };
  const c = items.findIndex(i => i.id === id(s.cursor));
  return { on: -1, next: c + 1 };
}
// itemId -> {at, end, now, note}. `s` is the channel status, or {start} for a list not on air.
function planTimes({ items: all, blocks, loop }, s, now) {
  const out = new Map(), items = all.filter(i => !i.disabled), w = whereIs(items, s);
  let t = now, from = 0;
  if (s.start) t = s.start;
  else if (!s.playing) return out;
  else if (w.on >= 0) { t += itemLeft(items[w.on], blocks, s) * 1000; from = w.next; out.set(items[w.on].id, { at: now - (s.position || 0) * 1000, end: t, now: true }); }
  else { from = w.next; t = s.until || t + (s.remaining || 0) * 1000; }
  const order = items.slice(from).concat(loop && !s.start ? items.slice(0, Math.max(0, w.on >= 0 ? w.on : from)) : []);
  const from0 = t;
  for (const i of order) {
    let note = '', gap = 0, cut = 0;
    if (isTime(i.startAt)) {
      const f = onDay(i.startAt, t), d = (f - t) / 1000;
      if (d > 1 && d < 43200) { note = `${gapText(d)} gap before`; gap = d; t = f; }
      else if (d < -1 && d > -43200) {
        note = i.startMode === 'soft' ? `${gapText(-d)} late` : `cuts in ${gapText(-d)} early`;
        if (i.startMode !== 'soft' && f > from0) {               // still to come: it shortens or drops what was planned after that time
          cut = -d; t = f;
          for (const p of out.values()) { if (p.at >= f) { p.note = 'not reached in time'; p.lost = true; } p.end = Math.max(p.at, Math.min(p.end, f)); }
        }
      }
    }
    const end = t + itemLen(i, blocks) * 1000;
    out.set(i.id, { at: t, end, note, gap, cut });
    t = end;
  }
  return out;
}
// Seconds until the end of the playlist, without gaps or looping.
function playlistLeft({ items: all, blocks }, s) {
  const items = all.filter(i => !i.disabled), w = s.playing ? whereIs(items, s) : { on: -1, next: 0 };
  return (w.on >= 0 ? itemLeft(items[w.on], blocks, s) : 0) + items.slice(w.next).reduce((a, i) => a + itemLen(i, blocks), 0);
}
// The soonest thing that will happen at a set time, or the next ad break in the running order.
function nextFixed(c, s, now) {
  const found = [], add = (label, at) => { if (at) found.push({ label, at }); };
  const name = (list, id) => ((list || []).find(x => x.id === id) || {}).name;
  const list = c.playlists.find(l => l.id === s.listId) || { items: [] };
  for (const i of list.items) if (!i.disabled && isTime(i.startAt)) add(i.title || name(c.blocks, i.blockId) || 'Fixed start', nextTime(i.startAt, [], now));
  for (const l of c.playlists) if (l.id !== s.listId && l.days && l.days.length && (!l.fromDate || l.items.some(i => !i.disabled))) add(l.name, nextTime(l.startAt || '00:00:00', l.days, now, l));
  const what = { live: 'Live', endLive: 'End live', play: 'Start playlist', stop: 'Stop playlist', item: 'Playlist item' };
  for (const e of c.events || []) if (e.enabled !== false && !/^graphic/.test(e.action)) add(name(c.blocks, e.ref) || name(c.inputs, e.ref) || name(c.playlists, e.ref) || what[e.action] || 'Event', nextTime(e.time, e.days, now));
  if (s.playing) {
    const times = planTimes({ ...list, blocks: c.blocks }, s, now);
    for (const i of list.items) {
      const b = i.type === 'block' && (c.blocks || []).find(x => x.id === i.blockId), t = times.get(i.id);
      if (b && b.kind === 'ad' && t && !t.now) add(b.name, t.at);
    }
  }
  return found.sort((a, b) => a.at - b.at)[0] || null;
}
// Put the picked entries together at `index` (a position in the list as it is now).
const moveTo = (list, picked, index) => { const out = x => !picked.has(x.id); return [...list.slice(0, index).filter(out), ...list.filter(x => picked.has(x.id)), ...list.slice(index).filter(out)]; };
// Equivalent clock times collide only on shared scheduled weekdays in the date range.
function playlistSummary(list, playlists, blocks) {
  const active = list.items.filter(i => !i.disabled);
  const seconds = active.reduce((n, i) => n + itemLen(i, blocks), 0);
  const conflicts = playlists.filter(other => {
    if (other.id === list.id || !list.days?.length || !other.days?.length) return false;
    const start = [list.fromDate, other.fromDate].filter(Boolean).sort().pop() || '2000-01-01';
    const end = [list.toDate, other.toDate].filter(Boolean).sort()[0];
    const d = new Date(start + 'T12:00:00');
    if (onDay(list.startAt || '00:00', d) !== onDay(other.startAt || '00:00', d)) return false;
    if (other.fromDate && !other.items.some(i => !i.disabled)) return false;
    for (let n = 0; n < 7 && (!end || localDate(d) <= end); n++, d.setDate(d.getDate() + 1)) {
      if (list.days.includes(d.getDay()) && other.days.includes(d.getDay())) return true;
    }
    return false;
  });
  return { seconds, enabled: active.length, skipped: list.items.length - active.length,
    live: active.filter(i => i.type === 'live').length, breaks: active.filter(i => i.type === 'block').length,
    loop: active.find(i => i.loopGroup), conflicts };
}

// How long a channel has been on air. Counts to its last status, so it stands still if the channel does.
function airTime(s) {
  if (!s.onAir || !s.airSince) return '';
  const t = Math.max(0, Math.floor((s.at - s.airSince) / 1000)), days = Math.floor(t / 86400);
  return (days ? days + 'd ' : '') + [t / 3600 % 24, t / 60 % 60, t % 60].map(x => String(Math.floor(x)).padStart(2, '0')).join(':');
}

if (typeof module !== 'undefined') module.exports = { airTime, localDate, onDay, playlistSummary, fillDay, dayCoverage, playlistDates, dayStart, moveTo, clipLen, isTime, itemLen, nextTime, planTimes, playlistLeft, nextFixed };
