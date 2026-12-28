'use strict';
const workspaceState = { mode: 'Playout', hideLists: false, hideSide: false, preview: true, calendar: false };
let calendarMonth = '';
function readLayout(key) {
  try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; }
}
function rememberLayout() {
  localStorage.setItem('currentLayout', JSON.stringify(workspaceState));
}
function setWorkspace(mode, restore = false) {
  const state = workspaceState;
  if (!restore) Object.assign(state, { mode, hideLists: false, hideSide: mode === 'Scheduling', preview: mode === 'Playout', calendar: mode === 'Scheduling' });
  $('#workspace').value = state.mode;
  document.body.dataset.workspace = state.mode;
  const multi = state.mode === 'Multiview';
  $('#wall').hidden = !multi;
  $('#calendar').hidden = !state.calendar;
  $('#calendarBtn').hidden = state.mode !== 'Scheduling';
  $('#calendarBtn').textContent = state.calendar ? 'Running order' : 'Calendar';
  document.body.classList.toggle('calendarOpen', state.calendar);
  document.body.classList.toggle('hideLists', state.hideLists);
  document.body.classList.toggle('hideSide', state.hideSide);
  $('#lists').hidden = state.hideLists; $('#side').hidden = state.hideSide;
  if (multi) wall.build(S.channels);
  if (state.calendar) {
    if (!restore || !calendarMonth) calendarMonth = (openList().fromDate || ch().playlists.find(l => l.fromDate)?.fromDate || localDate(new Date())).slice(0, 7);
    drawCalendar();
  }
  resizePanels(); refreshPreview(); rememberLayout();
  $('.chan[aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function showPanel() {
  if (workspaceState.mode === 'Multiview') setWorkspace('Playout');
  workspaceState.hideSide = false; workspaceState.calendar = false; setWorkspace(null, true);
}
function resizePanels() {
  const main = $('main'), state = workspaceState;
  if (!main.clientWidth) return;
  const small = innerWidth <= 1420, room = main.clientWidth - 540;
  let right = state.hideSide ? 0 : Math.max(312, Math.min(state.sideWidth || (small ? 312 : 332), room - (state.hideLists ? 0 : 176), 640));
  let left = state.hideLists ? 0 : Math.max(176, Math.min(state.listWidth || (small ? 176 : 204), room - right, 680));
  main.style.setProperty('--list-width', left + 'px'); main.style.setProperty('--side-width', right + 'px');
  for (const [id, min, max, value] of [['listDivider', 176, Math.min(680, room - right), left], ['sideDivider', 312, Math.min(640, room - left), right]]) {
    const bar = document.getElementById(id);
    bar.setAttribute('aria-valuemin', min); bar.setAttribute('aria-valuemax', max); bar.setAttribute('aria-valuenow', value);
  }
}
function setupDivider(id, field, dir) {
  const bar = document.getElementById(id);
  let start;
  function apply(width) {
    workspaceState[field] = Math.max(+bar.getAttribute('aria-valuemin'), Math.min(+bar.getAttribute('aria-valuemax'), width));
    resizePanels();
  }
  function save() {
    if (field === 'listWidth') localStorage.setItem('playlistWidth', workspaceState[field] || 0);
    rememberLayout();
  }
  bar.onpointerdown = e => {
    if (e.button !== 0) return;
    start = bar.parentElement.offsetWidth - dir * e.clientX;
    bar.setPointerCapture(e.pointerId); bar.classList.add('moving');
  };
  bar.onpointermove = e => { if (bar.hasPointerCapture(e.pointerId)) apply(start + dir * e.clientX); };
  bar.onlostpointercapture = () => { bar.classList.remove('moving'); save(); };
  bar.ondblclick = () => { delete workspaceState[field]; resizePanels(); save(); };
  bar.onkeydown = e => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault(); e.stopPropagation();
    apply(bar.parentElement.offsetWidth + dir * (e.key === 'ArrowRight' ? 16 : -16)); save();
  };
}
function applyLayout(data) {
  Object.assign(workspaceState, { listWidth: 0, sideWidth: 0 }, data.layout);
  if (wall.size.value !== data.grid) { wall.size.value = data.grid; wall.size.dispatchEvent(new Event('change')); }
  localStorage.setItem('playlistLayout', data.listMode);
  setWorkspace(null, true);
}
function layoutDialog() {
  const saved = readLayout('savedLayouts');
  const choices = h('div', { class: 'layoutChoices' });
  function draw() {
    choices.replaceChildren(...Object.keys(saved).map(name => h('div', { class: 'row' },
      h('button', { class: 'grow cut', onclick: () => {
        dialog.close(); applyLayout(saved[name]);
      } }, name),
      h('button', { onclick: () => { delete saved[name]; localStorage.setItem('savedLayouts', JSON.stringify(saved)); draw(); } }, 'Remove'))));
  }
  const toggle = (text, key, inverse = true) => h('label', { class: 'row' }, h('input', { type: 'checkbox',
    checked: inverse ? !workspaceState[key] : workspaceState[key], onchange: e => {
      workspaceState[key] = inverse ? !e.target.checked : e.target.checked; setWorkspace(null, true);
    } }), text);
  const input = h('input', { placeholder: 'Layout name', 'aria-label': 'Layout name', maxLength: 60 });
  const dialog = modal(h('div', { class: 'dlg' }, h('h2', null, 'Workspace layout'),
    workspaceState.mode !== 'Multiview' && [toggle('Playlist column', 'hideLists'), toggle('Channel settings panel', 'hideSide'),
      workspaceState.mode !== 'Scheduling' && toggle('Preview monitor', 'preview', false)],
    h('div', { class: 'row' }, input, h('button', { class: 'primary', onclick: () => {
      const name = input.value.trim();
      if (!name || name === '__proto__') return input.focus();
      saved[name] = { layout: clone(workspaceState), grid: wall.size.value, listMode: localStorage.getItem('playlistLayout') || 'Cards' };
      localStorage.setItem('savedLayouts', JSON.stringify(saved)); input.value = ''; draw(); if (tab === 'Setup') panel();
    } }, 'Save layout')), choices,
    h('div', { class: 'row' }, h('button', { class: 'grow', onclick: () => { dialog.close(); appearanceDialog(); } }, 'Appearance…'), h('button', { class: 'grow', onclick: () => { dialog.close(); shortcutsDialog(); } }, 'Keyboard shortcuts…')),
    h('div', { class: 'actions' }, h('button', { onclick: () => { workspaceState.listWidth = workspaceState.sideWidth = 0; localStorage.removeItem('playlistWidth'); setWorkspace(workspaceState.mode); dialog.close(); } }, 'Reset layout'),
      h('button', { onclick: () => dialog.close() }, 'Done'))));
  draw();
}
function setupWorkspace() {
  Object.assign(workspaceState, { listWidth: Number(localStorage.getItem('playlistWidth')) }, readLayout('currentLayout'));
  setupDivider('listDivider', 'listWidth', 1); setupDivider('sideDivider', 'sideWidth', -1);
  window.addEventListener('resize', resizePanels);
  $('#layoutBtn').onclick = layoutDialog;
  $('#alertBtn').onclick = showAlerts;
  $('#workspace').onchange = e => setWorkspace(e.target.value);
  $('#calendarBtn').onclick = () => {
    workspaceState.calendar = !workspaceState.calendar;
    if (workspaceState.calendar && openList().fromDate) calendarMonth = openList().fromDate.slice(0, 7);
    setWorkspace(null, true);
  };
  document.addEventListener('keydown', e => {
    if (!e.altKey || e.ctrlKey || e.shiftKey || !/^[1-9]$/.test(e.key) || $('dialog[open]') || e.target.closest?.('input,textarea,select,[contenteditable]')) return;
    const c = S.channels[Number(e.key) - 1];
    if (c) { e.preventDefault(); choose(c.id); if (workspaceState.mode === 'Multiview') setWorkspace('Playout'); }
  });
  setWorkspace(null, true); refreshAlerts();
}
function coverageLabel(list, date) {
  const x = dayCoverage(list, ch().blocks, date), notes = [];
  if (!list.items.some(i => !i.disabled)) return { text: 'Empty', style: 'warn' };
  if (x.short) notes.push(dur(x.short) + (x.repeats ? ' short · loops' : ' short'));
  if (x.over) notes.push(dur(x.over) + ' over');
  if (x.cuts) notes.push(x.cuts + ' cut-in' + (x.cuts > 1 ? 's' : ''));
  return { text: notes.join(' · ') || 'Full day', style: x.over || x.cuts ? 'bad' : x.short ? 'warn' : 'complete' };
}
function drawCalendar() {
  const box = $('#calendar');
  if (box.hidden || !ch()) return;
  const dates = playlistDates({ what: 'month', month: calendarMonth });
  const grid = h('div', { class: 'monthGrid' });
  const move = n => {
    const d = new Date(dates[0] + 'T12:00:00'); d.setMonth(d.getMonth() + n);
    calendarMonth = localDate(d).slice(0, 7); drawCalendar();
  };
  const today = localDate(new Date());
  for (const date of dates) {
    const day = new Date(date + 'T12:00:00').getDay();
    const lists = ch().playlists.filter(l => l.fromDate ? l.fromDate === date : l.days.includes(day));
    const cell = h('div', { class: 'day' + (date === today ? ' today' : '') },
      h('b', null, String(Number(date.slice(-2)))), lists.length === 0 && h('span', { class: 'dim' }, 'Unscheduled'));
    if (date === dates[0]) cell.style.gridColumnStart = day + 1;
    for (const l of lists) {
      const coverage = coverageLabel(l, date);
      cell.append(h('button', { title: [l.group, l.name, coverage.text].filter(Boolean).join(' · '), onclick: () => {
        openId.set(chId, l.id); sel.clear(); anchor = null; workspaceState.calendar = false;
        setWorkspace(null, true); playlist();
      } }, h('span', { class: 'cut' }, l.startAt.slice(0,5) + ' ' + l.name),
      h('small', { class: coverage.style }, coverage.text)));
    }
    grid.append(cell);
  }
  box.replaceChildren(h('div', { class: 'row' }, h('h2', { class: 'grow cut' }, ch().name + ' · Schedule'),
    h('button', { onclick: () => move(-1), 'aria-label': 'Previous month' }, '‹'),
    h('input', { type: 'month', value: calendarMonth, 'aria-label': 'Schedule month', onchange: e => { if (e.target.value) { calendarMonth = e.target.value; drawCalendar(); } } }),
    h('button', { onclick: () => move(1), 'aria-label': 'Next month' }, '›'),
    h('button', { onclick: () => { calendarMonth = today.slice(0,7); drawCalendar(); } }, 'Today'),
    h('button', { onclick: templateDialog }, 'Templates'),
    h('button', { class: 'primary', onclick: () => addList(true) }, 'Build 24/7')),
    h('div', { class: 'weekdays' }, ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(x => h('b', null, x))), grid);
}
function refreshPreview() {
  const box = $('#cue');
  if (!box || !ch()) return;
  const visible = workspaceState.preview && ['Playout', 'Compact'].includes(workspaceState.mode);
  box.hidden = !visible; $('#onair').classList.toggle('dual', visible);
  const item = visible && sel.size === 1 && openList().items.find(i => sel.has(i.id));
  const key = JSON.stringify([chId, item?.id, item?.path, item?.sourceRevision, item?.in, item?.out, item?.disabled, visible]);
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  box.querySelector('video')?.pause();
  box.replaceChildren(h('small', { class: 'monitorLabel' }, 'Preview'));
  if (!visible) return;
  const message = text => box.append(h('span', { class: 'dim' }, text));
  if (!item) return message('Select one clip');
  if (item.type !== 'file') return message(item.title || 'Select a media file');
  const c = ch();
  const take = h('button', { id: 'take', disabled: true, title: 'Take preview to Programme from the trim point',
    onclick: () => takePreview(c, item, box) }, 'Take');
  box.append(take);
  const ready = () => {
    if (box.dataset.key !== key || item.disabled) return;
    take.dataset.ready = 'yes'; take.disabled = !!c.operatorLocked;
  };
  const a = item.in || 0;
  const still = async () => {
    const data = await call('media:frame', { path: item.path, at: a, height: 240 });
    if (key !== box.dataset.key) return;
    if (!data?.length) return message('Preview unavailable');
    const url = URL.createObjectURL(new Blob([data], { type: 'image/jpeg' }));
    box.append(h('img', { src: url, alt: item.title, onload: () => { URL.revokeObjectURL(url); ready(); } }));
  };
  if (item.info?.image) return still();
  const player = h('video', { controls: true, muted: true, preload: 'auto', title: item.title });
  if (S.settings.monitorOutput) player.setSinkId(S.settings.monitorOutput).catch(() => {});
  // Some files, such as ProRes, only have sound here. FFmpeg then gives the picture for the time the player is at.
  const follow = () => {
    const img = h('img', { alt: item.title, title: 'This format cannot play smoothly here. On air it does.' }); let shown = -1, busy = false;
    player.before(img);
    const draw = async () => {
      if (key !== box.dataset.key || !box.isConnected) return clearInterval(timer);
      const at = player.currentTime;
      if (busy || at === shown) return;
      busy = true;
      const data = await call('media:frame', { path: item.path, at, height: 240 });
      busy = false;
      if (key !== box.dataset.key) return;
      const first = shown < 0; shown = at;
      if (!data?.length) { if (first) message('Preview unavailable'); return; }
      const url = URL.createObjectURL(new Blob([data], { type: 'image/jpeg' }));
      img.onload = () => { URL.revokeObjectURL(url); ready(); }; img.src = url;
    };
    const timer = setInterval(draw, 500); draw();
  };
  player.onloadeddata = () => { if (item.info?.hasVideo && !player.videoWidth) follow(); else ready(); };
  player.onloadedmetadata = () => { if (a) player.currentTime = a; };
  player.ontimeupdate = () => { if (item.out && player.currentTime >= item.out) { player.pause(); player.currentTime = a; } };
  player.onerror = () => { player.remove(); if (key === box.dataset.key) still(); };
  box.append(player); player.src = fileUrl(item.path);
}
function channelIssues(s) {
  const issues = [];
  if (s.onAir && s.emergency === 'blank') issues.push('Nothing to show on air');
  if (s.kind === 'standby') issues.push('Emergency standby playing');
  if (s.pictureAlert) issues.push(s.pictureAlert);
  if (s.silent) issues.push('Silence detected');
  if (s.liveLost) issues.push('Live signal lost');
  if (s.onAir) {
    if (s.onCpu) issues.push('Encoding on CPU');
    if (s.lowered) issues.push('Bitrate lowered');
    for (const [id, target] of Object.entries(s.targets || {})) {
      const name = S.channels.find(c => c.id === s.id)?.targets.find(t => t.id === id)?.name || 'Target';
      if (target.state !== 'live') issues.push(name + ' · ' + target.state);
      else if (target.slow) issues.push(name + ' · Slow connection');
    }
  }
  if (s.dropped || s.late) issues.push(((s.dropped || 0) + (s.late || 0)) + ' lost frames');
  return issues;
}
function refreshAlerts() {
  const issues = S.channels.flatMap(c => channelIssues(live.get(c.id) || {}).map(text => ({ c, text }))).concat(scheduleIssues());
  const button = $('#alertBtn');
  button.textContent = 'Alerts' + (issues.length ? ' (' + issues.length + ')' : '');
  button.classList.toggle('bad', !!issues.length);
  const active = $('#activeAlerts');
  if (!active) return;
  const recent = S.channels.flatMap(c => (logs.get(c.id) || []).filter(x => ['warn', 'error'].includes(x.level)).map(x => ({ c, ...x })))
    .sort((a,b) => b.at - a.at).slice(0, 50);
  const row = ({ c, text, at, go }) => h('button', { onclick: () => {
    active.closest('dialog').close(); if (go) return go(); choose(c.id); tab = 'Log'; showPanel(); panel();
  } }, h('b', null, c.name), ' · ', at ? clockOf(at) + ' · ' : '', text);
  const signature = JSON.stringify([issues.map(x => [x.c.id, x.text]), recent.map(x => x.at)]);
  if (active.dataset.signature === signature) return;
  active.dataset.signature = signature;
  active.replaceChildren(...issues.length ? issues.map(row) : [h('p', { class: 'dim' }, 'No active channel alerts')]);
  $('#recentAlerts').replaceChildren(...recent.map(row));
}
function showAlerts() {
  const d = modal(h('div', { class: 'dlg' }, h('h2', null, 'Channel alerts'), h('div', { id: 'activeAlerts' }),
    h('h3', null, 'Recent warnings and errors'), h('div', { id: 'recentAlerts' }),
    h('button', { onclick: () => d.close() }, 'Close')));
  refreshAlerts();
}
