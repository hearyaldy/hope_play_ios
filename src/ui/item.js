'use strict';
// Playlist items: how they are described and edited. Shared by the main window and the playlist editor.
const count = n => `${n} ${n === 1 ? 'clip' : 'clips'}`;
const hashText = t => { let n = 5381; for (const x of t) n = (n * 33 ^ x.codePointAt(0)) >>> 0; return n; };
const fullTime = t => { const p = t.trim().split(':'); return [p[0].padStart(2, '0'), p[1], p[2] || '00'].join(':'); };
// What happens after the last item. Saved as two flags so older playlists keep working.
const ENDS = [['loop', 'Play it again'], ['next', 'Go to the next playlist'], ['stop', 'Stop']];
const endOf = l => l.loop ? 'loop' : l.next === false ? 'stop' : 'next', endFlags = v => ({ loop: v === 'loop', next: v !== 'stop' });
const CATS = [['Programme', '#6ea8fe'], ['Music', '#c08bf0'], ['News', '#e88b4f'], ['Movie', '#4fb8b0'], ['Ad', '#f0b040'], ['Promo', '#e07fa8']].map(([name, color]) => ({ name, color }));
const cats = () => S.settings.categories || CATS;
function describe(i, c = ch()) {
  if (i.type === 'block') { const b = c.blocks.find(x => x.id === i.blockId); return b ? [b.name, count(b.clips.length)] : ['Deleted block', 'Remove this item']; }
  if (i.type === 'live') { const n = c.inputs.find(x => x.id === i.inputId); return [i.title, n ? `Live: ${n.name}` : 'Live input deleted']; }
  const f = i.info || {}; return [i.title, [f.image ? 'Picture' : f.hasVideo === false ? 'Audio' : f.height ? `${f.width}×${f.height}` : '', f.hasAudio === false && !f.image ? 'no sound' : ''].filter(Boolean).join(', ')];
}
function category(i, c = ch()) {
  const b = i.type === 'block' && c.blocks.find(x => x.id === i.blockId), name = i.category || (i.isAd || (b && b.kind === 'ad') ? 'Ad' : i.type === 'live' ? 'Live' : '');
  if (!name) return '';
  const k = cats().find(x => x.name === name);
  return [h('span', { class: 'cat', style: `background:${k ? k.color : name === 'Ad' ? '#f0b040' : '#8fa3b8'}` }), name];
}
// The form for one item. Gives the new item, 'remove', or null.
function itemForm(i, c) {
  // The playlist editor window has no channel, so no graphics to place. What is already on the item stays.
  const channel = c || ch(), graphics = channel.graphics;
  const img = i.info && i.info.image, file = i.type === 'file', sheet = file && !img && i.info && i.info.duration > 0;
  return formDialog(describe(i, c)[0], [
    i.type !== 'block' && { key: 'title', label: 'Title', required: true },
    { key: 'category', label: 'Category', type: 'select', options: [['', 'None'], ...cats().map(x => [x.name, x.name]), ...(i.category && !cats().some(x => x.name === i.category) ? [[i.category, i.category]] : [])] },
    { key: 'startAt', label: 'Fixed start time', placeholder: 'hh:mm:ss, empty to follow on', check: v => v && !isTime(v) ? 'Fixed start time: use hh:mm:ss' : '' },
    { key: 'startMode', label: 'When the time arrives', type: 'select', options: [['hard', 'Cut in exactly on time'], ['soft', 'Wait for the current clip to end']], when: v => !!v.startAt },
    (img || i.type === 'live') && { key: 'duration', label: 'Length', type: 'dur', required: true, check: v => v > 0 ? '' : 'Length must be more than zero' },
    file && !img && !sheet && { key: 'in', label: 'Start point (trim)', type: 'dur' }, file && !img && !sheet && { key: 'out', label: 'End point (trim)', type: 'dur' },
    file && !img && i.info.hasAudio !== false && { key: 'gain', label: 'Volume (dB)', type: 'number', min: -40, max: 20, step: .5 },
    file && { key: 'isAd', label: 'This is an ad (logged as an ad, and can hide graphics)', type: 'check' }, { key: 'disabled', label: 'Skip this item', type: 'check' }
  ].filter(Boolean), { category: '', ...i }, { remove: 'Remove', ...(sheet ? { cls: 'sheet', extra: v => trimmer(i, v, graphics && channel) } : graphics && (img || i.type === 'live') ? { extra: v => stillGraphics(v, graphics) } : {}) });
}
