'use strict';
// node tools/build-mac.js
// Builds "dist/Hope Play.app" and "dist/Hope Play <version>.dmg" by renaming and restaging
// Electron's own mac build, the way build-installer.js does for Windows. Needs sips, iconutil,
// PlistBuddy, codesign and hdiutil, which macOS already has.
const fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');
if (process.platform !== 'darwin') { console.error('This only runs on macOS.'); process.exit(1); }
const root = path.join(__dirname, '..'), at = (...p) => path.join(root, ...p);
const { name, productName, version, description, author, main } = require('../package.json');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hope-play-mac-')), out = path.join(tmp, `${productName}.app`);
const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit' });
const plistSet = cmd => run('/usr/libexec/PlistBuddy', ['-c', cmd, path.join(out, 'Contents/Info.plist')]);
// cp -a, not fs.cpSync: Electron Framework.framework's internal symlinks (Versions/Current/...)
// come out rewritten as absolute paths into the original node_modules copy under fs.cpSync,
// which both defeats the point of copying it and breaks codesign ("unsealed contents...").
const copyTree = (a, b) => run('cp', ['-a', a, b]);
const copy = (a, b) => { const to = path.join(out, 'Contents/Resources/app', b); fs.mkdirSync(path.dirname(to), { recursive: true }); copyTree(a, to); };

fs.mkdirSync(path.dirname(out), { recursive: true });
copyTree(at('node_modules/electron/dist/Electron.app'), out);
fs.rmSync(path.join(out, 'Contents/Resources/default_app.asar'), { force: true });
fs.renameSync(path.join(out, 'Contents/MacOS/Electron'), path.join(out, 'Contents/MacOS', productName));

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
plistSet(`Set :CFBundleName ${productName}`);
plistSet(`Set :CFBundleDisplayName ${productName}`);
plistSet(`Set :CFBundleExecutable ${productName}`);
plistSet(`Set :CFBundleIconFile ${name}.icns`);
plistSet(`Set :CFBundleIdentifier org.hopechannel.hopeplay`);
plistSet(`Set :CFBundleShortVersionString ${version}`);
plistSet(`Set :CFBundleVersion ${version}`);
plistSet('Delete :ElectronAsarIntegrity');
plistSet(`Set :LSApplicationCategoryType public.app-category.video`);
for (const k of ['NSCameraUsageDescription', 'NSMicrophoneUsageDescription']) plistSet(`Set :${k} Hope Play uses this for live inputs you add.`);

// App code: the same files the Windows installer ships, minus what Koffi only needs to compile.
for (const d of ['src', 'assets', 'node_modules/koffi', 'node_modules/@koromix/koffi-darwin-arm64']) copy(at(d), d);
for (const d of ['vendor', 'doc']) fs.rmSync(path.join(out, 'Contents/Resources/app/node_modules/koffi', d), { recursive: true, force: true });
fs.writeFileSync(path.join(out, 'Contents/Resources/app/package.json'), JSON.stringify({ name, productName, version, description, author, main }, null, 2));

// The bundle's original signature no longer matches once it is renamed and changed; an unsigned
// app would not launch at all, so sign it ad hoc. It still shows as from an unidentified
// developer, the same way the Windows setup file is unsigned. Electron's nested helpers and
// frameworks have to be signed individually, innermost first: --deep mishandles them.
execFileSync('xattr', ['-cr', out]);
const frameworks = path.join(out, 'Contents/Frameworks');
for (const n of fs.readdirSync(frameworks)) run('codesign', ['--force', '--sign', '-', path.join(frameworks, n)]);
run('codesign', ['--force', '--sign', '-', out]);

fs.mkdirSync(at('dist'), { recursive: true });
fs.rmSync(at('dist', `${productName}.app`), { recursive: true, force: true });
copyTree(out, at('dist', `${productName}.app`));

// A .dmg with the app and a shortcut to /Applications, like a normal mac installer.
const stage = path.join(tmp, 'dmg');
fs.mkdirSync(stage);
copyTree(out, path.join(stage, `${productName}.app`));
fs.symlinkSync('/Applications', path.join(stage, 'Applications'));
const dmg = at('dist', `${productName} ${version}.dmg`);
fs.rmSync(dmg, { force: true });
run('hdiutil', ['create', '-volname', productName, '-srcfolder', stage, '-ov', '-format', 'UDZO', dmg]);

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`Built dist/${productName}.app and dist/${productName} ${version}.dmg`);
console.log('FFmpeg is not bundled: install it separately (e.g. "brew install ffmpeg") for the app to work.');
console.log('Unsigned: macOS will call it "unidentified developer" until it is notarized with an Apple Developer account.');
