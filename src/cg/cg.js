'use strict';
// Hidden window: turns on-air graphics into pictures and sends them to the channel engines.
const channels = new Map();
const latest = new Map();                                      // kept while nothing is shown, so a graphic starts with the right text
const images = new Map();
const files = new Map();
const canvas = new OffscreenCanvas(16, 16);
const even = (v, up) => (up ? Math.ceil(v / 2) : Math.floor(v / 2)) * 2;

function grab(x, y, w, h, paint) {
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.translate(-x, -y); ctx.still = false;
  paint(ctx);
  return new Uint8Array(ctx.getImageData(0, 0, w, h).data.buffer);
}
function staticLayer(el, order, f, data) {
  const st = el.stroke || {}, sh = el.shadow || {}, bx = el.box || {};
  const m = 4 + (st.width || 0) + (sh.on ? (sh.blur || 0) * 1.5 + Math.max(Math.abs(sh.x || 0), Math.abs(sh.y || 0)) : 0) + (bx.on ? bx.border || 0 : 0) + (el.type === 'text' ? 0.3 * (el.size || 48) : 0);
  let x0 = el.x - m, y0 = el.y - m, x1 = el.x + el.w + m, y1 = el.y + el.h + m;
  if (el.type === 'text') {                                  // text may be taller than its box
    const ctx = canvas.getContext('2d', { willReadFrequently: true }), lay = CG.layout(ctx, el, data, Math.max(1, el.w - 2 * (el.padding || 0))), over = Math.max(0, lay.h - el.h);
    y0 -= over; y1 += over;
  }
  if (el.rotation) {
    const cx = el.x + el.w / 2, cy = el.y + el.h / 2, r = Math.hypot(x1 - x0, y1 - y0) / 2;
    x0 = cx - r; x1 = cx + r; y0 = cy - r; y1 = cy + r;
  }
  x0 = even(Math.max(0, x0)); y0 = even(Math.max(0, y0)); x1 = even(Math.min(f.width, x1), true); y1 = even(Math.min(f.height, y1), true);
  if (x1 <= x0 || y1 <= y0) return null;
  const w = x1 - x0, h = y1 - y0;
  return { kind: 'static', order, opacity: el.opacity ?? 1, x: x0, y: y0, w, h, rgba: grab(x0, y0, w, h, c => CG.draw(c, el, data, images)) };
}
function tickerLayers(el, order, f, data) {
  const x = even(Math.max(0, el.x)), y = even(Math.max(0, el.y)), h = even(Math.min(el.h, f.height - y)), cw = even(Math.min(el.w, f.width - x));
  if (h <= 0 || cw <= 0) return [null, null];
  const bg = el.box && el.box.on ? staticLayer({ ...el, type: 'shape' }, order, f, data) : null;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const lay = CG.layout(ctx, el, data, Infinity), m = 8 + (el.stroke ? el.stroke.width || 0 : 0);
  const w = Math.min(120000, even(lay.w + 2 * m, true));
  const out = new Uint8Array(w * h * 4), STEP = 8192;           // canvases have a width limit
  for (let o = 0; o < w; o += STEP) {
    const pw = Math.min(STEP, w - o);
    const part = grab(o, 0, pw, h, c => CG.paintLines(c, { ...el, align: 'left' }, lay, m, (h - lay.h) / 2, w));
    for (let j = 0; j < h; j++) out.set(part.subarray(j * pw * 4, (j + 1) * pw * 4), (j * w + o) * 4);
  }
  return [bg, { kind: 'ticker', order: order + 0.5, opacity: el.opacity ?? 1, x, y, w, h, rgba: out, clip: { x, y, w: cw, h }, speed: el.speed || 150, gap: even(el.gap ?? 200), rightward: el.direction === 'right' }];
}
async function image(path, channel) {
  if (!path || images.has(path)) return;
  images.set(path, null);
  try { images.set(path, await createImageBitmap(new Blob([await cgApi.image(path)]))); }
  catch (e) { cgApi.error({ channel, text: `Picture "${path}" could not be loaded` }); setTimeout(() => images.delete(path), 10000); }
}
async function textFile(path, channel) {
  const c = files.get(path);
  if (c && Date.now() - c.at < 5000) return c.text;
  const entry = { at: Date.now(), text: c ? c.text : '' };
  files.set(path, entry);
  try { entry.text = (await cgApi.text(path)).split(/\r?\n/).map(s => s.trim()).filter(Boolean).join('   •   '); }
  catch (e) { if (!c) cgApi.error({ channel, text: `Ticker file "${path}" could not be read` }); }
  return entry.text;
}
async function render(ch, g, first) {
  const seen = g.seen, layers = [];
  const data = { ...ch.data, date: new Date(), channel: ch.name, ...g.def.values };
  if (ch.data.at) data.remaining = Math.max(0, (ch.data.remaining || 0) - (Date.now() - ch.data.at) / 1000);
  for (const [i, el0] of g.def.elements.entries()) {
    let el = el0;
    if (el.hidden) continue;
    if (el.type === 'image') await image(el.src, ch.id);
    if (el.type === 'ticker' && el.file) el = { ...el, runs: [{ text: await textFile(el.file, ch.id) }] };
    const key = CG.dynamicKey(el, data) + (el.type === 'image' ? !!images.get(el.src) : '');
    if (seen.get(el.id) === key) continue;
    seen.set(el.id, key);
    const made = el.type === 'ticker' ? tickerLayers(el, i, ch.format, data) : [staticLayer(el, i, ch.format, data)];
    made.forEach((l, n) => layers.push(l ? { ...l, id: `${el.id}#${n}` } : { id: `${el.id}#${n}`, empty: true }));
  }
  if (ch.graphics.get(g.def.id) !== g) return;                 // changed while loading
  if (first || layers.length) cgApi.sprites({ channel: ch.id, id: g.def.id, replace: first, layers });
}
async function work() {
  for (const ch of channels.values()) for (const g of ch.graphics.values()) {
    if (g.busy) continue;
    g.busy = true;
    try { await render(ch, g, !g.done); g.done = true; } catch (e) { cgApi.error({ channel: ch.id, text: `Graphic "${g.def.name}": ${e.message}` }); g.done = true; }
    g.busy = false;
  }
}
cgApi.onShow(({ id, name, format, graphics }) => {
  const ch = channels.get(id) || { id, data: latest.get(id) || {}, graphics: new Map() };
  Object.assign(ch, { name, format: format || ch.format });
  const next = new Map();
  for (const def of graphics) {
    const old = ch.graphics.get(def.id), sig = JSON.stringify([def.elements, def.values, format]);
    next.set(def.id, old && old.sig === sig ? old : { def, sig, seen: new Map(), done: false });
  }
  ch.graphics = next;
  if (next.size) channels.set(id, ch); else channels.delete(id);
  work();
});
// Captions: one picture per line of speech, sized to its text.
cgApi.onCaption(({ id, text, sig, style, format: f }) => {
  try {
    const size = Math.round(f.height * (style.size || 5) / 100), pad = Math.round(size * .32), outline = style.look === 'outline', wide = f.width > f.height;
    const el = { type: 'text', runs: [{ text }], size, bold: true, color: style.color || '#ffffff', align: 'center', valign: 'middle', lineHeight: 1.2, padding: pad,
      stroke: { width: outline ? Math.max(2, size * .07) : 0, color: '#000000' }, shadow: { on: outline, color: '#000000', alpha: .8, blur: size * .12, x: 0, y: size * .04 }, box: { on: !outline, color: '#000000', alpha: .72, radius: Math.round(size * .15) } };
    const ctx = canvas.getContext('2d', { willReadFrequently: true }), lay = CG.layout(ctx, el, {}, f.width * (wide ? .7 : .86));
    el.w = Math.ceil(lay.w) + 2 + 2 * pad; el.h = Math.ceil(lay.h) + pad; el.x = Math.round((f.width - el.w) / 2);
    const m = f.height * (style.margin ?? 8) / 100; el.y = Math.round(style.position === 'top' ? m : f.height - m - el.h);
    cgApi.sprites({ channel: id, caption: text, sig, layer: staticLayer(el, 0, f, {}) });
  } catch (e) { cgApi.error({ channel: id, text: `Captions: ${e.message}` }); }
});
cgApi.onData(({ id, ...d }) => { latest.set(id, d); const ch = channels.get(id); if (ch) ch.data = d; });
setInterval(work, 100);
