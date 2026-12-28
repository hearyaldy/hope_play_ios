'use strict';
const fs = require('fs');
const path = require('path');
// Finds ffmpeg/ffprobe: chosen folder, the copy the installer brings, PATH, then where the
// platform's package manager puts them (PATH may be stale, or a GUI app may not see it at all).
function findTools(custom) {
  const dirs = [];
  if (custom) dirs.push(fs.existsSync(custom) && fs.statSync(custom).isFile() ? path.dirname(custom) : custom);
  dirs.push(path.join(__dirname, '../../ffmpeg'));
  dirs.push(...(process.env.PATH || '').split(path.delimiter));
  if (process.platform === 'win32') {
    const pk = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages');
    try {
      for (const d of fs.readdirSync(pk).filter(n => /^Gyan\.FFmpeg/.test(n))) {
        for (const s of fs.readdirSync(path.join(pk, d))) dirs.push(path.join(pk, d, s, 'bin'));
      }
    } catch (e) { /* winget not used */ }
  } else {
    // A macOS app launched from the Finder, not a shell, does not get Homebrew's PATH entries.
    dirs.push('/opt/homebrew/bin', '/usr/local/bin', '/opt/local/bin');
  }
  const ext = process.platform === 'win32' ? '.exe' : '';
  for (const d of dirs.filter(Boolean)) {
    const ffmpeg = path.join(d, `ffmpeg${ext}`), ffprobe = path.join(d, `ffprobe${ext}`);
    if (fs.existsSync(ffmpeg) && fs.existsSync(ffprobe)) return { ffmpeg, ffprobe };
  }
  return { ffmpeg: '', ffprobe: '' };
}
module.exports = { findTools };
