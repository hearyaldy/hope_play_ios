'use strict';
// One design, many names: the titles of a graphic that has {line1}, {line2} or {line3} in it. Also copying graphics between channels.
const titleLines = g => ['line1', 'line2', 'line3'].filter(k => (g.elements || []).some(e => (e.runs || []).some(r => r.text.includes('{' + k + '}'))));
const titleText = t => [t.line1, t.line2, t.line3].filter(Boolean).join(' · ') || 'Empty title';
const setGraphic = (c, id, change) => {
  commitChannel(c, { graphics: c.graphics.map(g => g.id === id ? { ...g, ...change } : g) });
  if (ch() === c) { quick(); panel(); update(); }
};
const showTitle = (c, g, t) => call('cmd', { channel: c.id, cmd: 'graphic', id: g.id, on: true, title: t.id, seconds: Number(g.titleSeconds) || 0 });
// The button in the dock and on the card: hide it, choose a title, or just show it.
function toggleGraphic(g) {
  const on = (st().graphics || []).includes(g.id);
  if (!on && titleLines(g).length) return titlesDialog(ch(), g.id);
  cmd('graphic', { id: g.id, on: !on });
}
function titlesDialog(c, id) {
  const get = () => c.graphics.find(g => g.id === id), list = h('div', { class: 'titles' });
  const names = { line1: 'Line 1', line2: 'Line 2', line3: 'Line 3' };
  const save = titles => { if (!c.operatorLocked) setGraphic(c, id, { titles }); else toast(c.name + ' is locked.', 'error'); };
  const state = () => {
    const s = live.get(c.id) || {}, g = get();
    if (!g) return d.close();
    const on = (s.graphics || []).includes(id), at = on ? s.titles?.[id] ?? g.titles?.[0]?.id : null;
    list.querySelectorAll('[data-title]').forEach(r => {
      const b = r.querySelector('.show'), yes = r.dataset.title === at;
      b.classList.toggle('on', yes); if (b.textContent !== (yes ? 'Visible' : 'Show')) b.textContent = yes ? 'Visible' : 'Show';
    });
    hide.disabled = !on;
  };
  const draw = focus => {
    const g = get(), lines = titleLines(g), titles = g.titles || [];
    list.replaceChildren(...titles.map(t => h('div', { class: 'titleRow', 'data-title': t.id },
      lines.map(k => h('input', { value: t[k] || '', maxLength: 500, placeholder: names[k], 'aria-label': names[k],
        onchange: e => save((get().titles || []).map(x => x.id === t.id ? { ...x, [k]: e.target.value } : x)) })),
      h('button', { class: 'show', onclick: () => showTitle(c, get(), t) }, 'Show'),
      h('button', { class: 'quiet', 'aria-label': 'Remove ' + titleText(t), onclick: () => { save((get().titles || []).filter(x => x.id !== t.id)); draw(); } }, 'Remove'))));
    if (!titles.length) list.append(h('p', { class: 'dim' }, 'No titles yet. Add one for each name you need.'));
    if (focus) list.querySelector('.titleRow:last-child input')?.focus();
    state();
  };
  const hide = h('button', { onclick: () => call('cmd', { channel: c.id, cmd: 'graphic', id, on: false }) }, 'Hide now');
  const d = modal(h('div', { class: 'dlg wide' }, h('h2', null, get().name + ' · titles'), list,
    h('label', { class: 'field' }, h('span', null, 'Hide by itself after seconds (0 keeps it on until you hide it)'),
      h('input', { id: 'titleSeconds', type: 'number', min: 0, max: 3600, value: get().titleSeconds || 0, onchange: e => setGraphic(c, id, { titleSeconds: Math.max(0, +e.target.value || 0) }) })),
    h('div', { class: 'actions' }, h('button', { class: 'left', onclick: () => { save([...(get().titles || []), { id: uid(), line1: '', line2: '', line3: '' }]); draw(true); } }, 'Add title'), hide, h('button', { onclick: () => d.close() }, 'Close'))));
  const timer = setInterval(state, 250);
  d.addEventListener('close', () => clearInterval(timer));
  draw();
}
async function copyGraphic(c, g) {
  const others = S.channels.filter(x => x !== c), fields = others.map((x, i) => ({ key: 'c' + i, label: x.name + (x.operatorLocked ? ' (locked)' : ''), type: 'check' }));
  const automatic = g.trigger && g.trigger !== 'manual';
  const r = await formDialog('Copy ' + g.name + ' to' + (automatic ? '. It can appear by itself there' : ''), fields, {}, { save: 'Copy' });
  const to = r ? others.filter((x, i) => r['c' + i] && !x.operatorLocked) : [];
  if (!to.length) return;
  const copies = await call('graphics:adapt', { id: c.id, graphicId: g.id, to: to.map(x => x.id) });
  if (!copies) return;
  for (const x of to) if (copies[x.id]) commitChannel(x, { graphics: [...x.graphics, copies[x.id]] });
  toast('Graphic copied to ' + to.map(x => x.name).join(', '));
}
