'use strict';
// Keys chosen by the operator. Each presses a button on screen, so locks and disabled buttons still count.
const SHORTCUTS = [
  ['play', 'Play or resume', '#play', 'F5'], ['pause', 'Pause or resume', '#pause', 'F6'], ['next', 'Next', '#nextBtn', 'F7'],
  ['take', 'Take preview to Programme', '#take', 'F8'], ['captions', 'Captions on or off', '#capBtn', 'F9'],
  ['restart', 'Restart the clip', '#restart'], ['stop', 'Stop', '#stop'], ['air', 'Go on air or off air (asks first)', '#air'], ['endLive', 'End live', '#liveNext'],
  ...[1, 2, 3, 4].map(n => ['graphic' + n, 'Graphic ' + n + ' in the controls', '#quick [data-gfx]', 'Ctrl+' + n]),
  ...[1, 2, 3, 4].map(n => ['live' + n, 'Live input ' + n, '#quick [data-live]']),
  ['alerts', 'Open Alerts', '#alertBtn'], ['editor', 'Open Playlist editor', '#deskBtn'], ['lock', 'Lock or unlock the channel', '#lockChannel']
].map(([id, label, find, suggest]) => ({ id, label, find, suggest }));
const FIXED_KEYS = new Set(['F2', 'F11', 'Shift+F10', 'Alt+F4', 'Ctrl+Shift+Z', ...[...'123456789'].map(n => 'Alt+' + n), ...[...'ABCDIOSUVXYZ'].map(k => 'Ctrl+' + k)]);
// By place on the keyboard, so it also works with a Khmer, Lao or Burmese layout.
function keysOf(e) {
  const key = /^F([1-9]|1[0-2])$/.test(e.code) ? e.code : /^(Key|Digit)/.test(e.code) ? e.code.replace(/^(Key|Digit)/, '') : /^Numpad\d$/.test(e.code) ? 'Num ' + e.code.slice(6) : '';
  return key && [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', key].filter(Boolean).join('+');
}
function keysProblem(keys, chosen, id) {
  if (!keys) return 'Use F1 to F12, or Ctrl or Alt with a letter or number.';
  if (keys.startsWith('Ctrl+Alt+')) return 'Ctrl with Alt types special characters on some keyboards. Choose other keys.';
  if (!/(^|\+)F\d+$/.test(keys) && !/^(Ctrl|Alt)\+/.test(keys)) return 'Letters and numbers need Ctrl or Alt.';
  if (FIXED_KEYS.has(keys)) return keys + ' already has a fixed use in Hope Play or Windows.';
  const other = SHORTCUTS.find(a => a.id !== id && chosen[a.id] === keys);
  return other ? keys + ' is already used for “' + other.label + '”.' : '';
}
if (typeof module !== 'undefined') module.exports = { SHORTCUTS, keysOf, keysProblem };
else {
  const buttonFor = a => {
    if (a.id === 'pause' && st().paused) return $('#play');
    const n = /\d$/.exec(a.id);
    return n ? document.querySelectorAll(a.find)[n[0] - 1] : $(a.find);
  };
  // The button goes straight on air when the checks find nothing. A key is easier to hit by accident, so it asks.
  const airByKey = async () => {
    const c = ch();
    if (await ask('Take this channel on air?', c.name + ' will start sending to its targets.', 'Go on air') && ch() === c && !st().onAir) $('#air').click();
  };
  document.addEventListener('keydown', e => {
    const chosen = S.settings.shortcuts || {}, keys = keysOf(e), a = keys && SHORTCUTS.find(x => chosen[x.id] === keys);
    if (!a || !ch() || $('dialog[open]') || (!/F\d+$/.test(keys) && e.target.closest?.('input,textarea,select,[contenteditable]'))) return;
    e.preventDefault(); e.stopPropagation();
    if (e.repeat) return;                                     // holding a key must not skip several clips
    const b = buttonFor(a);
    if (!b || b.disabled || !b.offsetParent) return toast(a.label + ' is not available here right now.');
    if (a.id === 'air' && !st().onAir) return airByKey();
    b.click();
  }, true);
}
function shortcutsDialog() {
  let waiting = null;
  const list = h('div', { class: 'shortcuts' }), note = h('p', { class: 'err', role: 'alert' }), chosen = () => S.settings.shortcuts || {};
  const save = next => { S.settings.shortcuts = next; call('settings', { shortcuts: next }); draw(); markShortcuts(); };
  const set = (id, keys) => { const next = { ...chosen() }; if (keys) next[id] = keys; else delete next[id]; save(next); };
  const draw = () => list.replaceChildren(...SHORTCUTS.map(a => h('div', { class: 'row' }, h('span', { class: 'grow' }, a.label),
    h('button', { 'data-shortcut': a.id, class: waiting === a.id ? 'primary' : '', onclick: () => { waiting = a.id; note.textContent = ''; draw(); list.querySelector(`[data-shortcut=${a.id}]`).focus(); } }, waiting === a.id ? 'Press keys…' : chosen()[a.id] || 'None'),
    h('button', { class: 'quiet', disabled: !chosen()[a.id], 'aria-label': 'Clear ' + a.label, onclick: () => { waiting = null; set(a.id); } }, 'Clear'))));
  const d = modal(h('div', { class: 'dlg' }, h('h2', null, 'Keyboard shortcuts'), h('p', { class: 'dim' }, 'They work on the selected channel, in the main window only. Click a shortcut, then press the keys.'), list, note,
    h('div', { class: 'actions' }, h('button', { class: 'left', onclick: () => { const next = { ...chosen() }; for (const a of SHORTCUTS) if (a.suggest && !next[a.id] && !keysProblem(a.suggest, next, a.id)) next[a.id] = a.suggest; waiting = null; save(next); } }, 'Use suggested keys'),
      h('button', { onclick: () => { waiting = null; save({}); } }, 'Clear all'), h('button', { onclick: () => d.close() }, 'Done'))));
  d.addEventListener('keydown', e => {
    if (!waiting || ['Control', 'Alt', 'Shift', 'Meta', 'Tab'].includes(e.key)) return;
    e.preventDefault(); e.stopPropagation();
    const id = waiting;
    if (e.key === 'Escape') { waiting = null; return draw(); }
    const keys = keysOf(e), problem = keysProblem(keys, chosen(), id);
    note.textContent = problem;
    if (problem) return;
    waiting = null; set(id, keys); list.querySelector(`[data-shortcut=${id}]`).focus();
  });
  d.addEventListener('cancel', e => { if (waiting) { e.preventDefault(); waiting = null; draw(); } });
  draw();
}
// The keys are read out by a screen reader, and shown when pointing at a button.
function markShortcuts() {
  for (const a of SHORTCUTS) {
    const keys = S.settings.shortcuts?.[a.id], n = /\d$/.exec(a.id), b = n ? document.querySelectorAll(a.find)[n[0] - 1] : $(a.find);
    if (!b) continue;
    const plain = b.title.replace(/ ?\[[^\]]*\]$/, '');
    b.title = keys ? (plain + ' [' + keys + ']').trim() : plain;
    if (keys) b.setAttribute('aria-keyshortcuts', keys.replace('Ctrl', 'Control').replace('Num ', '')); else b.removeAttribute('aria-keyshortcuts');
  }
}
const THEME_NAMES = [['standard', 'Standard dark blue'], ['grey', 'Neutral dark grey'], ['contrast', 'High contrast'], ['light', 'Light']];
const DENSITIES = [['standard', 'Standard'], ['compact', 'Compact: more rows on screen'], ['large', 'Large: bigger text and buttons']];
function appearanceDialog() {
  const pick = (label, key, options) => h('label', { class: 'field' }, h('span', null, label), h('select', { id: 'pick-' + key, onchange: e => {
    S.settings[key] = options[e.target.selectedIndex][0]; call('settings', { [key]: S.settings[key] });
  } }, options.map(([v, t]) => h('option', { selected: (S.settings[key] || 'standard') === v }, t))));
  const d = modal(h('div', { class: 'dlg' }, h('h2', null, 'Appearance'), pick('Theme', 'theme', THEME_NAMES), pick('Size and spacing', 'density', DENSITIES),
    h('p', { class: 'dim' }, 'This changes every Hope Play window on this PC. What goes on air stays the same.'),
    h('div', { class: 'actions' }, h('button', { onclick: () => d.close() }, 'Done'))));
}
// Red is left out: it means on air.
const CHANNEL_COLORS = [['', 'None'], ['#4d9bff', 'Blue'], ['#2ec4b6', 'Teal'], ['#58c26a', 'Green'], ['#d6c334', 'Yellow'], ['#ff9b42', 'Orange'], ['#e673b5', 'Pink'], ['#a884ff', 'Purple'], ['#9aa7b8', 'Grey']];
function channelLook(c) {
  const saved = readLayout('savedLayouts'), names = Object.keys(saved).filter(n => saved[n].layout?.mode !== 'Multiview');
  const layouts = [['', 'Keep the current layout'], ...names.map(n => [n, n]), ...(c.layout && !names.includes(c.layout) ? [[c.layout, c.layout + ' (not saved on this PC)']] : [])];
  return h('div', { class: 'field' }, h('h3', null, 'Channel color and layout'),
    h('div', { class: 'swatches', role: 'group', 'aria-label': 'Channel color' }, CHANNEL_COLORS.map(([v, name]) => h('button', { title: name, 'aria-label': name, 'aria-pressed': String((c.color || '') === v), style: v ? 'background:' + v : '',
      onclick: () => { patch({ color: v }); strip(); paintChannel(); panel(); } }, v ? '' : '×'))),
    h('label', { class: 'field' }, h('span', null, 'When this channel is selected, use'), h('select', { id: 'channelLayout', onchange: e => patch({ layout: layouts[e.target.selectedIndex][0] }) }, layouts.map(([v, t]) => h('option', { selected: (c.layout || '') === v }, t)))),
    names.length === 0 && h('small', { class: 'dim' }, 'Save a layout under Layout in the top bar to choose it here.'));
}
function paintChannel() {
  const color = ch()?.color || '';
  document.body.classList.toggle('tinted', !!color); document.body.style.setProperty('--channel', color);
}
