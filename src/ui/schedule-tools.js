'use strict';
// Repeat rule, copying a day to chosen dates, and day templates. The sums are in schedule.js.
const repeatsNow = l => listRepeats(l, dayFor(l), ch().playlists, ch().blocks, ch().repeatHours);
const shortDate = date => noon(date).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const repeatText = r => clockOf(r.start) + ' ' + r.title + ' · also ' + (r.other.date === r.date ? '' : shortDate(r.other.date) + ' ') + clockOf(r.other.start);
async function repeatRule() {
  const c = ch(), r = await formDialog('Repeats · ' + c.name, [{ key: 'hours', type: 'number', min: 0, max: 720, label: 'Keep the same file apart (hours)',
    hint: 'Closer repeats are marked in Timeline and Intelligence, and Auto-fill avoids them. 0 turns this off. Ads and pictures are not counted.' }], { hours: c.repeatHours || 0 });
  if (!r || ch() !== c) return;
  commitChannel(c, { repeatHours: r.hours || 0 }); refreshPlaylistTools();
}
// Pick dates one by one, or by weekday. Gives {dates, replace, rule} or null.
function chooseDates(title, source, rule = {}) {
  return new Promise(ok => {
    const c = ch(), today = localDate(new Date()), chosen = new Set();
    let month = (source.fromDate && source.fromDate > today ? source.fromDate : today).slice(0, 7), result = null;
    const grid = h('div', { class: 'dateGrid' }), label = h('b', { class: 'grow' }), summary = h('p', { role: 'status' });
    const from = h('input', { type: 'date', value: today, min: today, 'aria-label': 'First day' });
    const to = h('input', { type: 'date', value: addDays(today, 27), min: today, 'aria-label': 'Last day' });
    const days = new Set(rule.days || []), every = h('select', { 'aria-label': 'How often' },
      [1, 2, 3, 4].map(n => h('option', { value: n, selected: n === rule.every }, n === 1 ? 'every week' : 'every ' + n + ' weeks')));
    const replace = h('input', { type: 'checkbox', onchange: draw });
    const save = h('button', { class: 'primary', onclick: () => {
      result = { dates: [...chosen], replace: replace.checked, rule: { days: [...days].sort(), every: Number(every.value) } }; d.close();
    } }, 'Copy');
    const move = n => { const x = noon(month + '-01'); x.setMonth(x.getMonth() + n); month = localDate(x).slice(0, 7); draw(); };
    const d = modal(h('div', { class: 'dlg wide dates' }, h('h2', null, title),
      h('div', { class: 'row' }, label, h('button', { 'aria-label': 'Previous month', onclick: () => move(-1) }, '‹'), h('button', { 'aria-label': 'Next month', onclick: () => move(1) }, '›')),
      grid,
      h('fieldset', null, h('legend', null, 'Select by weekday'),
        h('div', { class: 'days' }, DAYS.map((name, i) => h('label', null, h('input', { type: 'checkbox', checked: days.has(i), onchange: e => { e.target.checked ? days.add(i) : days.delete(i); } }), name))),
        h('div', { class: 'row' }, every, 'from', from, 'to', to, h('button', { id: 'selectPattern', onclick: () => {
          if (!days.size) return toast('Tick one or more weekdays.', 'error');
          if (!from.value || !to.value || from.value < today || to.value < from.value) return toast('Choose a first day from today on, and a last day after it.', 'error');
          if (to.value > addDays(from.value, 365)) return toast('Choose up to 366 days at a time.', 'error');
          const found = patternDates({ from: from.value, to: to.value, days: [...days], every: Number(every.value) }).filter(x => x !== source.fromDate);
          if (!found.length) return toast('No such days in that range.', 'error');
          found.forEach(x => chosen.add(x)); month = found[0].slice(0, 7); draw();
        } }, 'Select'))),
      h('label', { class: 'check row' }, replace, 'Replace programmes already on these dates at ' + (source.startAt || '00:00:00')),
      summary, h('div', { class: 'actions' }, h('button', { class: 'left', onclick: () => { chosen.clear(); draw(); } }, 'Clear dates'),
        h('button', { onclick: () => d.close() }, 'Cancel'), save)));
    function draw() {
      const dates = playlistDates({ what: 'month', month });
      label.textContent = noon(dates[0]).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
      grid.replaceChildren(...DAYS.map(x => h('b', null, x)), ...dates.map((date, n) => {
        const there = c.playlists.filter(l => l.fromDate === date && isFilled(l));
        const b = h('button', { disabled: date < today || date === source.fromDate, 'aria-pressed': String(chosen.has(date)), 'data-date': date,
          title: there.map(l => l.startAt.slice(0, 5) + ' ' + l.name).join('\n'),
          onclick: () => { chosen.has(date) ? chosen.delete(date) : chosen.add(date); draw(); grid.querySelector(`[data-date="${date}"]`).focus(); } },
        String(n + 1), h('small', null, date === source.fromDate ? 'This day' : there.length ? 'Has programmes' : ''));
        if (!n) b.style.gridColumnStart = noon(date).getDay() + 1;
        return b;
      }));
      // Counting needs no copies of the clips.
      const p = copiesOf(c, { ...source, items: [] }, [...chosen], replace.checked);
      summary.textContent = !chosen.size ? 'Choose one or more dates.' : chosen.size + (chosen.size === 1 ? ' date · ' : ' dates · ') + copyText(p);
      save.disabled = !p.changed;
    }
    d.addEventListener('close', () => ok(result)); draw();
  });
}
const copiesOf = (c, source, dates, replace, group, groupId) => planCopies({ playlists: c.playlists, blocks: c.blocks, source, dates, replace, group, groupId, makeId: uid,
  playingId: st().playing ? airList().id : undefined, name: date => noon(date).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) });
const copyText = p => [[p.added, 'new'], [p.filled, 'empty filled'], [p.replaced, 'replaced'], [p.kept, 'kept as they are'], [p.busy, 'skipped because it is playing or is the original']]
  .filter(([list]) => list.length).map(([list, what]) => list.length + ' ' + what).join(', ');
function applyDay(c, source, r, group) {
  const p = copiesOf(c, source, r.dates, r.replace, group, uid());
  if (!p.changed) return toast('Nothing to copy: ' + copyText(p), 'error');
  commitChannel(c, { playlists: p.playlists, ...(p.blocks !== c.blocks ? { blocks: p.blocks } : {}) });
  if (c.playlists !== p.playlists) return;
  const done = new Set([...p.added, ...p.filled, ...p.replaced]), dates = [...done].sort();
  if (workspaceState.calendar) calendarMonth = dates[0].slice(0, 7);
  playlist(); drawCalendar();
  let note = '';
  if (c.repeatHours) {
    const reach = Math.ceil(c.repeatHours / 24) + 1, plays = scheduledPlays(c.playlists, c.blocks, addDays(dates[0], -reach), addDays(dates.at(-1), reach));
    const bad = new Set(findRepeats(plays, c.repeatHours).map(x => x.date).filter(x => done.has(x))).size;
    if (bad) note = '. ' + bad + (bad === 1 ? ' date has' : ' dates have') + ' repeats closer than ' + c.repeatHours + ' h';
  }
  toast('Copied: ' + copyText(p) + note);
}
async function copyToDates() {
  const c = ch(), l = openList();
  if (!isFilled(l)) return toast('The open playlist has nothing to copy.', 'error');
  const r = await chooseDates('Copy ' + l.name + ' to dates', l);
  if (!r || ch() !== c) return;
  const now = c.playlists.find(x => x.id === l.id);
  if (now) applyDay(c, now, r, l.group || l.name);
}
function templateDialog() {
  const c = ch(), box = h('div', { class: 'templates' });
  const saveAs = async () => {
    const l = openList();
    if (!isFilled(l)) return toast('The open playlist has nothing to save.', 'error');
    const r = await formDialog('Save as template', [{ key: 'name', label: 'Name', required: true, hint: 'Keeps the running order, start time and breaks. Later changes to the playlist do not change the template.' }], { name: l.name });
    if (!r || ch() !== c) return;
    const name = r.name.trim(), all = c.templates || [], old = all.find(t => t.name.toLowerCase() === name.toLowerCase());
    if (old && !await ask('Replace the template?', `"${old.name}" already exists. Days made from it are not changed.`, 'Replace')) return;
    const made = { ...makeTemplate(l, c.blocks, name, old?.id || uid()), rule: old?.rule };
    commitChannel(c, { templates: old ? all.map(t => t.id === old.id ? made : t) : [...all, made] }); draw();
  };
  const change = (id, f) => { commitChannel(c, { templates: c.templates.flatMap(t => t.id === id ? f(t) : [t]) }); draw(); };
  function draw() {
    const all = c.templates || [];
    box.replaceChildren(...all.length ? all.map(t => {
      const long = t.items.filter(i => !i.disabled).reduce((n, i) => n + itemLen(i, t.blocks), 0);
      return h('div', { class: 'template' }, h('div', null, h('b', { class: 'cut' }, t.name), h('small', { class: 'dim' },
        [t.startAt.slice(0, 5), t.items.length + (t.items.length === 1 ? ' item' : ' items'), dur(long), t.rule?.days.length && daysText(t.rule.days) + (t.rule.every > 1 ? ' every ' + t.rule.every + ' weeks' : '')].filter(Boolean).join(' · '))),
      h('button', { class: 'primary', onclick: async () => {
        const r = await chooseDates('Use ' + t.name, t, t.rule);
        if (!r || ch() !== c) return;
        d.close(); applyDay(c, t, r, t.name);
        commitChannel(c, { templates: c.templates.map(x => x.id === t.id ? { ...x, rule: r.rule } : x) });
      } }, 'Use…'),
      h('button', { onclick: async () => { const r = await formDialog('Rename template', [{ key: 'name', label: 'Name', required: true }], { name: t.name }); if (r) change(t.id, x => [{ ...x, name: r.name.trim() }]); } }, 'Rename'),
      h('button', { onclick: async () => { if (await ask('Delete this template?', `"${t.name}" is removed. Days made from it stay.`, 'Delete template')) change(t.id, () => []); } }, 'Delete'));
    }) : [h('p', { class: 'dim' }, 'No templates yet. Open a playlist you use often and save it here, then use it on any dates.')]);
  }
  const d = modal(h('div', { class: 'dlg wide' }, h('h2', null, 'Day templates · ' + c.name), box,
    h('div', { class: 'actions' }, h('button', { class: 'left', onclick: saveAs }, 'Save open playlist as template…'), h('button', { onclick: () => d.close() }, 'Close'))));
  draw();
}
document.querySelector('#templates').onclick = templateDialog;
document.querySelector('#copyDates').onclick = copyToDates;
