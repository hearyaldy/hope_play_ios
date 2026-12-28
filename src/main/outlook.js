'use strict';
// What will be on screen until the end of tomorrow, from the same planner that runs the channel.
const { Automation } = require('../engine/automation');
const endOfTomorrow = now => { const d = new Date(now); d.setHours(48, 0, 0, 0); return d.getTime(); };
const isScheduled = c => (c.playlists || []).some(l => l.days?.length);

// `state` is the running channel's own position, from its process. Without it: as if Play were pressed now.
function forecast(c, state, now) {
  const a = new Automation(c), full = { full: true, horizon: endOfTomorrow(now) - now, steps: 20000 };
  if (!state?.playing) return a.project(now, 0, null, full);
  a.setList(state.listId, false);
  for (const k of ['cursor', 'cursorIndex', 'insert', 'selection', 'resume', 'join', 'fillerIndex', 'aired']) if (state[k] !== undefined) a[k] = state[k];
  return a.project(now, state.remaining, state.current, full);
}
// Gaps per day, ignoring moments shorter than ten seconds.
function gapsByDay(gaps, now) {
  const d = new Date(now); d.setHours(24, 0, 0, 0);
  const midnight = d.getTime();
  return [['Today', now, midnight], ['Tomorrow', midnight, endOfTomorrow(now)]].map(([day, from, to]) => {
    const parts = gaps.map(g => ({ from: Math.max(g.from, from), to: Math.min(g.to, to) })).filter(g => g.to - g.from >= 10000);
    return { day, gaps: parts, seconds: Math.round(parts.reduce((n, g) => n + g.to - g.from, 0) / 1000) };
  }).filter(x => x.gaps.length);
}
function outlook(c, state, onAir, now) {
  if (!onAir && !isScheduled(c)) return [];
  const f = forecast(c, state, now);
  // A channel that is not playing has nothing to lose today.
  return gapsByDay(f.gaps, now).filter(x => x.day === 'Tomorrow' || state?.playing || onAir);
}
module.exports = { forecast, gapsByDay, outlook };
