'use strict';
// The end of a playlist in a real channel process: on to the next one without a gap, or stop without crashing.
const { fork, execFileSync } = require('child_process'), fs = require('fs'), path = require('path'), os = require('os');
const { ffmpeg } = require('../src/engine/tools').findTools(), dir = fs.mkdtempSync(path.join(process.env.TEST_TMP || os.tmpdir(), 'mc-end-')), sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0; const check = (n, ok, d = '') => { if (!ok) bad++; console.log(ok ? 'PASS ' : 'FAIL ', n, d); };
const clip = n => { const f = path.join(dir, n + '.mp4'); execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=320x180:r=25:d=2', '-f', 'lavfi', '-i', 'sine=d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', f]); return { id: n, type: 'file', title: n, path: f, info: { duration: 2, hasVideo: true, hasAudio: true, width: 320, height: 180 } }; };
const run = async (playlists, ms) => {
  const p = fork(path.join(__dirname, '../src/engine/channel.js'), [], { serialization: 'advanced', stdio: ['ignore', 'ignore', 'ignore', 'ipc'] }), r = { seen: [], errors: [], code: null, idle: 0, last: null };
  p.on('exit', c => { r.code = c; });
  p.on('message', m => { if (m.t === 'log' && m.level === 'error') r.errors.push(m.text); if (m.t === 'status') { r.last = m; const k = m.listId + ':' + (m.title || '-'); if (r.seen.at(-1) !== k) r.seen.push(k); } });
  p.send({ t: 'init', config: { id: 'x', name: 'x', format: { width: 320, height: 180, fps: '25' }, encode: {}, activeId: 'a', playlists }, env: { ffmpeg, preview: false } }); p.send({ t: 'cmd', cmd: 'play' });
  await sleep(ms); r.alive = r.code === null; if (p.connected) { p.send({ t: 'close' }); p.disconnect(); } return r;
};
(async () => {
  const [one, two] = ['one', 'two'].map(clip);
  const [go, stop] = await Promise.all([run([{ id: 'a', loop: false, items: [one] }, { id: 'b', loop: true, items: [two] }], 7000), run([{ id: 'a', loop: false, next: false, items: [one] }, { id: 'b', loop: true, items: [two] }], 7000)]);
  check('goes on to the next playlist', go.alive && !go.errors.length && go.last.listId === 'b' && go.last.title === 'two', go.seen.join(' > ') + ' ' + go.errors.join().slice(0, 200));
  check('without an empty moment between them', !go.seen.slice(1).includes('a:-') && !go.seen.includes('b:-'));
  check('stops at the end without crashing', stop.alive && !stop.errors.length && stop.last.listId === 'a' && !stop.last.title, stop.seen.join(' > ') + ' ' + stop.errors.join().slice(0, 200));
  await sleep(300); fs.rmSync(dir, { recursive: true, force: true }); console.log(bad ? bad + ' FAILED' : 'ALL PASSED'); process.exit(bad ? 1 : 0);
})();
