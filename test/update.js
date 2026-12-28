'use strict';
// node test/update.js <folder with makensis.exe> [--full]
// A packaged copy updates itself while two channels are on air to a temporary folder, then again with a setup file that fails.
// The copy has its own names, folder and settings, so an installed Hope Play is not touched. --full uses the real compression and speech model, to time it.
const { spawn, spawnSync, execFileSync } = require('child_process'), fs = require('fs'), path = require('path'), os = require('os');
const { ffmpeg } = require('../src/engine/tools').findTools();
const root = path.join(__dirname, '..'), full = process.argv.includes('--full'), makensis = path.resolve(process.argv[2] || '', 'makensis.exe');
if (!fs.existsSync(makensis)) { console.error('Give the folder with makensis.exe'); process.exit(1); }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-up-')), P = (...n) => path.join(dir, ...n), sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0; const check = (n, ok, d = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d !== '' ? `  (${d})` : ''}`); };
const env = { ...process.env, TEMP: dir, TMP: dir }, PORT = full ? 9353 : 9351, INSPECT = PORT + 1, J = JSON.stringify; delete env.ELECTRON_RUN_AS_NODE;
const installed = P('My apps', 'Hope Play'), exe = path.join(installed, 'Hope Play.exe'), profile = P('Profile'), setup = P('Hope Play Setup 9.9.9.exe');
const version = f => { const p = path.join(f, 'resources/app/package.json'), j = JSON.parse(fs.readFileSync(p, 'utf8')); return v => { if (v) fs.writeFileSync(p, J({ ...j, version: v })); return JSON.parse(fs.readFileSync(p, 'utf8')).version; }; };
async function connect(port, find) {
  for (let i = 0; i < 100; i++) {
    try {
      const t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(find);
      if (t) {
        const ws = new WebSocket(t.webSocketDebuggerUrl), waiting = new Map(); let n = 0;
        await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
        ws.onmessage = e => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); };
        return Object.assign(async x => { const m = await new Promise(r => { waiting.set(++n, r); ws.send(J({ id: n, method: 'Runtime.evaluate', params: { expression: x, awaitPromise: true, returnByValue: true, replMode: true } })); }); if (m.result.exceptionDetails) throw new Error(J(m.result.exceptionDetails).slice(0, 400)); return m.result.result.value; }, { close: () => ws.close() });
      }
    } catch (e) { /* not up yet */ }
    await sleep(200);
  }
  throw new Error('No connection on ' + port);
}
let ev; const page = async () => { ev = await connect(PORT, x => /ui\/index\.html/.test(x.url)); await until('S.channels.length > 0 && !!st().targets'); };
const until = async (x, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(x).catch(() => false)) return true; await sleep(100); } return false; };
const pids = () => execFileSync('powershell', ['-NoProfile', '-Command', "Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith($env:ROOT) } | ForEach-Object { $_.Id }"], { env: { ...process.env, ROOT: installed }, encoding: 'utf8' }).split(/\s+/).filter(Boolean);
const states = () => ev("S.channels.map(c => { const s = live.get(c.id) || {}; return { name: c.name, onAir: s.onAir, playing: s.playing, title: s.title, position: s.position, at: Date.now() }; })");
// Seconds into the 24 clips of 30 s, whichever clip it is.
const place = s => (+s.title.slice(1) - 1) * 30 + s.position;
async function choose(file) {
  const main = await connect(INSPECT, () => true);
  await main(`process.mainModule.require('electron').dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [${J(file)}] }); 1`); main.close();          // an open debugger would keep the app from ending
  await ev("updateDialog(); void 0"); await until("!!document.querySelector('dialog[open]')");
}
(async () => {
  const nsis = path.dirname(makensis), built = P('hope-play-build', 'app');
  if (spawnSync(process.execPath, [path.join(root, 'tools/build-installer.js'), nsis, '--collect'], { env, stdio: 'inherit' }).status) throw new Error('collect failed');
  fs.cpSync(built, installed, { recursive: true }); version(installed)('9.9.8'); version(built)('9.9.9');
  fs.writeFileSync(path.join(installed, 'resources/app/src/old-file.js'), '');
  const model = full ? path.join(root, 'models/ggml-large-v3-q5_0.bin') : P('model.bin'); if (!full) fs.writeFileSync(model, 'model');
  if (full) { fs.mkdirSync(path.join(installed, 'resources/app/models')); fs.copyFileSync(model, path.join(installed, 'resources/app/models/ggml-large-v3-q5_0.bin')); }
  // Its own registry keys, and no shortcuts.
  const nsi = fs.readFileSync(path.join(root, 'tools/installer.nsi'), 'utf8').replaceAll('Software\\Hope Play', 'Software\\Hope Play Update Test').replaceAll('Uninstall\\HopePlay"', 'Uninstall\\HopePlayUpdateTest"').replace(/^\s*CreateShortcut.*$/gm, '');
  if (/CreateShortcut|Software\\Hope Play"|Uninstall\\HopePlay"/.test(nsi)) throw new Error('The test installer still has real names');
  fs.writeFileSync(P('test.nsi'), nsi);
  const make = (script, out) => { const r = spawnSync(makensis, ['/V1', '/INPUTCHARSET', 'UTF8', ...(full ? [] : ['/DFAST']), '/DVERSION=9.9.9', `/DAPP=${built}`, `/DMODEL=${model}`, `/DMODELNAME=${path.basename(model)}`, `/DICON=${path.join(root, 'assets/icon.ico')}`, `/DOUT=${out}`, script], { stdio: 'inherit' }); if (r.status) throw new Error('makensis failed'); };
  make(P('test.nsi'), setup);
  fs.writeFileSync(P('broken.nsi'), nsi.replace('Section\n', 'Section\n  SetErrorLevel 7\n  Quit\n').replace('Section\r\n', 'Section\r\n  SetErrorLevel 7\r\n  Quit\r\n').replace(/^\s*File .*$/gm, ''));
  make(P('broken.nsi'), P('Broken.exe'));
  execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=0x2040c0:s=320x180:r=25:d=30', '-f', 'lavfi', '-i', 'sine=f=440:d=30', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', P('Show.mp4')]);

  spawn(exe, [`--user-data-dir=${profile}`, `--remote-debugging-port=${PORT}`, `--inspect=${INSPECT}`, '--mute-audio'], { env, stdio: 'ignore', detached: true }).unref();
  await page();
  await ev(`const added = await api.call('media:add', ${J([P('Show.mp4')])}), items = () => Array.from({ length: 24 }, (_, i) => ({ ...added.clips[0], id: uid(), title: 'P' + (i + 1) })), out = n => [{ id: 't', name: 'Recorder', type: 'file', url: ${J(dir)} + n, enabled: true }];
    const start = new Date(Date.now() - 65000).toTimeString().slice(0, 8), enc = { ...ch().encode, codec: 'libx264', videoKbps: 500 };
    patch({ name: 'Clock', targets: out('\\\\one'), encode: enc, playlists: [{ ...newList('Day'), clock: true, startAt: start, loop: false, items: items() }] });
    if (S.channels.length < 2) { document.querySelector('#addChannel').click(); } void 0`);
  await until('S.channels.length === 2 && S.channels[1].id === chId');
  await ev(`patch({ name: 'Free', targets: out('\\\\two'), encode: enc, playlists: [{ ...newList('Loop'), loop: true, items: items() }] }); void 0`); await sleep(500);
  const air = "S.channels.forEach(c => { call('cmd', { channel: c.id, cmd: 'onAir', on: true }); call('cmd', { channel: c.id, cmd: 'play' }); }); void 0", back = "S.channels.length === 2 && S.channels.every(c => live.get(c.id)?.onAir && live.get(c.id)?.playing && live.get(c.id).position > 1 && Object.values(live.get(c.id).targets).every(t => t.state === 'live'))";
  await ev(air); check('two channels are on air', await until(back), J(await states()));

  await ev("cmd('pause', { on: true }); void 0"); await until('st().paused'); await choose(setup);
  check('a paused channel is named, and holds the update back', await ev("document.querySelector('dialog[open] .err').textContent.includes('Free is paused') && document.querySelector('dialog[open] .primary').disabled"));
  await ev("document.querySelector('dialog[open]').close(); cmd('pause', { on: false }); void 0"); await until('!st().paused'); await sleep(1500);

  for (const [label, file, expected] of [['update', setup, '9.9.9'], ['failed update', P('Broken.exe'), '9.9.9']]) {
    await choose(file); const text = await ev("document.querySelector('dialog[open]').textContent");
    check(label + ': says who goes off air', /Clock, Free go off air/.test(text) && /9\.9\.9/.test(text), text.slice(0, 90));
    const before = await states(), old = pids(); await ev("document.querySelector('dialog[open] .primary').click()"); const t0 = Date.now();
    let gone = false; for (let i = 0; i < 150 && !gone; i++) { await sleep(200); gone = !pids().some(x => old.includes(x)); }
    check(label + ': closes completely', gone); if (!gone) throw new Error('It is still open');
    for (let i = 0; i < 1200 && !pids().length; i++) await sleep(500);
    await page(); const ok = await until(back, 30000), secs = (Date.now() - t0) / 1000, now = await states();
    check(label + ': both channels are back on air by themselves', ok && await ev("!document.querySelector('dialog[open]')"), secs.toFixed(0) + ' s off air at most');
    check(label + ': the version is right', version(installed)() === expected && await ev(`S.version === '${expected}'`));
    for (const i of [0, 1]) { const moved = place(now[i]) - place(before[i]), passed = (now[i].at - before[i].at) / 1000; check(`${label}: ${now[i].name} goes on by the clock`, Math.abs(moved - passed) < 5, `moved ${moved.toFixed(1)} s in ${passed.toFixed(1)} s, now ${now[i].title}`); }
    if (label === 'update') { check('old files are gone and settings are kept', !fs.existsSync(path.join(installed, 'resources/app/src/old-file.js')) && await ev("S.channels[0].name === 'Clock' && S.updated.to === '9.9.9'")); }
    else check('the installer failure is on record', /code 7/.test(fs.readFileSync(path.join(profile, 'update.log'), 'utf8')));
  }
  console.log(fs.readFileSync(path.join(profile, 'update.log'), 'utf8').trim());
  console.log(bad ? bad + ' FAILED' : 'ALL PASSED', dir);
})().catch(e => { bad++; console.error('ERROR', e.message, dir); try { console.error(fs.readFileSync(path.join(profile, 'update.log'), 'utf8')); } catch { /* none */ } }).finally(async () => {
  for (const p of pids()) spawnSync('taskkill', ['/F', '/PID', p]);
  for (const k of ['HKCU\\Software\\Hope Play Update Test', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\HopePlayUpdateTest']) spawnSync('reg', ['delete', k, '/f']);
  await sleep(500); if (!bad) try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* still closing */ }
  process.exit(bad ? 1 : 0);
});
