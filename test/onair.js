'use strict';
// In the real app: the time on air, and scrolling to the playing playlist and clip. Records to a temporary folder.
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), path = require('path'), os = require('os');
const { ffmpeg } = require('../src/engine/tools').findTools();
const dir = fs.mkdtempSync(path.join(process.env.TEST_TMP || os.tmpdir(), 'mc-onair-')), P = n => path.join(dir, n), sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0; const check = (n, ok, d = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d !== '' ? `  (${d})` : ''}`); };
const env = { ...process.env }, PORT = 9361, J = JSON.stringify; delete env.ELECTRON_RUN_AS_NODE;
const errors = []; let app, ws, waiting, n = 0;
const send = (method, params = {}) => new Promise(r => { waiting.set(++n, r); ws.send(J({ id: n, method, params })); });
const ev = async x => { const m = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true, userGesture: true, replMode: true }); if (m.result.exceptionDetails) throw new Error((m.result.exceptionDetails.exception?.description || 'eval failed') + ' in ' + x.slice(0, 120)); return m.result.result.value; };
const until = async (x, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(x).catch(() => false)) return true; await sleep(80); } return false; };
const shot = async f => fs.writeFileSync(P(f), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
const size = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
const text = () => ev("document.querySelector('dialog[open]')?.textContent || ''");
async function start() {
  app = spawn(require('electron'), ['.', `--user-data-dir=${P('Hope Play')}`, `--remote-debugging-port=${PORT}`, '--mute-audio'], { cwd: path.join(__dirname, '..'), env, stdio: 'ignore' });
  app.gone = new Promise(r => app.on('exit', r)); ws = null; waiting = new Map();
  for (let i = 0; i < 60 && !ws; i++) { await sleep(200); try { const t = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(x => /ui\/index\.html/.test(x.url)); if (t) { const s = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r, j) => { s.onopen = r; s.onerror = j; }); ws = s; } } catch (e) { /* not up yet */ } }
  if (!ws) throw new Error('The app did not start');
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) waiting.get(m.id)?.(m); else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
  await send('Runtime.enable'); await until("S.channels.length > 0 && !!$('#rows') && !!st().targets"); await size(1366, 768);
}
(async () => {
  try {
    execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=25:d=60', '-f', 'lavfi', '-i', 'sine=f=440:d=60', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', P('Show.mp4')]);
    await start();
    await ev(`const added = await api.call('media:add', ${J([P('Show.mp4')])}), items = p => Array.from({ length: 30 }, (_, i) => ({ ...added.clips[0], id: p + i, title: p + ' ' + (i + 1) }));
      patch({ name: 'Main', playlists: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map(n => ({ ...newList(n), id: n, items: items(n) })), targets: [{ id: 't', name: 'Recorder', type: 'file', url: ${J(P('out'))}, enabled: true }] }); choose(chId); void 0`);
    const order = () => ev("[...document.querySelectorAll('#lists .pl')].map(p => p.dataset.list).join('')"), time = () => ev("$('#airTime').textContent"), height = () => ev("$('#dock').offsetHeight");

    // Time on air
    check('no time off air', await time() === 'Off air'); check('playlists in their own order while stopped', await order() === 'ABCDEFGH', await order());
    const low = await height();
    await ev("cmd('onAir', { on: true }); cmd('playlist', { id: 'F', mode: 'cut', play: true }); void 0"); await until("st().onAir && st().playing && st().listId === 'F'"); await sleep(3000);
    const first = await time(); check('the time on air runs', /^00:00:0[2-6]$/.test(first), first);
    await ev("cmd('onAir', { on: true }); void 0"); await sleep(1500); check('a second command does not start it again', await time() > first, await time());
    check('the controls keep their height', await height() === low, `${low} → ${await height()}`);
    const days = await ev("(() => { const s = { ...st() }; s.airSince = s.at - (12 * 86400 + 3723) * 1000; live.set(chId, s); update(); const e = $('#airTime'); return [e.textContent, e.offsetWidth <= e.parentElement.clientWidth] })()"); check('days fit', days[1], days[0]);
    await ev("patch({ blocks: Array.from({ length: 9 }, (_, i) => ({ id: 'b' + i, name: 'Break ' + i, kind: 'ad', clips: [] })), inputs: Array.from({ length: 5 }, (_, i) => ({ id: 'i' + i, name: 'Camera ' + i, type: 'url', url: 'udp://127.0.0.1:1', armed: false })) }); quick(); void 0");
    check('it stays in sight beside many controls', await ev("$('.airTimeBox').getBoundingClientRect().right <= $('#quick').getBoundingClientRect().right + 1")); await shot('many.png'); await ev("patch({ blocks: [], inputs: [] }); quick(); void 0");
    await ev('showMonitoring()'); check('Monitoring shows it', /On air (\d+d )?\d\d:\d\d:\d\d · /.test(await text())); await ev("document.querySelector('dialog[open]').close()");

    // The playing playlist
    const listTop = "Math.round($('[data-list=F]').getBoundingClientRect().top - $('#lists .scroll').getBoundingClientRect().top)", listOnTop = async () => Math.abs(await ev(listTop)) <= 6;
    check('the list scrolls to the playing playlist', await listOnTop(), await ev(listTop)); check('without changing the order', await order() === 'ABCDEFGH', await order());
    await ev("$('#lists .scroll').scrollTop = 0; void 0"); await sleep(5500); check('and leaves it alone after that', await ev("$('#lists .scroll').scrollTop") === 0);
    await ev("cmd('playlist', { id: 'H', mode: 'cut', play: true }); void 0"); await until("st().listId === 'H'"); await ev("cmd('playlist', { id: 'F', mode: 'cut', play: true }); void 0"); await until("st().listId === 'F'"); await sleep(500);
    check('until another playlist starts', await listOnTop(), await ev(listTop));

    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    const dash = () => ev("getComputedStyle($('#lists .pl > svg rect')).strokeDashoffset"), one = await dash(); await sleep(300);
    check('the outline moves with Windows animations off', await ev("matchMedia('(prefers-reduced-motion:reduce)').matches && getComputedStyle($('#lists .pl > svg rect')).stroke !== 'none'") && await dash() !== one, one);
    await send('Emulation.setEmulatedMedia', { features: [] });

    // The playing clip
    await ev("openId.set(chId, 'F'); playlist(); void 0");
    const gap = "Math.round($('#rows tr.now').getBoundingClientRect().top - $('#rows th').getBoundingClientRect().bottom)", onTop = id => until(`$('#rows tr.now')?.dataset.id === '${id}' && Math.abs(${gap}) <= 1`, 9000);
    const cut = async id => { await ev(`cmd('jump', { id: '${id}' }); void 0`); return onTop(id); };
    check('the playing clip scrolls to the top', await cut('F12'), await ev(gap)); await shot('clip.png');
    await ev("$('#rows').scrollTop = 0; void 0"); await sleep(5500); check('a redraw leaves the scrolling alone', await ev("$('#rows').scrollTop") === 0);
    check('the last clip reaches the top as well', await cut('F29'), await ev(gap)); await shot('last.png');
    await ev("rowsTouched = Date.now(); cmd('jump', { id: 'F3' }); void 0"); await until("$('#rows tr.now')?.dataset.id === 'F3'"); await sleep(500);
    check('it waits while someone works in the list', await ev("$('#rows').dataset.playing") === 'F29'); check('then moves', await until("$('#rows').dataset.playing === 'F3'", 16000) && await onTop('F3'));
    await ev("rowsTouched = Date.now(); [...document.querySelectorAll('#rows tr[data-id=F8] button')].find(b => b.textContent === 'Play').click()"); await until("$('#rows tr.now')?.dataset.id === 'F8'"); await sleep(400);
    check('Play on a clip does not wait', Math.abs(await ev(gap)) <= 1, await ev(gap));
    check('the playing order did not change', await ev("openList().items.every((i, n) => i.id === 'F' + n)"));
    await size(1920, 1080); await sleep(5500); await shot('large.png');

    await ev("cmd('onAir', { on: false }); cmd('stop'); void 0"); await until('!st().onAir && !st().playing'); await sleep(300);
    check('no time after going off air', await time() === 'Off air');
    await sleep(1500); check('no errors in the window', !errors.length, errors.join(' | '));
  } catch (e) { bad++; console.error(e); }
  if (app) app.kill();
  console.log(bad ? `${bad} failed` : 'All passed', dir); process.exit(bad ? 1 : 0);
})();
