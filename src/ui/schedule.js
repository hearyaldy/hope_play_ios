'use strict';
// Repeat rules, date patterns and copies of a day. Pure functions, unit tested.
const planner = typeof module !== 'undefined' ? require('./plan') : { dayCoverage, clipLen, localDate, onDay };
const mediaKey = path => path.replaceAll('/', '\\').toLowerCase();
const noon = date => new Date(date + 'T12:00:00');
const addDays = (date, n) => { const d = noon(date); d.setDate(d.getDate() + n); return planner.localDate(d); };
const isFilled = l => l.items.some(i => !i.disabled);
const startOf = l => { const [h, m, s = 0] = (l.startAt || '00:00:00').split(':').map(Number); return h * 3600 + m * 60 + s; };

// The day a playlist is judged on: its date, its next weekday, or today.
function planDate(list, today) {
  if (list.fromDate) return list.fromDate;
  for (let n = 0; list.days?.length && n < 7; n++) {
    const date = addDays(today, n);
    if (list.days.includes(noon(date).getDay())) return date;
  }
  return today;
}
// Chosen weekdays between two dates, every week or every few weeks. Weeks start on Sunday.
function patternDates({ from, to, days, every = 1 }) {
  const dates = [], first = noon(from).getDay();
  for (let n = 0; n <= 366; n++) {
    const date = addDays(from, n);
    if (!(date <= to)) break;
    if (days.includes(noon(date).getDay()) && Math.floor((first + n) / 7) % every === 0) dates.push(date);
  }
  return dates;
}
// Programme files in the order they are planned to start. Ads and stills are meant to repeat, so they are left out.
// Another playlist takes over when it starts. `force` ({list, date}) is judged even when nothing schedules it.
function scheduledPlays(playlists, blocks, from, to, force) {
  const starts = new Map();
  const add = (list, date) => {
    const at = planner.onDay(list.startAt || '00:00:00', noon(date)), old = starts.get(at);
    const rank = x => force && x.list === force.list && x.date === force.date ? 2 : x.list.fromDate ? 1 : 0;
    const next = { list, date, at };
    if (!old || rank(next) > rank(old) || (rank(next) === rank(old) && list.fromDate)) starts.set(at, next);
  };
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const day = noon(date).getDay();
    for (const list of playlists) {
      if (isFilled(list) && list.days?.includes(day) && (!list.fromDate || (date >= list.fromDate && date <= list.toDate))) add(list, date);
    }
  }
  if (force && isFilled(force.list)) add(force.list, force.date);
  const airings = [...starts.values()].sort((a, b) => a.at - b.at), plays = [];
  airings.forEach(({ list, date }, n) => {
    const day = planner.dayCoverage(list, blocks, date), stop = Math.min(day.end, airings[n + 1]?.at ?? Infinity);
    for (const [start, , index] of day.ranges) {
      const item = list.items[index];
      const block = item.type === 'block' && blocks.find(b => b.id === item.blockId);
      if (item.isAd || item.category === 'Ad' || (block && block.kind === 'ad')) continue;
      let at = start;
      for (const clip of block ? block.clips : [item]) {
        const end = at + planner.clipLen(clip) * 1000;
        if (at >= stop) break;
        if (clip.type === 'file' && clip.path && !clip.isAd && !clip.info?.image && end > at) {
          plays.push({ key: mediaKey(clip.path), start: at, end: Math.min(end, stop), list, date, itemId: item.id, title: clip.title || item.title || '' });
        }
        at = end;
      }
    }
  });
  return plays;
}
// Plays closer than `hours` to the same file, each with its nearest neighbour.
function findRepeats(plays, hours) {
  const files = new Map(), found = [];
  if (!(hours > 0)) return found;
  for (const p of plays) files.has(p.key) ? files.get(p.key).push(p) : files.set(p.key, [p]);
  for (const all of files.values()) {
    all.sort((a, b) => a.start - b.start);
    all.forEach((p, n) => {
      const near = [all[n - 1], all[n + 1]].filter(Boolean).map(other => ({ ...p, other, apart: Math.max(0, p.start - other.end, other.start - p.end) }));
      const best = near.sort((a, b) => a.apart - b.apart)[0];
      if (best && best.apart < hours * 3600000) found.push(best);
    });
  }
  return found.sort((a, b) => a.start - b.start);
}
const playsAround = (list, date, playlists, blocks, hours) => {
  const reach = Math.ceil(hours / 24) + 1;
  return scheduledPlays(playlists, blocks, addDays(date, -reach), addDays(date, reach), { list, date });
};
const listRepeats = (list, date, playlists, blocks, hours) => !(hours > 0) ? [] :
  findRepeats(playsAround(list, date, playlists, blocks, hours), hours).filter(p => p.list === list && p.date === date);

function copyItems(items, makeId) {
  const loops = new Map();
  return items.map(i => {
    const copy = { ...structuredClone(i), id: makeId() };
    if (i.loopGroup) { if (!loops.has(i.loopGroup)) loops.set(i.loopGroup, makeId()); copy.loopGroup = loops.get(i.loopGroup); }
    return copy;
  });
}
// Put a day (an open playlist or a template) on other dates. A playlist at the same date and start time is the
// one in the way: an empty one is filled, others are kept or replaced. The one playing is never touched.
function planCopies({ playlists, blocks, source, dates, replace, playingId, makeId, name, group, groupId }) {
  const out = [...playlists], added = [], filled = [], replaced = [], kept = [], busy = [];
  const { startAt = '00:00:00', loop = true, next, switchMode = 'cut' } = source;
  for (const date of [...new Set(dates)].sort()) {
    const at = out.findLastIndex(l => l.fromDate && date >= l.fromDate && date <= l.toDate && startOf(l) === startOf(source));
    const old = out[at];
    const day = { items: copyItems(source.items, makeId), loop, next, switchMode, clock: true };
    if (!old) {
      out.push({ id: makeId(), name: name(date), group, groupId, days: [noon(date).getDay()], fromDate: date, toDate: date, startAt, ...day });
      added.push(date);
    } else if (old.id === source.id || old.id === playingId) busy.push(date);
    else if (isFilled(old) && !replace) kept.push(date);
    else { (isFilled(old) ? replaced : filled).push(date); out[at] = { ...old, ...day }; }
  }
  const used = new Set(source.items.map(i => i.blockId).filter(Boolean)), have = new Set(blocks.map(b => b.id));
  const lost = (source.blocks || []).filter(b => used.has(b.id) && !have.has(b.id));
  return { playlists: out, blocks: lost.length ? blocks.concat(structuredClone(lost)) : blocks, added, filled, replaced, kept, busy,
    changed: added.length + filled.length + replaced.length };
}
const makeTemplate = (list, blocks, name, id) => {
  const used = new Set(list.items.map(i => i.blockId));
  const { startAt, loop, next, switchMode } = list;
  return structuredClone({ id, name, startAt, loop, next, switchMode, items: list.items, blocks: blocks.filter(b => used.has(b.id)) });
};
if (typeof module !== 'undefined') module.exports = { planDate, patternDates, scheduledPlays, findRepeats, listRepeats, planCopies, makeTemplate, mediaKey, addDays };
