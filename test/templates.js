'use strict';
// The template gallery: every design in every picture size, the accent color, and one of them on the programme. Never goes on air.
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), path = require('path'), os = require('os');
const { ffmpeg } = require('../src/engine/tools').findTools(), dir = fs.mkdtempSync(path.join(process.env.TEST_TMP || os.tmpdir(), 'mc-templates-')), P = n => path.join(dir, n), sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0; const check = (n, ok, d = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d !== '' ? `  (${d})` : ''}`); };
const env = { ...process.env }, PORT = 9356, J = JSON.stringify; delete env.ELECTRON_RUN_AS_NODE;
execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=0x2040c0:s=640x360:r=25:d=30', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', P('Talk.mp4')]);
const app = spawn(require('electron'), ['.', `--user-data-dir=${P('Hope Play')}`, `--remote-debugging-port=${PORT}`, '--mute-audio'], { cwd: path.join(__dirname, '..'), env, stdio: 'ignore' });
(async () => {
  let ws; for (let i = 0; i < 80 && !ws; i++) { await sleep(250); try { const t = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(x => /ui\/index\.html/.test(x.url)); if (t) { const s = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r, j) => { s.onopen = r; s.onerror = j; }); ws = s; } } catch (e) { /* not up yet */ } }
  let n = 0; const w = new Map(), errors = []; ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) w.get(m.id)(m); else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
  const send = (method, params = {}) => new Promise(r => { w.set(++n, r); ws.send(J({ id: n, method, params })); }); await send('Runtime.enable');
  const ev = async x => { const m = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true, userGesture: true, replMode: true }); if (m.result.exceptionDetails) throw new Error((m.result.exceptionDetails.exception?.description || 'eval failed') + ' in ' + x.slice(0, 120)); return m.result.result.value; };
  const until = async (x, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(x)) return true; await sleep(60); } return false; };
  const shot = async f => fs.writeFileSync(P(f), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
  const press = t => ev(`[...document.querySelectorAll('dialog[open] button, #panel button')].find(b => b.textContent === ${J(t)}).click()`), size = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  try {
    await until('typeof S !== "undefined" && S.channels.length > 0 && !!document.querySelector("#rows") && !!st().targets'); await size(1366, 768);
    // Every layer inside the picture, and every text inside its own box, also in other shapes of picture.
    const wrong = await ev(`(() => { const out = [], ctx = document.createElement('canvas').getContext('2d'), data = { ...sampleData('Channel 1'), date: new Date(2026, 8, 30, 20, 58, 58) };
      for (const [W, H] of [[1920, 1080], [1280, 720], [3840, 2160], [720, 576], [1080, 1920]]) for (const [name, t] of Object.entries(TEMPLATES)) for (const e of templateLayers(name, W, H, '#1f6fd6')) {
        const say = x => out.push(name + ' / ' + e.name + ' ' + W + 'x' + H + ': ' + x);
        if (![e.x, e.y, e.w, e.h].every(Number.isFinite) || e.x < 0 || e.y < 0 || e.x + e.w > W + 1 || e.y + e.h > H + 1) say('outside ' + [e.x, e.y, e.w, e.h]);
        if (t.group !== 'Full screen' && t.group !== 'Clocks and tickers' && e.x > 0 && (e.x < W * .049 || e.x + e.w > W * .951)) say('too near the side');
        if (e.type === 'text') { const l = CG.layout(ctx, e, data, e.w); if (l.h > e.h + 2) say('text ' + Math.round(l.h) + ' high in ' + e.h); if (l.w > e.w + 1) say('text too wide'); const lines = e.runs.map(r => CG.fill(r.text, data)).join('').split('\\n').length; if (l.lines.length > lines && !['Quote', 'Verse', 'Heading'].includes(e.name)) say('wraps'); }
      } return out; })()`);
    check('every template fits, in five picture sizes', !wrong.length, wrong.slice(0, 12).join('; '));
    check('there are many', await ev('Object.keys(TEMPLATES).length') >= 30, await ev("TEMPLATE_GROUPS.map(g => g + ' ' + templateNames(g).length).join(', ')")); check('none of the earlier ones is lost', await ev("Object.keys(PRESETS).filter(n => !['Blank', 'Logo (PNG)'].includes(n)).every(n => TEMPLATE_GROUPS.some(g => templateNames(g).includes(n)))"));
    await ev("tab = 'Graphics'; showPanel(); panel(); void 0"); await sleep(200); await shot('panel.png'); await press('Choose a template');
    for (const g of ['Lower thirds', 'Information', 'Full screen', 'Clocks and tickers']) {
      await size(1366, 768); await press(g); await size(1366, 1900); await sleep(200); await shot(g + '.png');
      check(`${g}: every preview is drawn`, await ev("[...document.querySelectorAll('.templateCard canvas')].every(c => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, s = new Set(); for (let i = 0; i < d.length; i += 4 * 97) s.add(d[i] >> 4 << 8 | d[i + 1] >> 4 << 4 | d[i + 2] >> 4); return s.size > (document.querySelector('.galleryBar [aria-pressed=true]').textContent === 'Full screen' ? 2 : 12); })"));
    }
    await size(1180, 700); await sleep(150); await shot('small.png'); check('the gallery fits in the smallest window', await ev("(() => { const d = document.querySelector('.gallery').parentNode; return d.scrollWidth <= d.clientWidth + 1 && d.scrollHeight <= d.clientHeight + 1 && document.querySelector('.templateGrid').clientHeight > 300; })()")); await size(1366, 768);
    await press('Lower thirds'); await ev("(() => { const e = document.querySelector('.galleryBar input'); e.value = '#ffd400'; e.dispatchEvent(new Event('input', { bubbles: true })); })()"); await sleep(100); await shot('yellow.png');
    check('the accent color is used, with dark text on a light color', await ev("(() => { const l = templateLayers('Two ribbons', 1920, 1080); return l[1].box.color === '#ffd400' && l[2].color === '#101820'; })()"));
    await ev("document.querySelector('[data-template=\"Two ribbons\"]').click()"); check('choosing one opens the editor', await until("!!document.querySelector('dialog.editor[open]') && !document.querySelector('.gallery')")); await sleep(300); await shot('editor.png'); check('dark lettering can be read in the editor', await ev("getComputedStyle(document.querySelector('.rich')).backgroundColor === 'rgb(238, 241, 245)'")); await press('Save graphic');
    await until('ch().graphics.length === 1'); check('and it is saved with places for names', await ev("ch().graphics[0].name === 'Two ribbons' && ch().graphics[0].trigger === 'manual' && titleLines(ch().graphics[0]).join() === 'line1,line2'"));
    await ev("createGraphic(ch(), 'News bar with clock'); void 0"); await until("!!document.querySelector('dialog.editor[open]')"); await press('Save graphic'); await until('ch().graphics.length === 2');
    await ev(`const got = await api.call('media:add', ${J([P('Talk.mp4')])}); setItems(got.clips); cmd('play'); void 0`); check('a news bar shows by itself', await until("st().playing && st().graphics.includes(ch().graphics[1].id)")); await sleep(1200);
    const px = await ev("[[.05, .925], [.9, .925], [.5, .3]].map(([x, y]) => { const c = document.querySelector('#pgm'); return Array.from(c.getContext('2d').getImageData(Math.round(c.width * x), Math.round(c.height * y), 1, 1).data).slice(0, 3); })"); await shot('air.png');
    check('with its label and clock in the programme picture', px[0][0] > 200 && px[0][2] < 90 && px[1].every(v => v > 190) && px[2][2] > 150, J(px));
    check('no errors in the window', !errors.length, errors.join().slice(0, 300));
  } catch (e) { check('the test ran to the end', false, e.message.slice(0, 400)); await shot('fail.png'); }
  ws.close(); app.kill(); await sleep(700); if (process.env.KEEP) for (const f of fs.readdirSync(dir).filter(f => /\.png$/.test(f))) fs.copyFileSync(P(f), path.join(process.env.KEEP, f)); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); console.log(bad ? bad + ' FAILED' : 'ALL PASSED'); process.exit(bad ? 1 : 0);
})();
