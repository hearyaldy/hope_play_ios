'use strict';
const playlistChecks = new WeakMap();
let listView = 'Lists', insightKeys = [];
function recordPlaylistChecks(lists, blocks, inputs, issues) {
  const time = new Date().toLocaleTimeString();
  for (const l of lists) playlistChecks.set(l, { time, blocks, inputs, issues: [] });
  for (const issue of issues) playlistChecks.get(issue.l).issues.push(issue);
  refreshPlaylistTools();
}
for (const button of document.querySelectorAll('#listViews button')) {
  button.onclick = () => {
    if (!ch() || listView === button.textContent) return;
    listView = button.textContent;
    for (const b of button.parentNode.children) b.setAttribute('aria-pressed', String(b === button));
    $('#listInsights').hidden = listView === 'Lists';
    insightKeys = [];
    if (listView === 'Lists') { shownPlaylist = null; lists(); }
    else refreshPlaylistTools();
  };
}
function refreshPlaylistInsights(x) {
  if (listView === 'Lists') return;
  const c = ch(), l = openList(), box = $('#listInsights'), scan = playlistChecks.get(l);
  const keys = [l, c.playlists, c.blocks, c.inputs, scan, x.start, c.repeatHours];
  if (keys.every((k, i) => k === insightKeys[i])) return;
  const top = insightKeys[0]?.id === l.id ? box.scrollTop : 0;
  insightKeys = keys;
  const s = playlistSummary(l, c.playlists, c.blocks);
  const section = title => h('h4', null, title);
  const stat = (name, value) => h('div', { class: 'listStat' }, name, h('strong', null, String(value)));
  const action = (text, onclick, style = '') => h('button', { onclick, class: style }, text);
  const jump = i => {
    sel.clear(); sel.add(i.id); anchor = i.id; mark();
    $('#rows tr.sel')?.scrollIntoView({ block: 'center' });
  };
  box.replaceChildren(h('b', null, l.name), h('div', { class: 'dim' },
    [l.group, l.days.length ? (l.fromDate || daysText(l.days)) + ' · ' + l.startAt : 'Manual start'].filter(Boolean).join(' · ')));
  if (listView === 'Summary') {
    box.append(section('One pass'), stat('Duration', dur(s.seconds)), stat('Clips', s.enabled - s.live - s.breaks),
      stat('Live', s.live), stat('Blocks', s.breaks), stat('Skipped', s.skipped),
      section('Daily coverage'), coverageTrack(x), stat('Covered', dur(x.used / 1000)),
      stat('Gaps', dur(x.short)), stat('Overrun', dur(x.over)), action('View timing', showCoverage));
    if (l.groupId) {
      const group = c.playlists.filter(p => p.groupId === l.groupId);
      box.append(section('Group'), stat('Playlists', group.length),
        stat('Empty', group.filter(p => !p.items.some(i => !i.disabled)).length));
    }
  } else {
    const checked = scan && scan.blocks === c.blocks && scan.inputs === c.inputs;
    box.append(section('Media health'), action(checked ? 'Scan again' : 'Scan media', () => checkPlaylists(true)),
      h('div', { class: 'dim' }, checked ? scan.time + ' · ' + scan.issues.length + ' issues' : 'Files have not been checked.'));
    box.append(action('Relink folder…', relinkChannelFolder), section('Schedule'));
    if (!s.enabled) box.append(h('div', { class: 'warn' }, 'No enabled entries.'));
    if (s.conflicts.length) box.append(action('Same start as ' + s.conflicts.map(p => p.name).join(', ') + ' · Edit schedule', () => editList(l), 'warn'));
    if (s.loop) box.append(action('Clip loop active · Go to loop', () => jump(s.loop), 'warn'));
    if (x.cuts) box.append(action(x.cuts + ' fixed starts cut content', showCoverage, 'warn'));
    if (x.over) box.append(action(dur(x.over) + ' beyond day end', showCoverage, 'warn'));
    if (x.short) {
      box.append(action(dur(x.short) + (x.repeats ? ' covered by repeats' : ' unfilled in one pass'), showCoverage));
      if (!x.repeats) box.append(action('Fill gaps…', autoFill));
    } else if (!x.over && !x.cuts) box.append(h('div', null, 'Full day covered.'));
    box.append(section('Repeats'), action(c.repeatHours ? 'Same file at least ' + c.repeatHours + ' h apart · Change' : 'Set how far apart repeats must be…', repeatRule));
    if (c.repeatHours) {
      const again = repeatsNow(l), first = new Map(again.map(r => [r.itemId, r]));
      if (!again.length) box.append(h('div', null, 'No repeats too close together.'));
      for (const r of [...first.values()].slice(0, 20)) box.append(action(repeatText(r), () => jump({ id: r.itemId }), 'warn'));
      if (first.size > 20) box.append(h('div', { class: 'dim' }, 'And ' + (first.size - 20) + ' more. Open Timeline to see them all.'));
    }
    if (checked && scan.issues.length) {
      box.append(section('Scan results'));
      for (const { i, message, warning, source } of scan.issues) {
        box.append(i ? action(message, () => jump(i), warning ? 'warn' : 'bad') : h('div', null, message));
        if (source) box.append(action('Relink source…', () => relinkSource(source)));
      }
    }
  }
  box.scrollTop = top;
}
