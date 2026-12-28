'use strict';
// Listening to channels, meters and the silence warning. Records small files; the PC speakers stay muted.
// Drives the real desktop app through its debug port. Uses a throwaway settings folder.
const { spawn, execFileSync, spawnSync } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os');
const { ffmpeg, ffprobe } = require('../src/engine/tools').findTools();
const dir = fs.mkdtempSync(path.join(process.env.TEST_TMP || os.tmpdir(), 'mc-sound-')), P = n => path.join(dir, n), sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0; const check = (n, ok, d = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? `  (${d})` : ''}`); };
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const PORT = 9343;
let app;
const launch = () => { app = spawn(require('electron'), ['.', '--mute-audio', `--user-data-dir=${P('Hope Play')}`, `--remote-debugging-port=${PORT}`], { cwd: path.join(__dirname, '..'), env, stdio: ['ignore', 'ignore', 'pipe'] }); app.err = ''; app.stderr.on('data', d => { app.err += d; }); };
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
  const gen = (f, tone, sec) => execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', `testsrc2=s=320x180:r=25:d=${sec}`, '-f', 'lavfi', '-i', tone ? `sine=f=${tone}:r=48000:d=${sec},volume=12dB` : `anullsrc=r=48000:cl=stereo:d=${sec}`, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'pcm_s16le', '-ac', '2', P(f)]);
  gen('low.mkv', 440, 30); gen('high.mkv', 1500, 30); gen('hush.mkv', 0, 40);
  launch(); const c = await connect(), ev = c.ev, J = JSON.stringify; await until(() => ev('!!ch()'));
  await ev("(async () => { for (let i = 0; i < 2; i++) document.querySelector('#addChannel').click(), await new Promise(r => setTimeout(r, 700)); })()"); await until(() => ev('S.channels.length === 3'));
  const rec = [];
  for (const [i, [n, f]] of [['Low', 'low.mkv'], ['High', 'high.mkv'], ['Hush', 'hush.mkv']].entries()) {
    fs.mkdirSync(P(n)); rec.push(P(n));
    await ev(`choose(S.channels[${i}].id); api.call('media:add', [${J(P(f))}]).then(r => patch({ name: ${J(n)}, format: { width: 640, height: 360, fps: '25' }, encode: { codec: 'libx264', videoKbps: 500, audioKbps: 128, gop: 2 }, targets: ${i ? `[{ id: 't${i}', type: 'file', name: 'Rec', enabled: true, url: ${J(P(n))} }]` : '[]'}, playlists: [{ ...newList('P'), id: 'p${i}', items: r.clips }] }))`); await sleep(500);
    await ev(`${i ? "cmd('onAir', { on: true }); " : ''}cmd('play')`);
  }
  const t0 = Date.now(); await ev('strip()'); await sleep(1500);
  const ear = async (n, ctrl) => { const p = await ev(`(() => { const r = document.querySelector('.chanbox .ear[data-ear="' + S.channels.find(c => c.name === ${J(n)}).id + '"]').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); for (const type of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x: p[0], y: p[1], button: 'left', clickCount: 1, modifiers: ctrl ? 2 : 0 }); await sleep(1300); };
  const tones = () => ev("(() => { if (!window.an) { window.an = actx.createAnalyser(); an.fftSize = 8192; an.smoothingTimeConstant = 0; master.connect(an); } })(); await new Promise(r => setTimeout(r, 400)); (() => { const d = new Float32Array(an.frequencyBinCount); an.getFloatFrequencyData(d); const at = f => Math.max(...d.slice(Math.round(f / 48000 * 8192) - 3, Math.round(f / 48000 * 8192) + 4)); return [at(440), at(1500)].map(x => x > -45 ? 1 : 0).join(''); })()");
  check('starts silent', await ev("actx === null && !document.querySelector('.ear.on')"));
  await ear('High'); check('a speaker plays that channel only', await tones() === '01', await tones()); check('and does not change which channel is open', await ev("ch().name === 'Hush'"));
  await ear('Low'); check('another speaker takes over', await tones() === '10');
  await ear('High', true); check('Ctrl+click plays both', await tones() === '11');
  await c.shot('sound.png'); await sleep(3000);
  const gaps = await ev("[...ears.values()].map(e => [e.late || 0, e.skipped || 0])"); check('no gaps in the sound', gaps.every(g => g[0] <= 1 && g[1] === 0), 'starts/skips ' + J(gaps));
  await ev("(() => { const r = document.querySelector('#vol input'); r.value = 0; r.oninput(); r.onchange(); })()"); await sleep(300); check('volume at zero is silent', await tones() === '00');
  await ev("(() => { const r = document.querySelector('#vol input'); r.value = 80; r.oninput(); r.onchange(); })()"); await sleep(300);
  await ear('Low', true); { const mid = await ev('ears.size'); await ear('High'); const left = await ev('ears.size'), heard = await tones(); check('clicking again stops listening', left === 0 && heard === '00', `channels heard ${mid} > ${left}, tones ${heard}`); }
  check('every channel shows its own level', await ev("[...document.querySelectorAll('.chan')].map(b => b.querySelector('.mini i').style.height !== '100%').join()") === 'true,true,false');
  const red = n => ev(`[...document.querySelectorAll('.chan')].find(b => b.textContent.includes(${J(n)})).classList.contains('hush')`);
  check('silence on air turns the channel red', await until(() => red('Hush'), 13000 - Math.min(9000, Date.now() - t0 - 1500) + 4000) && !await red('High') && !await red('Low'), await ev("[...document.querySelectorAll('.chan')].map(b => b.lastChild.textContent).join(' | ')"));
  await c.shot('hush.png');
  await ev("cmd('pause', { on: true })"); check('pausing clears the warning', await until(() => red('Hush').then(x => !x), 2000));
  const outs = await ev("await outputs()"); check('sound outputs are listed', outs.length > 1, outs.map(o => o[1]).join(', '));
  const sink = await ev(`S.settings.monitorOutput = ${J((outs[1] || [''])[0])}; await soundOutput(); actx.sinkId === S.settings.monitorOutput`); check('the sound output can be changed', sink);
  await ev("S.settings.monitorOutput = 'gone'; await soundOutput(); actx.sinkId === ''").then(x => check('a missing output falls back to the Windows default', x));
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1180, height: 700, deviceScaleFactor: 1, mobile: false }); await sleep(300); await c.shot('sound-small.png');
  await ev("choose(S.channels[1].id); cmd('onAir', { on: false })"); await sleep(1500);
  { const f = fs.readdirSync(rec[1]).map(x => path.join(rec[1], x))[0], vol = a => (/mean_volume: ([-\d.]+)/.exec(spawnSync(ffmpeg, [...a, '-i', f, '-map', '0:a', '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr) || [])[1], v = [vol(['-ss', '1', '-t', '2']), vol(['-ss', '5', '-t', '3']), vol(['-ss', '10', '-t', '2'])];
    check('listening does not change the broadcast sound', v.every(x => x && Math.abs(x - v[0]) < 0.3), v.join(', ') + ' dB'); }
  check('no script errors', !c.errors.length, c.errors.join(' ').slice(0, 400));
  c.ws.close(); app.kill(); console.log(bad ? `${bad} FAILED` : 'ALL PASSED'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('ERROR', e.message); if (app) app.kill(); process.exit(1); });
