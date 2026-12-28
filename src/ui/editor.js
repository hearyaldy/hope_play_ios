'use strict';
// Graphics editor: canvas with move/resize/rotate, layers, and rich text styling.
const FONTS = ['Segoe UI', 'Arial', 'Arial Black', 'Bahnschrift', 'Calibri', 'Cambria', 'Consolas', 'Georgia', 'Impact', 'Khmer UI', 'Leelawadee UI', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana'];
let fontList = null;
async function loadFonts() {
  if (fontList) return fontList;
  try { fontList = [...new Set((await queryLocalFonts()).map(f => f.family))].sort((a, b) => a.localeCompare(b)); } catch (e) { fontList = []; }
  return fontList = fontList.length ? fontList : FONTS;
}
const el = {
  text: (W, H, x = {}) => ({ id: uid(), type: 'text', name: 'Text', x: Math.round(W * .1), y: Math.round(H * .4), w: Math.round(W * .5), h: Math.round(H * .12), font: 'Segoe UI', size: Math.round(H / 18), bold: true, color: '#ffffff', align: 'left', valign: 'middle', lineHeight: 1.15, padding: Math.round(H / 60), runs: [{ text: 'Your text' }], stroke: { width: 0, color: '#000000' }, shadow: { on: false, color: '#000000', alpha: .7, blur: 8, x: 3, y: 3 }, box: { on: false, color: '#101820', alpha: .85, radius: 0 }, ...x }),
  shape: (W, H, x = {}) => ({ id: uid(), type: 'shape', name: 'Shape', x: Math.round(W * .1), y: Math.round(H * .7), w: Math.round(W * .4), h: Math.round(H * .15), box: { on: true, color: '#b3202a', alpha: 1, radius: 0 }, ...x }),
  image: (W, H, src, x = {}) => ({ id: uid(), type: 'image', name: 'Picture', src, fit: 'contain', x: Math.round(W * .82), y: Math.round(H * .06), w: Math.round(W * .12), h: Math.round(H * .15), ...x }),
  ticker: (W, H, x = {}) => el.text(W, H, { type: 'ticker', name: 'Ticker', x: 0, y: Math.round(H * .9), w: W, h: Math.round(H * .065), size: Math.round(H / 26), speed: Math.round(W / 10), gap: Math.round(W / 8), padding: 0, runs: [{ text: 'Breaking news text scrolls here' }], box: { on: true, color: '#101820', alpha: .9, radius: 0 }, ...x })
};
function calendarLayers(W, H, choice, existing) {
  const types = choice === 'both' ? ['clock', 'day'] : [choice];
  const step = Math.max(1, Math.round(H * .07));
  const layers = types.map((type, i) => el.text(W, H, {
    name: type === 'day' ? 'Day name' : 'Clock', x: Math.round(W * .05), y: Math.round(H * .05) + i * step,
    w: Math.round(Math.max(W * .18, H * .31)), h: Math.round(H * .065),
    size: Math.round(H / (type === 'day' ? 28 : 24)), align: 'center', padding: 0,
    runs: [{ text: type === 'day' ? '{weekday}' : '{time}' }],
    box: { on: true, color: '#101820', alpha: .8, radius: 6 }
  }));
  // Find free space below an existing clock or other artwork at the top left.
  for (let dy = 0; dy + layers.at(-1).y + layers.at(-1).h <= H * .95; dy += step) {
    const overlaps = layers.some(a => existing.some(b => !b.hidden && a.x < b.x + b.w && a.x + a.w > b.x &&
      a.y + dy < b.y + b.h && a.y + dy + a.h > b.y));
    if (!overlaps) { layers.forEach(e => { e.y += dy; }); break; }
  }
  return layers;
}
const PRESETS = {
  'Blank': () => [],
  'Logo (PNG)': () => 'logo',
  'Lower third': (W, H) => { const x = Math.round(W * .06), y = Math.round(H * .74), w = Math.round(W * .46), a = Math.round(H * .085), b = Math.round(H * .055); return [
    el.shape(W, H, { name: 'Name bar', x, y, w, h: a }), el.shape(W, H, { name: 'Title bar', x, y: y + a, w, h: b, box: { on: true, color: '#101820', alpha: .92, radius: 0 } }),
    el.text(W, H, { name: 'Name', x, y, w, h: a, size: Math.round(H / 20), runs: [{ text: 'First Last' }] }), el.text(W, H, { name: 'Title', x, y: y + a, w, h: b, size: Math.round(H / 32), bold: false, runs: [{ text: 'Role or location' }] })]; },
  'Lower third with titles': (W, H) => { const l = PRESETS['Lower third'](W, H); l[2].runs = [{ text: '{line1}' }]; l[3].runs = [{ text: '{line2}' }]; return l; },
  'Coming up next': (W, H) => { const x = Math.round(W * .06), y = Math.round(H * .76), w = Math.round(W * .5), r = Math.round(H * .06), box = { on: true, color: '#101820', alpha: .92, radius: 0 }; return [
    el.text(W, H, { name: 'Heading', x, y, w, h: r, size: Math.round(H / 32), color: '#ffc845', runs: [{ text: 'Coming up at {next-programme-time}' }], box }),
    el.text(W, H, { name: 'Programme', x, y: y + r, w, h: Math.round(r * 1.2), size: Math.round(H / 24), runs: [{ text: '{next-programme}' }], box })]; },
  'Programme guide': (W, H) => { const x = Math.round(W * .06), y = Math.round(H * .5), w = Math.round(W * .5), r = Math.round(H * .07), box = { on: true, color: '#101820', alpha: .92, radius: 0 }; return [
    el.text(W, H, { name: 'Heading', x, y, w, h: r, size: Math.round(H / 26), color: '#ffc845', runs: [{ text: 'Later on {channel}' }], box }),
    el.text(W, H, { name: 'Programmes', x, y: y + r, w, h: Math.round(H * .27), size: Math.round(H / 28), bold: false, lineHeight: 1.5, valign: 'top', runs: [{ text: '{programmes}' }], box })]; },
  'Emergency slate': (W, H) => [el.shape(W, H, { name: 'Background', x: 0, y: 0, w: W, h: H, box: { on: true, color: '#101820', alpha: 1, radius: 0 } }),
    el.text(W, H, { name: 'Message', x: Math.round(W * .1), y: Math.round(H * .4), w: Math.round(W * .8), h: Math.round(H * .2), size: Math.round(H / 14), align: 'center', runs: [{ text: 'We will be right back' }] })],
  'News ticker': (W, H) => [el.ticker(W, H)],
  'Clock': (W, H) => [el.text(W, H, { name: 'Clock', x: Math.round(W * .05), y: Math.round(H * .05), w: Math.round(W * .12), h: Math.round(H * .065), size: Math.round(H / 24), align: 'center', padding: 0, runs: [{ text: '{time-short}' }], box: { on: true, color: '#101820', alpha: .8, radius: 6 } })],
  'Now and next': (W, H) => { const x = Math.round(W * .06), y = Math.round(H * .76), w = Math.round(W * .5), r = Math.round(H * .06); return [
    el.text(W, H, { name: 'Now', x, y, w, h: r, size: Math.round(H / 30), runs: [{ text: 'Now  ', color: '#ffc845' }, { text: '{now}' }], box: { on: true, color: '#101820', alpha: .9, radius: 0 } }),
    el.text(W, H, { name: 'Next', x, y: y + r, w, h: r, size: Math.round(H / 30), bold: false, runs: [{ text: 'Next  ', color: '#ffc845' }, { text: '{next}' }], box: { on: true, color: '#101820', alpha: .9, radius: 0 } })]; }
};

// ---- run helpers: runs are [{text, ...style overrides}] ----
const runText = runs => runs.map(r => r.text).join('');
function mergeRuns(runs) {
  const out = [];
  for (const r of runs) {
    if (!r.text) continue;
    const { text, ...s } = r, last = out[out.length - 1];
    if (last) { const { text: t2, ...s2 } = last; if (JSON.stringify(s) === JSON.stringify(s2)) { last.text += text; continue; } }
    out.push({ ...r });
  }
  return out.length ? out : [{ text: '' }];
}
function styleRuns(runs, a, b, patch) {
  const out = []; let o = 0;
  for (const r of runs) {
    const s = Math.max(0, a - o), e = Math.min(r.text.length, b - o);
    if (e <= s) out.push(r);
    else out.push({ ...r, text: r.text.slice(0, s) }, { ...r, ...patch, text: r.text.slice(s, e) }, { ...r, text: r.text.slice(e) });
    o += r.text.length;
  }
  return mergeRuns(out);
}
// Carry styles over when the plain text changes: keep the common start and end.
function retext(runs, text) {
  const old = runText(runs); if (old === text) return runs;
  let p = 0; while (p < old.length && p < text.length && old[p] === text[p]) p++;
  let q = 0; while (q < old.length - p && q < text.length - p && old[old.length - 1 - q] === text[text.length - 1 - q]) q++;
  const cut = (a, b) => { const out = []; let o = 0; for (const r of runs) { const s = Math.max(0, a - o), e = Math.min(r.text.length, b - o); if (e > s) out.push({ ...r, text: r.text.slice(s, e) }); o += r.text.length; } return out; };
  const at = cut(Math.max(0, p - 1), Math.max(1, p))[0] || runs[0] || {};
  return mergeRuns([...cut(0, p), { ...at, text: text.slice(p, text.length - q) }, ...cut(old.length - q, old.length)]);
}

function openEditor({ graphic, format, background, channelName }) {
  return new Promise(done => {
    const W = format.width, H = format.height, g = clone(graphic), images = new Map();
    let sel = g.elements.length ? g.elements[g.elements.length - 1].id : null, undo = [], redo = [], result = null, range = null, stamp = 0;
    const cv = h('canvas', { tabIndex: 0, 'aria-label': 'Graphic canvas. Arrow keys move the selected layer' }), stage = h('div', { class: 'stage' }, cv), layers = h('div', { class: 'layers' }), props = h('div', { class: 'props' });
    const cur = () => g.elements.find(e => e.id === sel);
    const data = () => ({ date: new Date(), now: 'Current programme', next: 'Next programme', remaining: 125, channel: channelName, line1: 'First Last', line2: 'Role or location', line3: 'Third line', ...g.titles?.[0],
      programmes: ['Evening News', 'The Late Film', 'Music Hour', 'Morning Show'].map((title, i) => ({ title, at: new Date().setHours(20 + i, 0, 0, 0) })) });
    const snap = key => { const now = Date.now(); if (key && key === snap.key && now - stamp < 800) { stamp = now; return; } snap.key = key; stamp = now; undo.push(JSON.stringify(g.elements)); if (undo.length > 100) undo.shift(); redo = []; };
    const step = (from, to) => { if (!from.length) return; to.push(JSON.stringify(g.elements)); g.elements = JSON.parse(from.pop()); snap.key = null; if (!cur()) sel = null; all(); };
    const load = async e => { if (e.type !== 'image' || !e.src || images.has(e.src)) return; images.set(e.src, null); const b = await call('image:read', e.src); if (b) { try { images.set(e.src, await createImageBitmap(new Blob([b]))); } catch (x) { toast('That picture could not be opened', 'error'); } } paint(); };
    let k = 1, dpr = 1;
    const fit = () => { const r = stage.getBoundingClientRect(); k = Math.min((r.width - 40) / W, (r.height - 40) / H); if (!(k > 0)) return; dpr = devicePixelRatio; cv.width = W * k * dpr; cv.height = H * k * dpr; cv.style.width = W * k + 'px'; cv.style.height = H * k + 'px'; cv.style.left = (r.width - W * k) / 2 + 'px'; cv.style.top = (r.height - H * k) / 2 + 'px'; paint(); };
    let queued = false;
    const paint = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; render(); }); };
    function render() {
      const c = cv.getContext('2d'), s = k * dpr;
      c.setTransform(1, 0, 0, 1, 0, 0);
      if (background) c.drawImage(background, 0, 0, cv.width, cv.height);
      else for (let y = 0; y < cv.height; y += 16) for (let x = 0; x < cv.width; x += 16) { c.fillStyle = (x + y) / 16 & 1 ? '#3a3e44' : '#30343a'; c.fillRect(x, y, 16, 16); }
      c.setTransform(s, 0, 0, s, 0, 0);
      for (const e of g.elements) if (!e.hidden) { c.globalAlpha = e.opacity ?? 1; CG.draw(c, e, data(), images, s); }
      c.globalAlpha = 1; c.lineWidth = 1 / k; c.strokeStyle = '#ffffff44'; c.setLineDash([6 / k, 6 / k]);
      c.strokeRect(W * .05, H * .05, W * .9, H * .9); c.setLineDash([]);
      const e = cur(); if (!e) return;
      c.save(); c.translate(e.x + e.w / 2, e.y + e.h / 2); c.rotate((e.rotation || 0) * Math.PI / 180);
      c.strokeStyle = '#6ea8fe'; c.lineWidth = 1.5 / k; c.strokeRect(-e.w / 2, -e.h / 2, e.w, e.h); c.fillStyle = '#fff';
      for (const [hx, hy] of HANDLES) { const q = 5 / k; c.fillRect(hx * e.w / 2 - q, hy * e.h / 2 - q, 2 * q, 2 * q); c.strokeRect(hx * e.w / 2 - q, hy * e.h / 2 - q, 2 * q, 2 * q); }
      if (e.type !== 'ticker') { c.beginPath(); c.moveTo(0, -e.h / 2); c.lineTo(0, -e.h / 2 - 22 / k); c.stroke(); c.beginPath(); c.arc(0, -e.h / 2 - 26 / k, 5 / k, 0, 7); c.fill(); c.stroke(); }
      c.restore();
    }
    const HANDLES = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
    const pt = ev => { const r = cv.getBoundingClientRect(); return { x: (ev.clientX - r.left) / k, y: (ev.clientY - r.top) / k }; };
    const local = (e, p) => { const a = -(e.rotation || 0) * Math.PI / 180, x = p.x - e.x - e.w / 2, y = p.y - e.y - e.h / 2; return { x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) }; };
    const inside = (e, p) => { const l = local(e, p); return Math.abs(l.x) <= e.w / 2 && Math.abs(l.y) <= e.h / 2; };
    let drag = null;
    cv.addEventListener('pointerdown', ev => {
      const p = pt(ev); let e = cur(), mode = null; cv.focus();
      if (e) {
        const l = local(e, p), q = 9 / k;
        if (e.type !== 'ticker' && Math.hypot(l.x, l.y + e.h / 2 + 26 / k) < q) mode = 'rotate';
        else { const i = HANDLES.findIndex(([a, b]) => Math.abs(l.x - a * e.w / 2) < q && Math.abs(l.y - b * e.h / 2) < q); if (i >= 0) mode = HANDLES[i]; }
      }
      if (!mode) { const hit = e && inside(e, p) && ev.altKey ? e : [...g.elements].reverse().find(x => !x.hidden && inside(x, p)); if ((hit && hit.id) !== sel) { sel = hit ? hit.id : null; range = null; side(); } e = hit; mode = hit ? 'move' : null; }
      if (mode) { snap(); drag = { mode, p, e, o: { ...e } }; cv.setPointerCapture(ev.pointerId); }
      paint();
    });
    cv.addEventListener('pointermove', ev => {
      if (!drag) return;
      const p = pt(ev), { e, o, mode } = drag, dx = p.x - drag.p.x, dy = p.y - drag.p.y, near = (v, t) => Math.abs(v - t) < 8 / k && !ev.altKey;
      if (mode === 'move') {
        e.x = Math.round(o.x + dx); e.y = Math.round(o.y + dy);
        for (const t of [0, W * .05, W / 2, W * .95, W]) for (const f of [0, .5, 1]) if (near(e.x + e.w * f, t)) e.x = Math.round(t - e.w * f);
        for (const t of [0, H * .05, H / 2, H * .95, H]) for (const f of [0, .5, 1]) if (near(e.y + e.h * f, t)) e.y = Math.round(t - e.h * f);
      } else if (mode === 'rotate') { const a = Math.atan2(p.y - o.y - o.h / 2, p.x - o.x - o.w / 2) * 180 / Math.PI + 90; e.rotation = Math.round(ev.shiftKey ? Math.round(a / 15) * 15 : Math.abs(a) < 3 ? 0 : a); }
      else {
        const a = (o.rotation || 0) * Math.PI / 180, lx = dx * Math.cos(a) + dy * Math.sin(a), ly = -dx * Math.sin(a) + dy * Math.cos(a), [hx, hy] = mode;
        let w = Math.max(10, o.w + hx * lx), hh = Math.max(10, o.h + hy * ly);
        if (hx && hy && (e.type === 'image') !== ev.shiftKey) { const s = Math.max(w / o.w, hh / o.h); w = o.w * s; hh = o.h * s; }
        const mx = hx * (w - o.w) / 2, my = hy * (hh - o.h) / 2, cx = o.x + o.w / 2 + mx * Math.cos(a) - my * Math.sin(a), cy = o.y + o.h / 2 + mx * Math.sin(a) + my * Math.cos(a);
        Object.assign(e, { w: Math.round(w), h: Math.round(hh), x: Math.round(cx - w / 2), y: Math.round(cy - hh / 2) });
      }
      paint();
    });
    const drop = () => { if (drag) { drag = null; side(); } };
    cv.addEventListener('pointerup', drop); cv.addEventListener('pointercancel', drop);
    const move = d => { const i = g.elements.indexOf(cur()), j = i + d; if (i < 0 || j < 0 || j >= g.elements.length) return; snap(); g.elements.splice(j, 0, g.elements.splice(i, 1)[0]); all(); };
    const del = () => { if (!cur()) return; snap(); g.elements = g.elements.filter(e => e.id !== sel); sel = null; all(); };
    const dup = () => { const e = cur(); if (!e) return; snap(); const n = { ...clone(e), id: uid(), name: e.name + ' copy', x: e.x + 20, y: e.y + 20 }; g.elements.push(n); sel = n.id; all(); };
    const add = (...elements) => {
      snap(); g.elements.push(...elements); sel = elements.at(-1).id; range = null;
      elements.forEach(load); all();
    };

    function side() {
      layers.replaceChildren(h('h3', null, 'Layers'), ...[...g.elements].reverse().map(e => h('div', { class: `layer ${e.id === sel ? 'sel' : ''}` },
        h('input', { type: 'checkbox', checked: !e.hidden, 'aria-label': `Show ${e.name}`, onchange: ev => { snap(); e.hidden = !ev.target.checked; paint(); } }),
        h('button', { class: 'nm cut', onclick: () => { sel = e.id; range = null; all(); } }, e.name))),
      ...(g.elements.length ? [] : [h('p', { class: 'dim' }, 'Add text, a picture, a shape or a ticker from the bar above.')]));
      if (cur()) layers.append(h('div', { class: 'row wrap', style: 'margin-top:8px' }, h('button', { onclick: () => move(1) }, 'Up'), h('button', { onclick: () => move(-1) }, 'Down'), h('button', { onclick: dup }, 'Copy'), h('button', { onclick: del }, 'Delete')));
      const e = cur();
      if (!e) { props.replaceChildren(behaviour()); return; }
      const set = (o, key, v) => { snap(e.id + key); o[key] = v; paint(); };
      const lab = (t, c) => h('label', { class: 'field' }, h('span', null, t), c);
      const num = (t, o, key, x = {}) => lab(t, h('input', { type: 'number', value: Math.round((o[key] ?? x.def ?? 0) * (x.mul || 1) * 100) / 100, min: x.min, max: x.max, step: x.step || 1, oninput: ev => { if (ev.target.value !== '' && isFinite(ev.target.value)) { let v = +ev.target.value; if (x.min !== undefined) v = Math.max(x.min, v); if (x.max !== undefined) v = Math.min(x.max, v); set(o, key, v / (x.mul || 1)); } } }));
      const col = (t, o, key, def = '#ffffff') => lab(t, h('input', { type: 'color', value: o[key] || def, oninput: ev => set(o, key, ev.target.value) }));
      const chk = (t, o, key) => h('label', { class: 'field check' }, h('input', { type: 'checkbox', checked: !!o[key], onchange: ev => { set(o, key, ev.target.checked); side(); } }), h('span', null, t));
      const pick = (t, o, key, opts, after) => lab(t, h('select', { onchange: ev => { set(o, key, opts[ev.target.selectedIndex][0]); if (after) side(); } }, opts.map(([v, n]) => h('option', { selected: (o[key] ?? opts[0][0]) === v }, n))));
      const out = [lab('Layer name', h('input', { value: e.name, oninput: ev => { set(e, 'name', ev.target.value); const b = layers.querySelector('.sel .nm'); if (b) b.textContent = ev.target.value; } })),
        h('div', { class: 'grid4' }, num('X', e, 'x'), num('Y', e, 'y'), num('Width', e, 'w', { min: 10 }), num('Height', e, 'h', { min: 10 })),
        h('div', { class: 'grid2' }, num('Opacity %', e, 'opacity', { def: 1, mul: 100, min: 0, max: 100 }), e.type !== 'ticker' && num('Rotation °', e, 'rotation'))];
      if (e.runs) out.push(textProps(e, { set, lab, num, col, chk, pick }));
      if (e.type === 'ticker') out.push(h('div', { class: 'grid3' }, num('Speed px/s', e, 'speed', { min: 10, max: 2000 }), num('Gap px', e, 'gap', { min: 0 }), pick('Moves', e, 'direction', [['left', 'Left'], ['right', 'Right']])),
        h('div', { class: 'field' }, h('span', null, 'Read text from a .txt file (optional)'), h('div', { class: 'row' }, h('input', { value: e.file || '', placeholder: 'One headline per line', oninput: ev => set(e, 'file', ev.target.value) }), h('button', { onclick: async () => { const p = await call('pick:file', { name: 'Text', extensions: ['txt'] }); if (p) { set(e, 'file', p); side(); } } }, 'Browse')), h('small', null, 'Checked for changes every 5 seconds while on air.')));
      if (e.type === 'image') out.push(h('div', { class: 'row' }, h('span', { class: 'cut grow dim', title: e.src }, e.src.split(/[\\/]/).pop()), h('button', { onclick: async () => { const p = await call('media:pick', true); if (p) { set(e, 'src', p); load(e); side(); } } }, 'Replace')),
        h('div', { class: 'grid2' }, pick('Fit', e, 'fit', [['contain', 'Fit inside'], ['cover', 'Fill and crop'], ['fill', 'Stretch']]), num('Corner radius', e, 'radius', { min: 0 })));
      if (e.box) {
        const b = e.box, inner = h('div', { class: 'in' }, e.type !== 'shape' && chk('Show background', b, 'on'),
          h('div', { class: 'grid3' }, col('Color', b, 'color'), num('Opacity %', b, 'alpha', { def: 1, mul: 100, min: 0, max: 100 }), num('Radius', b, 'radius', { min: 0 })), chk('Gradient', b, 'color2On'),
          b.color2On && h('div', { class: 'grid3' }, col('To color', b, 'color2', '#000000'), num('Opacity %', b, 'alpha2', { def: 1, mul: 100, min: 0, max: 100 }), num('Angle °', b, 'angle')),
          h('div', { class: 'grid2' }, num('Border', b, 'border', { min: 0 }), col('Border color', b, 'borderColor')));
        out.push(h('details', { open: e.type === 'shape' || b.on }, h('summary', null, e.type === 'shape' ? 'Fill' : 'Background'), inner));
      }
      props.replaceChildren(...out, behaviour());
    }

    function textProps(e, { set, lab, num, col, chk, pick }) {
      const box = h('div', { class: 'rich', contentEditable: 'plaintext-only', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Text', spellcheck: false });
      // Dark lettering is edited on a light background.
      const dark = () => { let n = 0; for (const r of e.runs) { const c = parseInt(CG.style(e, r).color.slice(1), 16); n += r.text.length * ((c >> 16) * .299 + (c >> 8 & 255) * .587 + (c & 255) * .114 < 90 ? 1 : -1); } return n > 0; };
      const fill = () => { box.classList.toggle('paper', dark()); box.replaceChildren(...e.runs.map(r => { const s = CG.style(e, r); return h('span', { style: `font-family:"${s.font.replace(/["\\;]/g, '')}";font-weight:${s.bold ? 700 : 400};font-style:${s.italic ? 'italic' : 'normal'};text-decoration:${s.underline ? 'underline' : 'none'};color:${s.color}` }, r.text); })); };
      const offsets = () => { const s = getSelection(); if (!s.rangeCount || !box.contains(s.anchorNode)) return null; const r = s.getRangeAt(0), m = r.cloneRange(); m.selectNodeContents(box); m.setEnd(r.startContainer, r.startOffset); const a = m.toString().length; return [a, a + r.toString().length]; };
      const select = ([a, b]) => { const r = document.createRange(), w = document.createTreeWalker(box, NodeFilter.SHOW_TEXT); let o = 0, n, s0 = false; while ((n = w.nextNode())) { const l = n.length; if (!s0 && a <= o + l) { r.setStart(n, a - o); s0 = true; } if (s0 && b <= o + l) { r.setEnd(n, b - o); break; } o += l; } if (s0) { const s = getSelection(); s.removeAllRanges(); s.addRange(r); } };
      const at = () => { let o = 0; const p = range ? range[0] : 0; for (const r of e.runs) { o += r.text.length; if (p < o) return CG.style(e, r); } return CG.style(e, e.runs[e.runs.length - 1] || {}); };
      // Style the selected characters, or all of the text when nothing is selected.
      const apply = (key, v) => {
        snap(e.id + 'style' + key);
        if (range && range[1] > range[0]) e.runs = styleRuns(e.runs, range[0], range[1], { [key]: v });
        else { e[key] = v; e.runs = mergeRuns(e.runs.map(r => { const c = { ...r }; delete c[key]; return c; })); }
        fill(); if (range && key !== 'size' && key !== 'color' && key !== 'font') { box.focus(); select(range); } bar(); paint();
      };
      box.addEventListener('input', () => { snap(e.id + 'text'); const t = box.innerText.replace(/\r/g, ''); e.runs = retext(e.runs, box.textContent === '' ? '' : box.textContent.length === t.length ? t : box.textContent); paint(); });
      const track = () => { const r = offsets(); if (r) { range = r; bar(); } };
      box.addEventListener('keyup', track); box.addEventListener('pointerup', () => setTimeout(track)); box.addEventListener('blur', () => { const r = offsets(); if (r) range = r; });
      box.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.ctrlKey && 'biu'.includes(ev.key.toLowerCase())) { ev.preventDefault(); track(); const p = { b: 'bold', i: 'italic', u: 'underline' }[ev.key.toLowerCase()]; apply(p, !at()[p]); } });
      const tools = h('div', { class: 'in', style: 'display:grid;gap:6px' });
      const bar = () => {
        if (tools.contains(document.activeElement) && document.activeElement.tagName !== 'BUTTON') return;
        const s = at(), tog = (key, t, n) => h('button', { class: s[key] ? 'on' : '', 'aria-pressed': String(!!s[key]), title: n, onpointerdown: ev => ev.preventDefault(), onclick: () => apply(key, !at()[key]) }, t);
        const fonts = fontList || FONTS, fs = fonts.includes(s.font) ? fonts : [s.font, ...fonts];
        tools.replaceChildren(h('div', { class: 'row' }, h('select', { 'aria-label': 'Font', class: 'grow', onchange: ev => apply('font', ev.target.value) }, fs.map(f => h('option', { selected: f === s.font }, f))),
          h('input', { type: 'number', min: 6, max: 600, value: s.size, 'aria-label': 'Font size', style: 'width:70px', onchange: ev => { if (+ev.target.value >= 6) apply('size', Math.min(600, +ev.target.value)); } }),
          h('input', { type: 'color', value: s.color, 'aria-label': 'Text color', oninput: ev => apply('color', ev.target.value) })),
        h('div', { class: 'fmt' }, tog('bold', h('b', null, 'B'), 'Bold'), tog('italic', h('i', null, 'I'), 'Italic'), tog('underline', h('u', null, 'U'), 'Underline'),
          ['left', 'center', 'right'].map(a => h('button', { class: (e.align || 'left') === a && e.type === 'text' ? 'on' : '', hidden: e.type !== 'text', style: e.type !== 'text' ? 'display:none' : '', onclick: () => { set(e, 'align', a); bar(); } }, a[0].toUpperCase() + a.slice(1)))),
        h('small', { class: 'dim' }, range && range[1] > range[0] ? 'Styling the selected characters' : 'Styling all of the text. Select characters to style part of it.'));
      };
      fill(); bar(); loadFonts().then(bar);
      e.stroke = e.stroke || { width: 0, color: '#000000' }; e.shadow = e.shadow || {}; e.gradient = e.gradient || { on: false, color: '#8a8f98' };
      const tokens = { time: 'Time hh:mm:ss', 'time-short': 'Time hh:mm', time12: 'Time with AM/PM', weekday: 'Day name', date: 'Date', now: 'Now playing', next: 'Up next', remaining: 'Time left', channel: 'Channel', line1: 'Title, line 1', line2: 'Title, line 2', line3: 'Title, line 3', 'next-programme': 'Next programme (skips ads)', 'next-programme-time': 'Start of next programme', programmes: 'List of coming programmes' };
      return h('div', { class: 'in', style: 'display:grid;gap:8px' }, h('h3', null, 'Text'), tools, box,
        lab('Insert live value', h('select', { onchange: ev => { const v = ev.target.value; ev.target.value = ''; if (!v) return; snap(); const p = range ? range[1] : runText(e.runs).length, t = runText(e.runs); e.runs = retext(e.runs, `${t.slice(0, p)}{${v}}${t.slice(p)}`); range = null; fill(); paint(); } }, h('option', { value: '' }, 'Choose…'), Object.entries(tokens).map(([v, n]) => h('option', { value: v }, n)))),
        h('div', { class: 'grid4' }, num('Letters', e, 'spacing', { step: .5 }), e.type === 'text' && num('Lines', e, 'lineHeight', { step: .05, min: .5, def: 1.15 }), e.type === 'text' && num('Padding', e, 'padding', { min: 0 }), e.type === 'text' && pick('Vertical', e, 'valign', [['middle', 'Middle'], ['top', 'Top'], ['bottom', 'Bottom']])),
        h('details', { open: e.stroke.width > 0 || e.shadow.on || e.gradient.on }, h('summary', null, 'Outline, shadow and gradient'), h('div', { class: 'in' },
          h('div', { class: 'grid2' }, num('Outline', e.stroke, 'width', { min: 0, max: 60 }), col('Outline color', e.stroke, 'color', '#000000')), chk('Shadow', e.shadow, 'on'),
          e.shadow.on && h('div', { class: 'grid4' }, col('Color', e.shadow, 'color', '#000000'), num('Blur', e.shadow, 'blur', { min: 0, max: 100 }), num('X', e.shadow, 'x'), num('Y', e.shadow, 'y')),
          chk('Gradient text', e.gradient, 'on'), e.gradient.on && col('Bottom color', e.gradient, 'color'))));
    }
    function behaviour() {
      const f = (t, c) => h('label', { class: 'field' }, h('span', null, t), c), n = (key, d) => h('input', { type: 'number', min: 0, step: .1, value: g[key] ?? d, oninput: ev => { g[key] = Math.max(0, +ev.target.value || 0); } });
      const when = (type, key) => h('input', { type, value: g[key] || '', onchange: ev => { g[key] = ev.target.value; } });
      return h('details', { open: !cur() }, h('summary', null, 'When it shows'), h('div', { class: 'in' },
        f('Show', h('select', { onchange: ev => { g.trigger = ['manual', 'always', 'clip', 'end', 'timed', 'emergency'][ev.target.selectedIndex]; side(); } }, [['manual', 'When I switch it on'], ['always', 'Always'], ['clip', 'At the start of each clip'], ['end', 'Before the end of each programme'], ['timed', 'At set times, again and again'], ['emergency', 'In an emergency: standby, or nothing to show']].map(([v, t]) => h('option', { selected: (g.trigger || 'manual') === v }, t)))),
        g.trigger === 'clip' && h('div', { class: 'grid2' }, f('Seconds after start', n('delay', 0)), f('Stays for seconds', n('show', 8))),
        g.trigger === 'end' && h('div', { class: 'grid2' }, f('Seconds before the end', n('before', 60)), f('Stays for seconds', n('show', 8))),
        (g.trigger === 'clip' || g.trigger === 'end') && f('Only on items of at least this many minutes', n('minLength', 0)),
        g.trigger === 'timed' && [h('div', { class: 'grid2' }, f('From (empty: midnight)', when('time', 'from')), f('Until (empty: midnight)', when('time', 'to')), f('Every so many minutes (0: all the time)', n('every', 0)), f('Stays for seconds', n('show', 8)), f('First date', when('date', 'fromDate')), f('Last date', when('date', 'toDate'))),
          h('div', { class: 'field' }, h('span', null, 'Days (none ticked means every day)'), h('div', { class: 'days' }, ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((t, i) => h('label', null, h('input', { type: 'checkbox', checked: !!g.days?.includes(i), onchange: ev => { g.days = ev.target.checked ? [...(g.days || []), i] : g.days.filter(x => x !== i); } }), t))))],
        f('Fade seconds', n('fade', .4)), h('label', { class: 'field check' }, h('input', { type: 'checkbox', checked: !!g.hideInAds, onchange: ev => { g.hideInAds = ev.target.checked; } }), h('span', null, 'Hide during ads'))));
    }
    const all = () => { side(); paint(); };
    const name = h('input', { class: 'name', value: g.name, 'aria-label': 'Graphic name', oninput: ev => { g.name = ev.target.value; } });
    const pic = async () => { const p = await call('media:pick', true); if (p) add(el.image(W, H, p)); };
    const calendar = h('select', { class: 'calendar', 'aria-label': 'Add clock or day name',
      title: 'Uses the local time on this PC', onchange: ev => {
        const choice = ev.target.value;
        ev.target.value = '';
        if (choice) add(...calendarLayers(W, H, choice, g.elements));
      } }, h('option', { value: '' }, 'Add clock / day'), h('option', { value: 'clock' }, 'Clock'),
      h('option', { value: 'day' }, 'Day name'), h('option', { value: 'both' }, 'Clock and day name'));
    const d = modal(h('div', { class: 'ed' }, h('div', { class: 'bar2' }, name, h('button', { onclick: () => add(el.text(W, H)) }, 'Add text'), h('button', { onclick: pic }, 'Add picture'), h('button', { onclick: () => add(el.shape(W, H)) }, 'Add shape'), h('button', { onclick: () => add(el.ticker(W, H)) }, 'Add ticker'),
      calendar, h('button', { onclick: () => step(undo, redo) }, 'Undo'), h('button', { onclick: () => step(redo, undo) }, 'Redo'), h('span', { class: 'grow' }), h('button', { onclick: () => d.close() }, 'Cancel'), h('button', { class: 'primary', onclick: () => { g.name = g.name.trim() || 'Graphic'; result = g; d.close(); } }, 'Save graphic')), layers, stage, props), 'editor');
    d.addEventListener('keydown', ev => {
      const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(ev.target.tagName) || ev.target.isContentEditable;
      if (ev.ctrlKey && /^[zy]$/i.test(ev.key) && !typing) { ev.preventDefault(); /y/i.test(ev.key) || ev.shiftKey ? step(redo, undo) : step(undo, redo); }
      if (typing || !cur()) return;
      const m = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key];
      if (m && ev.target === cv) { ev.preventDefault(); snap('nudge'); const q = ev.shiftKey ? 10 : 1; cur().x += m[0] * q; cur().y += m[1] * q; all(); }
      else if (ev.key === 'Delete') del(); else if (ev.ctrlKey && ev.key.toLowerCase() === 'd') { ev.preventDefault(); dup(); }
    });
    const ro = new ResizeObserver(fit); ro.observe(stage);
    const tick = setInterval(paint, 1000);
    d.addEventListener('close', () => { ro.disconnect(); clearInterval(tick); done(result); });
    g.elements.forEach(load); all();
  });
}
if (typeof module !== 'undefined') module.exports = { styleRuns, retext, mergeRuns };
