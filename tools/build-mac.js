'use strict';
// node tools/build-mac.js [--arch=arm64|x64|all]
// Builds "dist/Hope Play.app" and "dist/Hope Play <version>.dmg" by renaming and restaging
// Electron's own mac build, the way build-installer.js does for Windows. Needs sips, iconutil,
// PlistBuddy, codesign, unzip and hdiutil, which macOS already has.
// With no --arch, builds both arm64 (Apple Silicon) and x64 (Intel, i.e. older Macs), each
// labelled in its file name so the two can sit in dist/ together. --arch picks one, unlabelled.
const fs = require('fs'), path = require('path'), os = require('os'), { createHash } = require('crypto'), { execFileSync } = require('child_process');
if (process.platform !== 'darwin') { console.error('This only runs on macOS.'); process.exit(1); }
const root = path.join(__dirname, '..'), at = (...p) => path.join(root, ...p);
const { name, productName, version, description, author, main, devDependencies } = require('../package.json');
const electronVersion = devDependencies.electron;
const ARCHES = { arm64: 'Apple Silicon', x64: 'Intel' };
const argArch = (process.argv.find(a => a.startsWith('--arch=')) || '').slice('--arch='.length);
if (argArch && argArch !== 'all' && !ARCHES[argArch]) { console.error(`Unknown --arch "${argArch}". Use arm64, x64, or all.`); process.exit(1); }
const arches = argArch && argArch !== 'all' ? [argArch] : Object.keys(ARCHES);
const run = (cmd, args, opts) => execFileSync(cmd, args, { stdio: 'inherit', ...opts });
if (!fs.existsSync(at('ffmpeg-mac/ffmpeg')) || !fs.existsSync(at('ffmpeg-mac/ffprobe'))) { console.error('Run "npm run ffmpeg:mac" first.'); process.exit(1); }

// Electron's own npm package only ships the binary matching the machine that ran npm install, so
// building for the other chip downloads that chip's official zip straight from the GitHub release
// instead, checked against the release's own SHASUMS256.txt.
async function downloadElectron(arch, tmp) {
  const base = `https://github.com/electron/electron/releases/download/v${electronVersion}`;
  const zipName = `electron-v${electronVersion}-darwin-${arch}.zip`, zipPath = path.join(tmp, zipName);
  console.log(`Downloading Electron ${electronVersion} for ${arch}...`);
  const zipRes = await fetch(`${base}/${zipName}`);
  if (!zipRes.ok) throw new Error(`Could not download ${zipName}: HTTP ${zipRes.status}`);
  fs.writeFileSync(zipPath, Buffer.from(await zipRes.arrayBuffer()));
  const sumsRes = await fetch(`${base}/SHASUMS256.txt`);
  if (!sumsRes.ok) throw new Error(`Could not download SHASUMS256.txt: HTTP ${sumsRes.status}`);
  const line = (await sumsRes.text()).split('\n').find(l => l.endsWith(zipName));
  if (!line) throw new Error(`SHASUMS256.txt has no entry for ${zipName}`);
  const expected = line.trim().split(/\s+/)[0], actual = createHash('sha256').update(fs.readFileSync(zipPath)).digest('hex');
  if (actual !== expected) throw new Error(`${zipName}: the download is damaged or is not the expected file`);
  const unpack = path.join(tmp, `electron-${arch}`);
  fs.mkdirSync(unpack);
  run('unzip', ['-q', zipPath, '-d', unpack]);
  return path.join(unpack, 'Electron.app');
}

async function buildArch(arch) {
  const label = ARCHES[arch], appName = arches.length > 1 ? `${productName} (${label})` : productName;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `hope-play-mac-${arch}-`)), out = path.join(tmp, `${appName}.app`);
  const plistSet = cmd => run('/usr/libexec/PlistBuddy', ['-c', cmd, path.join(out, 'Contents/Info.plist')]);
  // cp -a, not fs.cpSync: Electron Framework.framework's internal symlinks (Versions/Current/...)
  // come out rewritten as absolute paths into the original node_modules copy under fs.cpSync,
  // which both defeats the point of copying it and breaks codesign ("unsealed contents...").
  const copyTree = (a, b) => run('cp', ['-a', a, b]);
  const copy = (a, b) => { const to = path.join(out, 'Contents/Resources/app', b); fs.mkdirSync(path.dirname(to), { recursive: true }); copyTree(a, to); };

  const koffiPkg = `node_modules/@koromix/koffi-darwin-${arch}`;
  if (!fs.existsSync(at(koffiPkg))) {
    console.log(`Fetching @koromix/koffi-darwin-${arch} (koffi's native module for ${label})...`);
    // --force: npm otherwise refuses a package whose os/cpu don't match this machine, which is
    // exactly the point when cross-building for the other chip.
    run('npm', ['install', '--no-save', '--force', `@koromix/koffi-darwin-${arch}`], { cwd: root });
  }

  // Reuse the already-installed Electron when it already is the chip being built for; otherwise
  // this is a cross-build, so fetch that chip's own copy instead.
  const already = at('node_modules/electron/dist/Electron.app');
  const electronSrc = process.arch === arch && fs.existsSync(already) ? already : await downloadElectron(arch, tmp);

  fs.mkdirSync(path.dirname(out), { recursive: true });
  copyTree(electronSrc, out);
  fs.rmSync(path.join(out, 'Contents/Resources/default_app.asar'), { force: true });
  fs.renameSync(path.join(out, 'Contents/MacOS/Electron'), path.join(out, 'Contents/MacOS', appName));

  // Icon: assets/icon.png -> an .icns with the sizes macOS expects.
  const iconset = path.join(tmp, 'icon.iconset');
  fs.mkdirSync(iconset);
  for (const sz of [16, 32, 64, 128, 256, 512]) {
    run('sips', ['-z', String(sz), String(sz), at('assets/icon.png'), '--out', path.join(iconset, `icon_${sz}x${sz}.png`)]);
    run('sips', ['-z', String(sz * 2), String(sz * 2), at('assets/icon.png'), '--out', path.join(iconset, `icon_${sz}x${sz}@2x.png`)]);
  }
  run('iconutil', ['-c', 'icns', iconset, '-o', path.join(out, 'Contents/Resources', `${name}.icns`)]);
  fs.rmSync(path.join(out, 'Contents/Resources/electron.icns'), { force: true });

  // Info.plist: make it Hope Play's, not Electron's.
  plistSet(`Set :CFBundleName ${appName}`);
  plistSet(`Set :CFBundleDisplayName ${appName}`);
  plistSet(`Set :CFBundleExecutable ${appName}`);
  plistSet(`Set :CFBundleIconFile ${name}.icns`);
  plistSet(`Set :CFBundleIdentifier org.hopechannel.hopeplay`);
  plistSet(`Set :CFBundleShortVersionString ${version}`);
  plistSet(`Set :CFBundleVersion ${version}`);
  plistSet('Delete :ElectronAsarIntegrity');
  plistSet(`Set :LSApplicationCategoryType public.app-category.video`);
  for (const k of ['NSCameraUsageDescription', 'NSMicrophoneUsageDescription']) plistSet(`Set :${k} Hope Play uses this for live inputs you add.`);

  // App code: the same files the Windows installer ships, minus what Koffi only needs to compile.
  // ffmpeg-mac (from "npm run ffmpeg:mac") is the same x86_64 build for both chips: it runs
  // natively on an Intel Mac and through Rosetta on Apple Silicon.
  for (const d of ['src', 'assets', 'node_modules/koffi', koffiPkg, 'ffmpeg-mac']) copy(at(d), d === 'ffmpeg-mac' ? 'ffmpeg' : d);
  for (const d of ['vendor', 'doc']) fs.rmSync(path.join(out, 'Contents/Resources/app/node_modules/koffi', d), { recursive: true, force: true });
  fs.writeFileSync(path.join(out, 'Contents/Resources/app/package.json'), JSON.stringify({ name, productName, version, description, author, main }, null, 2));

  // The bundle's original signature no longer matches once it is renamed and changed; an unsigned
  // app would not launch at all, so sign it ad hoc. It still shows as from an unidentified
  // developer, the same way the Windows setup file is unsigned. Electron's nested helpers and
  // frameworks have to be signed individually, innermost first: --deep mishandles them.
  execFileSync('xattr', ['-cr', out]);
  const frameworks = path.join(out, 'Contents/Frameworks');
  for (const n of fs.readdirSync(frameworks)) {
    // A .framework can carry its own unsigned helper binaries (e.g. Helpers/app_shim_loader)
    // one level further down than a helper .app; --deep reaches those too. Helper .apps are
    // already whole signed bundles, where --deep instead causes the opposite problem, so it is
    // used only for frameworks.
    const args = ['--force', '--sign', '-', path.join(frameworks, n)];
    if (n.endsWith('.framework')) args.splice(1, 0, '--deep');
    run('codesign', args);
  }
  run('codesign', ['--force', '--sign', '-', out]);

  fs.mkdirSync(at('dist'), { recursive: true });
  fs.rmSync(at('dist', `${appName}.app`), { recursive: true, force: true });
  copyTree(out, at('dist', `${appName}.app`));

  // A .dmg with the app and a shortcut to /Applications, like a normal mac installer.
  const stage = path.join(tmp, 'dmg');
  fs.mkdirSync(stage);
  copyTree(out, path.join(stage, `${appName}.app`));
  fs.symlinkSync('/Applications', path.join(stage, 'Applications'));
  const dmgName = arches.length > 1 ? `${productName} ${version} (${label}).dmg` : `${productName} ${version}.dmg`;
  const dmg = at('dist', dmgName);
  fs.rmSync(dmg, { force: true });
  run('hdiutil', ['create', '-volname', appName, '-srcfolder', stage, '-ov', '-format', 'UDZO', dmg]);

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`Built dist/${appName}.app and dist/${dmgName}`);
}

(async () => {
  for (const arch of arches) await buildArch(arch);
  console.log('FFmpeg is bundled, but without Whisper support, so caption generation does not work in this build.');
  console.log('Unsigned: macOS will call it "unidentified developer" until it is notarized with an Apple Developer account.');
})().catch(e => { console.error(e.message); process.exit(1); });
