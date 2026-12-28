'use strict';
// The open playlist as a day: one line per hour. Drag a programme to move it, or use the buttons.
let redrawTimeline = null;
function showTimeline() {
  if (redrawTimeline) return;
  let picked = sel.size === 1 ? [...sel][0] : null, seen = [];
  const title = h('h2', { class: 'grow cut' }), summary = h('p'), hours = h('div', { class: 'tlHours', tabIndex: 0, 'aria-label': 'Day by hour' }), detail = h('div', { class: 'tlDetail' });
  const undo = h('button', { onclick: () => undoOrder() }, 'Undo'), redo = h('button', { onclick: () => undoOrder(true) }, 'Redo');
  const prev = h('button', { 'aria-label': 'Previous scheduled day', onclick: () => go(-1) }, '‹'), next = h('button', { 'aria-label': 'Next scheduled day', onclick: () => go(1) }, '›');
  const rule = h('button', { onclick: repeatRule });
  const d = modal(h('div', { class: 'dlg timeline' }, h('div', { class: 'row' }, title, prev, next, undo, redo, rule, h('button', { onclick: () => d.close() }, 'Close')), summary, hours, detail));
  const dated = () => ch().playlists.filter(l => l.fromDate).sort((a, b) => (a.fromDate + a.startAt).localeCompare(b.fromDate + b.startAt));
  const beside = n => { const all = dated(), at = all.findIndex(l => l.id === openList().id); return at < 0 ? undefined : all[at + n]; };
  const go = n => { const l = beside(n); if (!l) return; picked = null; refreshOrder(l.id); hours.scrollTop = 0; };
  const set = items => { setItems(items); lists(); rows(); };
  const item = () => openList().items.find(i => i.id === picked);
  const pick = (id, show) => { picked = id; draw(); if (show) hours.querySelector('.tlClip.sel')?.scrollIntoView({ block: 'nearest' }); };
  // A programme with a fixed start stays at that time, so its place in the order must not change by accident.
  const mayMove = i => { if (!i.startAt) return true; toast('“' + describe(i)[0] + '” has a fixed start at ' + fullTime(i.startAt) + '. Change or clear the time first.', 'error'); return false; };
  const moveBefore = index => { const i = item(); if (i && mayMove(i)) set(moveTo(openList().items, new Set([i.id]), index)); };
  // Earlier and later follow what is shown, so skipped entries in between do not swallow a step.
  const step = n => {
    const at = seen.indexOf(picked), other = seen[at + n], items = openList().items;
    if (at >= 0 && other) moveBefore(items.findIndex(i => i.id === other) + (n > 0 ? 1 : 0));
  };
  const setTime = async () => {
    const i = item(), l = openList(), r = await formDialog('Start time · ' + describe(i)[0], [
      { key: 'startAt', label: 'Fixed start time', placeholder: 'hh:mm:ss, empty to follow on', check: v => v && !isTime(v) ? 'Use hh:mm:ss' : '' },
      { key: 'startMode', label: 'When the time arrives', type: 'select', options: [['hard', 'Cut in exactly on time'], ['soft', 'Wait for the current clip to end']], when: v => !!v.startAt }],
    { startAt: i.startAt || '', startMode: i.startMode || 'hard' });
    if (r && openList().id === l.id) set(openList().items.map(x => x.id === i.id ? { ...x, startAt: r.startAt ? fullTime(r.startAt) : '', startMode: r.startMode } : x));
  };
  function drop(e, index) {
    e.preventDefault(); e.stopPropagation();
    if (dragging !== 'timeline') return;
    dragging = null; moveBefore(index);
  }
  function draw() {
    const c = ch(), l = openList(), date = dayFor(l), x = dayCoverage(l, c.blocks, date), again = new Map(repeatsNow(l).map(r => [r.itemId, r]));
    const s = st(), playing = s.playing && airList().id === l.id ? String(s.entryId || '').split('/')[0] : '', now = Date.now(), top = hours.scrollTop;
    const shown = x.ranges.filter(([a]) => a < x.end), history = historyFor(c);
    seen = shown.map(([, , n]) => l.items[n].id);
    title.textContent = shortDate(date) + ' · ' + l.name;
    prev.disabled = !beside(-1); next.disabled = !beside(1);
    undo.disabled = !history.undo.length; redo.disabled = !history.redo.length;
    rule.textContent = c.repeatHours ? 'Repeats: ' + c.repeatHours + ' h apart' : 'Repeat rule…';
    const hidden = l.items.filter(i => !i.disabled).length - shown.length;
    summary.textContent = [dur(x.used / 1000) + ' planned', x.short && dur(x.short) + ' open', x.over && dur(x.over) + ' past the end of the day', x.cuts && x.cuts + ' fixed starts cut earlier material',
      again.size && again.size + ' repeated too soon', hidden && hidden + ' not reached'].filter(Boolean).join(' · ');
    const hour = 3600000, lines = [];
    for (let from = x.start; from < x.end; from += hour) {
      const to = Math.min(from + hour, x.end), place = (a, b) => `left:${(Math.max(a, from) - from) / hour * 100}%;width:${(Math.min(b, to) - Math.max(a, from)) / hour * 100}%`;
      lines.push(h('time', null, clockOf(from).slice(0, 5)), h('div', { class: 'tlRow' + (to - from < hour ? ' part' : '') },
        x.gaps.filter(g => g.start < to && g.end > from).map(g => h('span', { class: 'tlGap', style: place(g.start, g.end), title: 'Open ' + clockOf(g.start) + ' – ' + clockOf(g.end),
          ondragover: e => { if (dragging === 'timeline') e.preventDefault(); }, ondrop: e => drop(e, g.before) }, g.start >= from ? dur((g.end - g.start) / 1000) + ' open' : '')),
        shown.filter(([a, b]) => a < to && b > from).map(([a, b, n]) => {
          const i = l.items[n], name = describe(i)[0], repeat = again.get(i.id), group = category(i), color = group ? group[0].style.background : '#4d7fc4';
          return h('div', { class: ['tlClip', i.id === picked && 'sel', repeat && 'again', i.id === playing && 'now', i.startAt && 'fixed', a < from && 'more'].filter(Boolean).join(' '), 'data-id': i.id,
            style: place(a, b) + `;--cat:${color}`, draggable: true, title: [clockOf(a) + ' – ' + clockOf(b) + ' ' + name, i.startAt && 'Fixed start', repeat && 'Repeated: ' + repeatText(repeat)].filter(Boolean).join('\n'),
            onclick: () => { pick(i.id); hours.focus({ preventScroll: true }); }, ondblclick: () => editItem(i),
            ondragstart: e => { picked = i.id; startDrag(e, 'timeline', name); }, ondragend: () => { dragging = null; draw(); },
            ondragover: e => { if (dragging !== 'timeline') return; e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(), late = e.clientX > r.left + r.width / 2; e.currentTarget.classList.toggle('after', late); e.currentTarget.classList.toggle('before', !late); },
            ondragleave: e => e.currentTarget.classList.remove('before', 'after'),
            ondrop: e => { const r = e.currentTarget.getBoundingClientRect(); drop(e, n + (e.clientX > r.left + r.width / 2 ? 1 : 0)); } },
          h('span', null, name));
        }),
        now >= from && now < to && h('i', { class: 'tlNow', style: `left:${(now - from) / hour * 100}%`, title: 'Now' })));
    }
    hours.replaceChildren(...lines); hours.scrollTop = top;
    const i = item(), range = i && shown.find(([, , n]) => l.items[n].id === i.id), at = seen.indexOf(picked);
    detail.replaceChildren(...!i ? [h('span', { class: 'dim' }, 'Select a programme to change it, or drag it to another place. Arrow keys select, Alt+arrow keys move.')] : [
      h('div', { class: 'grow' }, h('b', { class: 'cut' }, describe(i)[0]), h('small', { class: again.has(i.id) ? 'warn' : 'dim' }, [range ? clockOf(range[0]) + ' – ' + clockOf(range[1]) : i.disabled ? 'Skipped' : 'Not reached', dur(lenOf(i)),
        i.startAt && 'fixed start', again.has(i.id) && 'repeated: ' + repeatText(again.get(i.id))].filter(Boolean).join(' · '))),
      h('button', { disabled: at < 1, onclick: () => step(-1) }, 'Earlier'), h('button', { disabled: at < 0 || at === seen.length - 1, onclick: () => step(1) }, 'Later'),
      h('button', { onclick: setTime }, i.startAt ? 'Change time…' : 'Set time…'), h('button', { onclick: () => editItem(i) }, 'Edit…'),
      h('button', { onclick: () => { const id = picked; picked = seen[at + 1] || seen[at - 1] || null; sel.delete(id); set(openList().items.filter(x => x.id !== id)); } }, 'Remove')]);
  }
  hours.onkeydown = e => {
    const n = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
    if (!n || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    if (e.altKey) { step(n); hours.querySelector('.tlClip.sel')?.scrollIntoView({ block: 'nearest' }); }
    else if (seen.length) pick(seen[Math.max(0, Math.min(seen.length - 1, seen.indexOf(picked) + n))], true);
  };
  d.addEventListener('keydown', e => {
    const key = e.key.toLowerCase();
    if (!e.ctrlKey || e.altKey || !['z', 'y'].includes(key)) return;
    e.preventDefault(); undoOrder(key === 'y' || e.shiftKey);
  });
  // Playback redraws the playlist every few seconds. Leave the timeline alone while something is being dragged.
  let waiting = false;
  redrawTimeline = () => { if (dragging || waiting) return; waiting = true; queueMicrotask(() => { waiting = false; if (redrawTimeline && ch()) draw(); }); };
  d.addEventListener('close', () => { redrawTimeline = null; if (dragging === 'timeline') dragging = null; });
  draw();
  (hours.querySelector('.tlClip.sel') || hours.querySelector('.tlNow'))?.scrollIntoView({ block: 'center' });
}
