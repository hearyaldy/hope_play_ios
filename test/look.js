'use strict';
// Phase 8 in the real app: themes with a contrast check, density, channel colors and layouts, shortcuts and playlist numbers. Never goes on air.
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), path = require('path'), os = require('os');
const { ffmpeg } = require('../src/engine/tools').findTools();
const dir = fs.mkdtempSync(path.join(process.env.TEST_TMP || os.tmpdir(), 'mc-look-')), P = n => path.join(dir, n), sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0; const check = (n, ok, d = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d !== '' ? `  (${d})` : ''}`); };
const env = { ...process.env }, PORT = 9349, J = JSON.stringify; delete env.ELECTRON_RUN_AS_NODE;
const errors = []; let app, ws, waiting, n = 0;
const send = (method, params = {}) => new Promise(r => { waiting.set(++n, r); ws.send(J({ id: n, method, params })); });
const ev = async x => { const m = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true, userGesture: true, replMode: true }); if (m.result.exceptionDetails) throw new Error((m.result.exceptionDetails.exception?.description || 'eval failed') + ' in ' + x.slice(0, 120)); return m.result.result.value; };
const until = async (x, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(x).catch(() => false)) return true; await sleep(80); } return false; };
const shot = async f => fs.writeFileSync(P(f), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
const press = t => ev(`(() => { const d = [...document.querySelectorAll('dialog[open]')].pop() || document, b = [...d.querySelectorAll('button')].find(b => b.textContent === ${J(t)}); if (!b) throw new Error('no button ' + ${J(t)}); b.click(); })()`);
const size = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
const text = () => ev("document.querySelector('dialog[open]')?.textContent || ''");
const click = q => ev(`document.querySelector(${J(q)}).click()`);
const type = (q, v) => ev(`(() => { const e = [...document.querySelectorAll('dialog[open]')].pop().querySelector(${J(q)}); e.value = ${J(v)}; for (const t of ['input', 'change']) e.dispatchEvent(new Event(t, { bubbles: true })); })()`);
async function start() {
  app = spawn(require('electron'), ['.', `--user-data-dir=${P('Hope Play')}`, `--remote-debugging-port=${PORT}`, '--mute-audio'], { cwd: path.join(__dirname, '..'), env, stdio: 'ignore' });
  app.gone = new Promise(r => app.on('exit', r)); ws = null; waiting = new Map();
  for (let i = 0; i < 60 && !ws; i++) { await sleep(200); try { const t = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(x => /ui\/index\.html/.test(x.url)); if (t) { const s = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r, j) => { s.onopen = r; s.onerror = j; }); ws = s; } } catch (e) { /* not up yet */ } }
  if (!ws) throw new Error('The app did not start');
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) waiting.get(m.id)?.(m); else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
  await send('Runtime.enable'); await until("S.channels.length > 0 && !!$('#rows') && !!st().targets"); await size(1366, 768);
}
const key = async (code, k, modifiers = 0) => { for (const type of ['rawKeyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, code, key: k, modifiers, windowsVirtualKeyCode: /^F\d/.test(code) ? 111 + +code.slice(1) : k.toUpperCase().charCodeAt(0) }); await sleep(80); };
// Text whose contrast with what is behind it is under 3:1. Disabled controls and text over pictures are left out.
const faint = `(() => {
  const rgb = s => { const m = s.match(/[\\d.]+/g).map(Number); return /srgb/.test(s) ? [...m.slice(-4, -1).map(x => x * 255), m.at(-1)] : [m[0], m[1], m[2], m[3] ?? 1]; };
  const lum = c => { const [r, g, b] = c.map(x => { x /= 255; return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  const root = [...document.querySelectorAll('dialog[open]')].pop() || document.body, out = new Map();
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const e = walk.currentNode.parentElement; if (!walk.currentNode.data.trim() || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || e.closest('script,style,option,:disabled,.off,.screen,#cue,.stage,.tlGap')) continue;
    const layers = []; let picture = false; for (let p = e; p; p = p.parentElement) { const s = getComputedStyle(p); if (s.backgroundImage !== 'none') { picture = true; break; } const c = rgb(s.backgroundColor); layers.push(c); if (c[3] >= 1) break; }
    if (picture) continue;
    let bg = [255, 255, 255]; for (const c of layers.reverse()) bg = bg.map((x, i) => x * (1 - c[3]) + c[i] * c[3]);
    const a = lum(rgb(getComputedStyle(e).color).slice(0, 3)), b = lum(bg), ratio = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
    if (ratio < 3) out.set((e.id ? '#' + e.id : e.tagName + '.' + e.className) + ' ' + walk.currentNode.data.trim().slice(0, 20), ratio.toFixed(1));
  }
  return [...out].map(x => x.join(' '));
})()`;
(async () => {
  execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=0x2040c0:s=640x360:r=25:d=60', '-f', 'lavfi', '-i', 'sine=f=440:d=60', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', P('Show.mp4')]);
  await start(); await size(1366, 768);
  await ev(`const added = await api.call('media:add', ${J([P('Show.mp4')])}), item = (title, x = {}) => ({ ...added.clips[0], id: uid(), title, ...x });
    patch({ name: 'Main', playlists: [{ ...newList('Morning'), items: [item('One', { category: 'News' }), item('Two', { category: 'Promo' }), item('Three', { disabled: true })] }, newList('Afternoon'), { ...newList('Evening'), days: [1, 2], items: [item('Four')] }],
      targets: [{ id: 't', name: 'Recorder', type: 'file', url: ${J(P('out'))}, enabled: true }], graphics: [{ id: 'g1', name: 'Bug', trigger: 'manual', elements: PRESETS['Clock'](1920, 1080) }] }); choose(chId); void 0`);

  // Playlist numbers
  const numbers = () => ev("[...document.querySelectorAll('#lists .pl')].map(p => p.querySelector('.plNo').textContent + p.querySelector('b').textContent).join()");
  check('playlists are numbered', await numbers() === '1Morning,2Afternoon,3Evening', await numbers());
  await ev("moveList(ch().playlists[2].id, 0); void 0"); await sleep(100); check('numbers follow the order', await numbers() === '1Evening,2Morning,3Afternoon', await numbers());
  await ev("(() => { listSearch.value = 'after'; listSearch.dispatchEvent(new Event('input')); })()"); await sleep(100);
  check('a search keeps the number of each playlist', await numbers() === '3Afternoon', await numbers());
  await ev("(() => { const id = ch().playlists.find(l => l.id !== openList().id && l.name !== 'Afternoon').id, s = st(); openId.delete(chId); live.set(chId, { ...s, listId: id }); lists(); live.set(chId, s); lists(); })()");
  check('and stays when the channel changes playlist by itself', await numbers() === '3Afternoon', await numbers());
  await ev("openId.set(chId, ch().playlists[0].id); lists()"); check('but ends when another playlist is opened', await numbers() === '1Evening,2Morning,3Afternoon', await numbers()); await ev("listSearch.value = 'after'; lists()");
  await ev("(() => { listSearch.value = ''; listSearch.dispatchEvent(new Event('input')); })(); openId.set(chId, ch().playlists[1].id); playlist(); void 0");

  // Shortcuts
  await click('#layoutBtn'); await press('Keyboard shortcuts…'); await press('Use suggested keys');
  check('suggested keys are filled in', await ev("S.settings.shortcuts.play === 'F5' && S.settings.shortcuts.graphic1 === 'Ctrl+1'"));
  await click('[data-shortcut=stop]'); await key('F5', 'F5'); check('a key in use is refused by name', await ev("document.querySelector('dialog .err').textContent.includes('Play or resume') && !S.settings.shortcuts.stop")); await shot('shortcuts.png');
  await key('KeyK', 'k', 2); check('another is accepted', await ev("S.settings.shortcuts.stop === 'Ctrl+K'"));
  await click('[data-shortcut=restart]'); await key('Escape', 'Escape'); check('Escape only stops waiting for keys', await ev("!!document.querySelector('dialog[open]') && !S.settings.shortcuts.restart"));
  await key('F5', 'F5'); check('shortcuts rest while a dialog is open', await ev('!st().playing')); await press('Done');
  await key('F5', 'F5'); check('Play works', await until('st().playing && st().position > .3'));
  await key('F6', 'F6'); check('Pause works', await until('st().paused')); await key('F6', 'F6'); check('and resumes', await until('!st().paused'));
  await key('Digit1', '1', 2); check('a graphic is shown', await until("st().graphics.includes('g1')"));
  await ev("listSearch.focus()"); await key('KeyK', 'k', 2); await sleep(300); check('letters are left alone while typing', await ev('st().playing')); await ev('document.activeElement.blur()');
  await click('#lockChannel'); await until('ch().operatorLocked'); await key('KeyK', 'k', 2); await sleep(300); check('a locked channel ignores them', await ev('st().playing')); await click('#lockChannel'); await until("!!document.querySelector('dialog[open]')"); await press('Unlock'); check('and is unlocked again', await until("!ch().operatorLocked && !document.querySelector('dialog[open]')"));
  await ev("S.settings.shortcuts.air = 'F10'; void 0"); await key('F10', 'F10'); check('going on air by key asks first', await until("document.querySelector('dialog[open]')?.textContent.includes('Take this channel on air?')") && await ev('!st().onAir'));
  await press('Cancel'); await sleep(400); check('and Cancel stays off air', await ev("!st().onAir && !document.querySelector('dialog[open]')")); await ev("delete S.settings.shortcuts.air; void 0");
  await ev("setWorkspace('Multiview')"); await key('KeyK', 'k', 2); await sleep(300); check('a button that is not on screen is not pressed', await ev('st().playing')); await ev("setWorkspace('Playout')");
  check('buttons name their keys', await ev("document.querySelector('#play').title.includes('[F5]') && document.querySelector('#nextBtn').getAttribute('aria-keyshortcuts') === 'F7'"));

  // Channel color and layout
  await click('#layoutBtn'); await ev("workspaceState.hideLists = true; setWorkspace(null, true)"); await type('input[placeholder="Layout name"]', 'Wide'); await press('Save layout'); await press('Done'); await ev("workspaceState.hideLists = false; setWorkspace(null, true)");
  await click('#addChannel'); await until('S.channels.length === 2 && S.channels[1].id === chId'); await sleep(200);
  await click('.swatches [aria-label=Orange]'); check('a channel color shows on its tab and above its monitor', await until("document.querySelector('.chan[aria-selected=true]').classList.contains('tinted') && getComputedStyle(document.querySelector('#onair')).borderTopColor === 'rgb(255, 155, 66)'"));
  await ev("(() => { const s = document.querySelector('#channelLayout'); s.value = [...s.options].find(o => o.textContent === 'Wide').value; s.dispatchEvent(new Event('change')); })()"); check('a layout can belong to a channel', await ev("ch().layout === 'Wide' && !workspaceState.hideLists"));
  await ev('choose(S.channels[0].id)'); check('another channel has no color', await ev("!document.body.classList.contains('tinted') && !workspaceState.hideLists"));
  await ev('choose(S.channels[1].id)'); check('and the layout comes with its channel', await ev('workspaceState.hideLists')); await ev("choose(S.channels[0].id); workspaceState.hideLists = false; setWorkspace(null, true); tab = 'Setup'; showPanel(); panel()");

  // Themes and density
  // The buttons under the playlists
  const spot = q => ev(`(() => { const r = document.querySelector(${J(q)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`), hover = async q => { const [x, y] = await spot(q); await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); await sleep(350); };
  check('the playlist buttons are icons with a name', await ev("[...document.querySelectorAll('#toolGrid button')].every(b => b.querySelector('svg') && b.getAttribute('aria-label') === b.dataset.tip && getComputedStyle(b.querySelector('path')).fill === 'none' && getComputedStyle(b.querySelector('path')).stroke !== 'none') && document.querySelectorAll('#toolGrid button').length === 8"));
  await hover('#copyDates'); await shot('tip.png'); check('and pointing at one shows it', await ev("getComputedStyle(document.querySelector('#copyDates'), '::after').content") === '"Copy to dates"' && await ev("getComputedStyle(document.querySelector('#templates'), '::after').content") === 'none');
  const tall = await ev("$('#listBody').clientHeight"); await ev("$('#toolsToggle').click()"); check('they fold away and leave room for the list', await ev("!$('#toolGrid').clientHeight && $('#toolsToggle').getAttribute('aria-expanded') === 'false'") && await ev("$('#listBody').clientHeight") > tall + 40); await hover('#brand'); await shot('folded.png');
  check('and that is remembered', await ev("localStorage.getItem('playlistTools')") === 'closed'); await ev("$('#toolsToggle').click()"); check('and they come back', await ev("$('#toolGrid').clientHeight > 40"));
  check('the channels have their own strip', await ev("getComputedStyle($('#channels')).backgroundColor !== getComputedStyle($('#top')).backgroundColor && $('#channels').getBoundingClientRect().width === innerWidth"));
  for (const theme of ['standard', 'grey', 'contrast', 'light']) {
    await ev(`appearanceDialog(); (() => { const s = document.querySelector('#pick-theme'); s.selectedIndex = THEME_NAMES.findIndex(x => x[0] === '${theme}'); s.dispatchEvent(new Event('change')); })()`);
    await until(`document.documentElement.dataset.theme === '${theme}'`); await sleep(350); let weak = await ev(faint); await press('Done'); await sleep(250);
    for (const t of ['Setup', 'Targets', 'Graphics', 'Schedule', 'Log']) { await ev(`tab = '${t}'; panel()`); await sleep(60); weak.push(...await ev(faint)); }
    check(theme + ': no dialog is in the way', await ev("!document.querySelector('dialog[open]')")); await shot(theme + '.png');
    await ev("document.querySelector('#timeline').click()"); await sleep(150); weak.push(...await ev(faint)); await shot(theme + '-timeline.png'); await press('Close');
    await ev("document.querySelector('#listViews button:last-child').click()"); await sleep(80); weak.push(...await ev(faint)); await ev("document.querySelector('#listViews button').click()");
    for (const w of ['Scheduling', 'Multiview']) { await ev(`setWorkspace('${w}')`); await sleep(120); weak.push(...await ev(faint)); if (theme === 'light') await shot('light-' + w + '.png'); } await ev("setWorkspace('Playout')");
    weak = [...new Set(weak)]; check(theme + ': all text is readable', !weak.length, weak.slice(0, 25).join('; '));
  }
  for (const [open, file, label] of [['desk:show', 'desk', 'the playlist editor'], ['monitor:show', 'multiview', 'the Multiview window']]) {
  await ev(`call('${open}')`); let desk; for (let i = 0; i < 40 && !desk; i++) { await sleep(150); desk = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(x => x.url.includes(file + '.html')); }
  const main = ws, mainWait = waiting; { const s = new WebSocket(desk.webSocketDebuggerUrl); await new Promise(r => { s.onopen = r; }); ws = s; waiting = new Map(); s.onmessage = e => { const m = JSON.parse(e.data); if (m.id) waiting.get(m.id)?.(m); }; }
  check(label + ' has the theme too', await until("document.documentElement.dataset.theme === 'light'")); await sleep(500); const weak = await ev(faint); check('and is readable', !weak.length, weak.join('; ')); await shot('light-' + file + '-window.png'); ws = main; waiting = mainWait; }
  for (const [d, low, high] of [['compact', 20, 32], ['large', 48, 60]]) {
    await ev(`call('settings', { density: '${d}' }); void 0`); await until(`document.body.dataset.density === '${d}'`); await size(1180, 700); await sleep(250); await ev("tab = 'Setup'; panel()"); await shot(d + '.png');
    const row = await ev("document.querySelector('#rows tr[data-id]').getBoundingClientRect().height"); check(d + ' changes the rows', row >= low && row <= high, row);
    check(d + ' keeps the controls in a small window', await ev("['#air', '#play', '#stop', '#status'].every(q => { const r = document.querySelector(q).getBoundingClientRect(); return r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 && r.width > 0; })")); }
  await size(1366, 768); await sleep(700); const saved = JSON.parse(fs.readFileSync(path.join(P('Hope Play'), 'playout.json'), 'utf8'));
  check('everything is saved', saved.settings.theme === 'light' && saved.settings.density === 'large' && saved.settings.shortcuts.stop === 'Ctrl+K' && saved.channels[1].color === '#ff9b42' && saved.channels[1].layout === 'Wide');
  app.kill('SIGKILL'); await app.gone; await sleep(600); await start(); check('and is back after a restart', await until("document.documentElement.dataset.theme === 'light' && document.body.dataset.density === 'large'"));
  await ev("document.querySelectorAll('dialog[open]').forEach(d => d.close()); call('settings', { theme: 'standard', density: 'standard' }); void 0"); check('Standard removes every change', await until("!document.querySelector('style[data-theme]') && [...document.querySelectorAll('link[rel=stylesheet]')].every(l => !l.disabled)"));
  check('no script errors', !errors.length, errors.join(' ').slice(0, 400));
  console.log('Screenshots', dir, bad ? bad + ' FAILED' : 'ALL PASSED'); app.kill(); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('ERROR', e.message, errors.join(' ').slice(0, 300), 'in', dir); app?.kill(); process.exit(1); });
