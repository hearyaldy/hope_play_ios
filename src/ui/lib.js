'use strict';
const uid = () => crypto.randomUUID();
const clone = o => structuredClone(o);
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k in e && !k.startsWith('aria') && k !== 'list' && k !== 'style') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(9).filter(k => k !== null && k !== undefined && k !== false));
  return e;
}
const dur = s => { s = Math.max(0, s || 0); const t = Math.round(s); return `${t >= 3600 ? Math.floor(t / 3600) + ':' : ''}${String(Math.floor(t / 60) % 60).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
const clockOf = t => new Date(t).toLocaleTimeString('en-GB');
const fineTime = s => { const x = Math.round(Math.max(0, s) * 100) / 100, m = Math.floor(x / 60); return `${m >= 60 ? Math.floor(m / 60) + ':' : ''}${String(m % 60).padStart(2, '0')}:${(x % 60).toFixed(2).padStart(5, '0')}`; };
const parseDur = s => { const p = String(s).trim().split(':').map(Number); return p.some(n => !isFinite(n) || n < 0) || p.length > 3 ? NaN : p.reduce((a, b) => a * 60 + b, 0); };

function toast(text, kind = '') {
  const t = h('div', { class: `toast ${kind}` }, text);
  document.getElementById('toasts').append(t);
  setTimeout(() => t.remove(), kind === 'error' ? 9000 : 4000);
}
async function call(name, arg) {
  try { return await api.call(name, arg); }
  catch (e) { toast(String(e.message).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 'error'); return undefined; }
}
function modal(content, cls = '') {
  const d = h('dialog', { class: cls }, content);
  document.body.append(d); d.addEventListener('close', () => d.remove()); d.showModal();
  return d;
}
function ask(title, text, yes = 'OK') {
  return new Promise(ok => {
    let r = false;
    const d = modal(h('div', { class: 'dlg' }, h('h2', null, title), h('p', null, text), h('div', { class: 'actions' },
      h('button', { onclick: () => d.close() }, 'Cancel'), h('button', { class: 'primary', onclick: () => { r = true; d.close(); } }, yes))));
    d.addEventListener('close', () => ok(r));
  });
}
// `extra(values)` may add {el, check, close} above the fields.
// fields: {key, label, type, options, hint, when(values), required, check(value, values)}
function formDialog(title, fields, value, { save = 'Save', remove, extra, cls } = {}) {
  return new Promise(ok => {
    const v = clone(value), more = extra ? extra(v) : null; let result = null;
    const boxes = h('div', { class: 'fields' }), error = h('p', { class: 'err', role: 'alert' });
    const rows = new Map();
    const refresh = () => { fields.forEach(f => { rows.get(f).hidden = !!(f.when && !f.when(v)); rows.get(f).style.display = f.when && !f.when(v) ? 'none' : ''; }); if (more?.refresh) more.refresh(); };
    const control = f => {
      const set = x => { v[f.key] = x; refresh(); };
      if (f.type === 'check') return h('input', { type: 'checkbox', checked: !!v[f.key], onchange: e => set(e.target.checked) });
      if (f.type === 'select') {
        const opts = f.options.map(o => Array.isArray(o) ? o : [o, o]);
        if (!opts.some(o => o[0] === v[f.key])) v[f.key] = opts.length ? opts[0][0] : '';
        return h('select', { onchange: e => set(opts[e.target.selectedIndex][0]) }, opts.map(([k, t]) => h('option', { selected: k === v[f.key] }, t)));
      }
      if (f.type === 'number') return h('input', { type: 'number', value: v[f.key] ?? '', min: f.min, max: f.max, step: f.step || 1, oninput: e => set(e.target.value === '' ? undefined : +e.target.value) });
      if (f.type === 'dur') return h('input', { value: v[f.key] ? dur(v[f.key]) : '', placeholder: f.placeholder || 'mm:ss', oninput: e => set(e.target.value.trim() === '' ? undefined : parseDur(e.target.value)) });
      if (f.type === 'days') { v[f.key] = v[f.key] || []; return h('div', { class: 'days' }, ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, i) => h('label', null, h('input', { type: 'checkbox', checked: v[f.key].includes(i), onchange: e => set(e.target.checked ? [...v[f.key], i] : v[f.key].filter(x => x !== i)) }), d))); }
      if (f.type === 'folder' || f.type === 'file') {
        const i = h('input', { value: v[f.key] || '', oninput: e => set(e.target.value) });
        return h('div', { class: 'row' }, i, h('button', { type: 'button', onclick: async () => { const p = await call(f.type === 'folder' ? 'pick:folder' : 'pick:file', f.filter); if (p) { i.value = p; set(p); } } }, 'Browse'));
      }
      const id = uid();
      return [h('input', { type: ['password', 'month', 'date'].includes(f.type) ? f.type : 'text', value: v[f.key] ?? '', placeholder: f.placeholder || '', list: f.suggest ? id : undefined, spellcheck: false, autocomplete: 'off', oninput: e => set(e.target.value) }),
        f.suggest && h('datalist', { id }, f.suggest.map(s => h('option', { value: s })))];
    };
    for (const f of fields) {
      const c = control(f), r = f.type === 'check' ? h('label', { class: 'field check' }, c, h('span', null, f.label)) : h(f.type === 'days' ? 'div' : 'label', { class: 'field' }, h('span', null, f.label), c, f.hint && h('small', null, f.hint));
      rows.set(f, r); boxes.append(r);
    }
    refresh();
    const form = h('form', { oninput: () => { error.textContent = ''; }, onsubmit: e => {
      e.preventDefault();
      for (const f of fields) {
        if (f.when && !f.when(v)) continue;
        const x = v[f.key], miss = f.required && (x === undefined || x === null || String(x).trim() === '');
        const m = miss ? `${f.label} is required` : f.type === 'dur' && Number.isNaN(x) ? `${f.label}: use mm:ss or hh:mm:ss` : f.check && f.check(x, v);
        if (m) { error.textContent = m; const t = rows.get(f).querySelector('input,select'); if (t) t.focus(); return; }
      }
      const w = more && more.check(); if (w) { error.textContent = w; return; }
      result = v; d.close();
    } }, h('h2', null, title), more && more.el, boxes, error, h('div', { class: 'actions' },
      remove && h('button', { type: 'button', class: 'left', onclick: () => { result = 'remove'; d.close(); } }, remove),
      h('button', { type: 'button', onclick: () => d.close() }, 'Cancel'), h('button', { class: 'primary' }, save)));
    const d = modal(form, cls);
    if (more?.refresh) more.refresh();
    d.addEventListener('close', () => { if (more) more.close(); ok(result); });
  });
}
const drawPreview = (canvas, m) => { if (!canvas) return; if (canvas.width !== m.w || canvas.height !== m.h) { canvas.width = m.w; canvas.height = m.h; } canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(m.rgba), m.w, m.h), 0, 0); };
