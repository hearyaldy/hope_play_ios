'use strict';
// node test/late.js [folder with another src]
// Freezes the decoder of a clip on air for a while, as a busy PC does, and looks for black in the recording.
const path = require('path'), fs = require('fs'), os = require('os'), { execFileSync, spawnSync } = require('child_process'), koffi = require('koffi');
const src = path.resolve(process.argv[2] || path.join(__dirname, '../src')), { Channel } = require(path.join(src, 'engine/channel'));
const { ffmpeg } = require('../src/engine/tools').findTools(), dir = fs.mkdtempSync(path.join(process.env.TEST_TMP || os.tmpdir(), 'mc-late-')), P = n => path.join(dir, n), sleep = ms => new Promise(r => setTimeout(r, ms));
const k = koffi.load('kernel32.dll'), nt = koffi.load('ntdll.dll'), Open = k.func('void* __stdcall OpenProcess(uint32_t a, bool b, uint32_t pid)'), Close = k.func('bool __stdcall CloseHandle(void* h)');
const Suspend = nt.func('int __stdcall NtSuspendProcess(void* h)'), Resume = nt.func('int __stdcall NtResumeProcess(void* h)');
let bad = 0; const check = (n, ok, d = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d !== '' ? `  (${d})` : ''}`); };
(async () => {
  execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=320x180:r=25:d=20', '-f', 'lavfi', '-i', 'sine=d=20', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', P('a.mp4')]);
  fs.mkdirSync(P('out')); let status = {}; const logs = [];
  const ch = new Channel({ id: 'c', name: 'Late', format: { width: 320, height: 180, fps: 25 }, encode: { codec: 'libx264', videoKbps: 500, audioKbps: 96, gop: 2 }, blocks: [], inputs: [], events: [], graphics: [], activeId: 'l',
    targets: [{ id: 't', name: 'Rec', type: 'file', url: P('out'), enabled: true }], playlists: [{ id: 'l', name: 'L', days: [], startAt: '00:00:00', loop: false, items: [{ id: 'a', type: 'file', title: 'Clip', path: P('a.mp4'), info: { duration: 20, width: 320, height: 180, fps: '25/1', hasVideo: true, hasAudio: true } }] }] },
    { ffmpeg, gpu: null }, m => { if (m.t === 'status') status = m; if (m.t === 'log') logs.push(m.text); });
  ch.cmd({ cmd: 'onAir', on: true }); ch.cmd({ cmd: 'play' });
  for (let i = 0; i < 100 && !(status.position > 3 && status.targets?.t?.state === 'live'); i++) await sleep(100);
  await sleep(1500); const s = ch.cur.src, ready = s.vq.length, h = Open(0x0800, false, s.proc.pid); Suspend(h); await sleep(1000); const early = status.late; await sleep(ready > 20 ? 2500 : 1500); Resume(h); Close(h);
  await sleep(2500); const late = status.late; ch.cmd({ cmd: 'onAir', on: false }); await sleep(1500); ch.close(); await sleep(1500);
  const file = fs.readdirSync(P('out')).map(f => path.join(P('out'), f))[0], out = spawnSync(ffmpeg, ['-hide_banner', '-i', file, '-vf', 'blackdetect=d=0.04:pix_th=0.1', '-an', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const black = [...out.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)].map(m => [+m[1], +m[2]]).filter(b => b[0] > .3);
  console.log(ready + ' frames were ready');
  check('no black in the recording while the decoder hangs', !black.length, black.map(b => b.join('-')).join(', '));
  check('the late frames are counted', late > 0, late); check('a one second hang is not noticed at all', early === 0, early);
  check('playback goes on afterwards', status.position > 4 && !logs.some(x => /Cannot play/.test(x)), logs.join(' | '));
  if (process.env.KEEP) console.log(file, out.slice(-1500)); else fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); console.log(bad ? bad + ' FAILED' : 'ALL PASSED'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('ERROR', e.message); process.exit(1); });
