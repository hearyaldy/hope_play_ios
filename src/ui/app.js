'use strict';
const $ = s => document.querySelector(s);
let S = { channels: [], settings: {}, tools: {} }, chId = null, tab = 'Targets';
const live = new Map(), logs = new Map(), sel = new Set();
let anchor = null, cleanWait = null, listSig = '';
const ch = () => S.channels.find(c => c.id === chId);
const st = () => live.get(chId) || {};
const cmd = (c, x = {}) => call('cmd', { channel: chId, cmd: c, ...x });
const patch = p => commitChannel(ch(), p);
$('#deskBtn').append(icon('desk'), h('span', { class: 'lb' }, 'Playlist editor')); $('#deskBtn').onclick = () => call('desk:show');
const sections = { Targets: 'target', Graphics: 'graphic', Live: 'live', Captions: 'captions', Schedule: 'schedule', 'Ads & filler': 'ad', Log: 'desk', Setup: 'settings' };
const TYPE = { rtmp: 'RTMP', srt: 'SRT', udp: 'UDP', ndi: 'NDI', sdi: 'SDI', file: 'Recording' };

// ---------- channel strip ----------
function strip() {
  $('#channels').style.setProperty('--count', Math.min(5, S.channels.length));
  $('#channels').classList.toggle('many', S.channels.length > 5);
  $('#channels').replaceChildren(...S.channels.map(c => h('div', { class: 'chanbox' }, h('button', { class: 'chan' + (c.color ? ' tinted' : ''), style: c.color ? '--channel:' + c.color : '', title: c.name + (S.channels.indexOf(c) < 9 ? ' · Alt+' + (S.channels.indexOf(c) + 1) : ''), role: 'tab', 'aria-selected': String(c.id === chId), onclick: () => choose(c.id), 'data-id': c.id },
    h('canvas', { width: 240, height: 135 }), h('b', { class: 'cut' }, (c.operatorLocked ? '🔒 ' : '') + c.name), h('span', { class: 'tag' }, 'Starting'), h('span', { class: 'mini', 'aria-hidden': 'true' }, h('i'), h('i')), h('span', { class: 'cut dim num' })), earBtn(c.id),
    h('button', { class: 'channelSetup', title: 'Setup · ' + c.name, 'aria-label': 'Setup for ' + c.name,
      disabled: c.operatorLocked, onclick: () => {
        if (chId !== c.id) choose(c.id);
        tab = 'Setup'; showPanel(); panel();
        $('#panel input')?.focus();
      } }, '⚙'))));
  earMarks();
  $('.chan[aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  if (!$('#wall').hidden) wall.build(S.channels);
  S.channels.forEach(c => stripStatus(c.id));
}
function stripStatus(id) {
  const b = $(`.chan[data-id="${id}"]`), s = live.get(id); if (!b || !s) return;
  b.classList.toggle('alerting', channelIssues(s).length > 0);
  const t = b.querySelector('.tag'); t.textContent = s.onAir ? 'ON AIR' : 'Off air'; t.className = `tag ${s.onAir ? 'air' : ''}`;
  const bad = Object.values(s.targets).filter(x => x.state !== 'live').length, n = Object.keys(s.targets).length;
  b.querySelectorAll('.mini i').forEach((e, i) => { e.style.height = dbHeight((s.meter || [])[i]); }); b.classList.toggle('hush', !!s.silent);
  b.lastChild.textContent = s.silent ? noSound(s) : s.onAir && bad ? `${n - bad} of ${n} targets live` : s.title || (s.playing ? 'Waiting' : 'Stopped');
}
function choose(id) { const other = chId && chId !== id; chId = id; listSig = ''; sel.clear(); anchor = null; call('watch', id); strip(); monitor(); playlist(); panel(); capRefresh(); drawCalendar(); syncChannelLock(); paintChannel(); const own = other && ch()?.layout && readLayout('savedLayouts')[ch().layout]; if (own) applyLayout(own); }

// ---------- on-air bar ----------
const airList = () => { const c = ch(); return c.playlists.find(l => l.id === st().listId) || c.playlists[0]; };
const openId = new Map();                          // channel -> playlist open in the window
const openList = () => { const c = ch(); return c.playlists.find(l => l.id === openId.get(c.id)) || airList(); };
const patchList = (id, p) => commitChannel(ch(), { playlists: ch().playlists.map(l => l.id === id ? { ...l, ...p } : l) }, !('savedSig' in p));
const setItems = items => patchList(openList().id, { items });
const allItems = c => c.playlists.flatMap(l => l.items);

function monitor() {
  const c = ch(), m = $('#onair');
  $('#cue video')?.pause();
  if (!c) return;
  const timer = (id, label) => h('div', { class: 'timer' }, h('span', { id: id + 'L', class: 'cut' }, label), h('b', { id }, '00:00'));
  m.replaceChildren(
    h('div', { id: 'cue' }),
    h('div', { class: 'screen' }, h('small', { class: 'monitorLabel' }, 'Programme'), earBtn(c.id, 'big'), h('canvas', { id: 'pgm', width: 480, height: Math.round(480 * c.format.height / c.format.width) }), h('div', { class: 'meters', 'aria-hidden': 'true' }, h('div', { class: 'meter' }, h('i')), h('div', { class: 'meter' }, h('i')))),
    h('div', { class: 'timers' }, timer('tPlayed', 'Clip played'), timer('tClip', 'Clip length'), timer('tList', 'Playlist left'), timer('tFixed', 'Next fixed time')),
    h('div', { class: 'title' }, h('b', { id: 'channelName', class: 'cut' }, c.name), h('span', { id: 'kind', class: 'tag' }), h('div', { id: 'now', class: 'big cut' }), h('div', { class: 'bar' }, h('i', { id: 'prog' }))),
    h('div', { id: 'comingUp' }, h('b', null, 'Coming up'), [0,1,2].map(i => h('span', { id: i ? 'next' + i : 'next', class: 'cut', 'data-number': i + 1 }))),
    h('div', { class: 'count' }, h('div', { class: 'countHead' }, h('span', { id: 'countLabel' }, 'Remaining'), h('time', { id: 'clock', title: 'Local time' }, clockOf(Date.now()))), h('div', { id: 'left', role: 'timer', 'aria-label': 'Time left in clip' }, '00:00')));
  $('#dock').replaceChildren(
    h('div', { class: 'transport' }, ibtn('play', 'Play', { id: 'play', onclick: () => cmd('play') }), ibtn('pause', 'Pause', { id: 'pause', onclick: () => cmd('pause', { on: !st().paused }) }), ibtn('next', 'Next', { id: 'nextBtn', onclick: () => cmd('next') }),
      ibtn('restart', 'Restart', { id: 'restart', onclick: () => cmd('restart') }), ibtn('stop', 'Stop', { id: 'stop', onclick: () => cmd('stop') })),
    h('div', { id: 'quick' }), h('div', { class: 'airControl' }, h('b', { class: 'cut', id: 'airChannel' }, c.name), ibtn('air', 'Go on air', { id: 'air', onclick: goAir })));
  refreshPreview(); quick(); update(); earMarks(); markShortcuts();
}
async function goAir() {
  if (st().onAir) { if (await ask('Take this channel off air?', `All targets of ${ch().name} will be disconnected.`, 'Go off air')) cmd('onAir', { on: false }); return; }
  if (!ch().targets.some(t => t.enabled !== false)) { tab = 'Targets'; showPanel(); panel(); toast('Add an encoder target first', 'error'); return; }
  const c = ch();
  if (!await preflight(c, true) || !S.channels.includes(c) || c.operatorLocked) return;
  await call('cmd', { channel: c.id, cmd: 'onAir', on: true });
  if (!live.get(c.id)?.playing) call('cmd', { channel: c.id, cmd: 'play' });
}
function showAirTime(s) {
  const e = $('#airTime'), time = airTime(s);
  e.textContent = time || 'Off air'; e.classList.toggle('air', !!time);
  e.title = time ? `On air since ${new Date(s.airSince).toLocaleString('en-GB')}` : '';
}
const gfxIcon = g => { const t = (g.elements || []).map(e => e.type), clock = JSON.stringify(g.elements || []).includes('{time'); return t.includes('image') ? 'logo' : clock ? 'schedule' : t.includes('ticker') ? 'text' : 'graphic'; };
function quick() {
  const c = ch(), q = $('#quick'); if (!q) return;
  const go = t => () => { tab = t; showPanel(); panel(); };
  q.replaceChildren(
    h('div', { class: 'dockgroup' }, h('h3', null, 'Live inputs'), h('div', { class: 'row' }, c.inputs.map(i => h('button', { class: 'input', 'data-live': i.id, title: `Cut to ${i.name}`, onclick: () => st().liveId === i.id ? cmd('endLive', { mode: 'resume' }) : cmd('live', { id: i.id }) },
      h('canvas', { width: 160, height: Math.round(160 * c.format.height / c.format.width) }), h('span', { class: 'row' }, h('span', { class: 'dot' }), h('span', { class: 'cut grow' }, i.name)))),
      !c.inputs.length && ibtn('live', 'Add input', { onclick: go('Live') }), c.inputs.length > 0 && ibtn('endLive', 'End live', { id: 'liveNext', onclick: () => cmd('endLive', { mode: 'next' }) }))),
    h('div', { class: 'dockgroup flow' }, h('h3', null, 'Captions and graphics'), h('div', { class: 'row' }, ibtn('captions', 'Captions', { id: 'capBtn', title: 'Show or hide captions', onclick: () => { patch({ captions: { ...capStyle(), on: !capStyle().on } }); if (tab === 'Captions') panel(); update(); } }), c.graphics.map(g => ibtn(gfxIcon(g), g.name, { 'data-gfx': g.id, title: g.name, onclick: () => toggleGraphic(g) })), !c.graphics.length && ibtn('graphic', 'Add graphic', { onclick: go('Graphics') }))),
    h('div', { class: 'dockgroup flow' }, h('h3', null, 'Play ad break now'), h('div', { class: 'row' }, c.blocks.map(b => ibtn('ad', b.name, { title: b.name, onclick: () => cmd('block', { id: b.id, mode: 'cut', after: 'resume' }) })), !c.blocks.length && ibtn('ad', 'Add break', { onclick: go('Ads & filler') }))),
    h('div', { class: 'dockgroup airTimeBox' }, h('h3', null, 'Time on air'), h('time', { id: 'airTime', class: 'num', role: 'timer', 'aria-label': 'Time on air' })));
  showAirTime(st());
}
function update() {
  const s = st(), $t = (id, t) => { const b = document.getElementById(id), e = b && (b.querySelector('.lb') || b); if (e && e.textContent !== t) e.textContent = t; return b; };
  if (!$('#left') || !ch()) return;
  const c = ch(), list = airList(), now = Date.now();
  $t('channelName', c.name); $t('airChannel', c.name); $('#airChannel').title = c.name;
  const left = $t('left', s.kind === 'live' && !s.remaining ? 'LIVE' : dur(Math.ceil(s.remaining || 0)));
  updatePlayout(s);
  left.classList.toggle('long', left.textContent.length > 5); left.classList.toggle('idle', !s.kind);
  const kinds = { standby: 'Emergency standby', main: list.name, ad: 'Ad break', insert: 'Inserted block', filler: 'Filler', wait: 'Waiting for fixed time', live: s.liveLost ? 'Live, no signal' : 'Live' };
  $t('kind', (s.paused ? 'Paused, ' : '') + (s.kind ? kinds[s.kind] + (s.until ? ` until ${clockOf(s.until)}` : '') : s.playing ? 'End of playlist' : 'Stopped')).className = `tag ${s.paused || s.kind === 'ad' || s.kind === 'standby' ? 'ad' : s.kind === 'live' ? 'live' : ''}`;
  $t('now', s.title || 'Nothing playing').title = s.title || '';
  $('#prog').style.width = s.duration ? `${Math.min(100, s.position / s.duration * 100)}%` : '0';
  $t('tPlayed', dur(s.position)); $t('tClip', dur(s.duration)); $t('tList', dur(playlistLeft({ ...list, blocks: c.blocks }, s)));
  const f = nextFixed(c, s, now); $t('tFixed', f ? dur((f.at - now) / 1000) : 'None'); $t('tFixedL', f ? `To ${f.label}` : 'Next fixed time').title = f ? `${f.label} at ${clockOf(f.at)}` : '';
  const air = $t('air', s.onAir ? 'ON AIR' : 'Go on air'); air.title = (s.onAir ? 'Click to go off air' : '') + (S.settings.shortcuts?.air ? ` [${S.settings.shortcuts.air}]` : ''); air.classList.toggle('air', !!s.onAir);
  showAirTime(s);
  $('#play').disabled = !!s.playing && !s.paused; $t('play', s.paused ? 'Resume' : 'Play'); $('#stop').disabled = !s.playing && !s.liveId; $('#nextBtn').disabled = !s.playing;
  $('#pause').disabled = !s.playing || s.paused || !!s.liveId || !s.duration; $('#restart').disabled = !s.playing || !!s.liveId || !s.duration;
  document.querySelectorAll('.meter i').forEach((e, i) => { e.style.height = dbHeight((s.meter || [])[i]); }); $('.meters').classList.toggle('hush', !!s.silent);
  document.querySelectorAll('[data-gfx]').forEach(b => {
    const visible = (s.graphics || []).includes(b.dataset.gfx);
    b.classList.toggle('on', visible);
    const card = b.closest('.sourceCard');
    if (card) {
      const action = visible ? 'Hide' : 'Show';
      if (b.textContent !== action) b.textContent = action;
      setSourceState(card, visible ? 'Visible' : 'Hidden', visible ? 'good' : '');
    }
  });
  document.querySelectorAll('[data-live]').forEach(b => {
    const known = s.inputs && b.dataset.live in s.inputs, ok = known && s.inputs[b.dataset.live];
    b.classList.toggle('air', s.liveId === b.dataset.live); b.querySelector('.dot').className = `dot ${known ? ok ? 'live' : 'connecting' : ''}`;
    if (!ok) { const v = b.querySelector('canvas'); v.getContext('2d').clearRect(0, 0, v.width, v.height); }
  });
  if ($('#capBtn')) $('#capBtn').classList.toggle('on', capStyle().on);
  if ($('#liveNext')) $('#liveNext').disabled = !s.liveId;
  updateSources(s);
  // Rebuild planned times when what is on air changes, and every few seconds in between.
  const sig = [s.entryId, s.kind, s.playing, s.paused, s.liveId, s.listId, Math.floor(now / 5000)].join();
  if (sig !== listSig && !dragging) { const moved = listSig.split(',')[5] !== String(s.listId ?? ''); listSig = sig; if (moved) playlist(); else { lists(); rows(); } }
}

// ---------- playlists ----------
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const daysText = d => d.length === 7 ? 'Every day' : [...d].sort().map(x => DAYS[x]).join(', ');
const lenOf = i => itemLen(i, ch().blocks);
let dragList = null;
const listSearch = $('#listSearch');
listSearch.oninput = () => lists();
let shownPlaylist, searchedIn, shownPlaying = '';

$('#browseLists').onclick = () => {
  const c = ch(), grid = h('div', { class: 'listGrid' });
  const groups = [...new Set(c.playlists.map(l => l.group).filter(Boolean))];
  const search = h('input', { type: 'search', placeholder: 'Find a playlist', 'aria-label': 'Find a playlist', oninput: draw });
  const group = h('select', { 'aria-label': 'Playlist group', onchange: draw },
    h('option', { value: '' }, 'All groups'), groups.map(name => h('option', { value: name }, name)));
  const count = h('b', { class: 'num' });
  const modes = ['List', 'Table', 'Cards'];
  let mode = localStorage.getItem('playlistLayout');
  if (!modes.includes(mode)) mode = 'Cards';
  const buttons = modes.map(label => h('button', { onclick: () => {
    mode = label; localStorage.setItem('playlistLayout', label); draw();
  } }, label));
  const dialog = modal(h('div', null, h('div', { class: 'row' }, count, group, search,
    h('button', { onclick: () => dialog.close() }, 'Close')), h('div', { class: 'layoutModes' }, buttons), grid), 'listBrowser');
  function draw() {
    const visible = c.playlists.filter(l => (!group.value || group.value === l.group) && l.name.toLowerCase().includes(search.value.trim().toLowerCase()));
    count.textContent = 'Playlists (' + visible.length + ')';
    buttons.forEach(b => b.setAttribute('aria-pressed', String(b.textContent === mode)));
    grid.dataset.mode = mode.toLowerCase();
    const rows = visible.map(l => {
      const props = {
        'aria-current': l.id === openList().id ? 'true' : undefined,
        onclick: () => {
          dialog.close(); listSearch.value = group.value; openId.set(c.id, l.id);
          shownPlaylist = null; sel.clear(); anchor = null; playlist();
        }
      };
      const time = l.days.length || l.clock ? l.startAt.slice(0, 5) : '';
      const current = l.id === airList().id ? ' · Current' : '';
      const number = c.playlists.indexOf(l) + 1;
      if (mode === 'Table') return h('tr', props, h('td', { class: 'num' }, number),
        h('td', null, h('button', null, l.name + current)),
        [l.group, l.fromDate || daysText(l.days), time, String(l.items.length),
          dur(l.items.reduce((n, i) => i.disabled ? n : n + lenOf(i), 0))].map(x => h('td', null, x || '—')));
      return h('button', props, h('b', null, number + ' · ' + l.name), h('small', null, l.group || ''),
        h('small', null, (time ? time + ' · ' : '') + (l.items.length ? l.items.length + ' items' : 'Empty') + current));
    });
    if (!rows.length) grid.replaceChildren(h('p', null, 'No matching playlists'));
    else if (mode === 'Table') grid.replaceChildren(h('table', null,
      h('thead', null, h('tr', null, ['#', 'Playlist', 'Group', 'Date or days', 'Start', 'Items', 'Duration'].map(x => h('th', null, x)))),
      h('tbody', null, rows)));
    else grid.replaceChildren(...rows);
  }
  draw(); grid.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
};
function playbackOutline() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg'), line = document.createElementNS(ns, 'rect');
  svg.setAttribute('aria-hidden', 'true');
  line.setAttribute('pathLength', '100');
  // Keep the highlight moving through periodic playlist redraws.
  line.style.animationDelay = -(performance.now() % 2400) + 'ms';
  svg.append(line);
  return svg;
}
function lists() {
  const c = ch(), box = $('#listBody'), open = openList(), air = airList(), scroll = box.firstChild ? box.firstChild.scrollTop : 0, focus = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.list : null;
  const changed = shownPlaylist !== open.id;
  shownPlaylist = open.id;
  const matches = l => [l.name, l.group, l.file].some(t => t?.toLowerCase().includes(listSearch.value.trim().toLowerCase()));
  // A search ends when the operator opens something else, not when the channel moves on to another playlist by itself.
  if (changed && (openId.get(c.id) === open.id || searchedIn !== c.id) && !matches(open)) listSearch.value = '';
  searchedIn = c.id;
  const visible = c.playlists.filter(matches);
  const playingId = st().playing && !st().paused ? air.id : null;
  box.replaceChildren(h('div', { class: 'scroll', 'data-count': 'Playlists · ' + visible.length + ' / ' + c.playlists.length },
    !visible.length && h('p', { class: 'dim' }, 'No matches'),
    visible.map(l => h('div', { class: 'plrow' }, h('button', { class: `pl ${l.id === open.id ? 'open' : ''}`, 'data-list': l.id, 'aria-current': l.id === open.id ? 'true' : undefined, onclick: () => { openId.set(c.id, l.id); sel.clear(); anchor = null; playlist(); },
    'aria-description': l.id === playingId ? 'Playing' : undefined,
    draggable: !listSearch.value, title: l.name, ondragstart: e => { startDrag(e, 'lists', l.name); dragList = l.id; }, ondragend: () => { dragging = null; lists(); },
    onkeydown: e => { if (listSearch.value || !e.altKey || !/^Arrow(Up|Down)$/.test(e.key)) return; e.preventDefault(); const i = c.playlists.findIndex(x => x.id === l.id); moveList(l.id, e.key === 'ArrowUp' ? Math.max(0, i - 1) : i + 2); } },
    l.id === playingId && playbackOutline(),
    h('span', { class: 'row' }, h('span', { class: 'plNo num', title: 'Position in the list' }, c.playlists.indexOf(l) + 1), h('b', { class: 'cut grow' }, l.name), l.id === air.id && !playingId && h('span', { class: 'tag' }, st().paused ? 'Paused' : 'Current')),
    h('span', { class: 'dim num' }, l.items.length ? dur(l.items.filter(i => !i.disabled).reduce((a, i) => a + lenOf(i), 0)) : 'Empty'),
    l.file && h('span', { class: 'dim cut file', title: l.file }, fileText(l)),
    l.group && l.group !== listSearch.value && h('span', { class: 'dim cut', title: l.group }, l.group),
    !l.fromDate && l.days.length > 0 && h('span', { class: 'dim num' }, `${daysText(l.days)} ${l.startAt.slice(0, 5)}`),
    l.clock && h('span', { class: 'dim num', title: 'Plays what is due at the current time' }, l.fromDate ? l.fromDate + ' · ' + l.startAt.slice(0, 5) : `Follows the clock from ${l.startAt.slice(0, 5)}`)),
    l.id === open.id && h('button', { class: 'quiet ren', title: 'Rename this playlist (F2)', 'aria-label': `Rename ${l.name}`, onclick: () => renameList(l.id) }, icon('rename'))))));
  dropZone(box.firstChild, '.plrow', () => dragging === 'lists', i => { dragging = null; moveList(dragList, i); });
  const was = shownPlaying.startsWith(c.id) ? shownPlaying : '';
  if (listSearch.value) box.firstChild.scrollTop = scroll;
  else shownPlaying = scrollToPlaying(box.firstChild, st().playing && box.querySelector(`[data-list="${air.id}"]`).parentElement, c.id + '/' + air.id, was, scroll);
  if ((changed || focus) && shownPlaying === was) box.querySelector('.open')?.scrollIntoView({ block: 'nearest' });
  if (focus) { const e = box.querySelector(`[data-list="${focus}"]`); if (e) e.focus({ preventScroll: true }); }
}
const newList = (name, x = {}) => ({ id: uid(), name, days: [], startAt: '00:00:00', switchMode: 'cut', loop: true, items: [], ...x });
async function renameList(id) {
  const l = ch().playlists.find(x => x.id === id); if (!l) return;
  const r = await formDialog('Rename playlist', [{ key: 'name', label: 'Name', required: true }], { name: l.name }, { save: 'Rename' });
  if (r && r.name.trim()) { patchList(id, { name: r.name.trim() }); playlist(); update(); }
}
// Double-click, timed here: the first click redraws the list, so the browser often sends no dblclick.
let lastClick = { id: '', at: 0 };
$('#lists').addEventListener('click', e => {
  const b = e.target.closest('[data-list]'), id = b && e.detail ? b.dataset.list : '', twice = id && id === lastClick.id && e.timeStamp - lastClick.at < 450;
  lastClick = twice ? { id: '', at: 0 } : { id, at: e.timeStamp }; if (twice) renameList(id);
}, true);
$('#buildGroup').onclick = () => addList(true);
$('#addListBtn').onclick = () => addList();
$('#openListBtn').onclick = () => openFile();
// The buttons under the playlists: icons with their name on hover, folded away when not needed.
for (const [id, name] of [['addListBtn', 'addList'], ['openListBtn', 'open'], ['buildGroup', 'days'], ['browseLists', 'grid'], ['saveGroup', 'group'], ['loadGroup', 'ungroup'], ['templates', 'template'], ['copyDates', 'dates']]) $('#' + id).append(icon(name));
$('#toolsToggle').append(icon('down'));
const foldTools = shut => { $('#toolGrid').hidden = shut; $('#toolsToggle').setAttribute('aria-expanded', String(!shut)); $('#toolsToggle').title = shut ? 'Show the playlist buttons' : 'Hide the playlist buttons'; };
$('#toolsToggle').onclick = () => { const shut = !$('#toolGrid').hidden; localStorage.setItem('playlistTools', shut ? 'closed' : 'open'); foldTools(shut); };
foldTools(localStorage.getItem('playlistTools') === 'closed');
async function addList(builder = false) {
  const today = localDate(new Date()), daily = v => ['month', 'custom'].includes(v.what);
  const c = ch(), r = await formDialog(builder ? '24/7 playlist builder' : 'Add playlist', [
    { key: 'what', label: 'Create', type: 'select', options: builder ? [['month', 'By month · one playlist per day'], ['custom', 'Custom dates · one playlist per day']] : [['one', 'One playlist'], ['week', 'A week: Monday to Sunday, each on its own day'], ['copy', 'A copy of the open playlist']] },
    { key: 'name', label: 'Name', required: true, when: v => v.what !== 'week' && !daily(v) },
    { key: 'month', label: 'Month', type: 'month', required: true, when: v => v.what === 'month', check: x => /^\d{4}-\d{2}$/.test(x) ? '' : 'Choose a four-digit year' },
    { key: 'fromDate', label: 'First day', type: 'date', required: true, when: v => v.what === 'custom' },
    { key: 'toDate', label: 'Last day (included)', type: 'date', required: true, when: v => v.what === 'custom',
      check: (x, v) => x < v.fromDate ? 'Choose an end date on or after the first day' : playlistDates(v).length > 366 ? 'Choose up to 366 days per group' : '' },
    { key: 'group', label: 'Group name (optional)', placeholder: 'Use the month or date range', when: daily,
      hint: 'Each day loops from the start time below. Empty days are skipped. Use Save group to keep all days together.' },
    { key: 'seed', label: 'Start each day with', type: 'select', when: daily,
      options: [['empty', 'An empty playlist'], ['copy', 'Copy of ' + openList().name + ' (' + openList().items.length + ' items)']] },
    { key: 'startAt', label: 'Each day starts at', required: true, when: v => v.what === 'week' || daily(v), check: v => isTime(v) ? '' : 'Use hh:mm:ss' }], { what: builder ? 'month' : 'one', month: workspaceState.calendar ? calendarMonth : today.slice(0, 7), fromDate: today, toDate: today, group: '', name: `Playlist ${c.playlists.length + 1}`, startAt: '00:00:00' }, { save: builder ? 'Build group' : 'Add' });
  if (!r) return;
  if (daily(r)) {
    const dates = playlistDates(r);
    if (!dates.length) return toast('Choose valid dates', 'error');
    const group = r.group.trim() || (r.what === 'month'
      ? new Date(dates[0] + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) + ' Playlist'
      : dates[0] + ' – ' + dates.at(-1));
    const groupId = uid();
    const source = r.seed === 'copy' ? openList().items : [];
    const add = dates.map(date => {
      const d = new Date(date + 'T12:00:00');
      return newList(d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }),
        { group, groupId, items: source.map(i => ({ ...clone(i), id: uid() })), days: [d.getDay()], fromDate: date, toDate: date, startAt: fullTime(r.startAt), clock: true });
    });
    patch({ playlists: [...c.playlists, ...add] });
    if (workspaceState.calendar) calendarMonth = dates[0].slice(0, 7);
    listSearch.value = group; openId.set(c.id, add[0].id); sel.clear(); anchor = null; playlist();
    toast('Created ' + add.length + ' daily playlists. Use Save group to export them together.');
    return;
  }
  const add = r.what === 'week' ? [1, 2, 3, 4, 5, 6, 0].map(d => newList(['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d], { days: [d], startAt: fullTime(r.startAt) }))
    : [r.what === 'copy' ? { ...clone(openList()), file: undefined, savedAt: undefined, savedSig: undefined, id: uid(), name: r.name, days: [], group: undefined, groupId: undefined, fromDate: undefined, toDate: undefined, items: openList().items.map(i => ({ ...clone(i), id: uid() })) } : newList(r.name)];
  patch({ playlists: [...c.playlists, ...add] }); openId.set(c.id, add[0].id); sel.clear(); playlist();
}
async function editList(l) {
  const c = ch(), only = c.playlists.length < 2;
  const r = await formDialog('Playlist settings', [{ key: 'name', label: 'Name', required: true },
    { key: 'days', label: 'Goes on air by itself on these days (none ticked means only by hand)', type: 'days', when: v => !v.fromDate },
    { key: 'fromDate', label: 'Scheduled day', type: 'date', required: true, when: () => !!l.fromDate },
    { key: 'clock', label: 'Follow the PC clock: play what is due at the current time, and start again from the top each day', type: 'check' },
    { key: 'startAt', label: 'Starts at', required: true, when: v => v.clock || v.days.length > 0, check: v => isTime(v) ? '' : 'Starts at: use hh:mm:ss', hint: 'For a 24-hour playlist, this is the time its first item is planned for.' },
    { key: 'switchMode', label: 'When the time arrives', type: 'select', options: [['cut', 'Cut in exactly on time'], ['after', 'Wait for the current clip to end']], when: v => v.clock || v.days.length > 0 },
    { key: 'end', label: 'At the end', type: 'select', options: ENDS }], { ...l, end: endOf(l) }, { remove: only ? null : 'Delete playlist' });
  if (!r) return;
  if (r === 'remove') {
    if (st().playing && airList().id === l.id) { toast('This playlist is playing. Switch to another one first.', 'error'); return; }
    if (!await ask('Delete this playlist?', `"${l.name}" and its running order are removed. Your media files are not touched.`, 'Delete playlist')) return;
    patch({ playlists: c.playlists.filter(x => x.id !== l.id) }); openId.delete(c.id);
  } else patchList(l.id, { name: r.name, ...(l.fromDate ? { fromDate: r.fromDate, toDate: r.fromDate, days: [new Date(r.fromDate + 'T12:00:00').getDay()] } : { days: r.days }), clock: !!r.clock, startAt: fullTime(r.startAt), switchMode: r.switchMode, ...endFlags(r.end) });
  playlist();
}
async function putOnAir(l) {
  if (st().playing) { const r = await formDialog(`Switch to ${l.name}`, [{ key: 'mode', label: 'When', type: 'select', options: [['after', 'After the current clip'], ['cut', 'Now']] }], { mode: 'after' }, { save: 'Switch' }); if (r) cmd('playlist', { id: l.id, mode: r.mode }); }
  else cmd('playlist', { id: l.id, mode: 'cut' });
}

function catDialog() {
  const v = clone(cats()), box = h('div', { class: 'cliplist' });
  const draw = () => box.replaceChildren(...v.map((c, i) => h('div', null, h('input', { type: 'color', value: c.color, 'aria-label': `Color of ${c.name}`, oninput: e => { c.color = e.target.value; } }), h('input', { value: c.name, 'aria-label': 'Category name', oninput: e => { c.name = e.target.value; } }), h('button', { class: 'quiet', onclick: () => { v.splice(i, 1); draw(); } }, 'Remove'))));
  draw();
  const d = modal(h('div', { class: 'dlg' }, h('h2', null, 'Categories'), box, h('div', { class: 'actions' }, h('button', { class: 'left', onclick: () => { v.push({ name: 'New category', color: '#8fa3b8' }); draw(); } }, 'Add category'), h('button', { onclick: () => d.close() }, 'Cancel'),
    h('button', { class: 'primary', onclick: () => { const seen = new Set(); S.settings.categories = v.map(c => ({ ...c, name: c.name.trim() })).filter(c => c.name && !seen.has(c.name) && seen.add(c.name)); call('settings', { categories: clone(S.settings.categories) }); d.close(); playlist(); } }, 'Save'))));
}
function playlist() {
  $('#itemMenu').hidePopover();
  drawCalendar();
  const c = ch(), p = $('#playlist'); if (!c) { p.replaceChildren(); return; }
  lists();
  const l = openList(), target = l.id;
  const insert = async (raw, after = anchor) => { if (!raw) return; const list = joinBlocks(raw), cur = c.playlists.find(x => x.id === target); if (!cur) return; const items = [...cur.items], at = items.findIndex(i => i.id === after); items.splice(after === '' ? 0 : at < 0 ? items.length : at + 1, 0, ...list.clips); (list.errors || []).slice(0, 5).forEach(e => toast(e, 'error')); if (list.clips.length) { patch({ playlists: c.playlists.map(x => x.id === target ? { ...x, items } : x), ...(list.blocks && list.blocks.length ? { blocks: [...c.blocks, ...list.blocks] } : {}) }); quick(); lists(); rows(); capRefresh(); if (S.settings.autoCaption) capMake(list.clips); } };
  const body = h('div', { class: 'scroll', id: 'rows', tabIndex: 0 });
  for (const t of ['wheel', 'pointerdown', 'keydown']) body.addEventListener(t, () => { rowsTouched = Date.now(); }, { passive: true });
  body.addEventListener('scroll', () => { if (body.scrollTop !== menuScrollTop) $('#itemMenu').hidePopover(); });
  dropZone(body, 'tr[data-id]', e => dragging === 'items' || (!dragging && e.dataTransfer.types.includes('Files')), async (at, e) => {
    if (dragging) { dragging = null; setItems(moveTo(openList().items, sel, at)); rows(); return; }
    const after = openList().items[at - 1], paths = [...e.dataTransfer.files].map(f => api.pathOf(f)).filter(Boolean); if (!paths.length) return;
    toast('Reading files…'); insert(await call('media:add', paths), after ? after.id : '');
  });
  body.addEventListener('keydown', e => {
    if (e.target !== body) return;
    const its = openList().items;
    if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
      e.preventDefault();
      const row = [...body.querySelectorAll('tr[data-id]')].find(r => r.dataset.id === anchor);
      if (row) {
        row.scrollIntoView({ block: 'nearest' });
        const rect = row.getBoundingClientRect();
        showItemMenu(anchor, rect.left + 24, rect.top);
      }
      return;
    }
    if (e.key === 'Delete') removeSel(); else if (e.ctrlKey && e.key.toLowerCase() === 'a') { e.preventDefault(); its.forEach(i => sel.add(i.id)); rows(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!its.length) return; const i = its.findIndex(x => x.id === anchor), j = Math.max(0, Math.min(its.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))); if (e.altKey && i >= 0) { const items = [...its]; items.splice(j, 0, items.splice(i, 1)[0]); setItems(items); } else { sel.clear(); anchor = its[j].id; sel.add(anchor); } rows(); const r = body.querySelector('tr.sel'); if (r) r.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter' && anchor) editItem(its.find(i => i.id === anchor));
  });
  p.replaceChildren(h('div', { class: 'tools' }, ibtn('addFiles', 'Add files', { id: 'addFiles', class: 'primary', onclick: async () => insert(await call('media:pick')) }),
    ibtn('ad', 'Add break', { onclick: async () => { if (!c.blocks.length) { tab = 'Ads & filler'; showPanel(); panel(); toast('Create an ad break first'); return; } const r = await formDialog('Add ad break or block', [{ key: 'blockId', label: 'Block', type: 'select', options: c.blocks.map(b => [b.id, b.name]) }], {}, { save: 'Add' }); if (r) insert({ clips: [{ id: uid(), type: 'block', blockId: r.blockId }] }); } }),
    ibtn('live', 'Add live', { onclick: async () => { if (!c.inputs.length) { tab = 'Live'; showPanel(); panel(); toast('Create a live input first'); return; } const r = await formDialog('Add live segment', [{ key: 'inputId', label: 'Live input', type: 'select', options: c.inputs.map(i => [i.id, i.name]) }, { key: 'title', label: 'Title', required: true }, { key: 'duration', label: 'Length', type: 'dur', required: true }], { title: 'Live', duration: 1800 }, { save: 'Add' }); if (r) insert({ clips: [{ id: uid(), type: 'live', ...r }] }); } }),
    ibtn('captions', 'Captions', { title: 'Make or edit captions for the selected clips', onclick: () => { tab = 'Captions'; showPanel(); panel(); } }),
    h('label', { class: 'ib pick' }, icon('category'), h('span', { class: 'lb' }, 'Category'), h('select', { 'aria-label': 'Set category of selected items', onchange: e => { const v = e.target.value; e.target.selectedIndex = 0; if (v === '*') { catDialog(); return; } if (!sel.size) { toast('Select one or more items first'); return; } setItems(openList().items.map(i => sel.has(i.id) ? { ...i, category: v === '-' ? '' : v } : i)); rows(); } }, h('option', { value: '' }, 'Category'), cats().map(x => h('option', { value: x.name }, x.name)), h('option', { value: '-' }, 'No category'), h('option', { value: '*' }, 'Edit categories…'))),
    h('span', { class: 'grow' }), ibtn('import', 'Import', { class: 'plain', title: 'Add the items of a playlist file to this playlist', onclick: async () => insert(await call('playlist:open')) }), ibtn('save', 'Save', { id: 'saveList', class: 'plain', onclick: () => saveFile(false) }), ibtn('saveAs', 'Save as', { class: 'plain', title: 'Save a copy in another file', onclick: () => saveFile(true) }), ibtn('clear', 'Clear', { class: 'plain', onclick: async () => { const x = openList(); if (x.items.length && await ask(`Clear ${x.name}?`, 'All items are removed from this playlist. Your media files are not touched.', 'Clear playlist')) { patchList(x.id, { items: [] }); sel.clear(); lists(); rows(); } } })),
  playlistTools(), body, h('div', { class: 'foot' }, h('span', { id: 'total', class: 'num' }), h('span', { class: 'row' }, l.id !== airList().id && h('button', { onclick: () => putOnAir(l) }, st().playing ? 'Switch to this playlist' : 'Make this the current playlist'), h('button', { onclick: () => editList(openList()) }, 'Playlist settings'), h('label', { class: 'row' }, 'At the end', h('select', { id: 'atEnd', onchange: e => { patchList(l.id, endFlags(ENDS[e.target.selectedIndex][0])); rows(); } }, ENDS.map(([k, n]) => h('option', { selected: k === endOf(l) }, n)))))));
  rows();
}
function removeSel() { if (!sel.size) return; setItems(openList().items.filter(i => !sel.has(i.id))); sel.clear(); anchor = null; lists(); rows(); }
let menuScrollTop = 0;
function showItemMenu(id, x, y) {
  menuScrollTop = $('#rows').scrollTop;
  const menu = $('#itemMenu'), list = openList(), channel = chId;
  const items = list.items, index = items.findIndex(i => i.id === id);
  if (index < 0) return;
  const item = items[index], selected = sel.has(id) ? items.filter(i => sel.has(i.id)) : [item];
  const ids = selected.map(i => i.id), picked = new Set(ids), multiple = ids.length > 1;
  const title = multiple ? count(ids.length) + ' selected' : describe(item)[0];
  const current = () => chId === channel && openList().id === list.id && openList().items === items;
  const apply = next => {
    setItems(next); lists(); rows();
    $('#rows tr.sel')?.scrollIntoView({ block: 'nearest' });
  };
  const change = (patch, matches = () => true) => {
    if (current()) apply(items.map(i => picked.has(i.id) && matches(i) ? { ...i, ...patch } : i));
  };
  const action = (label, run, disabled = false) => h('button', {
    role: 'menuitem', disabled, onclick: () => {
      menu.hidePopover();
      if (current()) run();
    }
  }, label);
  const captionable = i => i.type !== 'live' && !i.info?.image;
  const captionItems = selected.filter(captionable);
  const looping = selected.every(i => i.loopGroup && i.loopGroup === selected[0].loopGroup);
  const skipped = selected.every(i => i.disabled);
  const captionsOn = captionItems.every(i => i.captionsOverride ?? capStyle().on);
  const graphicsOff = selected.every(i => i.graphicsOverride === false);
  const move = to => apply(moveTo(items, picked, to));
  const graphics = async () => {
    const layers = ch().graphics;
    if (!layers.length) { tab = 'Graphics'; showPanel(); panel(); return; }
    const value = {}, fields = layers.map((g, n) => {
      const key = 'layer' + n;
      const state = i => i.graphicsOverride === false ? 'off' : i.graphicsOverride?.[g.id] === true ? 'on' : i.graphicsOverride?.[g.id] === false ? 'off' : 'auto';
      const same = selected.every(i => state(i) === state(item));
      value[key] = same ? state(item) : 'keep';
      return { key, label: g.name, type: 'select', options: [
        ...(!same ? [['keep', 'Keep mixed settings']] : []),
        ['auto', 'Follow channel'], ['on', 'Show throughout this clip'], ['off', 'Hide for this clip']
      ] };
    });
    const result = await formDialog('Graphics for ' + title, fields, value);
    if (!result || !current()) return;
    apply(items.map(i => {
      if (!picked.has(i.id)) return i;
      const overrides = {};
      layers.forEach((g, n) => {
        const mode = result['layer' + n];
        const prior = i.graphicsOverride === false ? false : i.graphicsOverride?.[g.id];
        if (mode === 'keep' && prior !== undefined) overrides[g.id] = prior;
        if (mode === 'on' || mode === 'off') overrides[g.id] = mode === 'on';
      });
      return { ...i, graphicsOverride: Object.keys(overrides).length ? overrides : undefined };
    }));
  };
  menu.replaceChildren(
    h('b', { class: 'cut', title }, title),
    action(selected.some(i => i.disabled) ? 'Enable and play selected' : multiple ? 'Play selected' : 'Play now', () => {
      if (selected.some(i => i.disabled)) change({ disabled: false });
      cmd('playSelected', { listId: list.id, ids });
    }),
    action(skipped ? 'Enable selected' : 'Skip selected', () => {
      change({ disabled: !skipped });
      if (!skipped) cmd('skipSelected', { ids });
    }),
    action(looping ? 'Stop looping' : multiple ? 'Loop selected together' : 'Loop clip',
      () => looping ? apply(items.map(i => i.loopGroup === item.loopGroup ? { ...i, loopGroup: undefined } : i)) : change({ loopGroup: uid() })),
    action(captionsOn && captionItems.length ? 'Disable captions' : 'Enable captions', () => {
      change({ captionsOverride: !captionsOn }, captionable);
      if (!captionsOn) {
        const missing = captionItems.filter(i => i.path && !cap.files[i.path]).length;
        if (missing) toast('No caption file detected for ' + count(missing) + '. Open Captions to create one.');
      }
    }, !captionItems.length),
    action(graphicsOff ? 'Enable graphics' : 'Disable graphics', () => change({ graphicsOverride: graphicsOff ? undefined : false })),
    action('Choose graphics…', graphics),
    action('Use channel captions and graphics', () => change({ captionsOverride: undefined, graphicsOverride: undefined }),
      !selected.some(i => i.captionsOverride !== undefined || i.graphicsOverride !== undefined)),
    action('Relink source…', () => relinkSource(item), multiple || item.type !== 'file'),
    action('Copy selected', copyClips),
    action('Paste after selection', pasteClips, !clipBuffer),
    action('Edit', () => editItem(item), multiple),
    action('Move up', () => move(items.indexOf(selected[0]) - 1), picked.has(items[0].id)),
    action('Move down', () => move(items.indexOf(selected.at(-1)) + 2), picked.has(items.at(-1).id)),
    action('Remove from playlist', async () => {
      if (await ask('Remove from playlist?', title, 'Remove') && current()) {
        sel.clear(); anchor = null;
        apply(items.filter(i => !picked.has(i.id)));
      }
    }));
  if (menu.matches(':popover-open')) menu.hidePopover();
  menu.showPopover();
  // Leave the pointer over the row so a double-click still opens the editor.
  const left = x + menu.offsetWidth + 16 <= innerWidth ? x + 8 : x - menu.offsetWidth - 8;
  menu.style.left = Math.max(8, left) + 'px';
  menu.style.top = Math.max(8, Math.min(y, innerHeight - menu.offsetHeight - 8)) + 'px';
  menu.querySelector('button').focus({ preventScroll: true });
}
function menuKeys(e) {
  const buttons = [...e.currentTarget.querySelectorAll('button:enabled')];
  const n = buttons.indexOf(document.activeElement);
  const next = { ArrowDown: (n + 1) % buttons.length, ArrowUp: (n + buttons.length - 1) % buttons.length, Home: 0, End: buttons.length - 1 };
  if (e.key === 'Tab') e.currentTarget.hidePopover();
  if (Object.hasOwn(next, e.key)) { e.preventDefault(); buttons[next[e.key]].focus(); }
}
$('#itemMenu').addEventListener('keydown', menuKeys);
window.addEventListener('resize', () => $('#itemMenu').hidePopover());
function rows() {
  const c = ch(), b = $('#rows'); if (!c || !b) return;
  queueMicrotask(saveState); refreshPreview(); refreshPlaylistTools();
  const l = openList(), onAir = l.id === airList().id, items = l.items, s = st(), now = Date.now();
  const pl = planTimes({ ...l, blocks: c.blocks }, onAir && s.playing ? s : l.fromDate ? { start: onDay(l.startAt, new Date(l.fromDate + 'T12:00:00')) } : l.clock ? { start: dayStart(l.startAt, now) } : onAir ? s : l.days.length ? { start: nextTime(l.startAt, l.days, now) } : {}, now);
  const top = b.scrollTop, focus = document.activeElement === b;
  if (!items.length) {
    b.replaceChildren(h('div', { class: 'empty' }, icon('folder'),
      h('h2', null, l.name + ' is empty'), h('p', null, 'Drop video, audio or images here'),
      h('button', { class: 'primary', onclick: () => $('#addFiles').click() }, 'Add files')));
    $('#total').textContent = '';
    return;
  }
  const queued = new Set(onAir && s.playing ? s.selectedQueue : []);
  const nowI = items.findIndex(i => pl.get(i.id) && pl.get(i.id).now);
  const cols = [['#', '40px'], ['Start', '78px'], ['End', '78px'], ['Title', ''], ['Length', '70px'], ['Category', '112px'], ['Format', '122px'], ['', '108px']], fc = i => i === 6 ? 'fmtcol' : '';
  b.replaceChildren(h('table', null, h('colgroup', null, cols.map(([, w], i) => h('col', { class: fc(i), style: w ? `width:${w}` : '' }))), h('thead', null, h('tr', null, cols.map(([t], i) => h('th', { scope: 'col', class: fc(i) }, t)))),
    h('tbody', null, items.map((i, n) => {
      const p = pl.get(i.id) || {}, [title, kind] = describe(i);
      const r = h('tr', { class: [sel.has(i.id) && 'sel', p.now && 'now', i.disabled && 'off', nowI > n && 'past'].filter(Boolean).join(' '), draggable: true, title: i.path || '',
        onclick: e => { if (e.shiftKey && anchor) { const a = items.findIndex(x => x.id === anchor); if (!e.ctrlKey) sel.clear(); for (let q = Math.min(a, n); q <= Math.max(a, n); q++) if (items[q]) sel.add(items[q].id); } else if (e.ctrlKey) { sel.has(i.id) ? sel.delete(i.id) : sel.add(i.id); anchor = i.id; } else { sel.clear(); sel.add(i.id); anchor = i.id; } mark(); b.focus({ preventScroll: true });
        },
        oncontextmenu: e => {
          e.preventDefault();
          if (!sel.has(i.id)) { sel.clear(); sel.add(i.id); }
          anchor = i.id; mark(); showItemMenu(i.id, e.clientX, e.clientY);
        },
        ondblclick: e => { if (!e.target.closest('button')) { $('#itemMenu').hidePopover(); editItem(i); } },
        ondragstart: e => { if (!sel.has(i.id)) { sel.clear(); sel.add(i.id); anchor = i.id; } startDrag(e, 'items', title); }, ondragend: () => { dragging = null; rows(); } },
      h('td', { class: 'num dim' }, n + 1), h('td', { class: 'num' }, i.startAt ? h('b', { title: 'Fixed start time' }, fullTime(i.startAt)) : p.at ? clockOf(p.at) : ''), h('td', { class: 'num dim' }, p.end ? clockOf(p.end) : ''),
      h('td', { title: [title, p.note, i.path].filter(Boolean).join('\n') }, i.disabled && h('span', { class: 'cc' }, 'Skip'),
        queued.has(i.id) && h('span', { class: 'cc' }, 'Queued'),
        i.loopGroup && h('span', { class: 'cc', title: 'Loop enabled' }, p.now ? 'Looping' : 'Loop'),
        i.captionsOverride !== undefined ? h('span', { class: 'cc' }, i.captionsOverride ? 'CC on' : 'CC off') :
          cap.files[i.path] && h('span', { class: 'cc', title: `Captions: ${cap.files[i.path]}` }, 'CC'),
        i.graphicsOverride !== undefined && h('span', { class: 'cc' }, i.graphicsOverride === false ? 'GFX off' : 'GFX'), clipGraphicsBadge(i, ch()),
        title, p.note && h('span', { class: 'warn' }, `  ${p.note}`)), h('td', { class: 'num' }, dur(lenOf(i))), h('td', null, category(i)), h('td', { class: 'dim fmtcol' }, kind),
      h('td', { style: 'text-align:right;padding:2px 6px' }, h('button', { class: 'quiet', onclick: e => { e.stopPropagation(); rowsTouched = 0; cmd('jump', { id: i.id }); } }, 'Play'), h('button', { class: 'quiet', onclick: e => { e.stopPropagation(); editItem(i); } }, 'Edit')));
      r.dataset.id = i.id; return r;
    }))));
  b.dataset.playing = scrollToPlaying(b, b.querySelector('tr.now'), nowI < 0 ? '' : items[nowI].id, b.dataset.playing || '', top, b.querySelector('th').offsetHeight); if (focus) b.focus({ preventScroll: true });
  $('#total').textContent = `${items.length} ${items.length === 1 ? 'item' : 'items'}, ${dur(items.filter(i => !i.disabled).reduce((a, i) => a + lenOf(i), 0))} total${sel.size > 1 ? `, ${sel.size} selected` : ''}`;
  if (l.fromDate) {
    const coverage = coverageLabel(l, l.fromDate);
    $('#total').append(h('span', { class: coverage.style }, ' · ' + coverage.text));
  }
}
// Scrolls what is playing to the top of its list, once each time it changes. The order stays the same.
// After a redraw: `top` is where the list was, `was` what it last scrolled to. Gives what it is scrolled to now.
let rowsTouched = 0;
function scrollToPlaying(box, row, key, was, top, head = 0) {
  if (!row) { box.scrollTop = top; return ''; }
  const y = e => e.getBoundingClientRect(), last = box.lastElementChild, at = y(row).top - y(box).top + box.scrollTop - head;
  // Room below lets the last rows reach the top as well.
  last.style.marginBottom = Math.max(0, box.clientHeight - head - (y(last).bottom - y(row).top)) + 'px';
  // Not under the hands of someone working in the list: the next redraw tries again.
  const wait = was && (dragging || Date.now() - rowsTouched < 8000 || $('#itemMenu').matches(':popover-open')), go = key !== was && !wait;
  box.scrollTop = go ? at : top;
  return go ? key : was;
}
const mark = () => { selChanged(); document.querySelectorAll('#rows tr[data-id]').forEach(r => { r.classList.toggle('sel', sel.has(r.dataset.id)); }); };
const selChanged = () => { refreshPreview(); refreshPlaylistTools(); if (tab === 'Captions') panel(); };
async function editItem(i) {
  if (!i) return;
  const listId = openList().id, r = await itemForm(i);
  const l = ch().playlists.find(x => x.id === listId);
  if (!r || !l) return;
  patchList(listId, { items: r === 'remove' ? l.items.filter(x => x.id !== i.id) : l.items.map(x => x.id === i.id ? r : x) }); lists(); rows();
}

// ---------- status bar ----------
let sys = {};
function statusBar() {
  const on = [...live.entries()].filter(([id, s]) => s.onAir && S.channels.some(c => c.id === id)).map(([, s]) => s), t = on.flatMap(s => Object.values(s.targets)), ok = t.filter(x => x.state === 'live').length;
  const lost = [...live.values()].reduce((a, s) => a + (s.dropped || 0) + (s.late || 0), 0), item = (text, cls = '') => h('span', { class: cls }, text);
  // Recording time left, from the bitrates of everything now recording to that drive.
  const disk = d => {
    if (d.free === null) return item(`${d.root} not available`, 'bad');
    const kbps = S.channels.filter(c => (live.get(c.id) || {}).onAir).reduce((a, c) => a + c.targets.filter(x => x.type === 'file' && x.enabled !== false && String(x.url).toUpperCase().startsWith(d.root.toUpperCase())).length * (c.encode.videoKbps + c.encode.audioKbps) * 1.04, 0);
    const hrs = kbps ? d.free * 8 / 1000 / kbps / 3600 : Infinity, gb = Math.round(d.free / 1e9);
    return item(`Recording drive ${d.root} ${gb} GB free${kbps ? `, about ${hrs < 48 ? `${Math.floor(hrs)} h` : `${Math.floor(hrs / 24)} days`} left` : ''}`, gb < 5 || hrs < 2 ? 'bad' : gb < 20 || hrs < 12 ? 'warn' : '');
  };
  $('#status').replaceChildren(...[item('Monitoring ↗', 'monitorLink'), item(`${on.length} of ${S.channels.length} channels on air`), t.length && item(`${ok} of ${t.length} targets live`, ok < t.length ? 'bad' : ''), item(`Lost frames ${lost}`, lost ? 'warn' : 'healthy'),
    on.some(s => s.onCpu) && item('Encoding on the CPU', 'bad'), t.some(x => x.slow) && item('Connection too slow', 'bad'), ...on.filter(s => s.lowered).map(s => item(`Bitrate lowered to ${s.kbps} kbps`, 'warn')),
    sys.cpu != null && item(`PC load ${sys.cpu}%`, sys.cpu > 90 ? 'bad' : sys.cpu > 75 ? 'warn' : 'healthy'), sys.memory && item(`Memory ${sys.memory}%`, sys.memory > 92 ? 'bad' : sys.memory > 80 ? 'warn' : 'healthy'), ...(sys.disks || []).filter(d => d.recording).map(disk)].filter(Boolean));
}

// ---------- side panel ----------
const sectionMenu = $('#sectionMenu'), sectionsBtn = $('#sectionsBtn');
sectionsBtn.prepend(icon('list'));
sectionMenu.append(...Object.entries(sections).map(([name, glyph]) =>
  h('button', { role: 'menuitemradio', tabIndex: -1, 'data-section': name, onclick: () => {
    sectionMenu.hidePopover();
    tab = name;
    showPanel(); panel();
    sectionsBtn.focus();
  } }, icon(glyph), name)));
sectionMenu.addEventListener('keydown', menuKeys);
sectionMenu.addEventListener('toggle', e => {
  if (e.newState === 'open') sectionMenu.querySelector('[aria-checked=true]')?.focus();
});
sectionsBtn.addEventListener('keydown', e => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    sectionMenu.showPopover();
  }
});
function panel() {
  $('#sectionTitle').replaceChildren(icon(sections[tab]), tab);
  for (const button of sectionMenu.children) button.setAttribute('aria-checked', String(button.dataset.section === tab));
  const c = ch(), p = $('#panel'); if (!c) { p.replaceChildren(); return; }
  if (p.dataset.tab !== tab || p.dataset.channel !== chId) p.scrollTop = 0;
  p.dataset.tab = tab; p.dataset.channel = chId;
  p.replaceChildren(...PANELS[tab](c).flat().filter(Boolean)); update();
}
const upsert = (key, r, id) => { const c = ch(), l = c[key]; patch({ [key]: r === 'remove' ? l.filter(x => x.id !== id) : l.some(x => x.id === id) ? l.map(x => x.id === id ? r : x) : [...l, r] }); panel(); quick(); update(); };
const hint = (t, d) => h('div', { class: 'dim' }, h('b', null, t), h('p', null, d));
async function editTarget(t, type = 'rtmp') {
  const isNew = !t; t = t || { id: uid(), type, name: '', enabled: true };
  const is = (...k) => v => k.includes(v.type);
  const r = await formDialog(isNew ? 'Add encoder target' : t.name, [
    { key: 'type', label: 'Type', type: 'select', options: [['rtmp', 'RTMP or RTMPS'], ['srt', 'SRT'], ['udp', 'UDP MPEG-TS'], ['ndi', 'NDI'], ['sdi', 'SDI (DeckLink)'], ['file', 'Record to a folder']] },
    { key: 'name', label: 'Name', required: true, placeholder: 'For example YouTube main' },
    { key: 'url', label: 'Server address', required: true, when: is('rtmp'), placeholder: 'rtmp://a.rtmp.youtube.com/live2', check: v => /^rtmps?:\/\/\S+$/i.test(v) ? '' : 'The address must start with rtmp:// or rtmps://' },
    { key: 'key', label: 'Stream key', type: 'password', when: is('rtmp'), hint: 'Stored encrypted on this PC.' },
    { key: 'url', label: 'Address', required: true, when: is('srt'), placeholder: 'srt://192.168.1.20:9000', check: v => /^srt:\/\/[^\s/]*:\d+/i.test(v) ? '' : 'Use srt://address:port' },
    { key: 'mode', label: 'Mode', type: 'select', options: [['caller', 'Caller: connect to the encoder'], ['listener', 'Listener: wait for the encoder']], when: is('srt') },
    { key: 'latency', label: 'Latency (ms)', type: 'number', min: 20, max: 8000, when: is('srt') },
    { key: 'passphrase', label: 'Passphrase', type: 'password', when: is('srt'), hint: 'Leave empty for none. 10 to 79 characters.', check: v => v && (v.length < 10 || v.length > 79) ? 'The passphrase must have 10 to 79 characters' : '' },
    { key: 'streamId', label: 'Stream ID', when: is('srt') },
    { key: 'url', label: 'Address', required: true, when: is('udp'), placeholder: 'udp://239.1.1.1:5000', check: v => /^udp:\/\/\S+:\d+/i.test(v) ? '' : 'Use udp://address:port' },
    { key: 'muxKbps', label: 'Constant mux rate (kbps)', type: 'number', min: 0, when: is('srt', 'udp'), hint: 'For IPTV and DVB equipment. Set it about 15% above video plus audio. Empty means variable.' },
    { key: 'url', label: 'NDI source name', required: true, when: is('ndi'), placeholder: 'Channel 1' },
    { key: 'url', label: 'DeckLink device name', required: true, when: is('sdi'), placeholder: 'DeckLink Mini Monitor' },
    { key: 'url', label: 'Folder', type: 'folder', required: true, when: is('file') }
  ], { latency: 200, ...t }, { save: isNew ? 'Add target' : 'Save', remove: isNew ? null : 'Remove' });
  if (r) upsert('targets', r === 'remove' ? r : { ...r, url: String(r.url).trim() }, t.id);
}
async function editInput(t, type = 'url') {
  const channelId = chId;
  const isNew = !t; t = t || { id: uid(), ...(type === 'receive' ? { type: 'url', listen: true, url: 'rtmp://0.0.0.0:1935/live' } : { type }), name: '', armed: true, hasAudio: true, returnAfter: 10 };
  toast('Looking for devices…'); const [dv, nd, ip] = await Promise.all([call('devices'), call('ndi:find'), call('addresses')]), ips = ip || [];
  if (channelId !== chId) return;
  const rtmpish = v => !/^(srt|udp|rtp|rtsp|https?):/i.test(String(v.url || '').trim());
  const r = await formDialog(isNew ? 'Add live input' : t.name, [
    { key: 'type', label: 'Type', type: 'select', options: [['url', 'Network stream (RTMP, SRT, UDP, RTSP, HLS)'], ['ndi', 'NDI'], ['capture', 'Capture card or camera']] },
    { key: 'name', label: 'Name', required: true, placeholder: 'For example Studio' },
    { key: 'listen', label: 'Receive: OBS or another encoder sends to this PC (RTMP)', type: 'check', when: v => v.type === 'url' && rtmpish(v) },
    { key: 'url', label: 'Stream URL', required: true, when: v => v.type === 'url', placeholder: 'rtmp://server/live', hint: `To receive, tick the box above and use rtmp://0.0.0.0:1935/live. The sender then uses ${ips.length ? ips.map(a => `rtmp://${a}:1935/live`).join(' or ') : "this PC's address"}. SRT also works: srt://:9000?mode=listener`, check: v => /^(rtmps?|srt|udp|rtp|rtsp|https?):\/\//i.test(String(v).trim()) ? '' : 'Stream URL: use an rtmp, srt, udp, rtp, rtsp or http address' },
    { key: 'key', label: 'Stream key', type: 'password', when: v => v.type === 'url' && rtmpish(v), hint: 'When receiving, senders with a different key are refused. Stored encrypted on this PC.', check: v => /\s/.test(String(v || '').trim()) ? 'Stream key: remove the spaces' : '' },
    { key: 'url', label: 'NDI source', required: true, suggest: nd ? nd.sources : [], when: v => v.type === 'ndi', hint: nd && nd.error ? nd.error : 'Pick a source found on your network, or type its name.' },
    { key: 'videoDevice', label: 'Video device', type: 'select', options: [['', 'None'], ...(dv ? dv.video : []).map(x => [x, x])], when: v => v.type === 'capture' },
    { key: 'audioDevice', label: 'Audio device', type: 'select', options: [['', 'None'], ...(dv ? dv.audio : []).map(x => [x, x])], when: v => v.type === 'capture' },
    { key: 'hasAudio', label: 'This input has sound', type: 'check', when: v => v.type === 'url' },
    { key: 'armed', label: 'Keep connected, so it can go on air instantly', type: 'check' },
    { key: 'returnAfter', label: 'If the signal is lost, go back to the playlist after (seconds)', type: 'number', min: 0, max: 3600, hint: '0 stays on the live input.' }
  ], t, { save: isNew ? 'Add input' : 'Save', remove: isNew ? null : 'Remove' });
  if (!r) return;
  if (r !== 'remove' && r.type === 'capture') { if (!r.videoDevice) { toast('Choose a video device', 'error'); return; } r.hasAudio = !!r.audioDevice; }
  if (r !== 'remove') {
    r.url = String(r.url || '').trim(); r.key = r.type === 'url' && rtmpish(r) ? String(r.key || '').trim() : '';
    if (!rtmpish(r)) r.listen = false;
  }
  upsert('inputs', r, t.id);
}
async function editEvent(t) {
  const c = ch(), isNew = !t; t = t || { id: uid(), enabled: true, time: '', days: [], action: 'block', mode: 'cut', after: 'resume' };
  const is = (...k) => v => k.includes(v.action), ref = (label, act, list) => ({ key: 'ref', label, type: 'select', options: list, when: is(...act), check: () => list.length ? '' : `${label}: create one first` });
  // One control per action type; the chosen one is copied to `ref` on save.
  const refs = { block: ['Block', c.blocks.map(b => [b.id, b.name])], item: ['Playlist item', c.playlists.flatMap(l => l.items.map((i, n) => [i.id, `${l.name}, ${n + 1}. ${describe(i)[0]}`]))], playlist: ['Playlist', c.playlists.map(l => [l.id, l.name])], live: ['Live input', c.inputs.map(i => [i.id, i.name])], graphic: ['Graphic', c.graphics.map(g => [g.id, g.name])] };
  const kindOf = a => a.startsWith('graphic') ? 'graphic' : a, v0 = { ...t }; if (refs[kindOf(t.action)]) v0['ref_' + kindOf(t.action)] = t.ref;
  const titled = c.graphics.filter(g => titleLines(g).length && g.titles?.length), titleKey = g => 'title_' + g.id;
  for (const g of titled) v0[titleKey(g)] = t.ref === g.id && t.title || g.titles[0].id;
  const r = await formDialog(isNew ? 'Add scheduled event' : 'Scheduled event', [
    { key: 'time', label: 'Time', required: true, placeholder: 'hh:mm:ss', check: v => isTime(v) ? '' : 'Time: use hh:mm:ss' }, { key: 'days', label: 'Days (none ticked means every day)', type: 'days' },
    { key: 'action', label: 'Do this', type: 'select', options: [['block', 'Play an ad break or block'], ['playlist', 'Switch to a playlist'], ['item', 'Jump to a playlist item'], ['live', 'Switch to a live input'], ['endLive', 'End live, back to playlist'], ['graphicOn', 'Show a graphic'], ['graphicOff', 'Hide a graphic'], ['play', 'Start the playlist'], ['stop', 'Stop the playlist']] },
    ...Object.entries(refs).map(([k, [label, options]]) => ({ ...ref(label, k === 'graphic' ? ['graphicOn', 'graphicOff'] : [k], options), key: 'ref_' + k })),
    ...titled.map(g => ({ key: titleKey(g), label: 'Title', type: 'select', options: g.titles.map(x => [x.id, titleText(x)]), when: v => v.action === 'graphicOn' && v.ref_graphic === g.id })),
    { key: 'seconds', label: 'Hide again after seconds (empty: stays until hidden)', type: 'number', min: 1, when: is('graphicOn') },
    { key: 'mode', label: 'Timing', type: 'select', options: [['cut', 'Cut in exactly on time'], ['after', 'Wait for the current clip to end']], when: is('block', 'item', 'playlist') },
    { key: 'after', label: 'Afterwards', type: 'select', options: [['resume', 'Resume the interrupted clip where it stopped'], ['next', 'Continue with the next clip']], when: v => v.action === 'block' && v.mode === 'cut' },
    { key: 'enabled', label: 'Enabled', type: 'check' }
  ], v0, { save: isNew ? 'Add event' : 'Save', remove: isNew ? null : 'Remove' });
  if (!r) return;
  if (r !== 'remove') {
    r.ref = r['ref_' + kindOf(r.action)];
    const g = r.action === 'graphicOn' && titled.find(x => x.id === r.ref);
    if (g) r.title = r[titleKey(g)]; else delete r.title;
    if (r.action !== 'graphicOn') delete r.seconds;
    titled.forEach(x => delete r[titleKey(x)]);
    Object.keys(refs).forEach(k => delete r['ref_' + k]); }
  upsert('events', r, t.id);
}
function clipsDialog(title, value, { block } = {}) {
  return new Promise(done => {
    const v = clone(value); let res = null; const list = h('div', { class: 'cliplist' });
    const draw = () => list.replaceChildren(...v.clips.map((c, i) => h('div', null, h('span', { class: 'grow cut' }, c.title), h('span', { class: 'num dim' }, dur(clipLen(c))),
      h('button', { type: 'button', class: 'quiet', disabled: !i, onclick: () => { v.clips.splice(i - 1, 0, v.clips.splice(i, 1)[0]); draw(); } }, 'Up'), h('button', { type: 'button', class: 'quiet', onclick: () => { v.clips.splice(i, 1); draw(); } }, 'Remove'))), ...(v.clips.length ? [] : [h('p', { class: 'dim', style: 'padding:14px' }, 'No clips yet.')]));
    draw();
    const d = modal(h('div', { class: 'dlg' }, h('h2', null, title), block && h('label', { class: 'field' }, h('span', null, 'Name'), h('input', { value: v.name, oninput: e => { v.name = e.target.value; } })),
      block && h('label', { class: 'field check' }, h('input', { type: 'checkbox', checked: v.kind === 'ad', onchange: e => { v.kind = e.target.checked ? 'ad' : 'block'; } }), h('span', null, 'These are ads (logged as ads, and can hide graphics)')), list,
      h('div', { class: 'actions' }, h('button', { class: 'left', onclick: async () => { const r = await call('media:pick'); if (r) { v.clips.push(...r.clips); r.errors.forEach(e => toast(e, 'error')); draw(); } } }, 'Add files'), block && value.name && h('button', { onclick: () => { res = 'remove'; d.close(); } }, 'Delete'), h('button', { onclick: () => d.close() }, 'Cancel'), h('button', { class: 'primary', onclick: () => { if (block && !v.name.trim()) v.name = 'Ad break'; res = v; d.close(); } }, 'Save'))));
    d.addEventListener('close', () => done(res));
  });
}
async function editGraphic(g) {
  const c = ch(); let bg = null;
  if (st().playing) {                               // the programme picture without graphics
    const p = await new Promise(ok => { cleanWait = ok; cmd('clean'); setTimeout(ok, 800); });
    if (p) { bg = document.createElement('canvas'); drawPreview(bg, p); }
  }
  const r = await openEditor({ graphic: g, format: c.format, background: bg, channelName: c.name });
  if (r) upsert('graphics', r, g.id);
}
// Keep setup choices visible for a new channel and collapse them once configured.
function sourcePicker(label, description, count, choices, choose) {
  const picker = h('details', { class: 'sourcePicker', open: !count },
    h('summary', null, label),
    h('p', { class: 'dim' }, description),
    h('div', { class: 'sourceChoices' }, choices.map(([key, glyph, text]) =>
      h('button', { onclick: () => choose(key) }, icon(glyph), text || key))));
  return picker;
}

function sourceHeading(name, type, glyph) {
  return h('div', { class: 'row sourceHeading' }, icon(glyph),
    h('b', { class: 'cut grow', title: name }, name), h('span', { class: 'sourceType' }, type));
}

// Keep credentials, paths and query strings out of network summaries.
function sourceAddress(t) {
  if (t.type === 'capture') return t.videoDevice;
  if (['file', 'ndi', 'sdi'].includes(t.type)) return t.url;
  try {
    const url = new URL(t.url);
    return url.protocol + '//' + url.host;
  } catch {
    return String(t.url || '').match(/^srt:\/\/:\d+/i)?.[0] || 'Network stream';
  }
}
function addressLine(t) {
  const address = sourceAddress(t);
  return h('div', { class: 'dim cut', title: address }, address);
}

function targetPanel(c) {
  const choices = [['rtmp', 'air', 'RTMP / RTMPS'], ['srt', 'target', 'SRT'], ['udp', 'target', 'UDP MPEG-TS'],
    ['ndi', 'live', 'NDI'], ['sdi', 'live', 'SDI / DeckLink'], ['file', 'folder', 'Recording']];
  return [targetManager(c), sourcePicker('Add target', 'Choose where to send or record this channel. All enabled targets start together.', c.targets.length, choices, type => editTarget(null, type)),
    c.targets.map(t => h('article', { class: 'sourceCard', 'data-target': t.id, 'data-type': t.type },
      sourceHeading(t.name, t.type === 'rtmp' && /^rtmps:/i.test(t.url) ? 'RTMPS' : TYPE[t.type], t.type === 'file' ? 'folder' : 'target'),
      addressLine(t), h('div', { class: 'state num' }), h('div', { class: 'err' }),
      h('div', { class: 'row sourceActions' },
        h('label', { class: 'row grow' }, h('input', { type: 'checkbox', checked: t.enabled !== false,
          onchange: e => upsert('targets', { ...t, enabled: e.target.checked }, t.id) }), 'Enabled'),
        h('button', { class: 'quiet retry', onclick: () => cmd('retry', { id: t.id }) }, 'Reconnect'),
        h('button', { onclick: () => editTarget(t) }, 'Edit'))))];
}

async function createGraphic(c, name) {
  const { width: W, height: H } = c.format;
  if (name === 'Templates') return templateGallery(c);
  const ready = TEMPLATES[name];
  let elements = templateLayers(name, W, H);
  if (elements === 'logo') {
    const path = await call('media:pick', true);
    if (!path || c.id !== chId) return;
    elements = [el.image(W, H, path, { name: 'Logo' })];
  }
  editGraphic({ id: uid(), name: name === 'Blank' ? 'Graphic' : name.replace(' (PNG)', ''), elements,
    fade: .4, trigger: ready ? ready.trigger || 'manual' : /Logo|Clock|ticker/.test(name) ? 'always' : name === 'Now and next' ? 'clip' : name === 'Emergency slate' ? 'emergency' : name === 'Coming up next' ? 'end' : name === 'Programme guide' ? 'timed' : 'manual',
    delay: 3, show: name === 'Programme guide' ? 15 : 8, ...(name === 'Coming up next' ? { before: 60, minLength: 5 } : name === 'Programme guide' ? { every: 30 } : {}), hideInAds: ready ? !!ready.hideInAds : /Logo|ticker|Now|Coming up|guide/.test(name) });
}

async function exportGraphics(c, graphic) {
  if (await call('graphics:save', { id: c.id, graphicId: graphic?.id })) toast(graphic ? 'Graphic saved to file' : 'Graphics saved to file');
}

async function loadGraphics(c) {
  const graphics = await call('graphics:load', c.id);
  if (!graphics || ch() !== c) return;
  if (graphics.length === 1) return editGraphic(graphics[0]);
  const automatic = graphics.filter(g => g.trigger && g.trigger !== 'manual').length;
  const warning = automatic ? ` ${automatic} can appear automatically, including during a broadcast.` : '';
  if (!await ask(`Add ${graphics.length} graphics to ${c.name}?`, 'Existing graphics will be kept.' + warning, 'Add graphics') || ch() !== c) return;
  patch({ graphics: [...c.graphics, ...graphics] });
  quick(); panel();
  toast('Graphics added');
}

function graphicsPanel(c) {
  const choices = [['Templates', 'template', 'Choose a template'], ['Blank', 'newFile'], ['Logo (PNG)', 'logo']];
  return [h('div', { class: 'graphicFiles' },
    h('button', { disabled: !c.graphics.length, onclick: () => exportGraphics(c) }, icon('save'), 'Save all'),
    h('button', { onclick: () => loadGraphics(c) }, icon('open'), 'Load graphics')),
    sourcePicker('Add graphic', 'Pick a ready-made design with a preview, or start from nothing.', c.graphics.length, choices, name => createGraphic(c, name)),
    c.graphics.map((g, i) => h('article', { class: 'sourceCard' },
      sourceHeading(g.name, { manual: 'Manual', always: 'Always on', clip: 'Clip start', end: 'Before end', timed: 'Set times', emergency: 'Emergency' }[g.trigger || 'manual'], gfxIcon(g)),
      h('div', { class: 'row' }, h('span', { class: 'state grow' }), g.hideInAds && h('span', { class: 'dim' }, 'Hidden in ads')),
      h('div', { class: 'row sourceActions' },
        h('button', { 'data-gfx': g.id, onclick: () => toggleGraphic(g) }, 'Show'),
        titleLines(g).length > 0 && h('button', { onclick: () => titlesDialog(c, g.id) }, 'Titles'),
        h('button', { onclick: () => editGraphic(g) }, 'Edit'),
        h('button', { title: 'Save this graphic to a file', onclick: () => exportGraphics(c, g) }, 'Save'),
        S.channels.length > 1 && h('button', { title: 'Copy to other channels', onclick: () => copyGraphic(c, g) }, 'Copy'),
        h('button', { class: 'quiet', disabled: !i, onclick: () => {
          const layers = [...c.graphics]; layers.splice(i - 1, 0, layers.splice(i, 1)[0]);
          patch({ graphics: layers }); panel(); quick(); update();
        } }, 'Move back'),
        h('button', { class: 'quiet remove', onclick: async () => {
          if (await ask('Delete this graphic?', '"' + g.name + '" is removed from this channel.', 'Delete')) upsert('graphics', 'remove', g.id);
        } }, 'Delete'))))];
}

function livePanel(c) {
  const choices = [['url', 'air', 'Network stream'], ['ndi', 'target', 'NDI'], ['capture', 'live', 'Camera / card'], ['receive', 'endLive', 'Receive RTMP']];
  return [sourcePicker('Add live input', 'Choose a source. Use the Live inputs controls below the playlist to switch to it.', c.inputs.length, choices, type => editInput(null, type)),
    c.inputs.map(i => h('article', { class: 'sourceCard', 'data-source': i.id, 'data-armed': String(!!i.armed) },
      sourceHeading(i.name, { url: i.listen ? 'Receiver' : 'Stream', ndi: 'NDI', capture: 'Capture' }[i.type], 'live'),
      h('div', { class: 'row' }, h('canvas', { width: 160, height: 90, 'aria-label': i.name + ' preview' }),
        h('div', { class: 'grow' }, h('div', { class: 'state' }), addressLine(i))),
      h('div', { class: 'row sourceActions' }, h('span', { class: 'grow dim' },
        i.returnAfter > 0 ? 'Signal loss: return after ' + i.returnAfter + 's' : 'Stay on input if signal is lost'),
        h('button', { onclick: () => editInput(i) }, 'Edit'))))];
}

function setSourceState(card, label, tone = '') {
  const state = card.querySelector('.state');
  if (state.textContent !== label) state.textContent = label;
  if (state.dataset.tone !== tone) state.dataset.tone = tone;
}

function updateSources(s) {
  document.querySelectorAll('[data-source]').forEach(card => {
    const id = card.dataset.source, selected = s.liveId === id, connected = s.inputs?.[id];
    const lost = selected && s.liveLost, waiting = connected === false || selected || card.dataset.armed === 'true';
    const label = lost ? 'Signal lost' : selected && connected ? (s.onAir ? 'On air' : 'Selected') :
      connected ? 'Connected' : waiting ? 'Waiting for signal' : 'On demand';
    setSourceState(card, label, lost ? 'bad' : connected ? 'good' : waiting ? 'warn' : '');
    if (!connected || lost) {
      const canvas = card.querySelector('canvas');
      canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
    }
  });
  document.querySelectorAll('[data-target]').forEach(card => {
    const t = s.targets?.[card.dataset.target], enabled = card.querySelector('input').checked;
    const active = t?.state === 'live' || t?.state === 'running';
    const word = { connecting: 'Connecting', retrying: 'Reconnecting', error: 'Error' };
    const activeLabel = card.dataset.type === 'file' ? 'Recording' : 'Live';
    let label = !enabled ? 'Disabled' : active ? activeLabel : word[t?.state] || (s.onAir ? 'Off' : 'Ready');
    if (enabled && active && t.kbps) label += ' · ' + t.kbps + ' kbps';
    if (enabled && t?.viewers !== undefined) label += t.viewers ? ' · In use' : ' · No receivers';
    setSourceState(card, label, !enabled ? '' : active ? 'good' : t?.state === 'error' ? 'bad' : t ? 'warn' : '');
    card.querySelector('.retry').disabled = !enabled || !s.onAir;
    const error = card.querySelector('.err'), message = enabled && !active && t?.err || '';
    if (error.textContent !== message) error.textContent = message;
  });
}

const PANELS = {
  Targets: targetPanel,
  Graphics: graphicsPanel,
  Captions: c => captionsPanel(c),
  Live: livePanel,
  Schedule: c => [!c.events.length && hint('No scheduled events yet', 'Run ad breaks, live switches or graphics at set times on chosen days. For a single programme, set a fixed start time on the playlist item instead.'),
    [...c.events].sort((a, b) => a.time.padStart(8, '0').localeCompare(b.time.padStart(8, '0'))).map(e => { const names = { block: 'Play', item: 'Jump to', playlist: 'Switch to', live: 'Go live', endLive: 'End live', graphicOn: 'Show', graphicOff: 'Hide', play: 'Start playlist', stop: 'Stop playlist' }, x = [...c.blocks, ...c.inputs, ...c.graphics, ...c.playlists].find(y => y.id === e.ref), it = allItems(c).find(y => y.id === e.ref);
      return h('div', { class: 'item', style: e.enabled === false ? 'opacity:.5' : '' }, h('div', { class: 'row' }, h('b', { class: 'num' }, e.time), h('span', { class: 'grow cut' }, `${names[e.action]} ${x ? x.name + (e.title ? ': ' + titleText(x.titles?.find(t => t.id === e.title) || { line1: 'title removed' }) : '') : it ? describe(it)[0] : ''}${e.seconds ? `, ${e.seconds} s` : ''}`), h('button', { onclick: () => editEvent(e) }, 'Edit')), h('span', { class: 'dim' }, e.days && e.days.length && e.days.length < 7 ? [...e.days].sort().map(d => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]).join(', ') : 'Every day')); }), h('button', { class: 'primary', onclick: () => editEvent() }, 'Add event')],
  'Ads & filler': c => [h('h3', null, 'Ad breaks and blocks'), !c.blocks.length && h('p', { class: 'dim' }, 'A block is a group of clips you can put in the playlist, schedule, or play at once.'),
    c.blocks.map(b => h('div', { class: 'item' }, h('div', { class: 'row' }, h('b', { class: 'grow cut' }, b.name), h('span', { class: 'dim num' }, `${count(b.clips.length)}, ${dur(b.clips.reduce((a, x) => a + clipLen(x), 0))}`), h('button', { onclick: async () => { const r = await clipsDialog('Ad break or block', b, { block: true }); if (r) { upsert('blocks', r, b.id); rows(); } } }, 'Edit')))),
    h('button', { class: 'primary', onclick: async () => { const id = uid(), r = await clipsDialog('New ad break or block', { id, name: '', kind: 'ad', clips: [] }, { block: true }); if (r && r !== 'remove') upsert('blocks', r, id); } }, 'Add ad break'),
    h('h3', { style: 'margin-top:12px' }, 'Filler'), h('p', { class: 'dim' }, 'Plays in the gap before a fixed start time, and after the playlist ends. It is cut when the next item is due.'),
    h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: c.filler.enabled, onchange: e => patch({ filler: { ...c.filler, enabled: e.target.checked } }) }), 'Use filler'),
    h('div', { class: 'row' }, h('span', { class: 'grow num' }, `${count(c.filler.clips.length)}, ${dur(c.filler.clips.reduce((a, x) => a + clipLen(x), 0))}`), h('button', { onclick: async () => { const r = await clipsDialog('Filler clips', c.filler); if (r) { patch({ filler: r }); panel(); } } }, 'Edit filler'))],
  Log: c => [h('button', { onclick: saveDailyReport }, 'Save daily report…'), h('button', { onclick: () => call('logs:open') }, 'Open log folder'), h('p', { class: 'dim' }, 'The folder has a daily as-run list (CSV) for each channel and an event log.'), h('div', { id: 'log', class: 'group' }, (logs.get(c.id) || []).map(logLine))],
  Setup: c => { const lock = st().onAir; return [h('div', { class: 'field' }, h('span', null, 'Channel name'), h('input', { value: c.name, 'aria-label': 'Channel name', onchange: e => { patch({ name: e.target.value.trim() || 'Channel' }); strip(); update(); } })),
    h('div', null, h('h3', null, 'Picture'), h('p', { class: 'num' }, `${c.format.width}×${c.format.height}, ${c.format.fps} fps`)),
    h('div', null, h('h3', null, 'Encoder'), h('p', { class: 'num' }, `${CODECS[c.encode.codec] || c.encode.codec}, ${c.encode.videoKbps} kbps video, ${c.encode.audioKbps} kbps audio`), st().codec && st().codec !== c.encode.codec && h('p', { class: 'err' }, `Now using ${CODECS[st().codec] || st().codec}${st().codec === c.encode.codec ? '' : ` (${st().codec})`}`)),
    h('p', { class: 'dim' }, c.encode.adaptive === false ? 'The bitrate stays fixed.' : `Slow connection: lowers the bitrate by itself, to ${Math.min(c.encode.videoKbps, c.encode.minKbps || 1500)} kbps at the least.`),
    channelLook(c),
    standbyControls(c),
    h('button', { id: 'preflight', onclick: () => preflight(c) }, 'Preflight check'),
    h('button', { onclick: () => setBitrate(c) }, 'Change bitrate'),
    h('button', { onclick: () => alertSettings(c) }, 'Alert thresholds…'),
    h('button', { disabled: lock, onclick: () => setup(c) }, 'Change picture and encoder'), lock && h('p', { class: 'dim' }, 'The bitrate can be changed on air. Go off air to change the picture or encoder.'),
    h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: c.loudnorm, onchange: e => patch({ loudnorm: e.target.checked }) }), 'Even out loudness between clips (EBU R128, −23 LUFS)'), h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: c.autoStart, onchange: e => patch({ autoStart: e.target.checked }) }), 'Go on air when the app starts'),
    h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: !!c.autoRecover, onchange: e => patch({ autoRecover: e.target.checked }) }), 'Return to air without asking after a crash or power cut'),
    h('button', { disabled: lock || S.channels.length < 2, onclick: async () => { if (await ask('Delete this channel?', `${c.name}, its playlists and its targets are removed.`, 'Delete channel')) { await call('channel:remove', c.id); S.channels = S.channels.filter(x => x.id !== c.id); choose(S.channels[0].id); } } }, 'Delete channel')]; }
};
const CODECS = { h264_nvenc: 'H.264 on graphics card', hevc_nvenc: 'HEVC on graphics card', h264_amf: 'H.264 on AMD graphics', hevc_amf: 'HEVC on AMD graphics', h264_qsv: 'H.264 on Intel graphics', hevc_qsv: 'HEVC on Intel graphics', libx264: 'H.264 on CPU' };
// Works on air: targets stay connected.
const RATE_FIELDS = [{ key: 'videoKbps', label: 'Video bitrate (kbps)', type: 'number', required: true, min: 300, max: 80000, check: v => v >= 300 && v <= 80000 ? '' : 'Video bitrate must be 300 to 80000' },
  { key: 'adaptive', label: 'Lower the bitrate when the connection is slow, and raise it again later', type: 'check' },
  { key: 'minKbps', label: 'Never lower than (kbps)', type: 'number', required: true, min: 300, max: 80000, when: v => v.adaptive, check: v => v >= 300 && v <= 80000 ? '' : 'Use 300 to 80000', hint: 'All targets of a channel share one bitrate, recordings too.' }];
const bitrateOf = e => ({ videoKbps: e.videoKbps, adaptive: e.adaptive !== false, minKbps: e.minKbps || 1500 });
async function setBitrate(c) {
  const r = await formDialog(`Bitrate of ${c.name}`, RATE_FIELDS, bitrateOf(c.encode));
  if (!r) return;
  const encode = { ...c.encode, videoKbps: r.videoKbps, adaptive: !!r.adaptive, minKbps: r.minKbps || 1500 };
  c.encode = encode; await call('channel:patch', { id: c.id, patch: { encode } }); panel();
}
async function setup(c) {
  const sizes = [[1920, 1080], [1280, 720], [3840, 2160], [1024, 576], [1080, 1920]];
  const r = await formDialog('Picture and encoder', [{ key: 'size', label: 'Picture size', type: 'select', options: sizes.map(([w, x]) => [`${w}x${x}`, `${w}×${x}`]) }, { key: 'fps', label: 'Frames per second', type: 'select', options: ['23.976', '24', '25', '29.97', '30', '50', '59.94', '60'] },
    { key: 'codec', label: 'Video encoder', type: 'select', options: [['h264_nvenc', 'H.264 on graphics card (recommended)'], ['libx264', 'H.264 on CPU'], ['hevc_nvenc', 'HEVC on graphics card']], hint: 'Uses NVIDIA, AMD or Intel graphics, whichever works on this PC. The CPU takes over only if none does.' },
    ...RATE_FIELDS, { key: 'audioKbps', label: 'Audio bitrate (kbps)', type: 'select', options: [96, 128, 160, 192, 256, 320].map(x => [x, String(x)]) }, { key: 'gop', label: 'Keyframe every (seconds)', type: 'number', required: true, min: 1, max: 10, check: v => v >= 1 && v <= 10 ? '' : 'Use 1 to 10 seconds' }],
  { size: `${c.format.width}x${c.format.height}`, fps: c.format.fps, ...c.encode, ...bitrateOf(c.encode) });
  if (!r) return;
  const [width, height] = r.size.split('x').map(Number); patch({ format: { width, height, fps: r.fps }, encode: { codec: r.codec, videoKbps: r.videoKbps, audioKbps: r.audioKbps, gop: r.gop, adaptive: !!r.adaptive, minKbps: r.minKbps || 1500 } }); monitor(); panel();
}
const logLine = l => h('div', { class: `logline ${l.level}` }, h('span', { class: 'num dim' }, clockOf(l.at)), h('span', null, l.text));
function addLog(l) {
  const a = logs.get(l.id) || []; a.unshift(l); if (a.length > 300) a.pop(); logs.set(l.id, a);
  if (l.id === chId && $('#log')) { $('#log').prepend(logLine(l)); if ($('#log').children.length > 300) $('#log').lastChild.remove(); }
}

// ---------- start ----------
$('#addChannel').append(icon('channel'), h('span', { class: 'lb' }, 'Add channel')); $('#settings').append(icon('settings'), h('span', { class: 'lb' }, 'Settings'));
$('#about').append(icon('about'), h('span', { class: 'lb' }, 'About'));
$('#about').onclick = async () => {
  const a = await call('about'); if (!a) return;
  const d = modal(h('div', { class: 'dlg about' }, h('img', { src: '../../assets/icon.svg', alt: '', width: 72, height: 72 }), h('h2', null, 'Hope Play'), h('p', { class: 'dim' }, 'Broadcast playlist playout for several channels'),
    h('dl', null, [['Version', a.version], ['Developer', a.developer], ['FFmpeg', a.ffmpeg || 'Not found'], ['Electron', a.electron]].map(([k, v]) => [h('dt', null, k), h('dd', null, v)])),
    h('p', { class: 'dim small' }, 'Video is handled by FFmpeg, which is licensed under the GNU GPL version 3. Captions are made with OpenAI Whisper large-v3. NDI® is a registered trademark of Vizrt NDI AB.'),
    h('div', { class: 'actions' }, h('button', { class: 'left', onclick: () => { d.close(); updateDialog(); } }, 'Update…'), h('button', { class: 'primary', onclick: () => d.close() }, 'Close'))));
};
$('#addChannel').onclick = async () => { const c = await call('channel:add'); if (c) { S.channels.push(c); choose(c.id); tab = 'Setup'; showPanel(); panel(); } };
$('#settings').onclick = async () => {
  const win = S.platform === 'win32', bin = n => win ? `${n}.exe` : n;
  const r = await formDialog('Settings', [{ key: 'ffmpegDir', label: 'FFmpeg folder', type: 'folder', hint: S.tools.ffmpeg ? `In use: ${S.tools.ffmpeg}` : `FFmpeg was not found. Choose the folder with ${bin('ffmpeg')} and ${bin('ffprobe')}.` }, { key: 'sdiFfmpeg', label: 'FFmpeg with DeckLink support, for SDI', type: 'file', filter: win ? { name: bin('ffmpeg'), extensions: ['exe'] } : { name: 'ffmpeg', extensions: ['*'] }, hint: 'Standard FFmpeg downloads do not include DeckLink.' },
    { key: 'monitorOutput', label: 'Listen to channels on', type: 'select', options: await outputs(), hint: 'Only for listening on this PC. The broadcast is not affected.' }], { monitorOutput: '', ...S.settings });
  if (!r) return; const x = await call('settings', { ffmpegDir: r.ffmpegDir || '', sdiFfmpeg: r.sdiFfmpeg || '', monitorOutput: r.monitorOutput || '' }); if (x) { const paths = ['ffmpegDir', 'sdiFfmpeg'].some(k => (r[k] || '') !== (S.settings[k] || '')); S.settings = r; S.tools = x.tools; soundOutput(); toast(paths ? 'Saved. Restart the app to use the new paths.' : 'Saved'); }
};
let ffmpegInstallLog = null;
api.on('ffmpegInstall', text => { if (ffmpegInstallLog) { ffmpegInstallLog.textContent += text; ffmpegInstallLog.scrollTop = ffmpegInstallLog.scrollHeight; } });
function ffmpegDialog() {
  const mac = S.platform === 'darwin';
  const log = h('pre', { style: 'max-height:160px;overflow:auto;background:var(--console);padding:8px;border-radius:6px;font-size:12px;white-space:pre-wrap;display:none' });
  const install = h('button', { class: 'primary' }, mac ? 'Install with Homebrew' : 'Open Settings');
  const recheck = h('button', null, "I installed it — check again");
  const d = modal(h('div', { class: 'dlg' }, h('h2', null, 'FFmpeg was not found'),
    h('p', null, mac
      ? 'Hope Play needs FFmpeg to encode and play video. Install it below, or run "brew install ffmpeg" yourself in Terminal, then click "check again".'
      : 'Hope Play needs FFmpeg to encode and play video. Install it, then set its folder in Settings.'),
    log,
    h('div', { class: 'actions' }, h('button', { class: 'left', onclick: () => d.close() }, 'Later'), recheck, install)));
  install.onclick = mac ? async () => {
    install.disabled = true; recheck.disabled = true; log.style.display = ''; log.textContent = 'Installing…\n'; ffmpegInstallLog = log;
    try { const r = await call('ffmpeg:install'); if (r) { S.tools = r.tools; toast('FFmpeg installed.'); d.close(); } }
    finally { ffmpegInstallLog = null; install.disabled = false; recheck.disabled = false; }
  } : () => { d.close(); $('#settings').onclick(); };
  recheck.onclick = async () => {
    const r = await call('ffmpeg:recheck');
    if (r?.tools.ffmpeg) { S.tools = r.tools; toast('FFmpeg found.'); d.close(); } else toast('Still not found.', 'error');
  };
}
api.on('status', s => { live.set(s.id, s); recordHealth(s); stripStatus(s.id); if (s.id === chId) update(); });
api.on('system', x => { sys = x; statusBar(); refreshAlerts(); });
api.on('inputPreview', p => {
  if (p.id !== chId) return;
  drawPreview($(`[data-live="${p.input}"] canvas`), p);
  if (tab === 'Live') drawPreview($(`[data-source="${p.input}"] canvas`), p);
});
api.on('preview', p => { const t = $(`.chan[data-id="${p.id}"] canvas`); drawPreview(t, p); if (p.id === chId) drawPreview($('#pgm'), p); });
api.on('clean', p => { if (cleanWait && p.id === chId) { cleanWait(p); cleanWait = null; } });
api.on('log', l => { if (/^(Encoding on the CPU|Slow connection|Video bitrate lowered)/.test(l.text)) toast(`${(S.channels.find(c => c.id === l.id) || {}).name || ''}: ${l.text}`, 'error'); if (l.id) addLog(l); else { S.channels.forEach(c => addLog({ ...l, id: c.id })); if (/^Captions/.test(l.text)) toast(l.text, l.level === 'error' ? 'error' : ''); } });
api.on('asrun', r => addLog({ id: r.id, level: 'info', at: r.end, text: `Played ${r.title} (${dur((r.end - r.start) / 1000)}, ${r.status})` }));
setInterval(() => { const e = $('#clock'), t = clockOf(Date.now()); if (e && e.textContent !== t) e.textContent = t; }, 200);
document.addEventListener('dragover', e => e.preventDefault()); document.addEventListener('drop', e => e.preventDefault());
(async () => {
  S = await call('init'); for (const [k, v] of Object.entries(S.last)) if (v) live.set(k, v);
  if (S.warning) toast(S.warning, 'error');
  if (!S.tools.ffmpeg) ffmpegDialog();
  soundBar(); call('listen', []); choose(S.channels[0].id); setupWorkspace(); refreshOutlook(); askRecovery(S.recovery); updateNotice();
})();
