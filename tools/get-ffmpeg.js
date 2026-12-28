'use strict';
// node tools/get-ffmpeg.js [folder with zips downloaded earlier]
// Puts the FFmpeg builds that Hope Play ships in "ffmpeg/". The versions are fixed on purpose:
// - Video uses 8.0.1. Newer builds need an NVIDIA driver that cards such as the Quadro P4000 and GTX 10 series
//   cannot install, and would then encode on the CPU.
// - When the PC's NVIDIA driver is too old even for that (below 570), 4.4 does the encoding. It works from 456.71.
// - Captions use 9.1, because translating speech to English is missing from older builds.
const fs = require('fs'), path = require('path'), os = require('os'), { createHash } = require('crypto'), { execFileSync } = require('child_process');
const TEXTS = [['LICENSE', 'LICENSE.txt'], ['README.txt', 'README.txt']];
const BUILDS = [
  { version: '8.0.1', sha: '467cde100a47ed4b03a897988aeb4a296890c1e2b2d2864204657d002bc5fb90', to: '', files: [['bin/ffmpeg.exe', 'ffmpeg.exe'], ['bin/ffprobe.exe', 'ffprobe.exe'], ...TEXTS] },
  { version: '9.1', sha: 'f9a83be8f97b8989a223a15e4af234accd0842bacf7c126af5a3aae759785e48', to: 'captions', files: [['bin/ffmpeg.exe', 'ffmpeg.exe'], ...TEXTS] },
  { version: '4.4', kind: 'essentials', sha: 'b61572975ece8a3fe86bb590edb0c5681d9e85a0332b305bdcfbf299344146e8', to: 'older', files: [['bin/ffmpeg.exe', 'ffmpeg.exe'], ['LICENSE', 'LICENSE.txt'], ['README.txt', 'README.txt']] }
];
const LAST_DRIVER = 580;                              // the last driver series for Pascal and Maxwell cards
const dir = path.join(__dirname, '../ffmpeg');
// The oldest NVIDIA driver an ffmpeg.exe can encode with. The number is stored just before this message.
function driverNeeded(exe) {
  const b = fs.readFileSync(exe), i = b.indexOf('The minimum required Nvidia driver for nvenc'), m = i < 0 ? null : [...b.subarray(Math.max(0, i - 64), i).toString('latin1').matchAll(/(\d{3})\.\d+/g)].pop();
  return m ? +m[1] : null;
}
async function get({ version, kind = 'full', sha, to, files }, tmp) {
  const name = `ffmpeg-${version}-${kind}_build`, had = process.argv[2] && path.resolve(process.argv[2], name + '.zip'), out = path.join(dir, to);
  let zip = had;
  if (!had || !fs.existsSync(had)) {
    zip = path.join(tmp, name + '.zip'); console.log(`Downloading FFmpeg ${version}, about ${kind === 'full' ? 250 : 80} MB`);
    const r = await fetch(`https://github.com/GyanD/codexffmpeg/releases/download/${version}/${name}.zip`);
    if (!r.ok) throw new Error(`Download failed: ${r.status}`);
    fs.writeFileSync(zip, Buffer.from(await r.arrayBuffer()));
  }
  if (createHash('sha256').update(fs.readFileSync(zip)).digest('hex') !== sha) throw new Error(`FFmpeg ${version}: the download is damaged or is not the expected file`);
  execFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32/tar.exe'), ['-xf', zip, '-C', tmp]);
  fs.mkdirSync(out, { recursive: true });
  for (const [a, b] of files) fs.copyFileSync(path.join(tmp, name, a), path.join(out, b));
  console.log(`FFmpeg ${version} is ready${to === 'captions' ? ' for captions' : `. It needs NVIDIA driver ${driverNeeded(path.join(out, 'ffmpeg.exe'))} or newer`}`);
}
async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hope-play-ffmpeg-'));
  try { for (const b of BUILDS) await get(b, tmp); } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
module.exports = { driverNeeded, LAST_DRIVER };
if (require.main === module) main().catch(e => { console.error(e.message); process.exit(1); });
