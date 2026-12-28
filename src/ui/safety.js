'use strict';
// Checks before air, warnings about empty time until tomorrow night, and returning to air after a crash.
const outlooks = new Map();
let outlookTimer;
async function refreshOutlook(id, record = false) {
  const all = await call('schedule:outlook', { id, record });
  for (const x of all || []) outlooks.set(x.id, x.days);
  if (all) refreshAlerts();
}
const outlookSoon = id => { clearTimeout(outlookTimer); outlookTimer = setTimeout(() => refreshOutlook(id), 1200); };
const dayText = x => x.day + ': ' + dur(x.seconds) + ' with nothing to play, ' + (x.gaps.length > 1 ? x.gaps.length + ' gaps, first ' : '') +
  clockOf(x.gaps[0].from).slice(0, 5) + ' – ' + (new Date(x.gaps[0].to).getHours() + new Date(x.gaps[0].to).getMinutes() === 0 ? '24:00' : clockOf(x.gaps[0].to).slice(0, 5));
const scheduleIssues = () => S.channels.flatMap(c => (outlooks.get(c.id) || []).map(x => ({ c, text: dayText(x), go: () => {
  choose(c.id); setWorkspace('Scheduling'); calendarMonth = localDate(new Date(x.gaps[0].from)).slice(0, 7); drawCalendar();
} })));

const LEVELS = { error: ['Fix', 'bad'], warn: ['Check', 'warn'], note: ['Note', 'dim'] };
// Gives true to go on air. With `before` it closes by itself when there is nothing to fix.
function preflight(c, before) {
  return new Promise(ok => {
    let go = false;
    const status = h('p', { role: 'status' }, 'Checking targets, media and schedule…'), list = h('div', { class: 'preflightList' });
    const start = before && h('button', { class: 'primary', onclick: () => { go = true; d.close(); } }, 'Skip checks and go on air');
    const d = modal(h('div', { class: 'dlg wide' }, h('h2', null, 'Preflight · ' + c.name), status, list,
      h('div', { class: 'actions' }, h('button', { onclick: () => d.close() }, before ? 'Cancel' : 'Close'), start)));
    d.addEventListener('close', () => ok(go));
    (async () => {
      const issues = await call('preflight', c.id);
      if (!d.open) return;
      if (!issues) { status.textContent = 'The checks could not run.'; return; }
      const n = level => issues.filter(x => x.level === level).length, errors = n('error'), warnings = n('warn');
      if (before && !errors && !warnings) { go = true; d.close(); return; }
      status.textContent = errors || warnings ? [errors && errors + (errors === 1 ? ' problem' : ' problems'), warnings && warnings + (warnings === 1 ? ' warning' : ' warnings')].filter(Boolean).join(' · ') : 'Ready for air.';
      if (start) start.textContent = 'Go on air anyway';
      list.replaceChildren(...issues.map(x => h('div', { class: 'preflightRow' }, h('b', { class: LEVELS[x.level][1] }, LEVELS[x.level][0]), h('span', { class: 'dim' }, x.area), h('span', null, x.text),
        x.itemId ? h('button', { onclick: () => { d.close(); showItem(c, x.itemId); } }, 'Show') : x.area === 'Targets' ? h('button', { onclick: () => { d.close(); if (ch() !== c) choose(c.id); tab = 'Targets'; showPanel(); panel(); } }, 'Targets') : h('span'))));
    })();
  });
}
function showItem(c, id) {
  const l = c.playlists.find(x => x.items.some(i => i.id === id));
  if (!l) return;
  if (ch() !== c) choose(c.id);
  if (workspaceState.mode === 'Multiview') setWorkspace('Playout');
  refreshOrder(l.id); sel.add(id); anchor = id; mark(); $('#rows tr.sel')?.scrollIntoView({ block: 'center' });
}
function askRecovery(list) {
  if (!list?.length) return;
  const boxes = list.map(x => ({ x, box: h('input', { type: 'checkbox', checked: true }) }));
  let ids = [];
  const d = modal(h('div', { class: 'dlg' }, h('h2', null, 'Return to air?'),
    h('p', null, 'Hope Play stopped unexpectedly' + (list[0].at ? ' around ' + new Date(list[0].at).toLocaleString('en-GB') : '') + ' while these channels were on air.'),
    boxes.map(({ x, box }) => h('label', { class: 'row' }, box, x.name)),
    h('p', { class: 'dim' }, 'Playlists that follow the clock continue with what is due now. Others start the interrupted item again.'),
    h('div', { class: 'actions' }, h('button', { onclick: () => d.close() }, 'Stay off air'),
      h('button', { class: 'primary', onclick: () => { ids = boxes.filter(b => b.box.checked).map(b => b.x.id); d.close(); } }, 'Return to air'))));
  d.addEventListener('close', () => call('recover', ids));
}
async function updateDialog() {
  const u = await call('update:pick'); if (!u) return;
  const older = u.newer < 0, status = h('p', { class: 'err', role: 'alert' }, u.problems.join(' ')), names = u.onAir.join(', ');
  const go = h('button', { class: 'primary', disabled: u.problems.length > 0, onclick: async () => {
    go.disabled = true; status.textContent = 'Starting the update…';
    if (await call('update:start')) status.textContent = 'Closing…'; else { go.disabled = false; status.textContent = ''; }
  } }, u.onAir.length ? 'Go off air and update' : 'Update now');
  const d = modal(h('div', { class: 'dlg' }, h('h2', null, `Update to ${u.version}?`),
    h('p', null, u.newer > 0 ? `This is version ${u.current}.` : older ? `This is version ${u.current}. The file is older. Settings made in this version may not work in it.` : `This is already version ${u.current}. It will be installed again.`),
    u.onAir.length ? h('p', null, h('b', null, names + (u.onAir.length > 1 ? ' go' : ' goes') + ' off air'), ' while Hope Play closes, installs and opens again. Viewers lose the stream for that time.') : h('p', null, 'Hope Play closes, installs and opens again.'),
    h('p', { class: 'dim' }, 'Channels then return by themselves at what is due by the clock. Scheduled events in between are missed, and graphics shown by hand have to be shown again. Leave the PC on and signed in.'),
    h('p', { class: 'dim' }, 'Only use setup files from someone you trust.'), status,
    h('div', { class: 'actions' }, h('button', { onclick: () => d.close() }, 'Not now'), go)));
}
function updateNotice() {
  const u = S.updated; if (!u) return;
  if (u.to === S.version) toast('Updated to ' + u.to); else toast(`The update to ${u.to} was not installed. This is still ${S.version}.`, 'error');
}
setInterval(() => refreshOutlook(undefined, true), 300000);
