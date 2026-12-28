'use strict';
// When a graphic shows by itself, and which title it carries. Pure logic: no timers or drawing.
const { parseTime } = require('./automation');
const DAY = 86400;
const key = d => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
const usesProgrammes = g => (g.elements || []).some(e => !e.hidden && (e.runs || []).some(r => /\{(next-programme(-time)?|programmes)\}/.test(r.text)));

// A window in local time, with a showing at its start and then every `every` minutes.
// A window past midnight belongs to the day it began.
function timedOn(g, now) {
  const d = new Date(now), sec = d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
  const from = parseTime(g.from) ?? 0, to = parseTime(g.to) ?? DAY, length = to > from ? to - from : to + DAY - from;
  for (const back of [0, 1]) {
    const into = sec + back * DAY - from;
    if (into < 0 || into >= length) continue;
    const start = new Date(d); start.setHours(12, 0, 0, 0); start.setDate(start.getDate() - back);
    if (g.days?.length && !g.days.includes(start.getDay())) continue;
    if ((g.fromDate && key(start) < g.fromDate) || (g.toDate && key(start) > g.toDate)) continue;
    const every = Math.max(0, Number(g.every) || 0) * 60;
    return !every || into % every < (Number(g.show) || 8);
  }
  return false;
}
// `clip` is what is on air: {kind, ad, played, left, length} in seconds. `next` tells whether another programme is known.
function automaticOn(g, { now, clip, next }) {
  if (g.trigger === 'always') return true;
  if ((g.trigger === 'end' || g.trigger === 'timed') && !next && usesProgrammes(g)) return false;    // nothing to announce
  if (g.trigger === 'timed') return timedOn(g, now);
  if (!clip || clip.kind !== 'main' || clip.length < (Number(g.minLength) || 0) * 60) return false;
  if (g.trigger === 'clip') { const t = clip.played, d = Number(g.delay) || 0; return t >= d && t < d + (Number(g.show) || 8); }
  if (g.trigger === 'end') { const before = Number(g.before) || 60; return !clip.ad && clip.left <= before && clip.left > before - (Number(g.show) || 8) && clip.left > 0; }
  return false;
}
// A graphic placed at a moment of this clip. `at` is seconds into the file. With two at once, the one that began last.
// One whose title was removed is left out: never show another name instead.
function placedOn(g, list, at) {
  let found = null;
  for (const e of list || []) if (e.graphic === g.id && at >= e.at && at < e.at + e.seconds && (!found || e.at >= found.at) && (!e.title || g.titles?.some(t => t.id === e.title))) found = e;
  return found;
}
// The chosen title, or the first one. A chosen title that was removed gives nothing: never show another name instead.
function titleOf(g, id) {
  if (!g.titles?.length) return null;
  const t = id === undefined ? g.titles[0] : g.titles.find(x => x.id === id);
  return t ? { line1: String(t.line1 || ''), line2: String(t.line2 || ''), line3: String(t.line3 || '') } : null;
}
// Programmes still to start, without ads, promos, breaks, filler, or the rest of an interrupted clip.
const isProgramme = s => ['', 'Queued', 'Live'].includes(s.kind) && !s.clip.isAd && !['Ad', 'Promo'].includes(s.clip.category);
module.exports = { timedOn, automaticOn, placedOn, titleOf, isProgramme, usesProgrammes };
