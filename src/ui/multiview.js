'use strict';
// Both monitor windows reuse the programme frames already made by each channel.
const wall = (() => {
  const root = document.querySelector('#wall'), detached = document.body.classList.contains('detached');
  const key = detached ? 'detachedGrid' : 'monitorGrid', tiles = new Map(), states = new Map();
  const grid = h('div', { class: 'monitorGrid' });
  const sizes = { Auto: null, '2 × 2': [2, 2], '3 × 2': [3, 2], '3 × 3': [3, 3], '4 × 4': [4, 4] };
  const size = h('select', { 'aria-label': 'Monitor grid', onchange: () => { localStorage.setItem(key, size.value); arrange(); } },
    Object.keys(sizes).map(label => h('option', { selected: localStorage.getItem(key) === label }, label)));
  const count = h('b');
  const displays = h('select', { 'aria-label': 'Full screen display' });
  const full = h('button', { disabled: true }, 'Full screen');
  if (detached) {
    call('monitor:displays').then(list => {
      if (!list?.length) return;
      const preferred = list.find(d => !d.primary) || list[0];
      displays.append(...list.map((d, i) => h('option', { value: d.id, selected: d === preferred },
        (d.label || 'Display ' + (i + 1)) + ' · ' + d.size.width + '×' + d.size.height + (d.primary ? ' (primary)' : ''))));
      full.disabled = false;
    });
    full.onclick = async () => {
      const on = await call('monitor:fullscreen', Number(displays.value));
      if (on === undefined) return;
      full.textContent = on ? 'Exit full screen' : 'Full screen';
      displays.disabled = on;
    };
    document.addEventListener('keydown', e => {
      if (!e.repeat && (e.key === 'F11' || (e.key === 'Escape' && displays.disabled))) {
        e.preventDefault(); full.click();
      }
    });
  }
  root.append(h('div', { class: 'row' }, count, h('span', { class: 'grow' }), size,
    detached && [displays, full],
    !detached && h('button', { onclick: () => call('monitor:show') }, 'Open separate window')), grid);
  function arrange() {
    const n = tiles.size;
    const [cols, rows] = sizes[size.value] || (n <= 1 ? [1,1] : n === 2 ? [2,1] : n <= 4 ? [2,2] : n <= 6 ? [3,2] : n <= 9 ? [3,3] : [4,4]);
    grid.style.setProperty('--cols', cols);
    grid.style.setProperty('--rows', rows);
    count.textContent = 'Multiview · ' + n + (n === 1 ? ' channel' : ' channels');
  }
  function status(s) {
    states.set(s.id, s);
    const tile = tiles.get(s.id);
    if (!tile || root.hidden) return;
    const fault = Object.values(s.targets || {}).some(x => x.state !== 'live' || x.slow);
    const warning = [s.pictureAlert, s.silent && 'Silence', s.liveLost && 'Signal lost', s.onAir && fault && 'Check targets'].filter(Boolean).join(' · ');
    tile.classList.toggle('fault', !!warning);
    const label = tile.querySelector('.tag');
    label.textContent = s.onAir ? 'ON AIR' : 'Off air';
    label.classList.toggle('air', !!s.onAir);
    tile.querySelector('.detail').textContent = warning || s.title || (s.playing ? 'Waiting' : 'Stopped');
    tile.querySelector('time').textContent = s.remaining ? dur(s.remaining) : '';
    tile.querySelectorAll('.mini i').forEach((e, i) => { e.style.height = Math.min(100, Math.max(0, -(s.meter?.[i] ?? -90) / 60 * 100)) + '%'; });
  }
  function build(channels) {
    tiles.clear(); grid.replaceChildren();
    for (const [i, c] of channels.entries()) {
      const tile = h(detached ? 'article' : 'button', { class: 'monitorTile',
        onclick: detached ? undefined : () => { choose(c.id); if (workspaceState.mode === 'Multiview') setWorkspace('Playout'); } },
        h('div', { class: 'row' }, h('b', { class: 'cut grow' }, (i + 1) + ' · ' + c.name), h('span', { class: 'tag' }, 'Waiting')),
        h('canvas', { width: 240, height: 135 }),
        h('div', { class: 'row' }, h('span', { class: 'mini' }, h('i'), h('i')), h('span', { class: 'detail cut grow' }), h('time')));
      if (c.color) { tile.classList.add('tinted'); tile.style.setProperty('--channel', c.color); }
      grid.append(tile); tiles.set(c.id, tile);
      if (states.has(c.id)) status(states.get(c.id));
    }
    arrange();
  }
  api.on('status', status);
  api.on('preview', p => { if (!root.hidden) drawPreview(tiles.get(p.id)?.querySelector('canvas'), p); });
  if (detached) api.on('monitor:list', build);
  return { build, size };
})();
