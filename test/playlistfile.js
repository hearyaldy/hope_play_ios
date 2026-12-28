'use strict';
// Playlist files: open, edit, save. Never goes on air.
// Drives the real desktop app through its debug port. Uses a throwaway settings folder.
const { spawn, execFileSync, spawnSync } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os');
const { ffmpeg, ffprobe } = require('../src/engine/tools').findTools();
const dir = fs.mkdtempSync(path.join(process.env.TEST_TMP || os.tmpdir(), 'mc-list-')), P = n => path.join(dir, n), sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0; const check = (n, ok, d = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? `  (${d})` : ''}`); };
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const PORT = 9341;
let app;
const launch = () => { app = spawn(require('electron'), ['.', `--user-data-dir=${P('Hope Play')}`, `--remote-debugging-port=${PORT}`], { cwd: path.join(__dirname, '..'), env, stdio: ['ignore', 'ignore', 'pipe'] }); app.err = ''; app.stderr.on('data', d => { app.err += d; }); };
async function connect() {
  for (let i = 0; i < 60; i++) {
    try {
      const t = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(x => /ui\/index\.html/.test(x.url));
      if (t) {
        const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
        let n = 0; const w = new Map(), errors = [];
        ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { w.get(m.id)(m); w.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
        const send = (method, params = {}) => new Promise(r => { w.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
        await send('Runtime.enable');
        const ev = async x => { const m = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true, userGesture: true, replMode: true }); if (m.result.exceptionDetails) throw new Error(m.result.exceptionDetails.exception?.description || 'eval failed'); return m.result.result.value; };
        const shot = async f => fs.writeFileSync(P(f), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
        return { ev, shot, send, errors, ws };
      }
    } catch (e) { /* not up yet */ }
    await sleep(250);
  }
  throw new Error('The app did not start: ' + app.err.slice(-800));
}
const until = async (f, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await Promise.resolve().then(f).catch(() => false)) return true; await sleep(150); } return false; };
(async () => {
  const clip = (id, name) => ({ id, type: 'file', title: name, path: P(name + '.mp4'), info: { duration: 60, hasVideo: true, hasAudio: true, width: 1920, height: 1080 } });
  for (const n of ['One', 'Two']) fs.writeFileSync(P(n + '.mp4'), '');
  const F = P('Morning.mcpl'), read = () => JSON.parse(fs.readFileSync(F, 'utf8')), J = JSON.stringify;
  fs.writeFileSync(F, J({ version: 1, items: [clip('a', 'One'), { id: 'b', type: 'block', blockId: 'k' }, clip('c', 'Two'), clip('d', 'Gone')], blocks: [{ id: 'k', name: 'Ads', clips: [clip('e', 'One')] }] }));
  launch(); const c = await connect(), ev = c.ev; await until(() => ev('!!ch()'));
  const toasts = () => ev("document.querySelector('#toasts').textContent"), save = () => ev("document.querySelector('#saveList').click()"), btn = t => ev(`[...document.querySelectorAll('dialog[open] button')].find(b => b.textContent === ${J(t)}).click()`);
  const before = await ev('ch().playlists.length + "," + airList().id');
  await ev(`openFile(${J(F)})`);
  check('opens as its own playlist, named after the file', await ev("openList().name === 'Morning' && openList().items.length === 4 && !unsaved(openList())"));
  check('the playlist on air is not changed', (await ev('(ch().playlists.length - 1) + "," + airList().id')) === before);
  check('a missing media file is reported', /1 media file is missing, for example Gone\.mp4/.test(await toasts()), await toasts());
  check('its ad break came along', await ev("ch().blocks.length === 1 && openList().items[1].blockId === ch().blocks[0].id"));
  await ev("setItems(openList().items.filter(i => i.title !== 'Gone').reverse()); rows()"); await sleep(100);
  check('an edit is marked as not saved', await ev("unsaved(openList()) && document.querySelector('#saveList').classList.contains('todo') && document.querySelector('#lists .file').textContent === 'Morning.mcpl (not saved)'"));
  await c.shot('list.png'); await save();
  check('Save writes the edit to the same file', await until(() => read().items.map(i => i.title || i.type).join() === 'Two,block,One', 3000), read().items.map(i => i.title || i.type).join());
  check('and the mark goes away', await until(() => ev("!unsaved(openList()) && document.querySelector('#lists .file').textContent === 'Morning.mcpl'"), 2000));
  await ev(`openFile(${J(F)})`); check('opening it again does not add a second copy', await ev('ch().playlists.length === 2 && ch().blocks.length === 1'));
  await ev(`api.call('playlist:open', ${J(F)}).then(r => { window.j = joinBlocks(r); })`); check('importing it does not repeat the ad break', await ev('j.blocks.length === 0 && j.clips[1].blockId === ch().blocks[0].id'));
  await sleep(50); { const o = read(); o.items.pop(); fs.writeFileSync(F, J(o)); }
  await ev("setItems(openList().items.slice(0, 1)); rows()"); await save(); await until(() => ev("!!document.querySelector('dialog[open]')"));
  check('a file changed elsewhere is not overwritten without asking', read().items.length === 2 && /Replace Morning\.mcpl/.test(await ev("document.querySelector('dialog[open]').textContent")));
  await btn('Cancel'); await sleep(200); check('Cancel leaves the file alone', read().items.length === 2);
  await save(); await until(() => ev("!!document.querySelector('dialog[open]')")); await btn('Replace the file'); check('Replace the file saves it', await until(() => read().items.length === 1, 2000));
  await ev("setItems([]); rows(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }))"); check('Ctrl+S saves', await until(() => read().items.length === 0, 2000));
  check('no temporary files are left', !fs.readdirSync(dir).some(f => /\.part$/.test(f)));
  const at = async q => ev(`(() => { const r = document.querySelector(${J(q)}).getBoundingClientRect(); return [r.x + 30, r.y + 12]; })()`), mouse = async (x, y, n) => { for (const type of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: n }); };
  const name = async t => { await until(() => ev("!!document.querySelector('dialog[open] input')")); await ev(`(() => { const i = document.querySelector('dialog[open] input'); i.value = ${J(t)}; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); })()`); await btn('Rename'); };
  const shown = t => until(() => ev(`[...document.querySelectorAll('#lists .pl b')].some(b => b.textContent === ${J(t)})`), 2000);
  await ev("document.querySelector('.ren').click()"); await name('Breakfast'); check('the rename button renames', await shown('Breakfast') && await ev("openList().name === 'Breakfast' && !unsaved(openList()) && openList().file.endsWith('Morning.mcpl')"));
  await ev("window.clicks = []; for (const k of ['mousedown', 'dblclick']) document.addEventListener(k, e => clicks.push([k, e.clientX, e.clientY, e.isTrusted, e.target.className]), true); document.addEventListener('click', e => clicks.push([e.clientX, e.clientY, e.target.textContent.slice(0, 20)]), true)");
  { const [x, y] = await at('#lists .pl:not(.open)'); await mouse(x, y, 1); await mouse(x, y, 2); await name('Evening'); check('double-click renames, also a list that was not open', await shown('Evening') && await shown('Breakfast') && await ev("openList().name === 'Evening'"), await ev("openList().name")); }
  await ev("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true }))"); await name('Night'); check('F2 renames the open playlist', await shown('Night') && !await shown('Evening') && await ev("openList().name === 'Night'"), await ev("openList().name + ' / hover ' + ([...document.querySelectorAll('#lists .pl:hover')].map(e => e.textContent).join() || 'none') + ' / clicks ' + JSON.stringify(window.clicks)")); await c.shot('list-names.png');
  // Drag with the mouse. The browser hands over the drag, so the real Windows cursor is not used.
  await ev(`openId.set(chId, ch().playlists[1].id); setItems(${J(['a', 'b', 'c', 'd'].map(x => clip('i' + x, x)))}); sel.clear(); playlist()`); await c.send('Input.setInterceptDrags', { enabled: true });
  let data = null; c.ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.method === 'Input.dragIntercepted') data = m.params.data; });
  const box = q => ev(`(() => { const r = document.querySelector(${J(q)}).getBoundingClientRect(); return [r.x + 40, r.y, r.height]; })()`);
  const drag = async (from, to, part, shot) => {
    const [x, y, hh] = await box(from), [tx, ty, th] = await box(to), end = { x: tx, y: ty + th * part }; data = null;
    await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y: y + hh / 2, button: 'left', clickCount: 1 });
    for (const d of [4, 12]) await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + d, y: y + hh / 2 + d, button: 'left', buttons: 1 });
    if (!await until(() => data, 1500)) return false;
    for (const type of ['dragEnter', 'dragOver']) await c.send('Input.dispatchDragEvent', { type, ...end, data }); if (shot) await c.shot(shot);
    await c.send('Input.dispatchDragEvent', { type: 'drop', ...end, data }); await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...end, button: 'left', clickCount: 1 }); await sleep(150); return true;
  };
  const items = () => ev("openList().items.map(i => i.title).join('')"), tr = x => `#rows tr[data-id=i${x}]`;
  let began = await drag(tr('a'), tr('c'), 0.8, 'drag.png'); check('dragging a programme down', began && await items() === 'bcad', await items());
  await drag(tr('b'), tr('d'), 0.9); check('dropping below the last one', await items() === 'cadb', await items());
  await drag(tr('d'), tr('c'), 0.1); check('dropping above the first one', await items() === 'dcab', await items());
  await ev("sel.clear(); sel.add('id'); sel.add('ia'); rows()"); await drag(tr('a'), tr('b'), 0.9); check('dragging several together', await items() === 'cbda', await items());
  const names = () => ev("ch().playlists.map(l => l.name).join()"), was = await names(), onAir = await ev('airList().id');
  began = await drag('.plrow:nth-child(1) .pl', '.plrow:nth-child(2)', 0.9, 'drag-list.png'); check('dragging a playlist changes the order', began && await names() === was.split(',').reverse().join(), was + ' > ' + await names());
  check('and what is on air stays the same', await ev('airList().id') === onAir);
  await ev("document.querySelector('.plrow:nth-child(2) .pl').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true, bubbles: true, cancelable: true }))"); check('Alt+Up moves a playlist', await names() === was, await names());
  check('nothing is left dragging', await ev("dragging === null && !document.querySelector('.above, .below')")); await c.send('Input.setInterceptDrags', { enabled: false });
  await ev("document.querySelector('#about').click()"); await until(() => ev("!!document.querySelector('.about dd')"), 6000); { const a = await ev("[...document.querySelectorAll('.about dd')].map(e => e.textContent).join('|')"), p = require('../package.json'); check('About shows the version and developer', a.startsWith(p.version + '|' + p.author + '|') && !/Not found|undefined/.test(a), a); } await sleep(200); await c.shot('about.png'); await ev("document.querySelector('.about .primary').click()"); await sleep(100);
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1180, height: 700, deviceScaleFactor: 1, mobile: false }); await ev("document.querySelector('#toasts').replaceChildren(); openId.set(chId, ch().playlists.find(l => l.id !== airList().id).id); playlist()"); await sleep(300);
  const spill = await ev("[...document.querySelectorAll('.tools, .tools *, .foot, .foot *, #lists *, #top, #topside, #topside *')].filter(e => e.scrollWidth > e.clientWidth + 1 && e.clientWidth && !e.closest('svg') && getComputedStyle(e).overflowX !== 'hidden').map(e => e.className + ':' + e.textContent.slice(0, 20)).join()");
  { const f = await ev("(() => { const r = [...document.querySelectorAll('.foot > *, .foot .row > *')].map(e => e.getBoundingClientRect()); const p = document.querySelector('.foot').getBoundingClientRect(); return [p.height, Math.max(...r.map(x => x.right)) <= p.right + 1, document.querySelector('.foot').textContent.includes('current playlist')]; })()"); check('the row under the playlist fits', f[1] && f[2] && f[0] < 60, JSON.stringify(f)); }
  const cut = await ev("[...document.querySelectorAll('.tools .lb')].filter(e => e.scrollWidth > e.clientWidth).map(e => e.textContent).join()"); check('buttons fit in the smallest window', !spill && !cut, spill + cut); await c.shot('list-small.png');
  check('no script errors', !c.errors.length, c.errors.join(' ').slice(0, 400));
  c.ws.close(); app.kill(); console.log(bad ? `${bad} FAILED` : 'ALL PASSED'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('ERROR', e.message); if (app) app.kill(); process.exit(1); });
