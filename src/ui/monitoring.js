'use strict';
const healthHistory = new Map();
function recordHealth(s) {
  const list = healthHistory.get(s.id) || [], last = list.at(-1);
  const targets = Object.entries(s.targets || {});
  const connection = !s.onAir ? 'Off air' : targets.map(([id, t]) => {
    const name = S.channels.find(c => c.id === s.id)?.targets.find(x => x.id === id)?.name || 'Target';
    return name + ' · ' + t.state + (t.slow ? ' (slow)' : '');
  }).join(', ') || 'No targets';
  if (last && last.connection === connection && s.at - last.at < 2000) return;
  list.push({ at: s.at, connection, kbps: Math.round(s.kbps || 0), on: s.onAir,
    fault: s.onAir && (!targets.length || targets.some(([, t]) => t.slow || t.state !== 'live')) });
  while (list.length > 1800 || list[0].at < s.at - 1800000) list.shift();
  healthHistory.set(s.id, list);
}
async function alertSettings(c) {
  const limits = await formDialog('On-air alerts · ' + c.name,
    [['black','Black screen'], ['freeze','Frozen picture'], ['silence','Silence']].map(([key, label]) => ({
      key, label: label + ' (seconds)', type: 'number', required: true, min: 0, max: 3600,
      hint: '0 disables this alert.'
    })), { black: 5, freeze: 15, silence: 10, ...c.alertSeconds });
  if (limits && c === ch()) commitChannel(c, { alertSeconds: limits });
}
async function saveDailyReport() {
  const result = await formDialog('Daily report · All channels', [{ key: 'date', label: 'Local date', type: 'date', required: true,
    hint: 'The printable HTML file includes media paths and event details. Review before sharing.' }],
    { date: localDate(new Date()) }, { save: 'Save report…' });
  if (!result) return;
  try {
    if (await api.call('report:save', result.date)) toast('Report saved');
  } catch (e) { await ask('Report unavailable', e.message.split('Error: ').pop(), 'OK'); }
}
function showMonitoring() {
  const resources = h('div', { class: 'resourceGrid' }), cards = h('div', { class: 'healthCards' });
  const history = h('div', { class: 'healthTable' });
  const picker = h('select', { 'aria-label': 'Channel history', onchange: () => { history.scrollTop = 0; draw(); } },
    S.channels.map(c => h('option', { value: c.id, selected: c.id === chId }, c.name)));
  const chart = h('canvas', { width: 710, height: 65, 'aria-label': 'Encoder bitrate over time' });
  const range = h('small', { class: 'dim' });
  const dialog = modal(h('div', { class: 'dlg wide monitoring' },
    h('div', { class: 'row' }, h('h2', { class: 'grow' }, 'Monitoring'),
      h('button', { onclick: saveDailyReport }, 'Save daily report…'),
      h('button', { onclick: () => dialog.close() }, 'Close')),
    resources, cards, h('div', { class: 'row' }, h('b', null, 'Connection history'), picker),
    chart, range, history));
  let gpu = null;
  function draw() {
    const resource = (name, value, detail) => h('div', null, name,
      h('strong', { class: value >= 90 ? 'warn' : '' }, value == null ? '—' : value + '%'),
      h('small', { class: 'dim' }, detail));
    resources.replaceChildren(resource('CPU', sys.cpu, 'System load'), resource('GPU', gpu, gpu == null ? 'Unavailable' : 'NVIDIA · busiest'),
      resource('Memory', sys.memory, 'In use'), ...(sys.disks || []).map(d => resource(d.root, d.total ? Math.round(100 * (1 - d.free / d.total)) : null,
        d.free == null ? 'Unavailable' : Math.round(d.free / 1e9) + ' GB free')));
    cards.replaceChildren(...S.channels.map(c => {
      const s = live.get(c.id), stale = !s || Date.now() - s.at > 4000;
      const issues = stale ? ['Waiting for status'] : channelIssues(s);
      return h('button', { class: picker.value === c.id ? 'chosen' : '', onclick: () => { picker.value = c.id; picker.dispatchEvent(new Event('change')); } },
        h('b', null, c.name), h('span', null, stale ? '—' : s.onAir ? 'On air ' + airTime(s) + ' · ' + Math.round(s.kbps) + ' kbps' : 'Off air'),
        h('span', { class: issues.length ? 'warn' : 'dim' }, issues.join(' · ') || 'No alerts'));
    }));
    const list = healthHistory.get(picker.value) || [], max = Math.max(1, ...list.map(x => x.kbps));
    const ctx = chart.getContext('2d'), w = chart.width, height = chart.height;
    ctx.clearRect(0, 0, w, height);
    const start = list[0]?.at, end = list.at(-1)?.at, span = Math.max(2000, end - start);
    list.forEach((p, i) => {
      const x = (p.at - start) / span * (w - 2), y = 3 + p.kbps / max * (height - 4);
      ctx.fillStyle = p.fault ? '#ff7979' : p.on ? '#65bee9' : '#8495ad';
      ctx.fillRect(x, height - y, Math.max(2, Math.min(4000, (list[i+1]?.at || end) - p.at) / span * w), y);
    });
    range.textContent = list.length ? clockOf(start) + ' – ' + clockOf(end) + ' · Peak ' + Math.max(...list.map(p => p.kbps)) +
      ' kbps · Blue on air · Red target issue · Grey off air' : 'Waiting for status';
    if (history.scrollTop && history.dataset.channel === picker.value) return;
    if (history.dataset.channel !== picker.value) {
      history.dataset.channel = picker.value;
      history.replaceChildren();
    }
    const newest = Number(history.firstChild?.dataset.at || 0);
    for (const p of list) {
      if (p.at > newest) history.prepend(h('div', { 'data-at': p.at, class: p.fault ? 'warn' : '' },
        h('time', null, clockOf(p.at)), h('span', null, p.kbps + ' kbps'), h('span', null, p.connection)));
    }
    while (history.childElementCount > list.length) history.lastChild.remove();
  }
  async function sampleGpu() { gpu = await call('monitor:gpu'); if (dialog.open) draw(); }
  draw(); sampleGpu();
  const timer = setInterval(draw, 2000), gpuTimer = setInterval(sampleGpu, 5000);
  dialog.addEventListener('close', () => { clearInterval(timer); clearInterval(gpuTimer); });
}
const statusFooter = document.querySelector('#status');
statusFooter.onclick = showMonitoring;
statusFooter.onkeydown = e => {
  if (['Enter', ' '].includes(e.key)) { e.preventDefault(); showMonitoring(); }
};
