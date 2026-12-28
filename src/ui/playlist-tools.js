'use strict';
// Playlist and block edits use immutable arrays. Keep those references, never the
// whole channel, so undo cannot rewind encoders, credentials, or live inputs.
const histories = new WeakMap();
let clipBuffer;
function historyFor(c) {
  if (!histories.has(c)) histories.set(c, { undo: [], redo: [] });
  return histories.get(c);
}
function snapshot(c) {
  return { playlists: c.playlists, blocks: c.blocks, open: openId.get(c.id) || c.activeId || c.playlists[0].id };
}
function commitChannel(c, changes, remember = true) {
  if (c.operatorLocked) return toast(c.name + ' is locked.', 'error');
  if (remember && (changes.playlists || changes.blocks)) {
    const history = historyFor(c);
    history.undo.push(snapshot(c));
    if (history.undo.length > 50) history.undo.shift();
    history.redo.length = 0;
  }
  Object.assign(c, changes);
  call('channel:patch', { id: c.id, patch: clone(changes) });
  if (changes.playlists || changes.blocks || changes.events || changes.filler) outlookSoon();
  if (c.id === chId && (changes.playlists || changes.blocks || changes.inputs)) refreshPlaylistTools();
}
function refreshOrder(id) {
  openId.set(chId, id); anchor = null; sel.clear();
  quick(); playlist(); panel(); capRefresh();
}
function undoOrder(redo = false) {
  const c = ch(), history = historyFor(c), from = redo ? history.redo : history.undo;
  const state = from.at(-1);
  if (!state) return;
  if (st().playing && !state.playlists.some(l => l.id === airList().id)) {
    toast('Switch to a different playlist before removing the playing playlist.', 'error'); return;
  }
  from.pop(); (redo ? history.undo : history.redo).push(snapshot(c));
  // Saving an external file cannot be undone. Keep its latest binding and dirty check.
  const current = new Map(c.playlists.map(l => [l.id, l]));
  const playlists = state.playlists.map(l => {
    const bound = current.get(l.id);
    if (!bound?.file) return l;
    return { ...l, file: bound.file, savedAt: bound.savedAt, savedSig: bound.savedSig };
  });
  commitChannel(c, { playlists, blocks: state.blocks }, false);
  refreshOrder(state.open);
}
function copyClips() {
  const c = ch(), items = openList().items.filter(i => sel.has(i.id));
  if (!items.length) return toast('Select clips to copy.');
  clipBuffer = clone({ channel: c.id, items, blocks: c.blocks.filter(b => items.some(i => i.blockId === b.id)) });
  refreshPlaylistTools();
  toast('Copied ' + count(items.length) + '. Paste into another playlist or channel.');
}
function pasteClips() {
  if (!clipBuffer) return toast('Copy clips from a playlist first.');
  const c = ch(), l = openList(), loops = new Map(), blocks = new Map(), add = [];
  let skipped = 0, cleared = 0;
  const clips = [];
  for (const i of clone(clipBuffer.items)) {
    if (i.type === 'live' && !c.inputs.some(input => input.id === i.inputId)) { skipped++; continue; }
    if (i.type === 'block') {
      const b = clipBuffer.blocks.find(x => x.id === i.blockId);
      if (!b) { skipped++; continue; }
      if (!blocks.has(b.id)) {
        let copy = c.blocks.find(x => x.id === b.id);
        if (!copy) {
          copy = { ...b, id: uid(), clips: b.clips.map(x => ({ ...x, id: uid() })) };
          add.push(copy);
        }
        blocks.set(b.id, copy.id);
      }
      i.blockId = blocks.get(b.id);
    }
    if (i.loopGroup) {
      if (!loops.has(i.loopGroup)) loops.set(i.loopGroup, uid());
      i.loopGroup = loops.get(i.loopGroup);
    }
    if (clipBuffer.channel !== c.id && (i.graphicsOverride || i.clipGraphics)) { delete i.graphicsOverride; delete i.clipGraphics; cleared++; }
    clips.push({ ...i, id: uid() });
  }
  if (!clips.length) return toast('The selected live inputs or blocks are unavailable here.', 'error');
  const items = [...l.items], at = items.findIndex(i => i.id === anchor);
  items.splice(at < 0 ? items.length : at + 1, 0, ...clips);
  patch({ playlists: c.playlists.map(x => x === l ? { ...x, items } : x), ...(add.length ? { blocks: c.blocks.concat(add) } : {}) });
  sel.clear(); clips.forEach(i => sel.add(i.id)); anchor = clips.at(-1).id;
  quick(); lists(); rows(); capRefresh();
  $('#rows tr.sel')?.scrollIntoView({ block: 'nearest' });
  toast('Pasted ' + count(clips.length) + (skipped ? '. Skipped ' + skipped + ' unavailable inputs or blocks' : '') +
    (cleared ? '. Used destination graphics rules for ' + count(cleared) : ''));
}
async function recoverPlaylist() {
  const c = ch(), versions = await call('playlist:versions', c.id);
  if (!versions || ch() !== c) return;
  if (!versions.length) return toast('A backup is created automatically before each playlist edit.');
  const selected = await formDialog('Playlist backups · ' + c.name, [
    { key: 'token', type: 'select', label: 'Version before an edit', options: versions.map(({ token, at }, i) => [token, (i + 1) + ' · ' + new Date(at).toLocaleString()]),
      hint: 'The last 20 versions are stored on this PC. Media files are not copied.' }
  ], {}, { save: 'Browse version' });
  if (!selected || ch() !== c) return;
  const request = { id: c.id, token: selected.token };
  const lists = await call('playlist:recover', request);
  if (!lists || ch() !== c) return;
  const r = await formDialog('Recover a playlist', [{ key: 'index', label: 'Playlist', type: 'select',
    options: lists.map((l, n) => [n, [l.date, l.name, count(l.count)].filter(Boolean).join(' · ')]),
    hint: 'Adds an independent copy without automatic start dates. The original stays in place.' }],
    { index: Math.max(0, lists.findIndex(l => l.name === openList().name)) }, { save: 'Recover copy' });
  if (!r || ch() !== c) return;
  const result = await call('playlist:recover', { ...request, index: r.index });
  if (!result || ch() !== c) return;
  patch({ playlists: c.playlists.concat(result.list), blocks: c.blocks.concat(result.blocks) });
  refreshOrder(result.list.id);
}
api.on('backup:error', text => toast(text, 'error'));

function dayFor(l) { return planDate(l, localDate(new Date())); }
function coverageTrack(x) {
  const width = x.end - x.start, pos = t => 100 * (t - x.start) / width + '%';
  return h('span', { class: 'dayTrack' },
    x.gaps.map(g => h('i', { style: 'left:' + pos(g.start) + ';width:' + 100 * (g.end - g.start) / width + '%' })),
    x.interruptions.map(at => h('i', { class: 'cutPoint', style: 'left:' + pos(at) })),
    x.over > 0 && h('i', { class: 'overPoint' }));
}
function showCoverage() {
  const l = openList(), x = dayCoverage(l, ch().blocks, dayFor(l));
  const d = modal(h('div', { class: 'dlg' }, h('h2', null, 'Daily coverage · ' + l.name),
    h('p', null, clockOf(x.start) + ' to ' + clockOf(x.end) + ' next day · ' + dur(x.used / 1000) + ' scheduled'),
    coverageTrack(x), h('p', null, coverageLabel(l, dayFor(l)).text),
    h('p', { class: 'dim' }, 'Blue shows scheduled media. Amber marks gaps. Red marks cuts or overflow. This estimate excludes repeats, filler and separate channel events.'),
    h('div', { class: 'coverageDetails' },
      x.gaps.map(g => h('p', { class: 'warn' }, clockOf(g.start) + ' – ' + clockOf(g.end) + ' · ' + dur((g.end - g.start) / 1000) + ' gap')),
      x.interruptions.map(t => h('p', { class: 'bad' }, clockOf(t) + ' · fixed start cuts earlier material')),
      x.over > 0 && h('p', { class: 'bad' }, dur(x.over) + ' beyond the day')),
    h('div', { class: 'actions' }, h('button', { onclick: () => d.close() }, 'Close'),
      h('button', { disabled: !x.gaps.length, onclick: () => { d.close(); autoFill(); } }, 'Auto-fill'))));
}
function playlistTools() {
  const action = (name, title, onclick, id) => h('button', { id, title, onclick }, name);
  return h('div', { class: 'orderTools' },
    action('Undo', 'Undo playlist edit (Ctrl+Z)', () => undoOrder(), 'undoOrder'),
    action('Redo', 'Redo playlist edit (Ctrl+Y)', () => undoOrder(true), 'redoOrder'),
    action('Copy', 'Copy selected clips (Ctrl+C)', copyClips, 'copyClips'),
    action('Paste', 'Paste after selection or at end (Ctrl+V)', pasteClips, 'pasteClips'),
    action('Timeline', 'See and arrange the day hour by hour', showTimeline, 'timeline'),
    action('Health', 'Check media, captions and dependencies', checkPlaylists, 'checkLists'),
    action('Auto-fill', 'Fill gaps from a media folder', autoFill, 'fillOrder'),
    action('Backups', 'Recover a previous playlist', recoverPlaylist, 'recoverOrder'),
    action('', 'Inspect daily coverage', showCoverage, 'coverage'));
}
function refreshPlaylistTools() {
  if (!$('#coverage') || !ch()) return;
  redrawTimeline?.();
  const l = openList(), x = dayCoverage(l, ch().blocks, dayFor(l)), history = historyFor(ch());
  $('#undoOrder').disabled = !history.undo.length;
  $('#redoOrder').disabled = !history.redo.length;
  $('#pasteClips').disabled = !clipBuffer;
  $('#copyClips').disabled = !sel.size;
  const summary = x.over ? dur(x.over) + ' over' : x.short ? dur(x.short) + ' short' : 'Full day';
  $('#coverage').replaceChildren(coverageTrack(x), h('span', { class: 'cut' }, summary));
  refreshPlaylistInsights(x);
  $('#coverage').title = 'Daily coverage · ' + summary + ' · View gaps and overruns';
}
document.addEventListener('keydown', e => {
  if (!ch() || ch().operatorLocked || !e.ctrlKey || e.altKey || $('dialog[open]') || !$('main').clientWidth ||
      e.target.closest?.('input,textarea,select,[contenteditable]') || window.getSelection()?.toString()) return;
  const key = e.key.toLowerCase();
  if (key === 'z' || key === 'y') undoOrder(key === 'y' || e.shiftKey);
  else if (key === 'c' && sel.size) copyClips();
  else if (key === 'v' && clipBuffer) pasteClips();
  else return;
  e.preventDefault();
});

async function checkPlaylists(onlyOpen) {
  const c = ch(), open = openList();
  const options = [['open', open.name], ...(open.groupId ? [['group', 'Group · ' + open.group]] : []), ['all', 'All playlists on ' + c.name]];
  const choice = onlyOpen === true ? { scope: 'open' } : await formDialog('Playlist health check', [{ key: 'scope', type: 'select', label: 'Check', options,
    hint: 'Probes each distinct media file and checks video captions, trims, blocks and live references. Skipped rows are excluded.' }], {}, { save: 'Scan' });
  if (!choice || ch() !== c) return;
  const lists = c.playlists.filter(l => choice.scope === 'all' || (choice.scope === 'group' ? l.groupId === open.groupId : l.id === open.id));
  const { blocks, inputs } = c;
  const files = new Set(), rows = [], issues = [];
  const issue = (l, i, message, warning = false, source) => issues.push({ l, i, message, warning, source });
  for (const l of lists) {
    if (!l.items.some(i => !i.disabled)) issue(l, null, 'Empty playlist', true);
    for (const item of l.items) {
      if (item.disabled) continue;
      const clips = item.type === 'block' ? c.blocks.find(b => b.id === item.blockId)?.clips : [item];
      if (!clips?.length) { issue(l, item, 'Missing or empty block'); continue; }
      for (const clip of clips) {
        if (clip.type === 'live') {
          if (!c.inputs.some(x => x.id === clip.inputId)) issue(l, item, 'Missing live input');
        } else if (!clip.path) issue(l, item, 'Missing media path', false, clip);
        else { files.add(clip.path); rows.push({ l, item, clip }); }
      }
    }
  }
  const paths = [...files], results = new Map(), progress = h('p', { role: 'status' }), body = h('div', { class: 'coverageDetails' });
  const close = h('button', { onclick: () => d.close() }, 'Cancel');
  const d = modal(h('div', { class: 'dlg wide' }, h('h2', null, 'Playlist health · ' + c.name), progress, body, close));
  for (let n = 0; n < paths.length; n += 8) {
    progress.textContent = 'Checked ' + n + ' of ' + paths.length + ' files…';
    const batch = await call('playlist:inspect', paths.slice(n, n + 8));
    if (!d.open) return;
    if (!batch) { progress.textContent = 'Scan failed. Check FFmpeg settings.'; close.textContent = 'Close'; return; }
    batch.forEach(x => results.set(x.file, x));
  }
  for (const { l, item, clip } of rows) {
    const r = results.get(clip.path), prefix = (clip.title || baseName(clip.path)) + ' · ';
    if (r.error) issue(l, item, prefix + r.error, false, clip);
    else {
      const start = clip.in || 0, end = clip.out || r.info.duration;
      if (!r.info.image && (start < 0 || end <= start || end > r.info.duration + 0.05)) issue(l, item, prefix + 'Invalid trim points');
      else if (!r.info.image && !clip.out && Math.abs(r.info.duration - clip.info?.duration) > 1) issue(l, item, prefix + 'File duration changed', true);
      if (r.caption && item.captionsOverride !== false) issue(l, item, prefix + r.caption, true);
    }
  }
  close.textContent = 'Close';
  recordPlaylistChecks(lists, blocks, inputs, issues);
  const warnings = issues.filter(i => i.warning).length;
  progress.textContent = lists.length + ' playlists · ' + paths.length + ' files · ' + (issues.length - warnings) + ' errors · ' + warnings + ' warnings';
  if (!issues.length) body.append(h('p', null, 'No issues found.'));
  for (const { l, i, message, warning, source } of issues.sort((a,b) => Number(a.warning) - Number(b.warning))) {
    body.append(h('div', { class: 'row' }, h('button', { class: warning ? 'warn grow' : 'bad grow', title: i?.path, onclick: () => {
      d.close();
      if (ch() !== c || !c.playlists.some(x => x.id === l.id)) return;
      refreshOrder(l.id);
      if (i) { sel.add(i.id); anchor = i.id; mark(); $('#rows tr.sel')?.scrollIntoView({ block: 'center' }); }
    } }, l.name + ' · ' + message),
      source && h('button', { onclick: () => { d.close(); relinkSource(source); } }, 'Relink')));
  }
}

async function autoFill() {
  const c = ch(), l = openList(), date = dayFor(l), blocks = c.blocks;
  const current = () => ch() === c && openList() === l && c.blocks === blocks;
  const coverage = dayCoverage(l, blocks, date);
  if (!coverage.gaps.length) return toast('There are no gaps to fill.');
  try { fillDay(l, blocks, date, [], false, uid); } catch (e) { return toast(e.message, 'error'); }
  const options = await formDialog('Auto-fill · ' + l.name, [
    { key: 'folder', type: 'folder', required: true, label: 'Media folder', hint: 'Uses supported files in filename order. The last clip in each gap is trimmed in the playlist only.' },
    { key: 'repeat', type: 'check', label: 'Repeat folder contents if needed' },
    { key: 'hours', type: 'number', min: 0, max: 720, label: 'Keep the same file apart (hours)',
      hint: '0 allows any repeat. Looks at this day and the scheduled days around it. Time that cannot be filled within this rule stays open.' }
  ], { repeat: false, hours: c.repeatHours || 0 }, { save: 'Preview fill' });
  if (!options || !current()) return;
  const busy = modal(h('div', { class: 'dlg' }, h('h2', null, 'Reading media folder…'),
    h('button', { onclick: () => busy.close() }, 'Cancel')));
  const found = await call('media:add', [options.folder]);
  if (!busy.open) return;
  busy.close();
  if (!found || !current()) return;
  const hours = options.hours || 0;
  const plan = fillDay(l, blocks, date, found.clips, options.repeat, uid, 2000,
    { hours, plays: hours ? playsAround(l, date, c.playlists, blocks, hours) : [] });
  if (!plan.added.length) return toast(plan.avoided ? 'Every clip in this folder plays within ' + hours + ' hours. Lower the hours or add more media.'
    : 'No usable clips found. Check the folder and media lengths.', 'error');
  const ignored = found.errors.length + found.clips.filter(i => clipLen(i) < 0.1).length;
  const detail = [count(plan.added.length) + ' to add, ' + plan.trimmed + ' trimmed.',
    dur(coverage.short) + ' open before, ' + dur(plan.coverage.short) + ' remaining.',
    plan.avoided ? 'Some time stays open to keep repeats ' + hours + ' hours apart.' : '',
    ignored ? ignored + ' unusable files skipped.' : '',
    plan.added.length >= 2000 ? 'Reached the limit of 2,000 additions per pass.' : '',
    st().playing && airList().id === l.id ? 'This playlist is currently playing.' : ''].filter(Boolean).join(' ');
  if (!await ask('Apply auto-fill to ' + l.name + '?', detail, 'Apply fill') || !current()) return;
  setItems(plan.items); sel.clear(); anchor = null; lists(); rows(); capRefresh();
  toast('Added ' + count(plan.added.length) + ' to ' + l.name);
}
