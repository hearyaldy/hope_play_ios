'use strict';
// Captions tab: on or off, look, automatic captions, and the caption editor.
const LANGUAGE = [['auto', 'Detect automatically'], ['en', 'English'], ['ms', 'Malay'], ['km', 'Khmer'], ['zh', 'Chinese'], ['th', 'Thai'], ['vi', 'Vietnamese']];
let cap = { model: true, jobs: [], files: {} }, capBusy = false;
const canCaption = i => i.type === 'file' && i.path && i.info && !i.info.image && i.info.hasAudio !== false;
const capFiles = () => { const c = ch(); return [...c.playlists.flatMap(l => l.items), ...c.blocks.flatMap(b => b.clips), ...c.filler.clips].filter(i => i.type === 'file' && i.path); };
async function capRefresh() {
  if (capBusy || !ch()) return;
  capBusy = true;
  const r = await api.call('captions:status', [...new Set(capFiles().map(i => i.path))]).catch(() => null); capBusy = false;
  if (!r) return;
  const same = JSON.stringify(r.files) === JSON.stringify(cap.files) && r.model === cap.model; cap = r;
  if (!same) { rows(); if (tab === 'Captions') panel(); }
}
async function capMake(clips, force) {
  const lang = S.settings.captionLang || 'auto', n = await call('captions:make', { clips: clips.filter(canCaption).map(i => ({ path: i.path, title: i.title, lang })), force });
  if (n === 0) toast('Nothing to do: these clips already have captions, or are being done'); else if (n) toast(`Making captions for ${count(n)}`);
}
const setPref = p => { Object.assign(S.settings, p); call('settings', p); };
const capStyle = () => ({ on: false, size: 5, position: 'bottom', margin: 8, look: 'box', color: '#ffffff', ...(ch().captions || {}) });
async function capLook() {
  const r = await formDialog('Caption look', [
    { key: 'size', label: 'Text size', type: 'select', options: [[4, 'Small'], [5, 'Medium'], [6.2, 'Large'], [7.5, 'Extra large']] },
    { key: 'position', label: 'Position', type: 'select', options: [['bottom', 'Bottom'], ['top', 'Top']] },
    { key: 'margin', label: 'Distance from the edge (% of picture height)', type: 'number', min: 0, max: 45, required: true, hint: 'Raise this if captions cover a ticker or lower third.', check: v => v >= 0 && v <= 45 ? '' : 'Distance: use 0 to 45' },
    { key: 'look', label: 'Background', type: 'select', options: [['box', 'Dark box'], ['outline', 'Black outline only']] },
    { key: 'color', label: 'Text color', type: 'select', options: [['#ffffff', 'White'], ['#ffe14d', 'Yellow'], ['#7fe9ff', 'Light blue'], ['#8dff9a', 'Light green']] }], capStyle());
  if (r) { patch({ captions: r }); panel(); }
}
async function capEdit(i) {
  const r = await call('captions:read', i.path); if (!r) return;
  const v = r.cues, box = h('div', { class: 'cues' });
  const line = c => { const e = h('div', { class: 'cue' }, h('input', { class: 'num', value: fineTime(c.s), 'aria-label': 'Start', onchange: x => { c.s = parseDur(x.target.value); } }), h('input', { class: 'num', value: fineTime(c.e), 'aria-label': 'End', onchange: x => { c.e = parseDur(x.target.value); } }), h('textarea', { rows: 2, value: c.text, 'aria-label': 'Caption', spellcheck: true, oninput: x => { c.text = x.target.value; } }), h('button', { class: 'quiet', onclick: () => { v.splice(v.indexOf(c), 1); e.remove(); } }, 'Remove')); return e; };
  box.append(...v.map(line));
  const err = h('p', { class: 'err', role: 'alert' });
  const d = modal(h('div', { class: 'dlg wide' }, h('h2', null, `Captions for ${i.title}`), h('p', { class: 'dim' }, `${r.file ? `Read from ${r.file}. ` : 'No captions yet. '}Times are from the start of the file. Changes show on air within a few seconds of saving.`), box, err,
    h('div', { class: 'actions' }, h('button', { class: 'left', onclick: () => { const l = v[v.length - 1], c = { s: l ? l.e + .5 : 0, e: (l ? l.e + .5 : 0) + 3, text: '' }; v.push(c); const e = line(c); box.append(e); e.scrollIntoView(); e.querySelector('textarea').focus(); } }, 'Add line'), h('button', { onclick: () => d.close() }, 'Cancel'),
      h('button', { class: 'primary', onclick: async () => { const bad = v.find(c => c.text.trim() && !(c.e > c.s)); if (bad) { err.textContent = `"${bad.text.slice(0, 40)}": the end time must be after the start time. Use mm:ss.`; return; } const f = await call('captions:write', { path: i.path, cues: v }); if (f) { toast(`Saved as ${f}`); d.close(); capRefresh(); } } }, 'Save'))), 'captions');
}
function captionsPanel(c) {
  const s = capStyle(), items = openList().items, files = items.filter(canCaption), chosen = files.filter(i => sel.has(i.id)), one = chosen.length === 1 ? chosen[0] : null, missing = files.filter(i => !cap.files[i.path]);
  return [h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: s.on, onchange: e => { patch({ captions: { ...capStyle(), on: e.target.checked } }); capRefresh(); } }), h('b', null, 'Show captions on this channel')),
    h('p', { class: 'dim' }, 'Hope Play shows the caption file (.srt or .vtt) with the same name as the video, in the same folder.'), h('button', { onclick: capLook }, 'Caption look'),
    h('h3', { style: 'margin-top:10px' }, 'Make English captions from speech'),
    !cap.model ? h('p', { class: 'err' }, 'The speech model is missing. Put ggml-large-v3-q5_0.bin in the "models" folder of Hope Play.') : h('p', { class: 'dim' }, 'Runs on this PC, without the internet. Other languages are translated to English. Check the result before it airs, above all for Khmer.'),
    h('label', { class: 'field' }, h('span', null, 'Language spoken in the clips'), h('select', { onchange: e => setPref({ captionLang: LANGUAGE[e.target.selectedIndex][0] }) }, LANGUAGE.map(([k, n]) => h('option', { selected: k === (S.settings.captionLang || 'auto') }, n)))),
    h('div', { class: 'row wrap' }, h('button', { class: 'primary', disabled: !cap.model || !chosen.length, onclick: async () => { const have = chosen.filter(i => cap.files[i.path]); if (have.length && !await ask('Replace existing captions?', `${count(have.length)} already ${have.length === 1 ? 'has' : 'have'} captions. New ones are saved as ".en.srt" beside the video, and an existing ".en.srt" is overwritten, including your corrections.`, 'Replace captions')) return; capMake(chosen, true); } }, chosen.length ? `Caption ${count(chosen.length)} selected` : 'Caption selected clips'),
      h('button', { disabled: !cap.model || !missing.length, onclick: () => capMake(missing) }, missing.length ? `Caption ${missing.length} without captions` : 'All clips have captions')),
    h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: !!S.settings.autoCaption, onchange: e => setPref({ autoCaption: e.target.checked }) }), 'Do this for every clip I add'),
    h('div', { id: 'capjobs' }, capJobs()),
    h('h3', { style: 'margin-top:10px' }, 'Selected clip'),
    one ? h('div', { class: 'item' }, h('b', { class: 'cut' }, one.title), h('span', { class: 'dim cut' }, cap.files[one.path] || 'No captions yet'), h('div', { class: 'row' }, h('button', { onclick: () => capEdit(one) }, cap.files[one.path] ? 'Edit captions' : 'Write captions'))) : h('p', { class: 'dim' }, 'Select one clip in the playlist to check or edit its captions.')];
}
const capJobs = () => cap.jobs.map(j => h('div', { class: 'item' }, h('div', { class: 'row' }, h('span', { class: 'grow cut' }, j.title), h('span', { class: 'dim num' }, j.state === 'working' ? `${j.progress}%` : j.state === 'waiting' ? 'Waiting' : 'Failed'), h('button', { class: 'quiet', onclick: () => call('captions:cancel', j.path) }, j.state === 'error' ? 'Dismiss' : 'Cancel')), j.state === 'working' && h('div', { class: 'bar' }, h('i', { style: `width:${j.progress}%` })), j.error && h('div', { class: 'err' }, j.error)));
api.on('captions', s => { cap = { ...s, files: cap.files }; const b = $('#capjobs'); if (b) b.replaceChildren(...capJobs()); if (s.done) capRefresh(); });
setInterval(capRefresh, 10000);
