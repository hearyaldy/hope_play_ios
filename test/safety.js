'use strict';
// Phase 6 in the real app: checks before air, warnings for tomorrow, emergency graphics, and returning to air after a crash.
// Goes on air only to a recording in its own temporary folder.
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), path = require('path'), os = require('os');
const { ffmpeg } = require('../src/engine/tools').findTools();
const dir = fs.mkdtempSync(path.join(process.env.TEST_TMP || os.tmpdir(), 'mc-safety-')), P = n => path.join(dir, n), sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0; const check = (n, ok, d = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d !== '' ? `  (${d})` : ''}`); };
const env = { ...process.env }, PORT = 9347, J = JSON.stringify; delete env.ELECTRON_RUN_AS_NODE;
const errors = []; let app, ws, waiting, n = 0;
const send = (method, params = {}) => new Promise(r => { waiting.set(++n, r); ws.send(J({ id: n, method, params })); });
const ev = async x => { const m = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true, userGesture: true, replMode: true }); if (m.result.exceptionDetails) throw new Error((m.result.exceptionDetails.exception?.description || 'eval failed') + ' in ' + x.slice(0, 120)); return m.result.result.value; };
const until = async (x, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(x).catch(() => false)) return true; await sleep(80); } return false; };
const shot = async f => fs.writeFileSync(P(f), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
const press = t => ev(`(() => { const d = [...document.querySelectorAll('dialog[open]')].pop() || document, b = [...d.querySelectorAll('button')].find(b => b.textContent === ${J(t)}); if (!b) throw new Error('no button ' + ${J(t)}); b.click(); })()`);
const size = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
const text = () => ev("document.querySelector('dialog[open]')?.textContent || ''");
const pixel = () => ev("(() => { const c = document.querySelector('#pgm'); return Array.from(c.getContext('2d').getImageData(12, 12, 1, 1).data).slice(0, 3); })()");
const red = p => p[0] > 170 && p[1] < 70 && p[2] < 70;
async function start() {
  app = spawn(require('electron'), ['.', `--user-data-dir=${P('Hope Play')}`, `--remote-debugging-port=${PORT}`, '--mute-audio'], { cwd: path.join(__dirname, '..'), env, stdio: 'ignore' });
  app.gone = new Promise(r => app.on('exit', r)); ws = null; waiting = new Map();
  for (let i = 0; i < 60 && !ws; i++) { await sleep(200); try { const t = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(x => /ui\/index\.html/.test(x.url)); if (t) { const s = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r, j) => { s.onopen = r; s.onerror = j; }); ws = s; } } catch (e) { /* not up yet */ } }
  if (!ws) throw new Error('The app did not start');
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) waiting.get(m.id)?.(m); else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
  await send('Runtime.enable'); await until("S.channels.length > 0 && !!$('#rows') && !!st().targets"); await size(1366, 768);
}
// Like a power cut: no chance to save anything.
const crash = async () => { app.kill('SIGKILL'); await app.gone; await sleep(800); };
const session = () => JSON.parse(fs.readFileSync(path.join(P('Hope Play'), 'session.json'), 'utf8'));
(async () => {
  const gen = (f, color, sec) => execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=${color}:s=640x360:r=25:d=${sec}`, '-f', 'lavfi', '-i', `sine=f=440:d=${sec}`, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', P(f)]);
  gen('Show.mp4', '0x2040c0', 60); gen('Standby.mp4', '0x20a040', 5); gen('Lost.mp4', '0x808080', 60);
  await start();
  await ev(`const added = await api.call('media:add', ${J(['Show.mp4', 'Standby.mp4', 'Lost.mp4'].map(P))}), today = localDate(new Date());
    patch({ name: 'Main', targets: [{ id: 'gone', name: 'Archive', type: 'file', url: 'Q:\\\\no\\\\drive', enabled: true }], playlists: [{ ...newList('Today'), id: 'today', fromDate: today, toDate: today, days: [new Date().getDay()], startAt: '00:00:00', clock: false, loop: false, next: false,
      items: [added.clips[0], { ...added.clips[2] }] }] }); choose(chId); void 0`);
  fs.rmSync(P('Lost.mp4'));

  // Tomorrow
  check('an empty tomorrow is found by itself after an edit', await until("scheduleIssues().some(x => x.text.startsWith('Tomorrow: 24:00:00'))"), await ev("scheduleIssues().map(x => x.text).join(' | ')"));
  await ev('showAlerts()'); await sleep(300); await shot('alerts.png');
  check('it is in the alerts', await ev("document.body.textContent.includes('Tomorrow: 24:00:00 with nothing to play')"));
  await ev("scheduleIssues()[0].go()"); check('it opens the calendar', await ev("workspaceState.mode === 'Scheduling'"));
  await ev("document.querySelectorAll('dialog[open]').forEach(d => d.close()); setWorkspace('Playout')");
  await ev("patch({ playlists: ch().playlists.map(l => ({ ...l, loop: true, fromDate: '', toDate: '', days: [0, 1, 2, 3, 4, 5, 6] })) }); void 0");
  check('and goes away once tomorrow is filled', await until('scheduleIssues().length === 0'), await ev("scheduleIssues().map(x => x.text).join(' | ')"));

  // Preflight
  await ev("document.querySelector('#air').click()");
  check('problems stop the start and are listed', await until("[...document.querySelectorAll('dialog[open] button')].some(b => b.textContent === 'Go on air anyway')") && await ev('!st().onAir'), await text());
  const listed = await text();
  check('the missing drive and the missing file are named', /Archive: /.test(listed) && /Lost/.test(listed));
  await shot('preflight.png'); await size(1180, 700); await sleep(150); await shot('preflight-small.png');
  check('the list fits a small window', await ev("(() => { const d = document.querySelector('dialog[open]'), r = d.getBoundingClientRect(); return r.right <= innerWidth && r.bottom <= innerHeight && d.scrollWidth <= d.clientWidth + 1; })()")); await size(1366, 768);
  await press('Show'); check('Show selects the item', await until("!document.querySelector('dialog[open]') && document.querySelectorAll('#rows tr.sel').length === 1"));
  await sleep(300); check('cancelling keeps the channel off air', await ev('!st().onAir && !st().playing'));
  await ev(`patch({ targets: [{ id: 'rec', name: 'Recorder', type: 'file', url: ${J(P('out'))}, enabled: true }], encode: { ...ch().encode, videoKbps: 1000 }, standby: added.clips[1], filler: { enabled: true, clips: [added.clips[0]] }, playlists: ch().playlists.map(l => ({ ...l, items: l.items.slice(0, 1) })),
    graphics: [{ id: 'slate', name: 'Slate', trigger: 'emergency', fade: 0, elements: PRESETS['Emergency slate'](ch().format.width, ch().format.height).map(e => e.name === 'Background' ? { ...e, box: { ...e.box, color: '#e01010' } } : e) }] }); choose(chId); void 0`);
  await sleep(700); await ev("document.querySelector('#air').click()");
  check('with nothing to fix it goes on air by itself', await until("st().onAir && st().playing && !document.querySelector('dialog[open]')", 12000), await text());

  // Emergency graphics
  await until('st().position > 1'); await sleep(300);
  check('no emergency graphic while the programme plays', await ev("!st().emergency && !st().graphics.includes('slate')") && !red(await pixel()), (await pixel()).join());
  await ev("setItems([{ ...added.clips[2], id: 'lost' }]); cmd('jump', { id: 'lost' }); void 0");
  check('standby shows the emergency graphic', await until("st().emergency === 'standby' && st().graphics.includes('slate')", 12000) && (await sleep(700), red(await pixel())), (await pixel()).join() + ' ' + await ev('st().emergency'));
  await ev("cmd('graphic', { id: 'slate', on: false }); void 0"); await sleep(500);
  check('Hide does not remove it during the emergency', await ev("st().graphics.includes('slate')"));
  await shot('slate.png');
  await ev("setItems([added.clips[0]]); cmd('jump', { id: added.clips[0].id }); void 0");
  check('it leaves when the programme returns', await until("!st().emergency && !st().graphics.includes('slate') && st().playing", 12000) && (await sleep(700), !red(await pixel())), (await pixel()).join());
  await ev("patch({ standby: null, filler: { enabled: false, clips: [] } }); cmd('stop'); void 0");
  check('an empty picture on air shows it too', await until("st().onAir && st().emergency === 'blank' && st().graphics.includes('slate')") && (await sleep(700), red(await pixel())), (await pixel()).join());
  check('and raises an alert', await until("(refreshAlerts(), showAlerts(), document.body.textContent.includes('Nothing to show on air'))", 3000));
  await ev("document.querySelectorAll('dialog[open]').forEach(d => d.close()); cmd('jump', { id: added.clips[0].id }); void 0"); await until("st().playing && !st().emergency"); await sleep(500);

  // Crash, then a person decides
  check('the session is on record while on air', !session().clean && Object.values(session().channels).some(x => x.onAir && x.playing));
  await crash(); await start();
  check('after a crash it asks', await until("[...document.querySelectorAll('dialog[open] h2')].some(x => x.textContent === 'Return to air?')") && await ev('!st().onAir'));
  await shot('recovery.png'); await press('Return to air');
  check('and returns to air when told to', await until("st().onAir && st().playing && Object.values(st().targets).every(t => t.state === 'live')", 12000));
  await crash(); await start(); await until("document.querySelector('dialog[open]')"); await press('Stay off air'); await sleep(600);
  check('Stay off air is respected', await ev('!st().onAir')); await crash(); await start(); await sleep(600);
  check('and not asked again', await ev("!document.querySelector('dialog[open]') && !st().onAir"));

  // Unattended
  await ev("patch({ autoRecover: true }); cmd('onAir', { on: true }); cmd('play'); void 0"); await until('st().onAir && st().playing'); await sleep(900);
  await crash(); await start();
  check('an unattended channel returns by itself', await until("st().onAir && st().playing", 12000) && await ev("!document.querySelector('dialog[open]')"));
  await sleep(600); await crash(); await start();
  check('but asks when it stops again straight away', await until("[...document.querySelectorAll('dialog[open] h2')].some(x => x.textContent === 'Return to air?')") && await ev('!st().onAir'));
  await press('Return to air'); await until('st().onAir && st().playing');

  // Control window
  const before = await ev('st().position'); await ev('location.reload()').catch(() => {}); await sleep(1500); await until("S.channels.length > 0 && st().onAir");
  check('reopening the control window does not disturb the channel or ask again', await ev(`st().onAir && st().position > ${before} && !document.querySelector('dialog[open]')`));

  // Normal close
  await ev("cmd('onAir', { on: false }); cmd('stop'); void 0"); await until('!st().onAir'); await sleep(300);
  spawn('taskkill', ['/PID', String(app.pid)]); await Promise.race([app.gone, sleep(12000)]);
  check('a normal close is recorded', session().clean === true); if (app.exitCode === null) app.kill(); await app.gone; await sleep(500);
  await start(); await sleep(600);
  check('and nothing is asked next time', await ev("!document.querySelector('dialog[open]') && !st().onAir"));
  check('no script errors', !errors.length, errors.join(' ').slice(0, 400));
  console.log('Screenshots', dir, bad ? bad + ' FAILED' : 'ALL PASSED'); app.kill(); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('ERROR', e.message, errors.join(' ').slice(0, 300), 'in', dir); app?.kill(); process.exit(1); });
