'use strict';
// Phase 7 in the real app: titles, announcements, timed overlays, scheduled graphics and copying. Plays, but never goes on air.
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), path = require('path'), os = require('os');
const { ffmpeg } = require('../src/engine/tools').findTools();
const dir = fs.mkdtempSync(path.join(process.env.TEST_TMP || os.tmpdir(), 'mc-graphics-')), P = n => path.join(dir, n), sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0; const check = (n, ok, d = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d !== '' ? `  (${d})` : ''}`); };
const env = { ...process.env }, PORT = 9348, J = JSON.stringify; delete env.ELECTRON_RUN_AS_NODE;
const errors = []; let app, ws, waiting, n = 0;
const send = (method, params = {}) => new Promise(r => { waiting.set(++n, r); ws.send(J({ id: n, method, params })); });
const ev = async x => { const m = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true, userGesture: true, replMode: true }); if (m.result.exceptionDetails) throw new Error((m.result.exceptionDetails.exception?.description || 'eval failed') + ' in ' + x.slice(0, 120)); return m.result.result.value; };
const until = async (x, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(x).catch(() => false)) return true; await sleep(80); } return false; };
const shot = async f => fs.writeFileSync(P(f), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
const press = t => ev(`(() => { const d = [...document.querySelectorAll('dialog[open]')].pop() || document, b = [...d.querySelectorAll('button')].find(b => b.textContent === ${J(t)}); if (!b) throw new Error('no button ' + ${J(t)}); b.click(); })()`);
const size = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
const text = () => ev("document.querySelector('dialog[open]')?.textContent || ''");
const pixel = (x, y) => ev(`(() => { const c = document.querySelector('#pgm'); return Array.from(c.getContext('2d').getImageData(Math.round(c.width * ${x}), Math.round(c.height * ${y}), 1, 1).data).slice(0, 3); })()`);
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
// What the drawing window was given, read from that window itself.
async function drawn() {
  const t = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(x => /cg\/cg\.html/.test(x.url)), s = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r, j) => { s.onopen = r; s.onerror = j; });
  const v = await new Promise(r => { s.onmessage = e => r(JSON.parse(e.data)); s.send(J({ id: 1, method: 'Runtime.evaluate', params: { returnByValue: true, expression: "[...channels.values()].flatMap(c => [...c.graphics.values()].map(g => ({ id: g.def.id, text: g.def.elements.filter(e => e.runs).map(e => CG.dynamicKey(e, { ...c.data, date: new Date(), channel: c.name, ...g.def.values })) })))" } })); });
  s.close(); return v.result.result.value || [];
}
const words = async id => (await drawn()).find(x => x.id === id)?.text.join(' | ') || '';
const see = async (id, want, ms = 5000) => { const t = Date.now(); let w = ''; while (Date.now() - t < ms) { w = await words(id); if (want.test(w)) return w; await sleep(60); } return ''; };
(async () => {
  const gen = (f, color, sec) => execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=${color}:s=640x360:r=25:d=${sec}`, '-f', 'lavfi', '-i', `sine=f=440:d=${sec}`, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', P(f)]);
  gen('Long.mp4', '0x2040c0', 90); gen('Short.mp4', '0x20a040', 12);
  await start(); await size(1366, 768);
  await ev(`const added = await api.call('media:add', ${J(['Long.mp4', 'Short.mp4'].map(P))}), [L, K] = added.clips, clipAs = (c, title, x = {}) => ({ ...c, id: uid(), title, ...x });
    patch({ name: 'Main', playlists: [{ ...newList('Day'), loop: false, next: false, items: [clipAs(L, 'Opening', { category: '' }), clipAs(K, 'A promo', { category: 'Promo' }), clipAs(L, 'Evening News', { category: '' }), clipAs(L, 'Late Film', { category: '' })] }] });
    tab = 'Graphics'; showPanel(); choose(chId); void 0`);

  // Titles
  await ev("createGraphic(ch(), 'Lower third with titles')"); await until("!!document.querySelector('dialog.editor[open]')"); await sleep(400); await shot('editor.png'); await press('Save graphic');
  await until('ch().graphics.length === 1'); const id = await ev('ch().graphics[0].id');
  await click('.sourceCard [data-gfx]'); check('Show on a graphic with titles asks which one', await until("document.querySelector('dialog[open] h2').textContent.includes('titles')"));
  await press('Add title'); await type('.titleRow:last-child input:nth-of-type(1)', 'Ann Lee'); await type('.titleRow:last-child input:nth-of-type(2)', 'Presenter');
  await press('Add title'); await type('.titleRow:last-child input:nth-of-type(1)', 'Bo Chen'); await type('.titleRow:last-child input:nth-of-type(2)', 'Guest');
  check('titles are kept with the graphic', await ev("ch().graphics[0].titles.map(t => t.line1 + '/' + t.line2).join()") === 'Ann Lee/Presenter,Bo Chen/Guest');
  await ev("cmd('play'); void 0"); await until('st().playing && st().position > .5');
  const showRow = n => ev(`document.querySelectorAll('.titleRow .show')[${n}].click()`);
  await showRow(0);
  check('the chosen title is drawn', !!await see(id, /^Ann Lee \| Presenter$/)); await sleep(700);
  const bar = await pixel(.3, .755); check('and is in the programme picture', bar[0] > 140 && bar[2] < 90, bar.join());
  await shot('titles.png');
  await showRow(1); check('another title replaces it', !!await see(id, /^Bo Chen \| Guest$/) && await until("st().titles[ch().graphics[0].id] === ch().graphics[0].titles[1].id && document.querySelectorAll('.titleRow .show')[1].textContent === 'Visible'"));
  await type('#titleSeconds', '2'); await showRow(0); await see(id, /^Ann Lee/); await until("st().graphics.length === 1 && st().titles[ch().graphics[0].id] === ch().graphics[0].titles[0].id"); const t0 = Date.now();
  check('it hides by itself after the set time', await until('st().graphics.length === 0', 6000) && Date.now() - t0 > 900, Date.now() - t0 + ' ms');
  await showRow(1); await until('st().graphics.length === 1'); await ev("[...document.querySelectorAll('.titleRow .quiet')].at(-1).click()");
  check('removing a title takes it off the screen', await until('st().graphics.length === 0', 1500) && await ev('ch().graphics[0].titles.length === 1'));
  await press('Close');

  // A timed event with a title and a length
  await ev(`const soon = new Date(Date.now() + 3000); patch({ events: [{ id: 'e', enabled: true, time: clockOf(soon), days: [], action: 'graphicOn', ref: ${J(id)}, title: ch().graphics[0].titles[0].id, seconds: 2 }] }); tab = 'Schedule'; showPanel(); panel(); void 0`);
  check('the event list names the title', await ev("document.querySelector('#panel').textContent.includes('Ann Lee · Presenter, 2 s')"));
  check('its Edit button stays in the panel', await ev("(() => { const p = document.querySelector('#panel').getBoundingClientRect(); return [...document.querySelectorAll('#panel .item button')].every(b => b.getBoundingClientRect().right <= p.right); })()"));
  check('the event shows it and takes it off again', await until('st().graphics.length === 1', 6000) && await until('st().graphics.length === 0', 5000));
  await ev('editEvent(ch().events[0]); void 0'); await sleep(150); await shot('event.png');
  check('the event dialog offers titles and a length', /Title/.test(await text()) && /Hide again after seconds/.test(await text()) && await ev("[...document.querySelectorAll('dialog[open] select')].some(s => s.offsetParent && s.selectedOptions[0]?.textContent === 'Ann Lee · Presenter')"));
  await press('Save'); check('and keeps them', await until("!document.querySelector('dialog[open]')") && await ev("ch().events[0].title === ch().graphics[0].titles[0].id && ch().events[0].seconds === 2 && !Object.keys(ch().events[0]).some(k => k.startsWith('title_'))"));

  // Announcements
  await ev("ch().playlists[0].items[0].out = 0; const make = (id, name, x) => ({ id, name, fade: .1, elements: PRESETS[name](ch().format.width, ch().format.height), ...x }); patch({ events: [], graphics: [...ch().graphics, make('next', 'Coming up next', { trigger: 'end', before: 80, show: 4 })] }); cmd('restart'); void 0");
  const said = await see('next', /Evening News/, 16000), time = await ev("(() => { const p = st().programmes[0], d = new Date(p.at); return p.title + ' ' + d.toTimeString().slice(0, 5); })()");
  check('an announcement appears before the end with the next programme, not the promo', /^Coming up at \d\d:\d\d \| Evening News$/.test(said) && time === 'Evening News ' + said.slice(13, 18), said + ' / ' + time);
  await sleep(300); await shot('next.png');
  check('and leaves again', await until("!st().graphics.includes('next')", 6000));

  // Timed overlay
  await ev("const from = new Date(Date.now() - 60000).toTimeString().slice(0, 5); patch({ graphics: [...ch().graphics, make('guide', 'Programme guide', { trigger: 'timed', from, every: 0, days: [new Date(Date.now() - 60000).getDay()] })] }); void 0");
  const guide = await see('guide', /Evening News/);
  check('the programme guide lists what is coming', /Later on Main \| \d\d:\d\d  Evening News\n\d\d:\d\d  Late Film$/.test(guide), J(guide)); await sleep(400); await shot('guide.png');
  await ev("patch({ graphics: ch().graphics.map(g => g.id === 'guide' ? { ...g, days: [(new Date(Date.now() - 60000).getDay() + 3) % 7] } : g) }); void 0");
  check('and stays away on other days', await until("!st().graphics.includes('guide')"));
  await ev("editGraphic(ch().graphics.find(g => g.id === 'guide')); void 0"); await until("!!document.querySelector('dialog.editor[open]')"); await sleep(300);
  await ev("(() => { const d = [...document.querySelectorAll('dialog.editor details')].find(d => d.textContent.startsWith('When it shows')); d.open = true; d.scrollIntoView(); })()"); await sleep(200); await shot('when.png');
  check('the editor has its times', await ev("document.querySelectorAll('dialog.editor input[type=time]').length === 2 && document.querySelector('dialog.editor input[type=time]').value === from")); await press('Cancel');

  // Copy to another channel
  await click('#addChannel'); await until('S.channels.length === 2 && S.channels[1].id === chId'); await ev("patch({ name: 'Second', format: { width: 1280, height: 720, fps: '25' } }); choose(S.channels[0].id); tab = 'Graphics'; showPanel(); panel(); void 0"); await sleep(600);
  await shot('panel.png'); await ev("[...document.querySelectorAll('.sourceCard button')].find(b => b.textContent === 'Copy').click()"); await sleep(150); await ev("document.querySelector('dialog[open] input[type=checkbox]').click()"); await press('Copy');
  check('a copy is sized for the other channel and has its own titles', await until("S.channels[1].graphics.length === 1") && await ev("(() => { const [a, b] = S.channels.map(c => c.graphics[0]); return b.id !== a.id && b.titles[0].line1 === 'Ann Lee' && b.titles[0].id !== a.titles[0].id && Math.abs(b.elements[0].w / a.elements[0].w - 1280 / S.channels[0].format.width) < .001; })()"));
  await size(1180, 700); await sleep(200); await shot('panel-small.png');
  check('graphic cards fit a small window', await ev("[...document.querySelectorAll('.sourceCard')].every(c => c.scrollWidth <= c.clientWidth + 1)"));
  await sleep(600); const saved = JSON.parse(fs.readFileSync(path.join(P('Hope Play'), 'playout.json'), 'utf8')).channels;
  check('titles and times are saved', saved[0].graphics[0].titles.length === 1 && saved[0].graphics[0].titleSeconds === 2 && saved[1].graphics.length === 1);
  check('no script errors', !errors.length, errors.join(' ').slice(0, 400));
  console.log('Screenshots', dir, bad ? bad + ' FAILED' : 'ALL PASSED'); app.kill(); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('ERROR', e.message, errors.join(' ').slice(0, 300), 'in', dir); app?.kill(); process.exit(1); });
