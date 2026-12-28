'use strict';
// node tools/get-ffmpeg-mac.js
// Puts the FFmpeg build Hope Play bundles on macOS in "ffmpeg-mac/". Static x86_64 binaries from
// https://evermeet.cx/ffmpeg/, a long-established source for macOS FFmpeg builds; they run
// natively on Intel Macs and through Rosetta on Apple Silicon ones. The version is pinned and its
// hashes checked here by hand, the same way get-ffmpeg.js pins the Windows builds: moving to a
// newer version means downloading it once, checking it, and updating VERSION and the hashes below.
// This build has no Whisper support (no public macOS build does), so caption generation, unlike
// encoding, recording and playback, does not work in a macOS build made from it.
const fs = require('fs'), path = require('path'), os = require('os'), { createHash } = require('crypto'), { execFileSync } = require('child_process');
const VERSION = '9.1';
const BUILDS = [
  { name: 'ffmpeg', sha: '9962f7b3c01af9ac89673c91df9ef998343a280ac0857c295e2d2a301820598a' },
  { name: 'ffprobe', sha: 'fe81b028c213d6387a5c6b315692b3ceddcd31eb6dae55bbcae257a862573918' }
];
const dir = path.join(__dirname, '../ffmpeg-mac');
const README = `FFmpeg ${VERSION}, built by https://evermeet.cx/ffmpeg/, bundled here for Hope Play on macOS.
It is licensed under the GNU GPL version 3 (this build also includes libx264 and libx265, which
are GPL). Full source, per-library license texts and build details:
https://ffmpeg.org/legal.html and https://evermeet.cx/ffmpeg/.
`;

async function get({ name, sha }, tmp) {
  const zipName = `${name}-${VERSION}.zip`, zip = path.join(tmp, zipName);
  console.log(`Downloading ${name} ${VERSION}, about 25 MB`);
  const r = await fetch(`https://evermeet.cx/ffmpeg/${zipName}`);
  if (!r.ok) throw new Error(`Download failed: ${r.status}`);
  fs.writeFileSync(zip, Buffer.from(await r.arrayBuffer()));
  if (createHash('sha256').update(fs.readFileSync(zip)).digest('hex') !== sha) throw new Error(`${zipName}: the download is damaged or is not the expected file`);
  execFileSync('unzip', ['-o', '-q', zip, '-d', dir]);
  fs.chmodSync(path.join(dir, name), 0o755);
}
async function main() {
  if (process.platform !== 'darwin') { console.error('This only runs on macOS.'); process.exit(1); }
  fs.mkdirSync(dir, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hope-play-ffmpeg-mac-'));
  try { for (const b of BUILDS) await get(b, tmp); } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  fs.writeFileSync(path.join(dir, 'README.txt'), README);
  console.log('FFmpeg is ready for the macOS build (tools/build-mac.js). It does not support Whisper captions.');
}
if (require.main === module) main().catch(e => { console.error(e.message); process.exit(1); });
