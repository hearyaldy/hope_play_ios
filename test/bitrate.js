'use strict';
// Changes the bitrate on air over a real RTMP connection, by hand and by itself on a slow line. Run with node test/bitrate.js.
const { spawn, spawnSync, fork, execFileSync } = require('child_process'), net = require('net'), fs = require('fs'), path = require('path'), os = require('os');
const { ffmpeg, ffprobe, older } = require('../src/engine/tools').findTools(), { probeGpu } = require('../src/engine/gpu');
const dir = fs.mkdtempSync(path.join(process.env.TEST_TMP || os.tmpdir(), 'mc-rate-')), P = n => path.join(dir, n), sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0; const check = (n, ok, d = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? `  (${d})` : ''}`); };
// Passes data on at a set speed, like a slow line.
function line(port, to, state) {
  return net.createServer(a => {
    state.connections++; const b = net.connect(to, '127.0.0.1'); b.pipe(a); a.on('error', () => {}); b.on('error', () => {});
    let room = 0, last = Date.now(); const q = []; let size = 0; a.on('data', d => { q.push(d); size += d.length; if (size > 65536) a.pause(); });
    const t = setInterval(() => { const now = Date.now(); room = Math.min(room + state.kbps * .125 * (now - last), state.kbps * 125 * .2); last = now; while (q.length && room > 0) { const d = q.shift(); size -= d.length; room -= d.length; b.write(d); } if (size < 65536) a.resume(); }, 20);
    a.on('close', () => { clearInterval(t); q.forEach(d => b.write(d)); b.end(); });
  }).listen(port, '127.0.0.1');
}
(async () => {
  const found = await probeGpu(ffmpeg);
  execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=25:d=60,noise=alls=20:allf=t', '-f', 'lavfi', '-i', 'sine=f=440:d=60', '-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', '12M', '-pix_fmt', 'yuv420p', '-c:a', 'aac', P('a.mp4')]);
  const run = async (name, port, codec, kbps, secs, steps, gpu = found) => {
    const st = { kbps, connections: 0 }, out = P(name + '.flv'), r = spawn(ffmpeg, ['-v', 'error', '-y', '-listen', '1', '-i', `rtmp://127.0.0.1:${port}/live/k`, '-c', 'copy', out], { stdio: ['pipe', 'ignore', 'ignore'] }), srv = line(port + 1, port, st);
    const rec = P(name); fs.mkdirSync(rec); await sleep(700);
    const cfg = { id: name, name, format: { width: 1280, height: 720, fps: '25' }, encode: { codec, videoKbps: 5000, audioKbps: 128, gop: 2, minKbps: 1000 }, loop: true, items: [{ id: 'a', type: 'file', title: 'a', path: P('a.mp4'), info: { duration: 60, hasVideo: true, hasAudio: true, width: 1280, height: 720, fps: '25/1' } }], targets: [{ id: 't', name: 't', type: 'rtmp', url: `rtmp://127.0.0.1:${port + 1}/live`, key: 'k' }, { id: 'f', name: 'f', type: 'file', url: rec }] };
    const p = fork(path.join(__dirname, '../src/engine/channel.js'), [], { serialization: 'advanced' }), logs = []; let s;
    p.on('message', m => { if (m.t === 'status') s = m; if (m.t === 'log') logs.push(m.text); });
    p.send({ t: 'init', config: cfg, env: { ffmpeg, gpu } }); p.send({ t: 'cmd', cmd: 'onAir', on: true }); p.send({ t: 'cmd', cmd: 'play' });
    for (const [at, v] of steps) setTimeout(() => p.send({ t: 'config', config: { ...cfg, encode: { ...cfg.encode, videoKbps: v } } }), at * 1000);
    await sleep(secs * 1000); const end = s; p.send({ t: 'close' }); await sleep(4000); if (r.exitCode === null) { r.stdin.write('q'); await sleep(800); r.kill(); } srv.close();
    const recFile = path.join(rec, fs.readdirSync(rec)[0]);
    const look = f => { const e = spawnSync(ffmpeg, ['-v', 'error', '-i', f, '-f', 'null', '-'], { encoding: 'utf8' }).stderr.trim(); const t = k => spawnSync(ffprobe, ['-v', 'error', '-select_streams', k, '-show_entries', 'packet=dts_time,size', '-of', 'csv=p=0', f], { encoding: 'utf8', maxBuffer: 5e7 }).stdout.trim().split(/\s+/).map(l => l.split(',').map(parseFloat)); const v = t('v'), a = t('a'), gaps = x => x.slice(1).map((q, i) => q[0] - x[i][0]); const part = (from, to) => { const z = v.filter(q => q[0] - v[0][0] >= from && q[0] - v[0][0] < to); return Math.round(z.reduce((n, q) => n + q[1], 0) * 8 / (to - from) / 1000); };
      return { e, v: v.length, len: v.at(-1)[0] - v[0][0], gv: Math.max(...gaps(v)), mv: Math.min(...gaps(v)), ga: Math.max(...gaps(a)), end: a.at(-1)[0] - v.at(-1)[0], part }; };
    return { s: end, logs, st, rtmp: look(out), rec: look(recFile) };
  };
  const smooth = x => !x.e && x.gv < .06 && x.mv > .02 && x.ga < .045 && Math.abs(x.end) < .3, say = x => `${x.v} frames, step ${(x.mv * 1000).toFixed(0)} to ${(x.gv * 1000).toFixed(0)} ms, sound step ${(x.ga * 1000).toFixed(0)} ms ${x.e.slice(0, 200)}`;
  const main = found.encoders.includes('h264_nvenc') ? 'h264_nvenc' : 'libx264';
  // As on a PC with an old NVIDIA driver, where the older FFmpeg does the encoding.
  const old = older && main !== 'libx264' ? { ...found, encoders: ['h264_nvenc'], exe: { h264_nvenc: older } } : null;
  const [m, x, slow, o] = await Promise.all([run('hand', 19411, main, 50000, 30, [[10, 2000], [19, 4000]]), run('cpu', 19421, 'libx264', 50000, 24, [[9, 2000]]), run('slow', 19431, main, 2600, 45, []), old && run('old', 19441, 'hevc_nvenc', 50000, 24, [[9, 2000]], old)]);
  for (const [n, r] of [['by hand', m], ['by hand, CPU encoder', x], ...(o ? [['by hand, FFmpeg for old drivers', o]] : [])]) {
    check(`${n}: stays connected`, r.st.connections === 1 && r.s.targets.t.state === 'live'); check(`${n}: no picture or sound lost`, smooth(r.rtmp) && smooth(r.rec), `${say(r.rtmp)} | ${say(r.rec)}`);
    check(`${n}: the bitrate really changed`, r.rtmp.part(2, 9) > 4000 && r.rtmp.part(14, 18) < 2600, `${r.rtmp.part(2, 9)} then ${r.rtmp.part(14, 18)} kbps`);
  }
  if (o) check('FFmpeg for old drivers: encodes on the card', o.s.codec === 'h264_nvenc' && !o.s.onCpu, o.s.codec);
  check('slow line: lowered by itself, before any video is skipped', slow.s.lowered && slow.s.kbps < 2600 && slow.s.kbps >= 1500 && slow.s.targets.t.lost === 0 && slow.st.connections === 1, `${slow.s.kbps} kbps, skipped ${slow.s.targets.t.lost}`);
  check('slow line: picture and sound are continuous', smooth(slow.rec) && smooth(slow.rtmp), `${say(slow.rec)} | ${say(slow.rtmp)}`); console.log(slow.logs.join('\n'));
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); console.log(bad ? bad + ' FAILED' : 'ALL PASSED'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
