'use strict';
// NDI round trip: channel A sends NDI; B (720p, scaled) and C (1080p, direct) take it live and record it.
const { spawnSync, fork, execFile, execFileSync } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os');
const { ffmpeg, ffprobe } = require('../src/engine/tools').findTools(), { probe } = require('../src/engine/probe');
const dir = fs.mkdtempSync(path.join(process.env.TEST_TMP || os.tmpdir(), 'mc-ndi-')), P = n => path.join(dir, n), sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0; const check = (n, ok, d = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? `  (${d})` : ''}`); };
const kids = [];
function channel(config) {
  const c = { log: [], p: fork(path.join(__dirname, '../src/engine/channel.js'), [], { serialization: 'advanced' }) }; kids.push(c.p);
  c.p.on('message', m => { if (m.t === 'log') c.log.push(`${m.level}: ${m.text}`); if (m.t === 'status') c.status = m; });
  c.p.on('exit', (code, sig) => { c.exit = `${code}/${sig}`; });
  c.p.send({ t: 'init', config: { encode: { codec: 'h264_nvenc', videoKbps: 6000, gop: 1 }, loop: true, ...config }, env: { ffmpeg, preview: false } });
  c.cmd = (cmd, x = {}) => c.p.send({ t: 'cmd', cmd, ...x }); return c;
}
const out = (bin, a) => new Promise(ok => execFile(bin, a, { maxBuffer: 9e7, encoding: 'buffer' }, (e, o) => ok(o)));
(async () => {
  console.log('Working in', dir);
  // Red with a white flash and beep each second; the filler clip is plain blue.
  execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', "color=red:s=1920x1080:r=25:d=30,drawbox=c=white:t=fill:enable='lt(mod(t,1),0.1)'", '-f', 'lavfi', '-i', "aevalsrc='if(lt(mod(t,1),0.1),0.5*sin(2*PI*1000*t),0)|0':s=48000:d=30", '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-vf', 'scale=out_color_matrix=bt709', '-c:a', 'pcm_s16le', P('a.mov')]);
  execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=blue:s=1280x720:r=25:d=30', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', P('b.mp4')]);
  const clip = async f => ({ id: f, type: 'file', title: f, path: P(f), info: await probe(ffprobe, P(f)) }), [a, b] = await Promise.all([clip('a.mov'), clip('b.mp4')]);
  const name = `Hope Play Test ${process.pid}`;
  const A = channel({ id: 'A', format: { width: 1920, height: 1080, fps: '25' }, items: [a], targets: [{ id: 'n', name: 'ndi', type: 'ndi', url: name }] });
  A.cmd('onAir', { on: true }); A.cmd('play'); await sleep(2000);
  check('NDI output starts', A.status.targets.n.state === 'live', A.status.targets.n.err || A.exit);
  const found = JSON.parse(execFileSync(process.execPath, [path.join(__dirname, '../src/engine/ndi.js')])), src = found.sources.find(s => s.includes(name));
  check('the source is visible on the network', !!src, JSON.stringify(found));
  if (!src) throw new Error(A.log.join('\n') || 'no source');
  const rx = (id, w, h) => channel({ id, format: { width: w, height: h, fps: '25' }, items: [b], inputs: [{ id: 'in', name: 'NDI in', type: 'ndi', url: src, armed: true, returnAfter: 2 }], targets: [{ id: 'f', name: id, type: 'file', url: dir }] });
  const B = rx('B', 1280, 720), C = rx('C', 1920, 1080), R = [B, C];
  R.forEach(c => { c.cmd('onAir', { on: true }); c.cmd('play'); });
  for (let i = 0; i < 40 && !R.every(c => c.status && c.status.inputs.in); i++) await sleep(250);
  await sleep(1500);
  check('both inputs connect', R.every(c => c.status.inputs.in), R.map(c => c.exit || c.status.inputs.in).join());
  check('output knows it is being received', A.status.targets.n.viewers > 0, String(A.status.targets.n.viewers));
  R.forEach(c => c.cmd('live', { id: 'in' })); await sleep(13000);
  check('NDI input is on air', R.every(c => c.status.kind === 'live' && !c.status.liveLost));
  check('no dropped or late frames', [A, B, C].every(c => !c.status.late && !c.status.dropped), [A, B, C].map(c => `${c.status.late}/${c.status.dropped}`).join(' '));
  const cpu = spawnSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${kids.map(k => k.pid).join(',')} | % { [math]::Round($_.WorkingSet64/1MB).ToString() + 'MB ' + [math]::Round($_.CPU/((Get-Date)-$_.StartTime).TotalSeconds*100).ToString() + '%' }) -join ', '`]).stdout.toString().trim(); console.log('Load A, B, C:', cpu);
  A.p.kill(); await sleep(6000);
  check('losing NDI returns to the playlist', R.every(c => c.status.kind === 'main'), R.map(c => c.status.kind).join());
  R.forEach(c => c.p.send({ t: 'close' })); await sleep(3500);
  for (const id of ['B', 'C']) {
    const f = P(fs.readdirSync(dir).find(x => x.startsWith(id + '-')));
    const [px, pcm] = await Promise.all([out(ffmpeg, ['-v', 'error', '-i', f, '-vf', 'scale=1:1:flags=area:in_color_matrix=bt709', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-']), out(ffmpeg, ['-v', 'error', '-i', f, '-ac', '2', '-ar', '8000', '-f', 's16le', '-'])]);
    const fr = []; for (let i = 0; i + 2 < px.length; i += 3) { const [r, g, bl] = px.subarray(i, i + 3); fr.push(r > 200 && g > 200 ? 'w' : r > 200 && g < 40 && bl < 40 ? 'R' : bl > 200 && r < 40 ? 'B' : r + g + bl < 40 ? 'k' : '?'); }
    const seq = fr.filter(x => x !== 'w').reduce((o, x) => { if (o.length && o[o.length - 1][0] === x) o[o.length - 1][1]++; else o.push([x, 1]); return o; }, []).map(x => x.join('')).join(' ');
    check(`${id}: right colors, playlist, live, playlist`, /^(k\d+ )?B\d+ R\d{3} .*B\d+$/.test(seq) && !seq.includes('?'), seq);
    const s = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length >> 1), beeps = []; let q = 9999, pl = 0, pr = 0;
    for (let i = 0; i + 1 < s.length; i += 2) { pl = Math.max(pl, Math.abs(s[i])); pr = Math.max(pr, Math.abs(s[i + 1])); if (Math.abs(s[i]) > 2500) { if (q > 2000) beeps.push(i / 2 / 8000); q = 0; } else q++; }
    const ss = JSON.parse(await out(ffprobe, ['-v', 'error', '-show_entries', 'stream=codec_type,start_time', '-of', 'json', f])).streams, st = k => +ss.find(x => x.codec_type === k).start_time, skew = st('video') - st('audio');
    const fl = fr.map((x, i) => x === 'w' && fr[i - 1] !== 'w' ? i / 25 + skew : -1).filter(x => x > 0), d = fl.map(t => beeps.reduce((m, y) => Math.abs(y - t) < Math.abs(m) ? y - t : m, 9)).filter(x => Math.abs(x) < .5).sort((x, y) => x - y), ms = Math.round(d[d.length >> 1] * 1000);
    check(`${id}: sound in sync`, d.length > 8 && Math.abs(ms) <= 25, `median ${ms} ms, range ${Math.round(d[0] * 1000)} to ${Math.round(d[d.length - 1] * 1000)} ms, ${d.length} beeps, file start offset ${Math.round(skew * 1000)} ms`);
    check(`${id}: sound level and left/right kept`, pl > 14700 && pl < 18200 && pr < 1500, `left ${pl}, right ${pr}, sent 16384 / 0`);
  }
  console.log([A, B, C].map((c, i) => 'ABC'[i] + ' ' + c.log.join(' | ')).join('\n')); console.log(bad ? `${bad} FAILED` : 'ALL PASSED'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('ERROR', e.message); kids.forEach(k => k.kill()); process.exit(1); });
