'use strict';
// Draws graphics elements on a canvas. Shared by the editor and the on-air renderer,
// so what you design is exactly what goes out.
const CG = (() => {
  const FONT = 'Segoe UI';
  const pad2 = n => String(Math.floor(n)).padStart(2, '0');
  const hms = s => { s = Math.max(0, Math.round(s)); return (s >= 3600 ? Math.floor(s / 3600) + ':' : '') + pad2(s / 60 % 60) + ':' + pad2(s % 60); };
  const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'long' });
  const short = t => { const d = new Date(t); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
  const TOKENS = {
    weekday: d => weekday.format(d.date),
    time: d => `${pad2(d.date.getHours())}:${pad2(d.date.getMinutes())}:${pad2(d.date.getSeconds())}`,
    'time-short': d => `${pad2(d.date.getHours())}:${pad2(d.date.getMinutes())}`,
    time12: d => d.date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
    date: d => d.date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }),
    now: d => d.now || '', next: d => d.next || '', remaining: d => hms(d.remaining || 0), channel: d => d.channel || '',
    line1: d => d.line1 || '', line2: d => d.line2 || '', line3: d => d.line3 || '',
    'next-programme': d => d.programmes?.[0]?.title || '', 'next-programme-time': d => d.programmes?.[0] ? short(d.programmes[0].at) : '',
    programmes: d => (d.programmes || []).map(p => short(p.at) + '  ' + p.title).join('\n')
  };
  const fill = (s, d) => String(s).replace(/\{([a-z0-9-]+)\}/g, (m, k) => TOKENS[k] ? TOKENS[k](d) : m);
  const rgba = (hex, a = 1) => { const n = parseInt(String(hex || '#000000').slice(1, 7), 16) || 0; return `rgba(${n >> 16},${n >> 8 & 255},${n & 255},${a})`; };

  const style = (el, r) => ({
    font: r.font || el.font || FONT, size: r.size || el.size || 48, bold: r.bold ?? el.bold, italic: r.italic ?? el.italic,
    underline: r.underline ?? el.underline, color: r.color || el.color || '#ffffff'
  });
  const cssFont = s => `${s.italic ? 'italic ' : ''}${s.bold ? '700' : '400'} ${s.size}px "${String(s.font).replace(/["\\]/g, '')}", "Segoe UI", sans-serif`;
  const same = (a, b) => a.font === b.font && a.size === b.size && a.bold === b.bold && a.italic === b.italic && a.underline === b.underline && a.color === b.color;
  const seg = new Intl.Segmenter(undefined, { granularity: 'word' });

  // Break styled runs into lines that fit `width` (Infinity for tickers).
  function layout(ctx, el, data, width) {
    ctx.letterSpacing = `${el.spacing || 0}px`;
    const lines = []; let line = { parts: [], w: 0 };
    const measure = (t, s) => { ctx.font = cssFont(s); return ctx.measureText(t).width; };
    const flush = () => { lines.push(line); line = { parts: [], w: 0 }; };
    for (const r of el.runs || []) {
      const s = style(el, r);
      fill(r.text, data).split('\n').forEach((chunk, i) => {
        if (i) { if (!line.parts.length) line.blank = s; flush(); }
        const bits = width === Infinity ? (chunk ? [chunk] : []) : Array.from(seg.segment(chunk), x => x.segment);
        for (const b of bits) {
          const w = measure(b, s);
          if (line.w + w > width + 0.5 && line.parts.length && b.trim()) flush();
          if (!line.parts.length && !b.trim() && lines.length && width !== Infinity) continue;
          const last = line.parts[line.parts.length - 1];
          if (last && same(last.s, s)) last.t += b; else line.parts.push({ t: b, s });
          line.w += w;
        }
      });
    }
    flush();
    const lh = el.lineHeight || 1.15;
    for (const l of lines) {
      const last = l.parts[l.parts.length - 1];
      if (last && width !== Infinity) last.t = last.t.replace(/\s+$/, '');
      l.w = 0; l.size = 0;
      for (const p of l.parts) { p.w = measure(p.t, p.s); l.w += p.w; l.size = Math.max(l.size, p.s.size); }
      if (!l.size) l.size = (l.blank || style(el, {})).size;
      l.h = l.size * lh;
    }
    return { lines, h: lines.reduce((a, l) => a + l.h, 0), w: Math.max(0, ...lines.map(l => l.w)) };
  }

  function paintLines(ctx, el, lay, x, y, width, k = 1) {
    const st = el.stroke || {}, sh = el.shadow || {};
    ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left'; ctx.lineJoin = 'round';
    ctx.letterSpacing = `${el.spacing || 0}px`;
    for (const pass of ['back', 'front']) {
      let cy = y;
      for (const l of lay.lines) {
        let cx = x + (el.align === 'center' ? (width - l.w) / 2 : el.align === 'right' ? width - l.w : 0);
        const base = cy + l.h / 2 + l.size * 0.34;
        for (const p of l.parts) {
          ctx.font = cssFont(p.s);
          const line = () => { if (p.s.underline) ctx.fillRect(cx, base + p.s.size * 0.12, p.w, Math.max(2, p.s.size * 0.06)); };
          if (pass === 'back') {
            if (sh.on) { ctx.shadowColor = rgba(sh.color, sh.alpha ?? 0.7); ctx.shadowBlur = (sh.blur || 0) * k; ctx.shadowOffsetX = (sh.x || 0) * k; ctx.shadowOffsetY = (sh.y || 0) * k; }
            if (st.width > 0) { ctx.strokeStyle = st.color || '#000000'; ctx.lineWidth = st.width * 2; ctx.strokeText(p.t, cx, base); }
            else if (sh.on) { ctx.fillStyle = p.s.color; ctx.fillText(p.t, cx, base); line(); }
            ctx.shadowColor = 'transparent';
          } else {
            if (el.gradient && el.gradient.on) { const g = ctx.createLinearGradient(0, base - p.s.size * 0.75, 0, base + p.s.size * 0.1); g.addColorStop(0, p.s.color); g.addColorStop(1, el.gradient.color || '#888888'); ctx.fillStyle = g; }
            else ctx.fillStyle = p.s.color;
            ctx.fillText(p.t, cx, base); line();
          }
          cx += p.w;
        }
        cy += l.h;
      }
    }
  }
  function box(ctx, el, b) {
    if (!b || !b.on) return;
    ctx.beginPath(); ctx.roundRect(el.x, el.y, el.w, el.h, Math.min(b.radius || 0, el.w / 2, el.h / 2));
    if (b.color2On) {
      const a = (b.angle || 0) * Math.PI / 180, cx = el.x + el.w / 2, cy = el.y + el.h / 2, r = Math.abs(el.w / 2 * Math.cos(a)) + Math.abs(el.h / 2 * Math.sin(a));
      const g = ctx.createLinearGradient(cx - Math.cos(a) * r, cy - Math.sin(a) * r, cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      g.addColorStop(0, rgba(b.color, b.alpha ?? 1)); g.addColorStop(1, rgba(b.color2, b.alpha2 ?? 1)); ctx.fillStyle = g;
    } else ctx.fillStyle = rgba(b.color, b.alpha ?? 1);
    ctx.fill();
    if (b.border > 0) { ctx.strokeStyle = b.borderColor || '#ffffff'; ctx.lineWidth = b.border; ctx.stroke(); }
  }
  // k: canvas pixels per design pixel, needed because canvas shadows ignore transforms.
  function draw(ctx, el, data, images, k = 1) {
    ctx.save();
    if (el.rotation) { const cx = el.x + el.w / 2, cy = el.y + el.h / 2; ctx.translate(cx, cy); ctx.rotate(el.rotation * Math.PI / 180); ctx.translate(-cx, -cy); }
    if (el.type === 'image') {
      const im = images.get(el.src);
      if (im) {
        if (el.radius) { ctx.beginPath(); ctx.roundRect(el.x, el.y, el.w, el.h, el.radius); ctx.clip(); }
        ctx.imageSmoothingQuality = 'high';
        if (el.fit === 'fill') ctx.drawImage(im, el.x, el.y, el.w, el.h);
        else {
          const s = (el.fit === 'cover' ? Math.max : Math.min)(el.w / im.width, el.h / im.height), w = im.width * s, h = im.height * s;
          ctx.beginPath(); ctx.rect(el.x, el.y, el.w, el.h); ctx.clip();
          ctx.drawImage(im, el.x + (el.w - w) / 2, el.y + (el.h - h) / 2, w, h);
        }
      }
    } else {
      box(ctx, el, el.box);
      if (el.type === 'text') {
        const p = el.padding || 0, w = Math.max(1, el.w - 2 * p), lay = layout(ctx, el, data, w);
        const free = el.h - 2 * p - lay.h, y = el.y + p + (el.valign === 'top' ? 0 : el.valign === 'bottom' ? free : free / 2);
        paintLines(ctx, el, lay, el.x + p, y, w, k);
      } else if (el.type === 'ticker' && ctx.still !== false) {
        ctx.beginPath(); ctx.rect(el.x, el.y, el.w, el.h); ctx.clip();
        const lay = layout(ctx, el, data, Infinity);
        paintLines(ctx, { ...el, align: 'left' }, lay, el.x + (el.padding || 0), el.y + (el.h - lay.h) / 2, el.w, k);
      }
    }
    ctx.restore();
  }
  // Everything visible on air that can change without the design changing.
  function dynamicKey(el, data) { return el.runs ? el.runs.map(r => fill(r.text, data)).join('\u0001') : ''; }

  return { draw, layout, paintLines, box, fill, dynamicKey, hms, rgba, TOKENS, FONT, cssFont, style };
})();
if (typeof module !== 'undefined') module.exports = CG;
