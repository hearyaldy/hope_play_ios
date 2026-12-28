'use strict';
const $ = s => document.querySelector(s);
let S = { channels: [], settings: {}, tools: {} }, chId = null, tab = 'Targets';
const live = new Map(), logs = new Map(), sel = new Set();
let anchor = null, cleanWait = null, listSig = '';
const ch = () => S.channels.find(c => c.id === chId);
const st = () => live.get(chId) || {};
const cmd = (c, x = {}) => call('cmd', { channel: chId, cmd: c, ...x });
const patch = p => { const c = ch(); Object.assign(c, p); call('channel:patch', { id: c.id, patch: clone(p) }); };
$('#deskBtn').append(icon('desk'), h('span', { class: 'lb' }, 'Playlist editor')); $('#deskBtn').onclick = () => call('desk:show');
const TABS = ['Targets', 'Graphics', 'Live', 'Captions', 'Schedule', 'Ads & filler', 'Log', 'Setup'];
const TYPE = { rtmp: 'RTMP', srt: 'SRT', udp: 'UDP', ndi: 'NDI', sdi: 'SDI', file: 'Recording' };

// ---------- channel strip ----------
function strip() {
  $('#channels').replaceChildren(...S.channels.map(c => h('div', { class: 'chanbox' }, h('button', { class: 'chan', role: 'tab', 'aria-selected': String(c.id === chId), onclick: () => choose(c.id), 'data-id': c.id },
    h('canvas', { width: 240, height: 135 }), h('b', { class: 'cut' }, c.name), h('span', { class: 'tag' }), h('span', { class: 'mini', 'aria-hidden': 'true' }, h('i'), h('i')), h('span', { class: 'cut dim num' })), earBtn(c.id))));
  earMarks();
  S.channels.forEach(c => stripStatus(c.id));
}
function stripStatus(id) {
  const b = $(`.chan[data-id="${id}"]`), s = live.get(id); if (!b || !s) return;
  const t = b.querySelector('.tag'); t.textContent = s.onAir ? 'ON AIR' : 'Off air'; t.className = `tag ${s.onAir ? 'air' : ''}`;
  const bad = Object.values(s.targets).filter(x => x.state !== 'live').length, n = Object.keys(s.targets).length;
  b.querySelectorAll('.mini i').forEach((e, i) => { e.style.height = dbHeight((s.meter || [])[i]); }); b.classList.toggle('hush', !!s.silent);
  b.lastChild.textContent = s.silent ? noSound(s) : s.onAir && bad ? `${n - bad} of ${n} targets live` : s.title || (s.playing ? 'Waiting' : 'Stopped');
}
function choose(id) { chId = id; listSig = ''; sel.clear(); anchor = null; call('watch', id); strip(); monitor(); playlist(); panel(); capRefresh(); }

// ---------- on-air bar ----------
const airList = () => { const c = ch(); return c.playlists.find(l => l.id === st().listId) || c.playlists[0]; };
const openId = new Map();                          // channel -> playlist open in the window
const openList = () => { const c = ch(); return c.playlists.find(l => l.id === openId.get(c.id)) || airList(); };
const patchList = (id, p) => patch({ playlists: ch().playlists.map(l => l.id === id ? { ...l, ...p } : l) });
const setItems = items => patchList(openList().id, { items });
const allItems = c => c.playlists.flatMap(l => l.items);

function monitor() {
  const c = ch(), m = $('#onair');
  if (!c) return;
  const timer = (id, label) => h('div', { class: 'timer' }, h('span', { id: id + 'L', class: 'cut' }, label), h('b', { id }, '00:00'));
  m.replaceChildren(
    h('div', { class: 'screen' }, earBtn(c.id, 'big'), h('canvas', { id: 'pgm', width: 480, height: Math.round(480 * c.format.height / c.format.width) }), h('div', { class: 'meters', 'aria-hidden': 'true' }, h('div', { class: 'meter' }, h('i')), h('div', { class: 'meter' }, h('i')))),
    h('div', { class: 'timers' }, timer('tPlayed', 'Clip played'), timer('tClip', 'Clip length'), timer('tList', 'Playlist left'), timer('tFixed', 'Next fixed time')),
    h('div', { class: 'title' }, h('span', { id: 'kind', class: 'tag' }), h('div', { id: 'now', class: 'big cut' }), h('div', { class: 'bar' }, h('i', { id: 'prog' })), h('div', { class: 'cut dim' }, 'Next: ', h('span', { id: 'next' }))),
    h('div', { class: 'count' }, h('time', { id: 'clock' }, clockOf(Date.now())), h('div', { id: 'left', role: 'timer', 'aria-label': 'Time left in clip' }, '00:00')));
  $('#dock').replaceChildren(
    h('div', { class: 'transport' }, ibtn('play', 'Play', { id: 'play', onclick: () => cmd('play') }), ibtn('pause', 'Pause', { id: 'pause', onclick: () => cmd('pause', { on: !st().paused }) }), ibtn('next', 'Next', { id: 'nextBtn', onclick: () => cmd('next') }),
      ibtn('restart', 'Restart', { id: 'restart', onclick: () => cmd('restart') }), ibtn('stop', 'Stop', { id: 'stop', onclick: () => cmd('stop') }), ibtn('air', 'Go on air', { id: 'air', onclick: goAir })),
    h('div', { id: 'quick' }));
  quick(); update(); earMarks();
}
async function goAir() {
  if (st().onAir) { if (await ask('Take this channel off air?', `All targets of ${ch().name} will be disconnected.`, 'Go off air')) cmd('onAir', { on: false }); return; }
  if (!ch().targets.some(t => t.enabled !== false)) { tab = 'Targets'; panel(); toast('Add an encoder target first', 'error'); return; }
  cmd('onAir', { on: true }); if (!st().playing) cmd('play');
}
const gfxIcon = g => { const t = (g.elements || []).map(e => e.type), clock = JSON.stringify(g.elements || []).includes('{time'); return t.includes('image') ? 'logo' : clock ? 'schedule' : t.includes('ticker') ? 'text' : 'graphic'; };
function quick() {
  const c = ch(), q = $('#quick'); if (!q) return;
  const go = t => () => { tab = t; panel(); };
  q.replaceChildren(
    h('div', { class: 'dockgroup' }, h('h3', null, 'Live inputs'), h('div', { class: 'row' }, c.inputs.map(i => h('button', { class: 'input', 'data-live': i.id, title: `Cut to ${i.name}`, onclick: () => st().liveId === i.id ? cmd('endLive', { mode: 'resume' }) : cmd('live', { id: i.id }) },
      h('canvas', { width: 160, height: Math.round(160 * c.format.height / c.format.width) }), h('span', { class: 'row' }, h('span', { class: 'dot' }), h('span', { class: 'cut grow' }, i.name)))),
      !c.inputs.length && ibtn('live', 'Add input', { onclick: go('Live') }), c.inputs.length > 0 && ibtn('endLive', 'End live', { id: 'liveNext', onclick: () => cmd('endLive', { mode: 'next' }) }))),
    h('div', { class: 'dockgroup flow' }, h('h3', null, 'Captions and graphics'), h('div', { class: 'row' }, ibtn('captions', 'Captions', { id: 'capBtn', title: 'Show or hide captions', onclick: () => { patch({ captions: { ...capStyle(), on: !capStyle().on } }); if (tab === 'Captions') panel(); update(); } }), c.graphics.map(g => ibtn(gfxIcon(g), g.name, { 'data-gfx': g.id, title: g.name, onclick: () => cmd('graphic', { id: g.id, on: !(st().graphics || []).includes(g.id) }) })), !c.graphics.length && ibtn('graphic', 'Add graphic', { onclick: go('Graphics') }))),
    h('div', { class: 'dockgroup flow' }, h('h3', null, 'Play ad break now'), h('div', { class: 'row' }, c.blocks.map(b => ibtn('ad', b.name, { title: b.name, onclick: () => cmd('block', { id: b.id, mode: 'cut', after: 'resume' }) })), !c.blocks.length && ibtn('ad', 'Add break', { onclick: go('Ads & filler') }))));
}
function update() {
  const s = st(), $t = (id, t) => { const b = document.getElementById(id), e = b && (b.querySelector('.lb') || b); if (e && e.textContent !== t) e.textContent = t; return b; };
  if (!$('#left') || !ch()) return;
  const c = ch(), list = airList(), now = Date.now();
  const left = $t('left', s.kind === 'live' && !s.remaining ? 'LIVE' : dur(Math.ceil(s.remaining || 0)));
  left.classList.toggle('long', left.textContent.length > 5); left.classList.toggle('end', s.kind === 'main' && s.remaining < 10); left.classList.toggle('idle', !s.kind);
  const kinds = { main: list.name, ad: 'Ad break', insert: 'Inserted block', filler: 'Filler', wait: 'Waiting for fixed time', live: s.liveLost ? 'Live, no signal' : 'Live' };
  $t('kind', (s.paused ? 'Paused, ' : '') + (s.kind ? kinds[s.kind] + (s.until ? ` until ${clockOf(s.until)}` : '') : s.playing ? 'End of playlist' : 'Stopped')).className = `tag ${s.paused || s.kind === 'ad' ? 'ad' : s.kind === 'live' ? 'live' : ''}`;
  $t('now', s.title || 'Nothing playing'); $t('next', s.next || 'End of playlist');
  $('#prog').style.width = s.duration ? `${Math.min(100, s.position / s.duration * 100)}%` : '0';
  $t('tPlayed', dur(s.position)); $t('tClip', dur(s.duration)); $t('tList', dur(playlistLeft({ ...list, blocks: c.blocks }, s)));
  const f = nextFixed(c, s, now); $t('tFixed', f ? dur((f.at - now) / 1000) : 'None'); $t('tFixedL', f ? `To ${f.label}` : 'Next fixed time').title = f ? `${f.label} at ${clockOf(f.at)}` : '';
  const air = $t('air', s.onAir ? 'ON AIR' : 'Go on air'); air.title = s.onAir ? 'Click to go off air' : ''; air.classList.toggle('air', !!s.onAir);
  $('#play').disabled = !!s.playing && !s.paused; $t('play', s.paused ? 'Resume' : 'Play'); $('#stop').disabled = !s.playing && !s.liveId; $('#nextBtn').disabled = !s.playing;
  $('#pause').disabled = !s.playing || s.paused || !!s.liveId || !s.duration; $('#restart').disabled = !s.playing || !!s.liveId || !s.duration;
  document.querySelectorAll('.meter i').forEach((e, i) => { e.style.height = dbHeight((s.meter || [])[i]); }); $('.meters').classList.toggle('hush', !!s.silent);
  document.querySelectorAll('[data-gfx]').forEach(b => b.classList.toggle('on', (s.graphics || []).includes(b.dataset.gfx)));
  document.querySelectorAll('[data-live]').forEach(b => {
    const known = s.inputs && b.dataset.live in s.inputs, ok = known && s.inputs[b.dataset.live];
    b.classList.toggle('air', s.liveId === b.dataset.live); b.querySelector('.dot').className = `dot ${known ? ok ? 'live' : 'connecting' : ''}`;
    if (!ok) { const v = b.querySelector('canvas'); v.getContext('2d').clearRect(0, 0, v.width, v.height); }
  });
  if ($('#capBtn')) $('#capBtn').classList.toggle('on', capStyle().on);
  if ($('#liveNext')) $('#liveNext').disabled = !s.liveId;
  document.querySelectorAll('[data-target]').forEach(r => {
    const t = (s.targets || {})[r.dataset.target], word = { live: 'Live', connecting: 'Connecting', running: 'Live', retrying: 'Reconnecting', error: 'Error' };
    r.querySelector('.dot').className = `dot ${t ? t.state : ''}`;
    r.querySelector('.state').textContent = t ? word[t.state] + (t.state === 'live' && t.kbps ? `, ${t.kbps} kbps` : '') + (t.viewers !== undefined ? (t.viewers ? ', in use' : ', no receivers') : '') : s.onAir ? 'Off' : 'Ready';
    r.querySelector('.err').textContent = t && t.state !== 'live' ? t.err : '';
  });
  // Rebuild planned times when what is on air changes, and every few seconds in between.
  const sig = [s.entryId, s.kind, s.playing, s.paused, s.liveId, s.listId, Math.floor(now / 5000)].join();
  if (sig !== listSig && !dragging) { const moved = listSig.split(',')[5] !== String(s.listId ?? ''); listSig = sig; if (moved) playlist(); else { lists(); rows(); } }
}

// ---------- playlists ----------
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const daysText = d => d.length === 7 ? 'Every day' : [...d].sort().map(x => DAYS[x]).join(', ');
const lenOf = i => itemLen(i, ch().blocks);
let dragList = null;
function lists() {
  const c = ch(), box = $('#lists'), open = openList(), air = airList(), scroll = box.firstChild ? box.firstChild.scrollTop : 0, focus = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.list : null;
  box.replaceChildren(h('div', { class: 'scroll' }, c.playlists.map(l => h('div', { class: 'plrow' }, h('button', { class: `pl ${l.id === open.id ? 'open' : ''}`, 'data-list': l.id, 'aria-current': l.id === open.id ? 'true' : undefined, onclick: () => { openId.set(c.id, l.id); sel.clear(); anchor = null; playlist(); },
    draggable: true, title: 'Drag to change the order', ondragstart: e => { startDrag(e, 'lists', l.name); dragList = l.id; }, ondragend: () => { dragging = null; lists(); },
    onkeydown: e => { if (!e.altKey || !/^Arrow(Up|Down)$/.test(e.key)) return; e.preventDefault(); const i = c.playlists.findIndex(x => x.id === l.id); moveList(l.id, e.key === 'ArrowUp' ? Math.max(0, i - 1) : i + 2); } },
    h('span', { class: 'row' }, h('b', { class: 'cut grow' }, l.name), l.id === air.id && h('span', { class: `tag ${st().playing ? 'air' : ''}` }, st().playing ? 'Playing' : 'Current')),
    h('span', { class: 'dim num' }, l.items.length ? dur(l.items.filter(i => !i.disabled).reduce((a, i) => a + lenOf(i), 0)) : 'Empty'),
    l.file && h('span', { class: 'dim cut file', title: l.file }, fileText(l)),
    l.days.length > 0 && h('span', { class: 'dim num' }, `${daysText(l.days)} ${l.startAt.slice(0, 5)}`)),
    l.id === open.id && h('button', { class: 'quiet ren', title: 'Rename this playlist (F2)', 'aria-label': `Rename ${l.name}`, onclick: () => renameList(l.id) }, icon('rename'))))),
  h('div', { class: 'tools' }, ibtn('addList', 'Add playlist', { class: 'grow', onclick: addList }), ibtn('open', 'Open', { class: 'grow', title: 'Open a saved playlist file (Ctrl+O)', onclick: () => openFile() })));
  dropZone(box.firstChild, '.plrow', () => dragging === 'lists', i => { dragging = null; moveList(dragList, i); });
  box.firstChild.scrollTop = scroll; if (focus) { const e = box.querySelector(`[data-list="${focus}"]`); if (e) e.focus({ preventScroll: true }); }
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
async function addList() {
  const c = ch(), r = await formDialog('Add playlist', [
    { key: 'what', label: 'Create', type: 'select', options: [['one', 'One playlist'], ['week', 'A week: Monday to Sunday, each on its own day'], ['copy', 'A copy of the open playlist']] },
    { key: 'name', label: 'Name', required: true, when: v => v.what !== 'week' },
    { key: 'startAt', label: 'Each day starts at', required: true, when: v => v.what === 'week', check: v => isTime(v) ? '' : 'Use hh:mm:ss' }], { what: 'one', name: `Playlist ${c.playlists.length + 1}`, startAt: '00:00:00' }, { save: 'Add' });
  if (!r) return;
  const add = r.what === 'week' ? [1, 2, 3, 4, 5, 6, 0].map(d => newList(['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d], { days: [d], startAt: fullTime(r.startAt) }))
    : [r.what === 'copy' ? { ...clone(openList()), file: undefined, savedAt: undefined, savedSig: undefined, id: uid(), name: r.name, days: [], items: openList().items.map(i => ({ ...clone(i), id: uid() })) } : newList(r.name)];
  patch({ playlists: [...c.playlists, ...add] }); openId.set(c.id, add[0].id); sel.clear(); playlist();
}
async function editList(l) {
  const c = ch(), only = c.playlists.length < 2;
  const r = await formDialog('Playlist settings', [{ key: 'name', label: 'Name', required: true },
    { key: 'days', label: 'Goes on air by itself on these days (none ticked means only by hand)', type: 'days' },
    { key: 'startAt', label: 'At', required: true, when: v => v.days.length > 0, check: v => isTime(v) ? '' : 'At: use hh:mm:ss' },
    { key: 'switchMode', label: 'When the time arrives', type: 'select', options: [['cut', 'Cut in exactly on time'], ['after', 'Wait for the current clip to end']], when: v => v.days.length > 0 },
    { key: 'end', label: 'At the end', type: 'select', options: ENDS }], { ...l, end: endOf(l) }, { remove: only ? null : 'Delete playlist' });
  if (!r) return;
  if (r === 'remove') {
    if (st().playing && airList().id === l.id) { toast('This playlist is playing. Switch to another one first.', 'error'); return; }
    if (!await ask('Delete this playlist?', `"${l.name}" and its running order are removed. Your media files are not touched.`, 'Delete playlist')) return;
    patch({ playlists: c.playlists.filter(x => x.id !== l.id) }); openId.delete(c.id);
  } else patchList(l.id, { name: r.name, days: r.days, startAt: fullTime(r.startAt), switchMode: r.switchMode, ...endFlags(r.end) });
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
  const c = ch(), p = $('#playlist'); if (!c) { p.replaceChildren(); return; }
  lists();
  const l = openList(), target = l.id;
  const insert = async (raw, after = anchor) => { if (!raw) return; const list = joinBlocks(raw), cur = c.playlists.find(x => x.id === target); if (!cur) return; const items = [...cur.items], at = items.findIndex(i => i.id === after); items.splice(after === '' ? 0 : at < 0 ? items.length : at + 1, 0, ...list.clips); (list.errors || []).slice(0, 5).forEach(e => toast(e, 'error')); if (list.clips.length) { patch({ playlists: c.playlists.map(x => x.id === target ? { ...x, items } : x), ...(list.blocks && list.blocks.length ? { blocks: [...c.blocks, ...list.blocks] } : {}) }); quick(); lists(); rows(); capRefresh(); if (S.settings.autoCaption) capMake(list.clips); } };
  const body = h('div', { class: 'scroll', id: 'rows', tabIndex: 0 });
  dropZone(body, 'tr[data-id]', e => dragging === 'items' || (!dragging && e.dataTransfer.types.includes('Files')), async (at, e) => {
    if (dragging) { dragging = null; setItems(moveTo(openList().items, sel, at)); rows(); return; }
    const after = openList().items[at - 1], paths = [...e.dataTransfer.files].map(f => api.pathOf(f)).filter(Boolean); if (!paths.length) return;
    toast('Reading files…'); insert(await call('media:add', paths), after ? after.id : '');
  });
  body.addEventListener('keydown', e => {
    const its = openList().items;
    if (e.key === 'Delete') removeSel(); else if (e.ctrlKey && e.key.toLowerCase() === 'a') { e.preventDefault(); its.forEach(i => sel.add(i.id)); rows(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!its.length) return; const i = its.findIndex(x => x.id === anchor), j = Math.max(0, Math.min(its.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))); if (e.altKey && i >= 0) { const items = [...its]; items.splice(j, 0, items.splice(i, 1)[0]); setItems(items); } else { sel.clear(); anchor = its[j].id; sel.add(anchor); } rows(); const r = body.querySelector('tr.sel'); if (r) r.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter' && anchor) editItem(its.find(i => i.id === anchor));
  });
  p.replaceChildren(h('div', { class: 'tools' }, ibtn('addFiles', 'Add files', { class: 'primary', onclick: async () => insert(await call('media:pick')) }),
    ibtn('ad', 'Add break', { onclick: async () => { if (!c.blocks.length) { tab = 'Ads & filler'; panel(); toast('Create an ad break first'); return; } const r = await formDialog('Add ad break or block', [{ key: 'blockId', label: 'Block', type: 'select', options: c.blocks.map(b => [b.id, b.name]) }], {}, { save: 'Add' }); if (r) insert({ clips: [{ id: uid(), type: 'block', blockId: r.blockId }] }); } }),
    ibtn('live', 'Add live', { onclick: async () => { if (!c.inputs.length) { tab = 'Live'; panel(); toast('Create a live input first'); return; } const r = await formDialog('Add live segment', [{ key: 'inputId', label: 'Live input', type: 'select', options: c.inputs.map(i => [i.id, i.name]) }, { key: 'title', label: 'Title', required: true }, { key: 'duration', label: 'Length', type: 'dur', required: true }], { title: 'Live', duration: 1800 }, { save: 'Add' }); if (r) insert({ clips: [{ id: uid(), type: 'live', ...r }] }); } }),
    ibtn('captions', 'Captions', { title: 'Make or edit captions for the selected clips', onclick: () => { tab = 'Captions'; panel(); } }),
    h('label', { class: 'ib pick' }, icon('category'), h('span', { class: 'lb' }, 'Category'), h('select', { 'aria-label': 'Set category of selected items', onchange: e => { const v = e.target.value; e.target.selectedIndex = 0; if (v === '*') { catDialog(); return; } if (!sel.size) { toast('Select one or more items first'); return; } setItems(openList().items.map(i => sel.has(i.id) ? { ...i, category: v === '-' ? '' : v } : i)); rows(); } }, h('option', { value: '' }, 'Category'), cats().map(x => h('option', { value: x.name }, x.name)), h('option', { value: '-' }, 'No category'), h('option', { value: '*' }, 'Edit categories…'))),
    h('span', { class: 'grow' }), ibtn('import', 'Import', { class: 'plain', title: 'Add the items of a playlist file to this playlist', onclick: async () => insert(await call('playlist:open')) }), ibtn('save', 'Save', { id: 'saveList', class: 'plain', onclick: () => saveFile(false) }), ibtn('saveAs', 'Save as', { class: 'plain', title: 'Save a copy in another file', onclick: () => saveFile(true) }), ibtn('clear', 'Clear', { class: 'plain', onclick: async () => { const x = openList(); if (x.items.length && await ask(`Clear ${x.name}?`, 'All items are removed from this playlist. Your media files are not touched.', 'Clear playlist')) { patchList(x.id, { items: [] }); sel.clear(); lists(); rows(); } } })),
  body, h('div', { class: 'foot' }, h('span', { id: 'total', class: 'num' }), h('span', { class: 'row' }, l.id !== airList().id && h('button', { onclick: () => putOnAir(l) }, st().playing ? 'Switch to this playlist' : 'Make this the current playlist'), h('button', { onclick: () => editList(openList()) }, 'Playlist settings'), h('label', { class: 'row' }, 'At the end', h('select', { id: 'atEnd', onchange: e => { patchList(l.id, endFlags(ENDS[e.target.selectedIndex][0])); rows(); } }, ENDS.map(([k, n]) => h('option', { selected: k === endOf(l) }, n)))))));
  rows();
}
function removeSel() { if (!sel.size) return; setItems(openList().items.filter(i => !sel.has(i.id))); sel.clear(); anchor = null; lists(); rows(); }
function rows() {
  const c = ch(), b = $('#rows'); if (!c || !b) return;
  queueMicrotask(saveState);
  const l = openList(), onAir = l.id === airList().id, items = l.items, s = st(), now = Date.now();
  const pl = planTimes({ ...l, blocks: c.blocks }, onAir ? s : l.days.length ? { start: nextTime(l.startAt, l.days, now) } : {}, now);
  const top = b.scrollTop, focus = document.activeElement === b;
  if (!items.length) { b.replaceChildren(h('div', { class: 'empty' }, h('h2', null, `${l.name} is empty`), h('p', null, 'Drop video, audio or picture files here, or use Add files. You can mix formats, sizes and frame rates.'))); $('#total').textContent = ''; return; }
  const nowI = items.findIndex(i => pl.get(i.id) && pl.get(i.id).now);
  const cols = [['#', '40px'], ['Start', '78px'], ['End', '78px'], ['Title', ''], ['Length', '70px'], ['Category', '112px'], ['Format', '122px'], ['', '108px']], fc = i => i === 6 ? 'fmtcol' : '';
  b.replaceChildren(h('table', null, h('colgroup', null, cols.map(([, w], i) => h('col', { class: fc(i), style: w ? `width:${w}` : '' }))), h('thead', null, h('tr', null, cols.map(([t], i) => h('th', { scope: 'col', class: fc(i) }, t)))),
    h('tbody', null, items.map((i, n) => {
      const p = pl.get(i.id) || {}, [title, kind] = describe(i);
      const r = h('tr', { class: [sel.has(i.id) && 'sel', p.now && 'now', i.disabled && 'off', nowI > n && 'past'].filter(Boolean).join(' '), draggable: true, title: i.path || '',
        onclick: e => { if (e.shiftKey && anchor) { const a = items.findIndex(x => x.id === anchor); if (!e.ctrlKey) sel.clear(); for (let q = Math.min(a, n); q <= Math.max(a, n); q++) if (items[q]) sel.add(items[q].id); } else if (e.ctrlKey) { sel.has(i.id) ? sel.delete(i.id) : sel.add(i.id); anchor = i.id; } else { sel.clear(); sel.add(i.id); anchor = i.id; } mark(); b.focus({ preventScroll: true }); },
        ondblclick: () => editItem(i),
        ondragstart: e => { if (!sel.has(i.id)) { sel.clear(); sel.add(i.id); anchor = i.id; } startDrag(e, 'items', title); }, ondragend: () => { dragging = null; rows(); } },
      h('td', { class: 'num dim' }, n + 1), h('td', { class: 'num' }, i.startAt ? h('b', { title: 'Fixed start time' }, fullTime(i.startAt)) : p.at ? clockOf(p.at) : ''), h('td', { class: 'num dim' }, p.end ? clockOf(p.end) : ''),
      h('td', null, cap.files[i.path] && h('span', { class: 'cc', title: `Captions: ${cap.files[i.path]}` }, 'CC'), title, p.note && h('span', { class: 'warn' }, `  ${p.note}`)), h('td', { class: 'num' }, dur(lenOf(i))), h('td', null, category(i)), h('td', { class: 'dim fmtcol' }, kind),
      h('td', { style: 'text-align:right;padding:2px 6px' }, h('button', { class: 'quiet', onclick: e => { e.stopPropagation(); cmd('jump', { id: i.id }); } }, 'Play'), h('button', { class: 'quiet', onclick: e => { e.stopPropagation(); editItem(i); } }, 'Edit')));
      r.dataset.id = i.id; return r;
    }))));
  b.scrollTop = top; if (focus) b.focus({ preventScroll: true });
  $('#total').textContent = `${items.length} ${items.length === 1 ? 'item' : 'items'}, ${dur(items.filter(i => !i.disabled).reduce((a, i) => a + lenOf(i), 0))} total${sel.size > 1 ? `, ${sel.size} selected` : ''}`;
}
const mark = () => { selChanged(); document.querySelectorAll('#rows tr[data-id]').forEach(r => { r.classList.toggle('sel', sel.has(r.dataset.id)); }); };
const selChanged = () => { if (tab === 'Captions') panel(); };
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
  $('#status').replaceChildren(...[item(`${on.length} of ${S.channels.length} channels on air`), t.length && item(`${ok} of ${t.length} targets live`, ok < t.length ? 'bad' : ''), item(`Lost frames ${lost}`, lost ? 'warn' : ''),
    sys.cpu != null && item(`PC load ${sys.cpu}%`, sys.cpu > 90 ? 'bad' : sys.cpu > 75 ? 'warn' : ''), sys.memory && item(`Memory ${sys.memory}%`, sys.memory > 92 ? 'bad' : ''), ...(sys.disks || []).map(disk)].filter(Boolean));
}

// ---------- side panel ----------
function panel() {
  $('#tabs').replaceChildren(...TABS.map(t => h('button', { role: 'tab', 'aria-selected': String(t === tab), onclick: () => { tab = t; panel(); } }, t)));
  const c = ch(), p = $('#panel'); if (!c) { p.replaceChildren(); return; }
  p.replaceChildren(...PANELS[tab](c).flat().filter(Boolean)); update();
}
const upsert = (key, r, id) => { const c = ch(), l = c[key]; patch({ [key]: r === 'remove' ? l.filter(x => x.id !== id) : l.some(x => x.id === id) ? l.map(x => x.id === id ? r : x) : [...l, r] }); panel(); quick(); update(); };
const hint = (t, d) => h('div', { class: 'dim' }, h('b', null, t), h('p', null, d));
async function editTarget(t) {
  const isNew = !t; t = t || { id: uid(), type: 'rtmp', name: '', enabled: true };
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
async function editInput(t) {
  const isNew = !t; t = t || { id: uid(), type: 'url', name: '', armed: true, hasAudio: true, returnAfter: 10 };
  toast('Looking for devices…'); const [dv, nd, ip] = await Promise.all([call('devices'), call('ndi:find'), call('addresses')]), ips = ip || [];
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
  const r = await formDialog(isNew ? 'Add scheduled event' : 'Scheduled event', [
    { key: 'time', label: 'Time', required: true, placeholder: 'hh:mm:ss', check: v => isTime(v) ? '' : 'Time: use hh:mm:ss' }, { key: 'days', label: 'Days (none ticked means every day)', type: 'days' },
    { key: 'action', label: 'Do this', type: 'select', options: [['block', 'Play an ad break or block'], ['playlist', 'Switch to a playlist'], ['item', 'Jump to a playlist item'], ['live', 'Switch to a live input'], ['endLive', 'End live, back to playlist'], ['graphicOn', 'Show a graphic'], ['graphicOff', 'Hide a graphic'], ['play', 'Start the playlist'], ['stop', 'Stop the playlist']] },
    ...Object.entries(refs).map(([k, [label, options]]) => ({ ...ref(label, k === 'graphic' ? ['graphicOn', 'graphicOff'] : [k], options), key: 'ref_' + k })),
    { key: 'mode', label: 'Timing', type: 'select', options: [['cut', 'Cut in exactly on time'], ['after', 'Wait for the current clip to end']], when: is('block', 'item', 'playlist') },
    { key: 'after', label: 'Afterwards', type: 'select', options: [['resume', 'Resume the interrupted clip where it stopped'], ['next', 'Continue with the next clip']], when: v => v.action === 'block' && v.mode === 'cut' },
    { key: 'enabled', label: 'Enabled', type: 'check' }
  ], v0, { save: isNew ? 'Add event' : 'Save', remove: isNew ? null : 'Remove' });
  if (!r) return;
  if (r !== 'remove') { r.ref = r['ref_' + kindOf(r.action)]; Object.keys(refs).forEach(k => delete r['ref_' + k]); }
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
const PANELS = {
  Targets: c => [!c.targets.length && hint('No encoder targets yet', 'Everything on this channel goes to all of its targets at once. Other channels have their own.'),
    c.targets.map(t => h('div', { class: 'item', 'data-target': t.id }, h('div', { class: 'row' }, h('span', { class: 'dot' }), h('b', { class: 'grow cut' }, t.name), h('span', { class: 'dim' }, TYPE[t.type])), h('div', { class: 'dim cut', title: t.url }, t.url), h('div', { class: 'state num' }), h('div', { class: 'err' }),
      h('div', { class: 'row' }, h('label', { class: 'row grow' }, h('input', { type: 'checkbox', checked: t.enabled !== false, onchange: e => upsert('targets', { ...t, enabled: e.target.checked }, t.id) }), 'Enabled'), h('button', { class: 'quiet', onclick: () => cmd('retry', { id: t.id }) }, 'Reconnect'), h('button', { onclick: () => editTarget(t) }, 'Edit')))),
    h('button', { class: 'primary', onclick: () => editTarget() }, 'Add target')],
  Graphics: c => [!c.graphics.length && hint('No graphics yet', 'Add a PNG logo, lower third, ticker, clock or now and next caption.'),
    c.graphics.map((g, i) => h('div', { class: 'item' }, h('div', { class: 'row' }, h('b', { class: 'grow cut' }, g.name), h('span', { class: 'dim' }, { manual: 'Manual', always: 'Always on', clip: 'Clip start' }[g.trigger || 'manual'])), h('div', { class: 'row' }, h('button', { 'data-gfx': g.id, onclick: () => cmd('graphic', { id: g.id, on: !(st().graphics || []).includes(g.id) }) }, 'Show or hide'), h('button', { onclick: () => editGraphic(g) }, 'Edit'), h('span', { class: 'grow' }), h('button', { class: 'quiet', disabled: !i, onclick: () => { const l = [...c.graphics]; l.splice(i - 1, 0, l.splice(i, 1)[0]); patch({ graphics: l }); panel(); quick(); } }, 'Move back'), h('button', { class: 'quiet', onclick: async () => { if (await ask('Delete this graphic?', `"${g.name}" is removed from this channel.`, 'Delete')) upsert('graphics', 'remove', g.id); } }, 'Delete')))),
    h('label', { class: 'field' }, h('span', null, 'Add a graphic'), h('select', { onchange: async e => { const n = e.target.value; e.target.selectedIndex = 0; if (!n) return; const { width: W, height: H } = c.format; let els = PRESETS[n](W, H); if (els === 'logo') { const p = await call('media:pick', true); if (!p) return; els = [el.image(W, H, p, { name: 'Logo' })]; } editGraphic({ id: uid(), name: n === 'Blank' ? 'Graphic' : n.replace(' (PNG)', ''), elements: els, fade: .4, trigger: /Logo|Clock|ticker/.test(n) ? 'always' : n === 'Now and next' ? 'clip' : 'manual', delay: 3, show: 8, hideInAds: /Logo|ticker|Now/.test(n) }); } }, h('option', { value: '' }, 'Choose a starting point…'), Object.keys(PRESETS).map(k => h('option', null, k))))],
  Captions: c => captionsPanel(c),
  Live: c => [!c.inputs.length && hint('No live inputs yet', 'Add a network stream, NDI source or capture card, then cut to it from the left side.'),
    c.inputs.map(i => h('div', { class: 'item' }, h('div', { class: 'row' }, h('b', { class: 'grow cut' }, i.name), h('span', { class: 'dim' }, { url: i.listen ? 'Receiving' : 'Stream', ndi: 'NDI', capture: 'Capture' }[i.type])), h('div', { class: 'dim cut' }, i.url || i.videoDevice), h('div', { class: 'row' }, h('span', { class: 'grow dim' }, i.armed ? 'Kept connected' : 'Connects when used'), h('button', { onclick: () => editInput(i) }, 'Edit')))), h('button', { class: 'primary', onclick: () => editInput() }, 'Add live input')],
  Schedule: c => [!c.events.length && hint('No scheduled events yet', 'Run ad breaks, live switches or graphics at set times on chosen days. For a single programme, set a fixed start time on the playlist item instead.'),
    [...c.events].sort((a, b) => a.time.padStart(8, '0').localeCompare(b.time.padStart(8, '0'))).map(e => { const names = { block: 'Play', item: 'Jump to', playlist: 'Switch to', live: 'Go live', endLive: 'End live', graphicOn: 'Show', graphicOff: 'Hide', play: 'Start playlist', stop: 'Stop playlist' }, x = [...c.blocks, ...c.inputs, ...c.graphics, ...c.playlists].find(y => y.id === e.ref), it = allItems(c).find(y => y.id === e.ref);
      return h('div', { class: 'item', style: e.enabled === false ? 'opacity:.5' : '' }, h('div', { class: 'row' }, h('b', { class: 'num' }, e.time), h('span', { class: 'grow cut' }, `${names[e.action]} ${x ? x.name : it ? describe(it)[0] : ''}`), h('button', { onclick: () => editEvent(e) }, 'Edit')), h('span', { class: 'dim' }, e.days && e.days.length && e.days.length < 7 ? [...e.days].sort().map(d => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]).join(', ') : 'Every day')); }), h('button', { class: 'primary', onclick: () => editEvent() }, 'Add event')],
  'Ads & filler': c => [h('h3', null, 'Ad breaks and blocks'), !c.blocks.length && h('p', { class: 'dim' }, 'A block is a group of clips you can put in the playlist, schedule, or play at once.'),
    c.blocks.map(b => h('div', { class: 'item' }, h('div', { class: 'row' }, h('b', { class: 'grow cut' }, b.name), h('span', { class: 'dim num' }, `${count(b.clips.length)}, ${dur(b.clips.reduce((a, x) => a + clipLen(x), 0))}`), h('button', { onclick: async () => { const r = await clipsDialog('Ad break or block', b, { block: true }); if (r) { upsert('blocks', r, b.id); rows(); } } }, 'Edit')))),
    h('button', { class: 'primary', onclick: async () => { const id = uid(), r = await clipsDialog('New ad break or block', { id, name: '', kind: 'ad', clips: [] }, { block: true }); if (r && r !== 'remove') upsert('blocks', r, id); } }, 'Add ad break'),
    h('h3', { style: 'margin-top:12px' }, 'Filler'), h('p', { class: 'dim' }, 'Plays in the gap before a fixed start time, and after the playlist ends. It is cut when the next item is due.'),
    h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: c.filler.enabled, onchange: e => patch({ filler: { ...c.filler, enabled: e.target.checked } }) }), 'Use filler'),
    h('div', { class: 'row' }, h('span', { class: 'grow num' }, `${count(c.filler.clips.length)}, ${dur(c.filler.clips.reduce((a, x) => a + clipLen(x), 0))}`), h('button', { onclick: async () => { const r = await clipsDialog('Filler clips', c.filler); if (r) { patch({ filler: r }); panel(); } } }, 'Edit filler'))],
  Log: c => [h('button', { onclick: () => call('logs:open') }, 'Open log folder'), h('p', { class: 'dim' }, 'The folder has a daily as-run list (CSV) for each channel and an event log.'), h('div', { id: 'log', class: 'group' }, (logs.get(c.id) || []).map(logLine))],
  Setup: c => { const lock = st().onAir; return [h('div', { class: 'field' }, h('span', null, 'Channel name'), h('input', { value: c.name, 'aria-label': 'Channel name', onchange: e => { patch({ name: e.target.value.trim() || 'Channel' }); strip(); } })),
    h('div', null, h('h3', null, 'Picture'), h('p', { class: 'num' }, `${c.format.width}×${c.format.height}, ${c.format.fps} fps`)),
    h('div', null, h('h3', null, 'Encoder'), h('p', { class: 'num' }, `${{ h264_nvenc: 'H.264 on graphics card', hevc_nvenc: 'HEVC on graphics card', libx264: 'H.264 on CPU' }[c.encode.codec]}, ${c.encode.videoKbps} kbps video, ${c.encode.audioKbps} kbps audio`), st().codec && st().codec !== c.encode.codec && h('p', { class: 'err' }, `Now using ${st().codec}`)),
    h('button', { disabled: lock, onclick: () => setup(c) }, 'Change picture and encoder'), lock && h('p', { class: 'dim' }, 'Go off air to change these.'),
    h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: c.loudnorm, onchange: e => patch({ loudnorm: e.target.checked }) }), 'Even out loudness between clips (EBU R128, −23 LUFS)'), h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: c.autoStart, onchange: e => patch({ autoStart: e.target.checked }) }), 'Go on air when the app starts'),
    h('button', { disabled: lock || S.channels.length < 2, onclick: async () => { if (await ask('Delete this channel?', `${c.name}, its playlists and its targets are removed.`, 'Delete channel')) { await call('channel:remove', c.id); S.channels = S.channels.filter(x => x.id !== c.id); choose(S.channels[0].id); } } }, 'Delete channel')]; }
};
async function setup(c) {
  const sizes = [[1920, 1080], [1280, 720], [3840, 2160], [1024, 576], [1080, 1920]];
  const r = await formDialog('Picture and encoder', [{ key: 'size', label: 'Picture size', type: 'select', options: sizes.map(([w, x]) => [`${w}x${x}`, `${w}×${x}`]) }, { key: 'fps', label: 'Frames per second', type: 'select', options: ['23.976', '24', '25', '29.97', '30', '50', '59.94', '60'] },
    { key: 'codec', label: 'Video encoder', type: 'select', options: [['h264_nvenc', 'H.264 on graphics card (NVENC)'], ['libx264', 'H.264 on CPU'], ['hevc_nvenc', 'HEVC on graphics card (NVENC)']], hint: 'If the graphics card encoder fails, the CPU takes over automatically.' },
    { key: 'videoKbps', label: 'Video bitrate (kbps)', type: 'number', required: true, min: 300, max: 80000, check: v => v >= 300 && v <= 80000 ? '' : 'Video bitrate must be 300 to 80000' }, { key: 'audioKbps', label: 'Audio bitrate (kbps)', type: 'select', options: [96, 128, 160, 192, 256, 320].map(x => [x, String(x)]) }, { key: 'gop', label: 'Keyframe every (seconds)', type: 'number', required: true, min: 1, max: 10, check: v => v >= 1 && v <= 10 ? '' : 'Use 1 to 10 seconds' }],
  { size: `${c.format.width}x${c.format.height}`, fps: c.format.fps, ...c.encode });
  if (!r) return;
  const [width, height] = r.size.split('x').map(Number); patch({ format: { width, height, fps: r.fps }, encode: { codec: r.codec, videoKbps: r.videoKbps, audioKbps: r.audioKbps, gop: r.gop } }); monitor(); panel();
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
    h('div', { class: 'actions' }, h('button', { class: 'primary', onclick: () => d.close() }, 'Close'))));
};
$('#addChannel').onclick = async () => { const c = await call('channel:add'); if (c) { S.channels.push(c); choose(c.id); tab = 'Setup'; panel(); } };
$('#settings').onclick = async () => {
  const win = S.platform === 'win32', bin = n => win ? `${n}.exe` : n;
  const r = await formDialog('Settings', [{ key: 'ffmpegDir', label: 'FFmpeg folder', type: 'folder', hint: S.tools.ffmpeg ? `In use: ${S.tools.ffmpeg}` : `FFmpeg was not found. Choose the folder with ${bin('ffmpeg')} and ${bin('ffprobe')}.` }, { key: 'sdiFfmpeg', label: 'FFmpeg with DeckLink support, for SDI', type: 'file', filter: win ? { name: bin('ffmpeg'), extensions: ['exe'] } : { name: 'ffmpeg', extensions: ['*'] }, hint: 'Standard FFmpeg downloads do not include DeckLink.' },
    { key: 'monitorOutput', label: 'Listen to channels on', type: 'select', options: await outputs(), hint: 'Only for listening on this PC. The broadcast is not affected.' }], { monitorOutput: '', ...S.settings });
  if (!r) return; const x = await call('settings', { ffmpegDir: r.ffmpegDir || '', sdiFfmpeg: r.sdiFfmpeg || '', monitorOutput: r.monitorOutput || '' }); if (x) { const paths = ['ffmpegDir', 'sdiFfmpeg'].some(k => (r[k] || '') !== (S.settings[k] || '')); S.settings = r; S.tools = x.tools; soundOutput(); toast(paths ? 'Saved. Restart the app to use the new paths.' : 'Saved'); }
};
api.on('status', s => { live.set(s.id, s); stripStatus(s.id); if (s.id === chId) update(); });
api.on('system', x => { sys = x; statusBar(); });
api.on('inputPreview', p => { if (p.id === chId) drawPreview($(`[data-live="${p.input}"] canvas`), p); });
api.on('preview', p => { const t = $(`.chan[data-id="${p.id}"] canvas`); drawPreview(t, p); if (p.id === chId) drawPreview($('#pgm'), p); });
api.on('clean', p => { if (cleanWait && p.id === chId) { cleanWait(p); cleanWait = null; } });
api.on('log', l => { if (l.id) addLog(l); else { S.channels.forEach(c => addLog({ ...l, id: c.id })); if (/^Captions/.test(l.text)) toast(l.text, l.level === 'error' ? 'error' : ''); } });
api.on('asrun', r => addLog({ id: r.id, level: 'info', at: r.end, text: `Played ${r.title} (${dur((r.end - r.start) / 1000)}, ${r.status})` }));
setInterval(() => { const e = $('#clock'), t = clockOf(Date.now()); if (e && e.textContent !== t) e.textContent = t; }, 200);
document.addEventListener('dragover', e => e.preventDefault()); document.addEventListener('drop', e => e.preventDefault());
(async () => {
  S = await call('init'); for (const [k, v] of Object.entries(S.last)) if (v) live.set(k, v);
  if (S.warning) toast(S.warning, 'error');
  if (!S.tools.ffmpeg) toast('FFmpeg was not found. Set its folder in Settings.', 'error');
  soundBar(); call('listen', []); choose(S.channels[0].id);
})();
