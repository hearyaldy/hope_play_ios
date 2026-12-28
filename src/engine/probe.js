'use strict';
const { execFile } = require('child_process');
const path = require('path');
const IMAGE = new Set(['.png', '.jpg', '.jpeg', '.bmp', '.webp', '.tif', '.tiff']);
const isImage = p => IMAGE.has(path.extname(p).toLowerCase());

function probe(ffprobe, file) {
  return new Promise((resolve, reject) => {
    execFile(ffprobe, ['-v', 'error', '-show_entries',
      'format=duration:stream=codec_type,codec_name,width,height,avg_frame_rate,duration:stream_disposition=attached_pic',
      '-of', 'json', file], { windowsHide: true, timeout: 30000, maxBuffer: 4e6 }, (err, out, stderr) => {
      if (err) return reject(new Error((stderr || err.message).trim().split(/\r?\n/).pop()));
      let j; try { j = JSON.parse(out); } catch (e) { return reject(e); }
      const v = (j.streams || []).find(s => s.codec_type === 'video' && !(s.disposition && s.disposition.attached_pic));
      const a = (j.streams || []).find(s => s.codec_type === 'audio');
      if (!v && !a) return reject(new Error('No video or audio in this file'));
      const image = isImage(file);
      resolve({
        image, hasVideo: !!v, hasAudio: !!a && !image,
        duration: image ? 0 : Number((j.format || {}).duration || (v || a).duration) || 0,
        width: v ? v.width : 0, height: v ? v.height : 0,
        fps: v ? v.avg_frame_rate : '', codec: [v && v.codec_name, a && a.codec_name].filter(Boolean).join(' / ')
      });
    });
  });
}
module.exports = { probe, isImage };
