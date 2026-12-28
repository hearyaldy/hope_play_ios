'use strict';
// End-to-end test: three channels at once, real encoders, real RTMP / SRT / UDP receivers.
const { spawn, spawnSync, fork, execFile } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const { findTools } = require('../src/engine/tools');
const { probe } = require('../src/engine/probe');
const { probeGpu } = require('../src/engine/gpu'); let gpu;
const { ffmpeg, ffprobe } = findTools();
const dir = fs.mkdtempSync(path.join(process.env.TEST_TMP || os.tmpdir(), 'mc-streams-'));
const P = n => path.join(dir, n), sleep = ms => new Promise(r => setTimeout(r, ms));
const ff = args => new Promise((ok, no) => execFile(ffmpeg, ['-hide_banner', '-y', ...args], { maxBuffer: 5e7 }, (e, o, err) => e ? no(new Error(err.slice(-800))) : ok(err)));
const results = []; const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`); };

// Solid colour with a white flash and a beep at the start of every second, for sync measurement.
const make = (f, color, size, fps, sec, extra = []) => ff(['-f', 'lavfi', '-i', `color=${color}:s=${size}:r=${fps}:d=${sec},drawbox=c=white:t=fill:enable='lt(mod(t,1),0.1)'`,
  '-f', 'lavfi', '-i', `aevalsrc='if(lt(mod(t,1),0.1),0.5*sin(2*PI*1000*t),0)':s=44100:d=${sec}`, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', ...extra, P(f)]);
const procs = [];
const recv = (name, args) => { const p = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args, '-c', 'copy', P(name)], { stdio: ['pipe', 'ignore', 'pipe'] }); p.err = ''; p.stderr.on('data', d => { p.err += d; }); procs.push(p); return p; };

function channel(config) {
  const c = { log: [], asrun: [], status: null, seen: new Set() };
  c.p = fork(path.join(__dirname, '../src/engine/channel.js'), [], { serialization: 'advanced' });
  c.p.on('message', m => {
    if (m.t === 'log') c.log.push(`${m.level}: ${m.text}`);
    if (m.t === 'asrun') c.asrun.push(m.row);
    if (m.t === 'status') { c.status = m; Object.entries(m.targets).forEach(([k, t]) => c.seen.add(k + ':' + t.state)); }
    if (m.t === 'graphics') for (const id of m.ids) {
      const box = Buffer.alloc(120 * 120 * 4); for (let i = 0; i < box.length; i += 4) box.set([255, 255, 0, 255], i);
      c.p.send({ t: 'sprites', id, replace: true, layers: [{ id: 'e', order: 0, kind: 'static', x: 40, y: 40, w: 120, h: 120, opacity: 1, rgba: box }] });
    }
  });
  c.p.send({ t: 'init', config, env: { ffmpeg, gpu, preview: true } });
  c.cmd = (cmd, x = {}) => c.p.send({ t: 'cmd', cmd, ...x });
  return c;
}
const run = (bin, args) => new Promise(ok => execFile(bin, args, { maxBuffer: 5e7, encoding: 'buffer' }, (e, o) => ok({ stdout: o })));
const info = async f => JSON.parse((await run(ffprobe, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', P(f)])).stdout);
const packets = async f => (await run(ffprobe, ['-v', 'error', '-select_streams', 'v', '-show_entries', 'packet=dts_time', '-of', 'csv=p=0', P(f)])).stdout.toString().trim().split(/\s+/).map(parseFloat).filter(isFinite);
// Average colour of each frame in a corner that graphics do not cover.
const colours = async f => { const o = (await run(ffmpeg, ['-v', 'error', '-i', P(f), '-vf', 'crop=iw/4:ih/4:iw*0.7:ih*0.7,scale=1:1:flags=area', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'])).stdout;
  const a = []; for (let i = 0; i + 2 < o.length; i += 3) { const [r, g, b] = o.subarray(i, i + 3); a.push(r > 180 && g > 180 && b > 180 ? 'w' : r > 150 && g > 150 ? 'y' : r > 150 && b > 150 ? 'm' : g > 150 && b > 150 ? 'c' : r > 150 ? 'R' : g > 90 ? 'G' : b > 150 ? 'B' : 'k'); } return a; };
const runs = a => a.filter(x => x !== 'w').reduce((o, x) => { if (o.length && o[o.length - 1][0] === x) o[o.length - 1][1]++; else o.push([x, 1]); return o; }, []).filter(r => r[1] > 2);
// Offset between flash and beep, median over the recording, in ms.
async function sync(f) {
  const v = (await run(ffprobe, ['-v', 'error', '-f', 'lavfi', `movie='${P(f).replace(/\\/g, '/').replace(/:/g, '\\:')}',crop=iw/4:ih/4:iw*0.7:ih*0.7,signalstats`, '-show_entries', 'frame=pts_time:frame_tags=lavfi.signalstats.YAVG', '-of', 'csv=p=0'])).stdout.toString().trim().split(/\r?\n/).map(l => l.split(',').map(Number));
  const flashes = v.filter((x, i) => i && x[1] > 200 && v[i - 1][1] < 200).map(x => x[0]);
  const vs = JSON.parse((await run(ffprobe, ['-v', 'error', '-show_entries', 'stream=codec_type,start_time', '-of', 'json', P(f)])).stdout).streams;
  const a0 = +vs.find(s => s.codec_type === 'audio').start_time, v0 = +vs.find(s => s.codec_type === 'video').start_time - v[0][0];
  const pcm = (await run(ffmpeg, ['-v', 'error', '-i', P(f), '-vn', '-ac', '1', '-ar', '8000', '-f', 's16le', '-'])).stdout;
  const s = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length >> 1), beeps = []; let quiet = 9999;
  for (let i = 0; i < s.length; i++) { if (Math.abs(s[i]) > 2500) { if (quiet > 2000) beeps.push(a0 + i / 8000); quiet = 0; } else quiet++; }
  const d = flashes.map(t => { const x = t + v0; return beeps.reduce((m, b) => Math.abs(b - x) < Math.abs(m) ? b - x : m, 9); }).filter(x => Math.abs(x) < 0.45).sort((a, b) => a - b);
  return { n: d.length, ms: Math.round(d[d.length >> 1] * 1000) };
}

(async () => {
  console.log('Working in', dir);
  gpu = await probeGpu(ffmpeg); console.log('Graphics:', gpu.encoders.join(' ') || 'none', '/ decode', gpu.decode || 'CPU');
  await Promise.all([make('red.mp4', 'red', '1920x1080', 25, 5), make('green.mp4', 'lime', '1280x720', 30, 5), make('blue.mkv', 'blue', '640x480', 24, 5),
    make('yellow.mp4', 'yellow', '1280x720', 25, 4), make('mag.mp4', 'magenta', '1280x720', 50, 40), make('cyan.mp4', 'cyan', '1280x720', 25, 40, ['-g', '25']),
    ff(['-f', 'lavfi', '-i', 'color=blue:s=1280x720:r=25:d=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', P('silent.mp4')])]);
  const clip = async f => ({ id: f, type: 'file', title: f, path: P(f), info: await probe(ffprobe, P(f)) });
  const [red, green, blue, yellow, mag, silent] = await Promise.all(['red.mp4', 'green.mp4', 'blue.mkv', 'yellow.mp4', 'mag.mp4', 'silent.mp4'].map(clip));
  const enc = { codec: 'h264_nvenc', videoKbps: 5000, audioKbps: 128, gop: 1 };

  const rA = recv('A-rtmp.flv', ['-listen', '1', '-i', 'rtmp://127.0.0.1:19351/live/keyA']);
  const rB = recv('B-srt.ts', ['-i', 'srt://127.0.0.1:19001?mode=listener&passphrase=testphrase123&pbkeylen=16']);
  const rC = recv('C-udp.ts', ['-i', 'udp://127.0.0.1:19002?fifo_size=100000&overrun_nonfatal=1']);
  await sleep(700);

  const soon = new Date(Date.now() + 12000), hms = d => [d.getHours(), d.getMinutes(), d.getSeconds()].map(x => String(x).padStart(2, '0')).join(':');
  const A = channel({
    id: 'A', name: 'A', format: { width: 1920, height: 1080, fps: '25' }, encode: enc, loop: true, items: [red, { id: 'gone', type: 'file', title: 'missing', path: P('nope.mp4'), info: { duration: 5, hasVideo: true, hasAudio: true } }, green, blue, silent],
    targets: [{ id: 't1', name: 'rtmp', type: 'rtmp', url: 'rtmp://127.0.0.1:19351/live', key: 'keyA' }, { id: 't2', name: 'rec', type: 'file', url: dir }],
    graphics: [{ id: 'logo', trigger: 'always' }]
  });
  const B = channel({
    id: 'B', name: 'B', format: { width: 1280, height: 720, fps: '50' }, encode: { ...enc, videoKbps: 4000 }, items: [mag], blocks: [{ id: 'ads', kind: 'ad', clips: [yellow] }],
    events: [{ id: 'e', name: 'ad break', time: hms(soon), action: 'block', ref: 'ads', mode: 'cut', after: 'resume' }],
    targets: [{ id: 't1', name: 'srt', type: 'srt', url: 'srt://127.0.0.1:19001', passphrase: 'testphrase123', latency: 200 }]
  });
  const C = channel({
    id: 'C', name: 'C', format: { width: 1280, height: 720, fps: '29.97' }, encode: { ...enc, codec: 'libx264', videoKbps: 3000 }, loop: true, items: [green],
    inputs: [{ id: 'in', name: 'srt in', type: 'url', url: 'srt://127.0.0.1:19003?mode=listener', armed: true, returnAfter: 2 }],
    targets: [{ id: 't1', name: 'udp', type: 'udp', url: 'udp://127.0.0.1:19002', muxKbps: 4500 }, { id: 'bad', name: 'dead server', type: 'rtmp', url: 'rtmp://127.0.0.1:19999/live', key: 'SECRETKEY' }]
  });
  const all = [A, B, C];
  all.forEach(c => { c.cmd('onAir', { on: true }); c.cmd('play'); });
  const cam = spawn(ffmpeg, ['-loglevel', 'error', '-re', '-i', P('cyan.mp4'), '-c', 'copy', '-f', 'mpegts', 'srt://127.0.0.1:19003?mode=caller'], { stdio: 'ignore' });
  const t0 = Date.now();
  await sleep(8000);
  if (!all.every(c => c.status && c.status.targets.t1 && c.status.targets.t1.state === 'live')) { console.log(all.map(c => c.log.join('\n') + JSON.stringify(c.status && c.status.targets)).join('\n---\n')); console.log(procs.map(p => p.err).join('|')); all.forEach(c => c.p.kill()); procs.forEach(p => p.kill()); cam.kill(); process.exit(2); }
  await sleep(4000); C.cmd('live', { id: 'in' });
  await sleep(6000); check('live input is on air', C.status.kind === 'live' && !C.status.liveLost && C.status.inputs.in, JSON.stringify(C.status.inputs));
  cam.kill('SIGKILL');
  await sleep(6500); check('lost live input returns to the playlist', C.status.kind === 'main', C.status.kind);
  await sleep(3000);
  const secs = (Date.now() - t0) / 1000;
  const mem = spawnSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${all.map(c => c.p.pid).join(',')} | ForEach-Object { [math]::Round($_.WorkingSet64/1MB).ToString() + 'MB/' + [math]::Round($_.CPU/${secs}*100).ToString() + '%' }) -join ' '`]).stdout.toString().trim();
  const st = all.map(c => c.status);
  all.forEach(c => c.p.send({ t: 'close' }));
  await sleep(3500);
  for (const p of procs) if (p.exitCode === null) p.stdin.write('q');
  await sleep(1500);
  procs.forEach(p => p.exitCode === null && p.kill());
  console.log('Engine load per channel (memory / one CPU core):', mem);

  check('no encoder drops, no late frames', st.every(s => !s.dropped && !s.late), st.map(s => `${s.dropped}/${s.late} ${s.codec}`).join(', '));
  check('targets live', [A, B, C].every(c => c.seen.has('t1:live')) && A.seen.has('t2:live'));
  check('dead target only affects itself', C.seen.has('bad:retrying') && st[2].targets.t1.state === 'live' && st[2].targets.t1.lost === 0);
  check('stream key is never logged', !C.log.concat(A.log, B.log).join().match(/SECRETKEY|testphrase123|keyA/));
  check('missing file skipped and logged', A.log.some(l => /Cannot play "missing"/.test(l)));
  const rec = fs.readdirSync(dir).find(f => /^rec-/.test(f));
  const spec = [['A-rtmp.flv', 1920, 25], [rec, 1920, 25], ['B-srt.ts', 1280, 50], ['C-udp.ts', 1280, 30000 / 1001]];
  await Promise.all(spec.map(async ([f, w, fps]) => {
    let i; try { i = await info(f); } catch (e) { i = { streams: [] }; }
    const v = (i.streams || []).find(s => s.codec_type === 'video'), a = (i.streams || []).find(s => s.codec_type === 'audio');
    if (!v || !a) { check(`${f} received`, false, 'no streams: ' + procs.map(p => p.err.slice(-200)).join('|')); return; }
    const d = await packets(f), gap = Math.max(...d.slice(1).map((x, k) => x - d[k])), len = d[d.length - 1] - d[0];
    check(`${f} picture is continuous`, v.width === w && gap < 1.6 / fps && len > secs - 6, `${v.codec_name} ${v.width}x${v.height}, ${d.length} frames, ${len.toFixed(1)} s, largest step ${(gap * 1000).toFixed(0)} ms`);
    const s = await sync(f); check(`${f} sound matches picture`, s.n > 8 && Math.abs(s.ms) <= 45, `median ${s.ms} ms over ${s.n} beeps`);
  }));
  const seq = async f => runs(await colours(f)).map(r => r[0] + r[1]).join(' ');
  const [a, b, c] = await Promise.all(['A-rtmp.flv', 'B-srt.ts', 'C-udp.ts'].map(seq));
  check('channel A plays its own list with no black between clips', /R\d+ G\d+ B\d+ R/.test(a) && !/ k\d+ /.test(a), a);
  check('channel B: scheduled ad cut in, then programme resumed', /m\d+ y\d+ m\d+/.test(b) && !/ k\d+ /.test(b), b);
  check('channel C: playlist, live, playlist', /G\d+ c\d+ (k\d+ )?G/.test(c), c);
  const ad = B.asrun.find(r => r.kind === 'ad');
  check('ad started on time', ad && Math.abs(ad.start - soon.setMilliseconds(0)) < 150, ad && `${ad.start - soon} ms`);
  const px = spawnSync(ffmpeg, ['-v', 'error', '-ss', '8', '-i', P('A-rtmp.flv'), '-frames:v', '1', '-vf', 'crop=80:80:60:60,scale=1:1:flags=area', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-']).stdout;
  check('graphic is in the stream', px[0] > 200 && px[1] > 200 && px[2] < 60, [...px].join(','));
  console.log('\nLogs:\n' + all.map((x, i) => 'ABC'[i] + ' ' + x.log.join('\n  ')).join('\n'));
  const bad = results.filter(x => !x).length;
  console.log(`\n${results.length - bad}/${results.length} passed`);
  if (!bad) fs.rmSync(dir, { recursive: true, force: true });
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
