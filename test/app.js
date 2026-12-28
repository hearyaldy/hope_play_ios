'use strict';
// Drives the real desktop app through its debug port. Uses a throwaway settings folder.
const { spawn, execFileSync, spawnSync } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os');
const { ffmpeg, ffprobe } = require('../src/engine/tools').findTools();
const dir = fs.mkdtempSync(path.join(process.env.TEST_TMP || os.tmpdir(), 'mc-app-')), P = n => path.join(dir, n), sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0; const check = (n, ok, d = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? `  (${d})` : ''}`); };
const gen = (f, src, size, sec) => execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', `${src}=s=${size}:r=25:d=${sec}`, '-f', 'lavfi', '-i', `sine=f=440:d=${sec}`, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', P(f)]);
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const PORT = 9337;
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
  console.log('Working in', dir);
  gen('Morning Show.mp4', 'testsrc2', '1920x1080', 12); gen('Evening News.mp4', 'smptehdbars', '1280x720', 12); gen('Spot A.mp4', 'testsrc', '640x360', 4);
  // Captions: a file for one clip, and real speech (a Windows voice) for the automatic ones.
  fs.writeFileSync(P('Evening News.srt'), '1\n00:00:04,000 --> 00:00:06,000\nCaption from a file\n');
  const model = fs.existsSync(path.join(__dirname, '../models')) && fs.readdirSync(path.join(__dirname, '../models')).some(n => /^ggml-.*\.bin$/.test(n));
  execFileSync('powershell', ['-NoProfile', '-Command', "Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SetOutputToWaveFile($env:WAV); $s.Speak('Good evening and welcome to the news.'); $s.Dispose()"], { env: { ...process.env, WAV: P('v.wav') } });
  execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=0x203050:s=640x360:r=25', '-i', P('v.wav'), '-shortest', '-c:v', 'libx264', '-c:a', 'aac', P('Talk.mp4')]);
  execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=0x00ff00:s=200x200,format=rgba', '-frames:v', '1', P('logo.png')]);
  launch(); let c = await connect(); const { ev } = c;
  await until(() => ev('!!chId && !!st().targets'));
  await c.shot('0-first-run.png');
  const J = JSON.stringify;
  await ev(`var added = await api.call('media:add', ${J(['Morning Show.mp4', 'Evening News.mp4', 'Spot A.mp4'].map(P))}); patch({ name: 'News HD', playlists: [{ ...newList('Monday'), id: 'mon', items: [{ ...added.clips[0], category: 'Programme' }, { ...added.clips[1], category: 'News' }] }, { ...newList('Tuesday'), id: 'tue', items: [{ ...added.clips[1], id: 'tu1', title: 'Tuesday News' }] }], blocks: [{ id: 'ads', name: 'Ad break 1', kind: 'ad', clips: [added.clips[2]] }], targets: [{ id: 't1', name: 'Main recorder', type: 'file', url: ${J(P('out1'))}, enabled: true }, { id: 't2', name: 'IPTV', type: 'udp', url: 'udp://127.0.0.1:19102', enabled: true, key: '', passphrase: '' }], events: [{ id: 'e1', enabled: true, time: '23:59:00', days: [1,2], action: 'block', ref: 'ads', mode: 'cut', after: 'resume' }] }); choose(chId)`);
  check('media added and probed', await ev('added.clips.length === 3 && added.errors.length === 0'));
  await ev(`setItems([...openList().items, { id: 'b1', type: 'block', blockId: 'ads' }]); patch({ inputs: [{ id: 'cam', name: 'Studio', type: 'url', url: 'udp://127.0.0.1:19177?timeout=3000000', armed: true, hasAudio: true, returnAfter: 5 }], graphics: [
    { id: 'logo', name: 'Logo', trigger: 'always', fade: .2, elements: [el.image(1920, 1080, ${J(P('logo.png'))}, { x: 1700, y: 60, w: 160, h: 160 })] },
    { id: 'tick', name: 'Ticker', trigger: 'manual', fade: .2, elements: [el.ticker(1920, 1080, { runs: [{ text: 'Breaking news: ' , color: '#ffc845' }, { text: 'several styles in one line  ' }, { text: 'ព័ត៌មានថ្មី', size: 48 }] })] },
    { id: 'lt', name: 'Lower third', trigger: 'manual', fade: .2, elements: PRESETS['Lower third'](1920, 1080) },
    { id: 'clk', name: 'Clock', trigger: 'always', fade: .2, elements: PRESETS['Clock'](1920, 1080) }] }); choose(chId)`);
  // Second channel with its own list and target.
  await ev(`document.querySelector('#addChannel').click()`); await until(() => ev('S.channels.length === 2 && S.channels[1].id === chId'));
  await ev(`patch({ name: 'Movies', format: { width: 1280, height: 720, fps: '25' }, captions: { on: true, size: 5, position: 'bottom', margin: 8, look: 'box', color: '#ffffff' }, playlists: [{ ...newList('Films'), items: [{ ...added.clips[1], id: 'm1' }] }], targets: [{ id: 't', name: 'Recorder', type: 'file', url: ${J(P('out2'))}, enabled: true }, { id: 'k', name: 'YouTube', type: 'rtmp', url: 'rtmp://127.0.0.1:19998/live', key: 'topsecretkey', enabled: false }] }); choose(chId)`);
  // The checks before air may list warnings; go on air anyway.
  const air = async () => { await ev(`document.querySelector('#air').click()`); await until(() => ev(`(() => { const d = document.querySelector('dialog[open]'), b = d && [...d.querySelectorAll('button')].find(b => b.textContent === 'Go on air anyway'); if (b) b.click(); return !d || !!b; })()`), 12000); };
  await sleep(800); await air();
  await ev('choose(S.channels[0].id); tab = "Targets"; panel()'); await air();
  check('both channels on air', await until(() => ev(`S.channels.every(c => live.get(c.id)?.onAir && Object.values(live.get(c.id).targets).every(t => t.state === 'live'))`), 15000), await ev('JSON.stringify(S.channels.map(c => live.get(c.id)?.targets))'));
  await ev(`cmd('graphic', { id: 'tick', on: true }); cmd('graphic', { id: 'lt', on: true })`);
  check('graphics follow their buttons', await until(() => ev('st().graphics.length === 4')));
  const cam = spawn(ffmpeg, ['-v', 'error', '-re', '-stream_loop', '-1', '-i', P('Spot A.mp4'), '-c', 'copy', '-f', 'mpegts', 'udp://127.0.0.1:19177?pkt_size=1316'], { stdio: 'ignore' });
  check('live input picture shows before it is on air', await until(() => ev(`st().inputs.cam && document.querySelector('[data-live=cam] canvas').getContext('2d').getImageData(80, 40, 1, 1).data[3] === 255`), 9000));
  await ev(`cmd('restart')`); check('restart goes back to the start of the clip', await until(() => ev('st().position < 1 && st().playing'), 1500));
  await sleep(2500); await c.shot('1-main.png');
  await ev(`document.querySelector('#pause').click()`); await until(() => ev('st().paused')); const held = await ev('st().position'); await sleep(900);
  check('pause holds the clip and stays on air', await ev('st().paused && st().onAir') && Math.abs(await ev('st().position') - held) < 0.05);
  await ev(`document.querySelector('#play').click()`); check('resume carries on', await until(() => ev(`!st().paused && st().position > ${held} + .3`), 3000));
  check('status bar shows load, targets and disk', /targets live.*Lost frames 0.*PC load \d+%.*GB free/.test(await ev(`document.querySelector('#status').textContent`)), await ev(`[...document.querySelectorAll('#status span')].map(x => x.textContent).join(' | ')`));
  // The logo and lower third must really be in the program picture.
  const px = (x, y) => ev(`Array.from(document.querySelector('#pgm').getContext('2d').getImageData(${x}, ${y}, 1, 1).data).join()`);
  const [r, g, b] = (await px(445, 35)).split(',').map(Number); check('logo is in the program picture', g > 200 && r < 60 && b < 60, `${r},${g},${b}`);
  const [r2, g2, b2] = (await px(230, 208)).split(',').map(Number); check('lower third is in the program picture', r2 > 140 && g2 < 80 && b2 < 90, `${r2},${g2},${b2}`);

  // Editor: style part of the text, type, undo, save.
  await ev(`editGraphic(ch().graphics.find(x => x.id === 'lt')); void 0`); await until(() => ev(`!!document.querySelector('.rich')`)); await sleep(500);
  await ev(`document.querySelectorAll('.layer .nm')[1].click()`);
  await ev(`var box = document.querySelector('.rich'); box.focus(); var r = document.createRange(); r.setStart(box.firstChild.firstChild, 0); r.setEnd(box.firstChild.firstChild, 5); getSelection().removeAllRanges(); getSelection().addRange(r); box.dispatchEvent(new KeyboardEvent('keyup'))`);
  await ev(`[...document.querySelectorAll('.fmt button')].find(b => b.title === 'Italic').click(); var ci = document.querySelector('.props input[aria-label="Text color"]'); ci.value = '#ffc845'; ci.dispatchEvent(new Event('input'))`);
  await ev(`r = document.createRange(); r.setStart(box.firstChild.firstChild, 0); r.setEnd(box.firstChild.firstChild, 5); box.focus(); getSelection().removeAllRanges(); getSelection().addRange(r)`); await c.send('Input.insertText', { text: 'Sophea' }); await sleep(300); await c.shot('2-editor.png');
  check('typing keeps mixed styles', await ev(`document.querySelector('.rich').textContent`) === 'Sophea Last' , await ev(`document.querySelector('.rich').innerHTML.slice(0,300)`));
  await ev(`[...document.querySelectorAll('.bar2 button')].find(b => b.textContent === 'Save graphic').click()`); await sleep(300);
  const runs = await ev(`JSON.stringify(ch().graphics.find(x => x.id === 'lt').elements.find(e => e.name === 'Name').runs)`);
  check('partial styling is saved', /"text":"Sophea"/.test(runs) && /italic":true/.test(runs) && JSON.parse(runs).length === 2, runs);

  // Every dialog opens and closes without errors.
  for (const f of ['editTarget()', 'editTarget(ch().targets[0])', 'editEvent()', 'editItem(openList().items[0])', 'addList()', 'editList(openList())', 'catDialog()', 'editInput()', 'setup(ch())']) { await ev(`${f}; void 0`); await until(() => ev(`!!document.querySelector('dialog')`)); if (f === 'editEvent()') await c.shot('3-event.png'); if (f === 'editTarget()') await c.shot('4-target.png'); await ev(`document.querySelectorAll('dialog').forEach(d => d.close())`); }
  for (const t of await ev('Object.keys(sections)')) {
    await ev(`sectionsBtn.click(); sectionMenu.querySelector('[data-section="' + ${J(t)} + '"]').click()`);
    check('opens ' + t, await ev(`document.querySelector('#sectionTitle').textContent === ${J(t)} && !sectionMenu.matches(':popover-open')`));
  }
  await ev(`tab = 'Graphics'; panel()`); await sleep(300); await c.shot('5-graphics.png');

  // Ad break now, then resume.
  await ev(`cmd('block', { id: 'ads', mode: 'cut', after: 'resume' })`);
  check('ad break plays at once', await until(() => ev(`st().kind === 'ad' && st().title === 'Spot A'`), 2000));
  check('then the programme resumes mid-clip', await until(() => ev(`st().kind === 'main' && st().position > 1`), 7000), await ev(`st().title + ' at ' + st().position.toFixed(1)`));

  // Live input form: Stream URL and Stream key.
  await ev('void editInput()'); await until(() => ev("!!document.querySelector('dialog[open] form')"), 12000);
  const put = (label, v) => ev(`(() => { const f = [...document.querySelectorAll('dialog[open] .field')].find(x => x.offsetParent && x.querySelector('span').textContent.startsWith(${JSON.stringify(label)})), i = f && f.querySelector('input'); if (!i) return false; if (i.type === 'checkbox') i.click(); else { i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); } return i.type; })()`);
  const kinds = [await put('Name', 'OBS'), await put('Receive', ''), await put('Stream URL', 'rtmp://0.0.0.0:19178/live'), await put('Stream key', 'liveinputkey9')];
  await c.shot('8-live-input.png'); await ev("document.querySelector('dialog[open] button.primary').click()"); await sleep(300);
  check('live input saves its stream URL and hidden key', kinds.join() === 'text,checkbox,text,password' && await ev("ch().inputs.some(i => i.name === 'OBS' && i.listen && i.url === 'rtmp://0.0.0.0:19178/live' && i.key === 'liveinputkey9')"), kinds.join());

  // Captions panel, automatic captions and the editor, while both channels are on air.
  await ev(`patchList('tue', { items: [...ch().playlists[1].items, { id: 'talk', type: 'file', title: 'Talk', path: ${JSON.stringify(P('Talk.mp4'))}, info: { duration: 3, hasVideo: true, hasAudio: true, height: 360, width: 640 }, disabled: true }] }); openId.set(chId, 'tue'); playlist(); sel.clear(); sel.add('talk'); anchor = 'talk'; tab = 'Captions'; panel(); capRefresh()`);
  check('a clip with a caption file is marked', await until(() => ev("(() => { const marked = id => [...document.querySelectorAll('#rows tr[data-id=' + id + '] .cc')].some(e => e.textContent === 'CC'); return marked('tu1') && !marked('talk'); })()"), 4000));
  if (model) {
    await ev("[...document.querySelectorAll('#panel button')].find(b => b.textContent.startsWith('Caption 1')).click()");
    const made = await until(() => fs.existsSync(P('Talk.en.srt')), 25000), txt = made ? fs.readFileSync(P('Talk.en.srt'), 'utf8') : '';
    check('captions are made from speech', /good evening and welcome to the news/i.test(txt), txt.replace(/\s+/g, ' ') || await ev('JSON.stringify(cap.jobs)'));
    check('the new captions show up in the list', await until(() => ev("!!document.querySelector('#rows tr[data-id=talk] .cc')"), 4000));
  } else { fs.writeFileSync(P('Talk.en.srt'), '1\n00:00:00,500 --> 00:00:02,000\nGood evening\n'); console.log('SKIP  captions from speech: no model'); await ev('capRefresh()'); await sleep(500); }
  await c.shot('9-captions.png');
  await ev("capEdit(openList().items.find(i => i.id === 'talk'))"); await until(() => ev("!!document.querySelector('.cue textarea')"));
  await ev("(() => { const t = document.querySelector('.cue textarea'); t.value = 'Corrected line'; t.dispatchEvent(new Event('input')); })()"); await c.shot('10-caption-editor.png');
  await ev("[...document.querySelectorAll('dialog[open] button')].find(b => b.textContent === 'Save').click()");
  check('a corrected caption is saved', await until(() => /Corrected line/.test(fs.readFileSync(P('Talk.en.srt'), 'utf8')), 3000));
  await ev("openId.set(chId, 'mon'); playlist()");

  // Another playlist: open it without disturbing the air, then switch to it.
  await ev(`document.querySelector('[data-list=tue]').click()`); await sleep(300);
  check('opening a playlist does not change what is on air', await ev(`openList().id === 'tue' && st().listId === 'mon' && document.querySelector('#rows').textContent.includes('Tuesday News')`));
  await c.shot('6-other-list.png');
  await ev(`cmd('playlist', { id: 'tue', mode: 'cut' })`); check('switching puts the other playlist on air', await until(() => ev(`st().listId === 'tue' && st().title === 'Tuesday News'`), 2500));
  cam.kill();
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1180, height: 700, deviceScaleFactor: 1, mobile: false }); await sleep(500); await c.shot('7-small.png');
  const spill = await ev(`[...document.querySelectorAll('#onair *, .transport *, #lists *, #panel *, #topside *, .tools *, .foot *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1 || (!e.closest('#panel') && e.getBoundingClientRect().bottom > innerHeight + 1)).map(e => e.id || e.className || e.tagName).join()`); check('nothing is cut off in the smallest window', !spill, spill);
  await ev("tab = 'Captions'; panel()"); await c.shot('11-small-captions.png');
  await c.send('Emulation.clearDeviceMetricsOverride');

  // Kill one channel's process: it must come back on air and the other must not notice.
  const pid = Number(spawnSync('powershell', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter "ParentProcessId=${app.pid}" | Where-Object CommandLine -match 'channel\\.js' | Sort-Object CreationDate)[0].ProcessId`]).stdout);
  const lateBefore = await ev('live.get(S.channels[1].id).at'); if (pid) process.kill(pid);
  await sleep(1200);
  check('a crashed channel returns to air by itself', !!pid && await until(() => ev(`Date.now() - st().at < 600 && st().onAir && st().playing && st().targets.t1?.state === 'live'`), 12000));
  check('the other channel kept running', await ev('live.get(S.channels[1].id).at') > lateBefore && await ev('live.get(S.channels[1].id).late') === 0 && await ev('live.get(S.channels[1].id).dropped') === 0);
  await sleep(700);
  const saved = fs.readFileSync(P('Hope Play/playout.json'), 'utf8'); check('settings saved, stream key encrypted', /News HD/.test(saved) && !/topsecretkey|liveinputkey9/.test(saved) && /"enc"/.test(saved));
  const errs = c.errors.slice(); check('no script errors in the window', !errs.length, errs.join(' | ').slice(0, 600));
  const logsTxt = await ev(`JSON.stringify([...logs.values()].flat().filter(l => l.level !== 'info').map(l => l.text))`); console.log('Warnings logged:', logsTxt);
  await ev(`S.channels.forEach(c => { api.call('cmd', { channel: c.id, cmd: 'onAir', on: false }); api.call('cmd', { channel: c.id, cmd: 'stop' }) })`); await sleep(1200);
  c.ws.close(); const exit = new Promise(r => app.on('exit', r));
  spawnSync('taskkill', ['/PID', String(app.pid)]); await Promise.race([exit, sleep(5000)]); if (app.exitCode === null) app.kill();
  await sleep(1500); fs.renameSync(P('Hope Play'), P('MultiCast Playout'));   // Also turn one channel back into the old single-playlist format, to test the upgrade.
  { const f = P('MultiCast Playout/playout.json'), d = JSON.parse(fs.readFileSync(f)), x = d.channels[1]; x.items = x.playlists[0].items; x.loop = false; delete x.playlists; fs.writeFileSync(f, JSON.stringify(d)); }
  launch(); c = await connect(); await until(() => c.ev('!!chId'));
  check('settings and stream key carry over from the old app name', await c.ev(`S.channels.length === 2 && S.channels[0].playlists[0].items.length === 3 && S.channels[0].inputs.find(i => i.name === 'OBS').key === 'liveinputkey9' && S.channels[1].playlists[0].items[0].id === 'm1' && S.channels[1].playlists[0].loop === false && S.channels[0].activeId === 'tue' && S.channels[1].targets[1].key === 'topsecretkey' && !S.warning`));
  const rec = d => fs.readdirSync(P(d)).map(f => { const o = spawnSync(ffprobe, ['-v', 'error', '-show_entries', 'stream=codec_type,width:format=duration', '-of', 'csv=p=0', path.join(P(d), f)]).stdout.toString().trim().replace(/\s+/g, ' '); return `${f}: ${o}`; });
  { // Channel 2 has no graphics, so its lower middle only changes when the caption is up (4 s to 6 s of a 12 s clip).
    const rec = fs.readdirSync(P('out2')).filter(n => /\.ts$/.test(n)).map(n => P('out2/' + n))[0];
    const raw = execFileSync(ffmpeg, ['-v', 'error', '-i', rec, '-vf', 'crop=80:40:600:586,scale=1:1:flags=area,format=gray', '-f', 'rawvideo', '-'], { maxBuffer: 1e8 }), base = raw[Math.min(20, raw.length - 1)], runs = [];
    for (let i = 0, on = 0; i <= raw.length; i++) { const x = i < raw.length && Math.abs(raw[i] - base) > 12; if (x && !on) runs.push([i, i]); if (x) runs[runs.length - 1][1] = i; on = x; }
    const len = runs.map(([a, b]) => b - a + 1), gap = runs.slice(1).map(([a], i) => a - runs[i][0]);
    check('captions are in the stream for exactly their time', len.slice(0, -1).length > 0 && len.slice(0, -1).every(n => Math.abs(n - 50) <= 1), `frames shown ${len.join(', ')}; apart ${gap.join(', ')}`);
  }
  const a = rec('out1'), z = rec('out2'); check('each channel recorded its own output', a.length === 2 && z.length === 1 && /1920/.test(a[0]) && /1280/.test(z[0]), [...a, ...z].join('; '));
  const csv = fs.readdirSync(P('Hope Play/logs')).filter(f => /asrun/.test(f)); check('as-run lists written per channel', csv.length === 2, csv.join(', '));
  console.log(fs.readFileSync(P('Hope Play/logs/' + csv.find(f => /News/.test(f))), 'utf8').split('\r\n').slice(0, 6).join('\n'));
  c.ws.close(); app.kill(); console.log(bad ? `${bad} FAILED` : 'ALL PASSED'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('ERROR', e.message); if (app) app.kill(); process.exit(1); });
