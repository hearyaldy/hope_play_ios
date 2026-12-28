'use strict';
const fs = require('fs');
const path = require('path');
// Finds ffmpeg/ffprobe: chosen folder, the copy the installer brings, PATH, then where winget puts them (PATH may be stale).
function findTools(custom) {
  const dirs = [];
  if (custom) dirs.push(fs.existsSync(custom) && fs.statSync(custom).isFile() ? path.dirname(custom) : custom);
  dirs.push(path.join(__dirname, '../../ffmpeg'));
  dirs.push(...(process.env.PATH || '').split(path.delimiter));
  const pk = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages');
  try {
    for (const d of fs.readdirSync(pk).filter(n => /^Gyan\.FFmpeg/.test(n))) {
      for (const s of fs.readdirSync(path.join(pk, d))) dirs.push(path.join(pk, d, s, 'bin'));
    }
  } catch (e) { /* winget not used */ }
  for (const d of dirs.filter(Boolean)) {
    const ffmpeg = path.join(d, 'ffmpeg.exe'), ffprobe = path.join(d, 'ffprobe.exe');
    if (fs.existsSync(ffmpeg) && fs.existsSync(ffprobe)) return { ffmpeg, ffprobe };
  }
  return { ffmpeg: '', ffprobe: '' };
}
module.exports = { findTools };
