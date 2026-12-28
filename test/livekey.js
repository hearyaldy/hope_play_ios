'use strict';
// Live RTMP input with a stream key: receiving (wrong and right key) and connecting out.
const { spawn } = require('child_process');
const { FFSource } = require('../src/engine/source'), { FramePool, frameSize } = require('../src/engine/frames'), { ffmpeg } = require('../src/engine/tools').findTools();
const sleep = ms => new Promise(r => setTimeout(r, ms)), until = async (f, ms) => { for (const t = Date.now(); Date.now() - t < ms;) { if (f()) return true; await sleep(50); } return false; };
let bad = 0; const check = (n, ok, x = '') => { if (!ok) bad++; console.log(ok ? 'PASS ' : 'FAIL ', n, x); };
const fmt = { w: 320, h: 180, num: 25, den: 1 };
const open = clip => { const log = []; const s = new FFSource({ ffmpeg, clip: { name: 'in', type: 'url', ...clip }, fmt, pool: new FramePool(frameSize(320, 180)), live: true, log: (l, m) => log.push(m) }); s.lines = log; return s; };
const send = (url, extra = []) => { const p = spawn(ffmpeg, ['-v', 'warning', '-nostdin', '-re', '-f', 'lavfi', '-i', 'testsrc=s=320x180:r=25', '-f', 'lavfi', '-i', 'sine', '-t', '20', '-c:v', 'libx264', '-tune', 'zerolatency', '-pix_fmt', 'yuv420p', '-g', '25', '-c:a', 'aac', '-f', 'flv', ...extra, url], { windowsHide: true }); p.err = ''; p.stderr.on('data', d => { p.err += d; }); return p; };
(async () => {
  const s = open({ url: 'rtmp://127.0.0.1:19402/live/', key: 'GOODKEY1', listen: true });
  await sleep(1000);
  const w = send('rtmp://127.0.0.1:19402/live/WRONGKEY'), ended = new Promise(r => w.on('close', r));
  let seen = false; const t = setInterval(() => { if (s.connected || s.got) seen = true; }, 20);
  const cut = await Promise.race([ended.then(() => true), sleep(8000).then(() => false)]); await sleep(300); clearInterval(t);
  check('a sender with the wrong key is refused and shows no picture', cut && !seen, s.lines.join(' | '));
  check('keys stay out of the log', !/GOODKEY1|WRONGKEY/.test(s.lines.join()) && /wrong stream key/.test(s.lines.join()));
  await sleep(1500);
  const g = send('rtmp://127.0.0.1:19402/live/GOODKEY1');
  check('the right key connects', await until(() => s.connected && s.got > 25, 10000), `${s.got} frames`);
  g.kill(); s.close();
  const server = send('rtmp://127.0.0.1:19403/live/PULLKEY1', ['-listen', '1']); await sleep(1500);
  const o = open({ url: 'rtmp://127.0.0.1:19403/live', key: 'PULLKEY1' });
  check('connecting to a stream URL with a key', await until(() => o.connected && o.got > 25, 10000) && !/Unexpected/.test(server.err), `${o.got} frames ${server.err.slice(0, 200)}`);
  server.kill(); await until(() => o.lines.length, 5000); o.close();
  check('connection errors do not show the key', !/PULLKEY1/.test(o.lines.join()), o.lines.join(' | ').slice(0, 200));
  console.log(bad ? `${bad} FAILED` : 'ALL PASSED'); process.exit(bad ? 1 : 0);
})();
