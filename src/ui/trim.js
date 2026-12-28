'use strict';
// The bottom sheet for a video or sound file: picture, frame strip, and handles for the start and end.
const fileUrl = p => { const s = p.replace(/\\/g, '/').split('/').map((x, i) => i === 0 && /^[a-z]:$/i.test(x) ? x : encodeURIComponent(x)).join('/'); return s.startsWith('//') ? 'file:' + s : 'file:///' + s; };
const rateOf = f => { const [a, b = 1] = String(f || '').split('/').map(Number), r = a / b; return r > 1 && r < 200 ? r : 25; };
function trimmer(i, v, channel) {
  const D = i.info.duration, step = 1 / rateOf(i.info.fps), least = Math.min(D, Math.max(step, .1)), pics = [];
  let a = Math.min(v.in || 0, D - least), b = Math.min(v.out || D, D), at = a, wrong = '', gfx = null, over = null, open = true, native = true, want = null, busy = false;
  const video = h('video', { preload: 'auto', playsInline: true }), still = h('img', { alt: '', hidden: true }), note = h('p', { class: 'dim', hidden: true });
  const shadeA = h('i', { class: 'shade' }), shadeB = h('i', { class: 'shade' }), keep = h('i', { class: 'keep' }), head = h('i', { class: 'head' }), strip = h('div', { class: 'strip' });
  const playText = h('span', null, 'Play'), len = h('b', { class: 'num' }), here = h('span', { class: 'dim num' });
  // Show the picture at a time. While one is loading only the newest request is kept.
  async function show(t) {
    want = Math.max(0, Math.min(t, D - step)); if (busy) return; busy = true;
    while (want !== null && open) {
      const x = want; want = null;
      if (native) { if (Math.abs(video.currentTime - x) > .001) await new Promise(ok => { const f = () => { clearTimeout(k); video.removeEventListener('seeked', f); ok(); }, k = setTimeout(f, 1500); video.addEventListener('seeked', f); video.currentTime = x; }); }
      else if (i.info.hasVideo) await frame(x, 360, still);
    }
    busy = false;
  }
  async function frame(t, height, img) {
    const d = await api.call('media:frame', { path: i.path, at: t, height }).catch(() => null);
    if (!d || !d.length || !open) return false;
    const u = URL.createObjectURL(new Blob([d], { type: 'image/jpeg' })); if (img.src) URL.revokeObjectURL(img.src); img.src = u; return true;
  }
  const pc = t => `${t / D * 100}%`;
  function draw() {
    shadeA.style.width = pc(a); shadeB.style.left = pc(b); shadeB.style.width = pc(D - b); keep.style.left = pc(a); keep.style.width = pc(b - a);
    head.style.left = pc(at); here.textContent = `At ${fineTime(at)}`; gfx?.move(); over?.draw(at); len.textContent = `Plays for ${fineTime(b - a)}`;
    for (const [e, t, lo, hi] of [[left, a, 0, b - least], [right, b, a + least, D]]) { e.style.left = pc(t); e.setAttribute('aria-valuenow', t.toFixed(2)); e.setAttribute('aria-valuemin', lo.toFixed(2)); e.setAttribute('aria-valuemax', hi.toFixed(2)); e.setAttribute('aria-valuetext', fineTime(t)); }
    if (document.activeElement !== boxA) boxA.value = fineTime(a); if (document.activeElement !== boxB) boxB.value = fineTime(b);
  }
  // Saved as empty when nothing is cut, so the whole file plays.
  function set(which, t, typed) {
    stop(); wrong = '';
    if (which === 'a') a = Math.max(0, Math.min(t, b - least)); else b = Math.min(D, Math.max(t, a + least));
    v.in = a > .001 ? +a.toFixed(3) : undefined; v.out = b < D - .001 ? +b.toFixed(3) : undefined;
    at = which === 'a' ? a : b; if (!typed) (which === 'a' ? boxA : boxB).value = fineTime(at); draw(); gfx?.draw(); show(which === 'a' ? a : b - step);
  }
  const stop = () => { if (!video.paused) video.pause(); };
  const tick = () => { if (!open || video.paused) return; at = Math.min(video.currentTime, b); if (video.currentTime >= b) { stop(); } draw(); requestAnimationFrame(tick); };
  const toggle = async () => { if (!native) return; if (!video.paused) { stop(); return; } if (at < a || at >= b - step) { at = a; } want = null; video.currentTime = at; try { await video.play(); tick(); } catch (e) { /* closed or interrupted */ } };
  video.addEventListener('play', () => { playText.textContent = 'Pause'; }); video.addEventListener('pause', () => { playText.textContent = 'Play'; if (open) over?.draw(at); });
  const handle = (which, label) => h('button', { type: 'button', class: `grip ${which}`, role: 'slider', 'aria-label': label, title: 'Drag, or use the arrow keys: one frame, with Shift one second',
    onkeydown: e => { const t = which === 'a' ? a : b, n = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key]; if (n) { e.preventDefault(); set(which, t + n * (e.shiftKey ? 1 : step)); } else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); set(which, e.key === 'Home' ? 0 : D); } } });
  const left = handle('a', 'Start'), right = handle('b', 'End');
  const line = h('div', { class: 'line' }, strip, shadeA, shadeB, keep, head, left, right);
  // One pointer handler for the handles and for moving the playhead.
  line.addEventListener('pointerdown', e => {
    if (e.button) return; e.preventDefault();
    const which = e.target === left ? 'a' : e.target === right ? 'b' : '', r = line.getBoundingClientRect(), time = x => Math.max(0, Math.min(1, (x - r.left) / r.width)) * D, off = which ? e.clientX - r.left - (which === 'a' ? a : b) / D * r.width : 0;
    if (which) e.target.focus();
    const move = m => { const t = time(m.clientX - off); if (which) set(which, t); else { stop(); at = t; draw(); show(t); } };
    const end = () => { line.removeEventListener('pointermove', move); line.classList.remove('moving'); };
    line.setPointerCapture(e.pointerId); line.classList.add('moving'); line.addEventListener('pointermove', move); line.addEventListener('lostpointercapture', end, { once: true }); if (!which) move(e);
  });
  const box = which => h('input', { class: 'num', 'aria-label': which === 'a' ? 'Start time' : 'End time', spellcheck: false, autocomplete: 'off',
    oninput: e => { const t = e.target.value.trim() === '' ? (which === 'a' ? 0 : D) : parseDur(e.target.value), ok = Number.isFinite(t) && (which === 'a' ? t <= b - least : t >= a + least && t <= D + 1); if (ok) set(which, t, true); else wrong = Number.isFinite(t) ? `The end must be after the start, and inside the clip (${fineTime(D)})` : `${which === 'a' ? 'Start' : 'End'}: use mm:ss or hh:mm:ss`; } });
  const boxA = box('a'), boxB = box('b');
  const nudge = which => h('span', { class: 'nudge' }, [['−1 s', -1], ['−1 frame', -step], ['+1 frame', step], ['+1 s', 1]].map(([t, n]) => h('button', { type: 'button', onclick: () => set(which, (which === 'a' ? a : b) + n) }, t)));
  const side = (which, name, input) => h('div', { class: 'side' }, h('div', { class: 'row' }, h('b', null, name), input, h('button', { type: 'button', title: 'Use the place shown in the picture', onclick: () => set(which, at) }, `${name} here`)), nudge(which));
  const play = h('button', { type: 'button', class: 'primary', onclick: toggle }, playText);
  const say = t => { note.textContent = t; note.hidden = false; };
  video.addEventListener('error', () => { if (!open || !native) return; native = false; busy = false; video.hidden = true; still.hidden = !i.info.hasVideo; play.disabled = true; say('This format can be trimmed here, but not played in this window. It plays normally on air.'); show(at); });
  // Some formats open with sound but without a picture.
  video.addEventListener('loadeddata', () => { if (i.info.hasVideo && !video.videoWidth) video.dispatchEvent(new Event('error')); });
  video.volume = volume(); if (S.settings.monitorOutput) video.setSinkId(S.settings.monitorOutput).catch(() => {});
  if (!i.info.hasVideo) say('Sound only');
  video.src = fileUrl(i.path);
  (async () => { if (!i.info.hasVideo) return; const N = 14; for (let k = 0; k < N; k++) { const m = h('img', { alt: '', draggable: false }); strip.append(m); pics.push(m); } for (let k = 0; k < N && open; k++) await frame((k + .5) / N * D, 72, pics[k]); })();
  // Drawn again when a setting on the right changes, too.
  if (channel) over = graphicsOver(v, channel, { from: () => a, to: () => b, playing: () => !video.paused, redraw: () => { if (open) over.draw(at); } });
  if (channel) gfx = clipGraphics(v, channel.graphics, { changed: () => over.draw(at), length: () => D, from: () => a, to: () => b, at: () => at, step, zone: () => [line], seek: t => { stop(); at = Math.min(t, b); draw(); show(Math.min(at, b - step)); } });
  draw(); show(a);
  return {
    refresh: () => { gfx?.draw(); over?.draw(at); },
    el: [h('div', { class: 'stage' }, over ? h('div', { class: 'frame', style: `--ratio:${over.width}` }, video, still, over.el) : [video, still], note), h('div', { class: 'trim' + (gfx ? ' withgfx' : '') }, line, gfx && gfx.el, h('div', { class: 'under' }, side('a', 'Start', boxA), h('div', { class: 'mid' }, h('div', { class: 'row' }, play, h('button', { type: 'button', onclick: () => { a = 0; set('b', D); at = 0; draw(); show(0); } }, 'Use whole clip')), h('div', { class: 'row' }, len, here)), side('b', 'End', boxB)))],
    check: () => wrong || (gfx ? gfx.check() : ''),
    close: () => { open = false; video.pause(); video.removeAttribute('src'); video.load(); [...pics, still].forEach(m => { if (m.src) URL.revokeObjectURL(m.src); }); }
  };
}
