'use strict';
// Graphics at set moments of one clip, placed by hand: drag one onto the timeline, slide it, or stretch its ends.
// Saved on the item as clipGraphics: [{id, graphic, title, at, seconds}], with `at` in the time of the file, so a new trim does not move them.
const LEAST = .2, NEW = 8;
const clipGraphicState = (e, graphics) => {
  const g = graphics.find(x => x.id === e.graphic), t = g && g.titles?.find(x => x.id === e.title);
  return { g, t, lost: !g ? 'This graphic is not on this channel' : e.title && !t ? 'Its title was removed' : '', name: !g ? 'Missing graphic' : g.name + (t ? ' · ' + titleText(t) : '') };
};
function clipGraphicsBadge(i, c) {
  const list = i.clipGraphics || []; if (!list.length || i.graphicsOverride === false) return null;
  const all = list.map(e => ({ e, ...clipGraphicState(e, c.graphics) })), lost = all.some(x => x.lost);
  return h('span', { class: 'cc' + (lost ? ' lost' : ''), title: all.map(x => `${fineTime(x.e.at)}  ${x.name}${x.lost ? ': ' + x.lost : ''}`).join('\n') }, `GFX ×${list.length}${lost ? ' !' : ''}`);
}
// `o` is the clip's side: {length, from, to, at, seek, step, zone}. from and to are the parts that play, zone() is what else takes a drop.
function clipGraphics(v, graphics, o) {
  const usable = graphics.filter(g => g.trigger !== 'emergency'), blocks = new Map();
  let picked = null, wrong = '', open = null;
  const list = () => v.clipGraphics || [], find = id => list().find(e => e.id === id), round = x => +x.toFixed(3);
  const save = l => { v.clipGraphics = l.length ? l : undefined; };
  const fit = (at, seconds) => { const lo = o.from(), hi = o.to(), s = Math.min(Math.max(LEAST, seconds), hi - lo); return { at: round(Math.max(lo, Math.min(at, hi - s))), seconds: round(s) }; };
  const change = (id, x) => { save(list().map(e => e.id === id ? { ...e, ...x } : e)); draw(); };
  const pick = id => { if (picked !== id) { picked = id; wrong = ''; } draw(); };
  const add = (g, t) => { const e = { id: uid(), graphic: g.id, ...(g.titles?.length ? { title: g.titles[0].id } : {}), ...fit(t, NEW) }; save([...list(), e]); picked = e.id; wrong = ''; draw(); blocks.get(e.id).focus({ preventScroll: true }); o.seek(e.at); };
  const remove = id => { save(list().filter(e => e.id !== id)); if (picked === id) { picked = null; wrong = ''; } draw(); };
  const head = h('i', { class: 'head' }), ghost = h('i', { class: 'gdrop', hidden: true }), track = h('div', { class: 'gtrack', role: 'group', 'aria-label': 'Graphics in this clip' }, ghost, o.still ? null : head);
  const chips = h('div', { class: 'gchips' }), edit = h('div', { class: 'gedit' }), el = h('div', { class: 'gfx' }, track, h('div', { class: 'gbar' }, h('b', null, 'Graphics'), chips, edit));
  const width = () => track.getBoundingClientRect().width, near = () => 7 / (width() || 1) * o.length();
  const timeAt = x => { const r = track.getBoundingClientRect(); return Math.max(0, Math.min(1, (x - r.left) / r.width)) * o.length(); };
  // Sticks to the start and end of the clip and to where the picture was when the drag began.
  const stick = (t, marks) => { const m = marks.reduce((a, b) => Math.abs(b - t) < Math.abs(a - t) ? b : a); return Math.abs(m - t) < near() ? m : t; };

  // ---------- on the timeline ----------
  function hold(e, id) {
    if (e.button) return; e.preventDefault(); e.stopPropagation();
    const was = find(id), part = e.target.dataset.end || '', x0 = e.clientX, end = was.at + was.seconds, marks = [o.from(), o.to(), o.at()]; let moved = false;
    pick(id); blocks.get(id).focus({ preventScroll: true });
    const move = m => {
      if (!moved && Math.abs(m.clientX - x0) < 3) return; moved = true;
      const d = (m.clientX - x0) / width() * o.length(); let x;
      if (part === 'a') { const at = Math.max(o.from(), Math.min(stick(was.at + d, marks), end - LEAST)); x = { at: round(at), seconds: round(end - at) }; }
      else if (part === 'b') { const to = Math.min(o.to(), Math.max(stick(end + d, marks), was.at + LEAST)); x = { seconds: round(Math.max(LEAST, to - was.at)) }; }
      else { const a = stick(was.at + d, marks), b = stick(end + d, marks); x = fit(a !== was.at + d || b === end + d ? a : b - was.seconds, was.seconds); }
      wrong = ''; change(id, x); o.seek(part === 'b' ? was.at + x.seconds : x.at);
    };
    const done = () => { track.removeEventListener('pointermove', move); track.classList.remove('moving'); if (!moved) o.seek(was.at); };
    track.setPointerCapture(e.pointerId); track.classList.add('moving'); track.addEventListener('pointermove', move); track.addEventListener('lostpointercapture', done, { once: true });
  }
  function keys(e, id) {
    const x = find(id), n = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key] * (e.shiftKey ? 1 : o.step);
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); return remove(id); }
    if (!n) return; e.preventDefault(); wrong = '';
    if (e.altKey) { change(id, { seconds: round(Math.max(LEAST, Math.min(x.seconds + n, o.to() - x.at))) }); o.seek(x.at + find(id).seconds); } else { change(id, fit(x.at + n, x.seconds)); o.seek(find(id).at); }
  }
  const block = id => h('div', { class: 'gblock', tabindex: 0, role: 'slider', onpointerdown: e => hold(e, id), onfocus: () => pick(id), onkeydown: e => keys(e, id) }, h('i', { 'data-end': 'a' }), h('span'), h('i', { 'data-end': 'b' }));
  // Graphics that share a moment are drawn above each other.
  function lanes(l) { const ends = [], on = new Map(); for (const e of [...l].sort((a, b) => a.at - b.at)) { let n = ends.findIndex(t => t <= e.at); if (n < 0) n = ends.length; ends[n] = e.at + e.seconds; on.set(e.id, n); } return { on, n: Math.max(1, ends.length) }; }
  function draw() {
    const D = o.length() || 1, l = list(), { on, n } = lanes(l), pc = t => Math.max(0, Math.min(1, t / D)) * 100, w = width();
    for (const [id, b] of blocks) if (!find(id)) { b.remove(); blocks.delete(id); }
    for (const e of l) {
      let b = blocks.get(e.id); if (!b) { blocks.set(e.id, b = block(e.id)); track.append(b); }
      const s = clipGraphicState(e, graphics), out = e.at >= o.to() || e.at + e.seconds <= o.from();
      b.style.left = pc(e.at) + '%'; b.style.width = pc(e.at + e.seconds) - pc(e.at) + '%'; b.style.top = on.get(e.id) / n * 100 + '%'; b.style.height = 100 / n + '%';
      b.className = 'gblock' + (e.id === picked ? ' on' : '') + (out ? ' out' : '') + (s.lost ? ' lost' : '') + (w && e.seconds / D * w < 34 ? ' tiny' : '');
      b.children[1].textContent = s.name; b.title = `${s.name}\n${fineTime(e.at)}, for ${+e.seconds.toFixed(2)} s${out ? '\nOutside the part that plays' : ''}${s.lost ? '\n' + s.lost : ''}\nDrag to move, drag an end to change its length`;
      b.setAttribute('aria-label', s.name); b.setAttribute('aria-valuemin', o.from().toFixed(2)); b.setAttribute('aria-valuemax', o.to().toFixed(2)); b.setAttribute('aria-valuenow', e.at.toFixed(2)); b.setAttribute('aria-valuetext', `${fineTime(e.at)}, for ${+e.seconds.toFixed(2)} seconds`);
    }
    move(); fields(); o.changed?.();
  }
  const move = () => { head.style.left = o.at() / (o.length() || 1) * 100 + '%'; };

  // ---------- the chosen one ----------
  let atBox, forBox;
  function fields() {
    const e = find(picked), s = e && clipGraphicState(e, graphics), key = e ? [e.id, s.name, e.title].join() : `none ${list().length ? 1 : 0} ${v.graphicsOverride === false}`;
    if (open !== key) {
      open = key;
      if (!e) edit.replaceChildren(h('span', { class: 'dim' }, v.graphicsOverride === false ? 'Graphics are turned off for this clip, so these stay hidden.' : !usable.length ? 'Add a graphic in Sections → Graphics first.' : list().length ? 'Click a graphic above to change it.' : 'Drag a graphic to the moment it should appear, or click it to use the picture shown.'));
      else {
        const id = e.id, titles = s.g?.titles || [], opts = [...(e.title && !s.t ? [[e.title, 'Title removed']] : []), ...titles.map(t => [t.id, titleText(t)])];
        atBox = h('input', { class: 'num', 'aria-label': 'Appears at', spellcheck: false, autocomplete: 'off', oninput: x => { const t = parseDur(x.target.value), ok = Number.isFinite(t) && t >= o.from() - .005 && t < o.to(); wrong = ok ? '' : `Appears at: use a time from ${fineTime(o.from())} to ${fineTime(o.to())}`; if (ok) { const c = find(id); change(id, { at: round(t), seconds: round(Math.max(LEAST, Math.min(c.seconds, o.to() - t))) }); o.seek(t); } } });
        forBox = h('input', { class: 'num short', type: 'number', step: 'any', 'aria-label': 'Stays for, in seconds', oninput: x => { const t = +x.target.value, ok = x.target.value !== '' && t >= LEAST; wrong = ok ? '' : `Stays for: use ${LEAST} seconds or more`; if (ok) change(id, { seconds: round(Math.max(LEAST, Math.min(t, o.to() - find(id).at))) }); }, onchange: () => { if (!wrong) forBox.value = +find(id).seconds.toFixed(2); } });
        edit.replaceChildren(...[s.g && opts.length ? h('select', { 'aria-label': 'Title', onchange: x => change(id, { title: opts[x.target.selectedIndex][0] }) }, opts.map(([k, t]) => h('option', { selected: k === e.title }, t))) : h('span', { class: s.lost ? 'warn' : '' }, s.lost || s.name),
          h('label', null, 'Appears at', atBox), o.still ? null : h('button', { type: 'button', title: 'Use the place shown in the picture', onclick: () => { wrong = ''; change(id, fit(o.at(), find(id).seconds)); } }, 'Here'),
          h('label', null, 'for', forBox, 's'), h('button', { type: 'button', class: 'quiet', onclick: () => remove(id) }, 'Remove graphic')].filter(Boolean));
      }
    }
    if (!e) return;
    if (document.activeElement !== atBox) atBox.value = fineTime(e.at); if (document.activeElement !== forBox) forBox.value = +e.seconds.toFixed(2);
  }

  // ---------- dragging one in ----------
  const over = m => [track, ...(o.zone ? o.zone() : [])].some(x => { const r = x.getBoundingClientRect(); return m.clientX >= r.left - 14 && m.clientX <= r.right + 14 && m.clientY >= r.top && m.clientY <= r.bottom; });
  chips.append(...usable.map(g => {
    let moved = false;
    const chip = h('button', { type: 'button', class: 'gchip', 'data-graphic': g.id, title: `${g.name}\nDrag it to the timeline, or click to add it at the picture shown`,
      onclick: e => { if (moved && e.detail) { moved = false; return; } if (o.length() > 0) add(g, o.at()); },
      onpointerdown: e => {
        if (e.button || !(o.length() > 0)) return; moved = false;
        const x0 = e.clientX, y0 = e.clientY, marks = [o.from(), o.to(), o.at()], tag = h('div', { class: 'gtag' }, g.name); let to = null;
        const drag = m => {
          if (!moved && Math.hypot(m.clientX - x0, m.clientY - y0) < 5) return;
          if (!moved) { moved = true; (chip.closest('dialog') || document.body).append(tag); track.classList.add('want'); }
          tag.style.left = m.clientX + 12 + 'px'; tag.style.top = m.clientY + 10 + 'px';
          to = over(m) ? fit(stick(timeAt(m.clientX), marks), NEW) : null; ghost.hidden = !to;
          if (to) { ghost.style.left = to.at / o.length() * 100 + '%'; ghost.style.width = to.seconds / o.length() * 100 + '%'; tag.textContent = `${g.name}  ${fineTime(to.at)}`; o.seek(to.at); } else tag.textContent = g.name;
        };
        const end = () => { for (const [n, f] of [['pointermove', drag], ['pointerup', drop], ['pointercancel', end], ['lostpointercapture', end]]) chip.removeEventListener(n, f); tag.remove(); ghost.hidden = true; track.classList.remove('want'); };
        const drop = () => { const t = to; end(); if (moved && t) add(g, t.at); };
        chip.setPointerCapture(e.pointerId); chip.addEventListener('pointermove', drag); chip.addEventListener('pointerup', drop); chip.addEventListener('pointercancel', end); chip.addEventListener('lostpointercapture', end);
      } }, g.name);
    return chip;
  }));
  return { el, draw, move, check: () => wrong };
}
// For a picture or a live input: only the timeline, as long as the item stays on air.
function stillGraphics(v, graphics) {
  const D = () => v.duration > 0 ? v.duration : 0, times = h('div', { class: 'gtimes dim num' });
  const g = clipGraphics(v, graphics, { still: true, length: D, from: () => 0, to: D, at: () => 0, seek() {}, step: .1 });
  g.el.prepend(times);
  const refresh = () => { times.replaceChildren(h('span', null, '00:00'), h('span', null, D() ? dur(D()) : 'Set a length first')); g.draw(); };
  return { el: g.el, refresh, check: g.check, close() {} };
}
// The graphics as viewers will see them, drawn over the picture in the Edit sheet by the on-air drawing code.
// Placed ones, and those that show on every clip or at its start. Graphics that need the clock or the schedule are left out.
function graphicsOver(v, c, o) {
  const cv = h('canvas', { class: 'over', 'aria-hidden': 'true' }), images = new Map(), { width: W, height: H } = c.format;
  let shown = [];
  const load = async src => { if (!src || images.has(src)) return; images.set(src, null); const b = await api.call('image:read', src).catch(() => null); if (b) try { images.set(src, await createImageBitmap(new Blob([b]))); o.redraw(); } catch { /* not a picture */ } };
  // When it is on: {from, to, title} in the time of the file.
  function span(g, t) {
    const all = { from: -Infinity, to: Infinity }, own = v.graphicsOverride;
    if (own === false || own?.[g.id] === false || g.trigger === 'emergency') return null;
    if (own?.[g.id] === true) return all;
    const fade = o.playing() ? g.fade ?? .4 : 0;
    const near = (v.clipGraphics || []).filter(e => e.graphic === g.id && t >= e.at && t < e.at + e.seconds + fade && (!e.title || g.titles?.some(x => x.id === e.title)));
    if (near.length) { const e = near.reduce((a, b) => b.at >= a.at ? b : a); return { from: e.at, to: e.at + e.seconds, title: e.title }; }
    if (g.hideInAds && v.isAd) return null;
    if (g.trigger === 'always') return all;
    if (g.trigger === 'clip' && o.to() - o.from() >= (g.minLength || 0) * 60) { const from = o.from() + (g.delay || 0), to = from + (g.show || 8); if (t >= from && t < to + fade) return { from, to }; }
    return null;
  }
  function draw(t) {
    const r = cv.getBoundingClientRect(), k = Math.min(r.width / W, r.height / H) * devicePixelRatio; if (!(k > 0)) return;
    const w = Math.round(W * k), hh = Math.round(H * k); if (cv.width !== w || cv.height !== hh) { cv.width = w; cv.height = hh; }
    const x = cv.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, w, hh); shown = [];
    for (const g of c.graphics) {
      const s = span(g, t); if (!s) continue;
      const f = Math.max(.001, g.fade ?? .4), level = !o.playing() ? 1 : Math.max(0, Math.min(1, t < s.to ? (t - s.from) / f : 1 - (t - s.to) / f)); if (!level) continue;
      const title = g.titles?.find(e => s.title ? e.id === s.title : true), data = { date: new Date(), channel: c.name, now: v.title, next: '', remaining: Math.max(0, o.to() - t), programmes: [], line1: '', line2: '', line3: '', ...title };
      shown.push(g.id);
      for (const e of g.elements) {
        if (e.hidden) continue; if (e.type === 'image') load(e.src);
        x.setTransform(k, 0, 0, k, 0, 0); x.globalAlpha = level * (e.opacity ?? 1);
        if (e.type !== 'ticker') { CG.draw(x, e, data, images, k); continue; }
        CG.draw(x, { ...e, type: 'shape' }, data, images, k);
        const lay = CG.layout(x, e, data, Infinity), step = lay.w + (e.gap ?? 200), run = (t - (s.from > 0 ? s.from : o.from())) * (e.speed || 150) - e.w;
        x.save(); x.beginPath(); x.rect(e.x, e.y, e.w, e.h); x.clip();
        for (let n = Math.max(0, Math.floor(run / step)); lay.w && run - n * step >= -e.w; n++) { const lead = run - n * step; CG.paintLines(x, { ...e, align: 'left' }, lay, e.direction === 'right' ? e.x + e.w - lay.w + lead : e.x - lead, e.y + (e.h - lay.h) / 2, lay.w, k); }
        x.restore();
      }
    }
    cv.dataset.shown = shown.join(' ');
  }
  return { el: cv, draw, ratio: `${W}/${H}`, width: W / H };
}
