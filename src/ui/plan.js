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
function nextTime(time, days, now) {
  if (!isTime(time)) return null;
  for (let i = 0; i <= 7; i++) {
    const d = new Date(now); d.setDate(d.getDate() + i);
    const t = onDay(time, d);
    if (t > now && (!days || !days.length || days.includes(d.getDay()))) return t;
  }
  return null;
}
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
  for (const l of c.playlists) if (l.id !== s.listId && l.days && l.days.length) add(l.name, nextTime(l.startAt || '00:00:00', l.days, now));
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
if (typeof module !== 'undefined') module.exports = { moveTo, clipLen, isTime, itemLen, nextTime, planTimes, playlistLeft, nextFixed };
