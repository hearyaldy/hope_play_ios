'use strict';
// node tools/build-installer.js <folder with makensis.exe>
// Collects the app, Electron, FFmpeg and the speech model in a short temporary folder (NSIS cannot read long paths), then makes "dist/Hope Play Setup <version>.exe".
const fs = require('fs'), path = require('path'), os = require('os'), { spawnSync } = require('child_process');
const root = path.join(__dirname, '..'), at = (...p) => path.join(root, ...p), tmp = path.join(os.tmpdir(), 'hope-play-build'), out = path.join(tmp, 'app'), { version } = require('../package.json');
const { brand } = require('./exe-info'), { findTools } = require('../src/engine/tools');
const nsis = path.join(process.argv[2] || '', 'makensis.exe'), MODEL = 'ggml-large-v3-q5_0.bin';
const copy = (a, b) => fs.cpSync(a, path.join(out, b), { recursive: true });
const must = f => { if (!fs.existsSync(f)) { console.error(`Missing: ${f}`); process.exit(1); } return f; };
must(nsis); const model = must(at('models', MODEL)), ff = path.dirname(must(findTools().ffmpeg));

fs.rmSync(out, { recursive: true, force: true });
copy(at('node_modules/electron/dist'), '.');
fs.rmSync(path.join(out, 'resources/default_app.asar'), { force: true });
fs.renameSync(path.join(out, 'electron.exe'), path.join(out, 'Hope Play.exe'));
brand(path.join(out, 'Hope Play.exe'), at('assets/icon.ico'), version);
for (const d of ['src', 'assets', 'node_modules/koffi', 'node_modules/@koromix/koffi-win32-x64']) copy(at(d), `resources/app/${d}`);
// Only needed to compile Koffi, not to run it.
for (const d of ['vendor', 'doc']) fs.rmSync(path.join(out, 'resources/app/node_modules/koffi', d), { recursive: true, force: true });
const { name, productName, description, author, main } = require('../package.json');
fs.writeFileSync(path.join(out, 'resources/app/package.json'), JSON.stringify({ name, productName, version, description, author, main }, null, 2));
for (const f of ['ffmpeg.exe', 'ffprobe.exe']) copy(path.join(ff, f), `resources/app/ffmpeg/${f}`);
for (const [f, n] of [['LICENSE', 'LICENSE.txt'], ['README.txt', 'README.txt']]) copy(must(path.join(ff, '..', f)), `resources/app/ffmpeg/${n}`);
// The uninstaller removes exactly these.
fs.writeFileSync(path.join(tmp, 'files.nsh'), fs.readdirSync(out, { withFileTypes: true }).filter(e => e.isFile()).map(e => `Delete "$INSTDIR\\${e.name}"`).join('\r\n'));
const long = fs.readdirSync(out, { recursive: true }).map(f => path.join(out, f)).filter(f => f.length > 255);
if (long.length) { console.error(`This path is too long for NSIS. Set TEMP to a shorter folder.\n${long[0]}`); process.exit(1); }
if (process.argv.includes('--collect')) process.exit(0);
fs.mkdirSync(at('dist'), { recursive: true });
console.log('Collected the files. Compressing, which takes a few minutes.');
const r = spawnSync(nsis, ['/V2', '/INPUTCHARSET', 'UTF8', `/DVERSION=${version}`, `/DAPP=${out}`, `/DMODEL=${model}`, `/DMODELNAME=${MODEL}`, `/DICON=${at('assets/icon.ico')}`, `/DOUT=${at('dist', `Hope Play Setup ${version}.exe`)}`, at('tools/installer.nsi')], { stdio: 'inherit' });
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(r.status === null ? 1 : r.status);
