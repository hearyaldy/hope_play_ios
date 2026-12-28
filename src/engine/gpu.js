'use strict';
// Which video encoders and decoders really work on this PC. A driver can list an encoder that its
// card or version cannot run, so each one is tried on a few frames.
const { spawn } = require('child_process');

// Same picture format, in the order to try. The CPU is always last.
const FAMILY = { h264: ['h264_nvenc', 'h264_amf', 'h264_qsv', 'libx264'], hevc: ['hevc_nvenc', 'hevc_amf', 'hevc_qsv', 'h264_nvenc', 'h264_amf', 'h264_qsv', 'libx264'] };
// `works` is the list from probeGpu, or undefined when nothing was tested.
function encoderChain(codec, works) {
  if (codec === 'libx264') return ['libx264'];
  const all = FAMILY[/^hevc/.test(codec) ? 'hevc' : 'h264'], list = [codec, ...all.filter(c => c !== codec)];
  return works ? list.filter(c => c === 'libx264' || works.includes(c)) : list;
}

function videoArgs(e, fmt, codec) {
  const g = Math.max(1, Math.round((e.gop || 2) * fmt.num / fmt.den)), kbps = e.videoKbps || 6000, b = `${kbps}k`;
  const rate = ['-b:v', b, '-maxrate', b, '-bufsize', `${kbps * 2}k`, '-g', `${g}`];
  // Older cards (Pascal and before) cannot make B-frames in HEVC.
  if (/nvenc/.test(codec)) return ['-c:v', codec, '-preset', 'p4', '-tune', 'hq', '-rc', 'cbr', '-no-scenecut', '1', '-strict_gop', '1', ...rate, '-bf', /^h264/.test(codec) ? '2' : '0', '-pix_fmt', 'yuv420p'];
  if (/amf/.test(codec)) return ['-c:v', codec, '-usage', 'transcoding', '-quality', 'balanced', '-rc', 'cbr', ...rate, '-pix_fmt', 'nv12'];
  if (/qsv/.test(codec)) return ['-c:v', codec, '-preset', 'medium', ...rate, '-bf', /^h264/.test(codec) ? '2' : '0', '-pix_fmt', 'nv12'];
  return ['-c:v', 'libx264', '-preset', e.x264Preset || 'veryfast', '-sc_threshold', '0', '-keyint_min', `${g}`, ...rate, '-bf', '2', '-minrate', b, '-x264-params', 'nal-hrd=cbr', '-pix_fmt', 'yuv420p'];
}

function run(ffmpeg, args, input) {
  return new Promise(ok => {
    const out = [], p = spawn(ffmpeg, ['-hide_banner', '-v', 'error', ...args], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let err = ''; const t = setTimeout(() => p.kill('SIGKILL'), 6000);
    p.stdout.on('data', d => out.push(d)); p.stderr.on('data', d => { err = (err + d).slice(-1500); }); p.stdin.on('error', () => {});
    const end = good => { clearTimeout(t); ok({ good, out: Buffer.concat(out), err }); };
    p.on('error', () => end(false)); p.on('close', code => end(code === 0));
    p.stdin.end(input);
  });
}
// `older`: an FFmpeg for old NVIDIA drivers, tried when the main one cannot use the card. Only H.264: it cannot put HEVC in the stream.
// -> { encoders: [...], decode: 'cuda' | 'd3d11va' | '', errors: { codec: text }, exe: { codec: ffmpeg to use instead } }
async function probeGpu(ffmpeg, older) {
  if (!ffmpeg) return { encoders: [], decode: '', errors: {}, exe: {} };
  const src = ['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=25:d=0.4'], fmt = { num: 25, den: 1 }, errors = {}, exe = {};
  const tried = ['h264_nvenc', 'hevc_nvenc', 'h264_amf', 'hevc_amf', 'h264_qsv', 'hevc_qsv'];
  const enc = Promise.all(tried.map(async c => {
    const r = await run(ffmpeg, [...src, ...videoArgs({ videoKbps: 1000 }, fmt, c), '-f', 'null', '-']);
    if (!r.good) errors[c] = r.err.trim().split(/\r?\n/).filter(l => /driver|support|capable|load/i.test(l)).slice(0, 2).map(l => l.replace(/^\[([\w#]+)[^\]]*\]\s*/, '')).join(' ') || r.err.trim().split(/\r?\n/)[0] || 'not available';
    return r.good && c;
  }));
  const dec = (async () => {
    const h264 = (await run(ffmpeg, [...src, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-f', 'h264', 'pipe:1'])).out;
    // Asking for frames in graphics memory makes this fail, not quietly use the CPU, when the card cannot do it.
    const ok = await Promise.all([['cuda', 'cuda'], ['d3d11va', 'd3d11']].map(async ([hw, mem]) => (await run(ffmpeg, ['-hwaccel', hw, '-hwaccel_output_format', mem, '-f', 'h264', '-i', 'pipe:0', '-vf', 'hwdownload,format=nv12', '-f', 'null', '-'], h264)).good && hw));
    return ok.find(Boolean) || '';
  })();
  const [e, decode] = await Promise.all([enc, dec]);
  const encoders = e.filter(Boolean);
  if (older && !encoders.some(c => /nvenc/.test(c)) && (await run(older, [...src, ...videoArgs({ videoKbps: 1000 }, fmt, 'h264_nvenc'), '-f', 'null', '-'])).good) { encoders.unshift('h264_nvenc'); exe.h264_nvenc = older; }
  return { encoders, decode, errors, exe };
}
// Input options that decode one clip cheaply. Big or fast pictures keep all CPU threads.
function decodeArgs(info, hw) {
  if (hw) return ['-hwaccel', hw];
  const [n, d] = String(info.fps || '').split('/').map(Number), load = (info.width || 0) * (info.height || 0) * (n / (d || 1) || 0);
  return load && load <= 1920 * 1080 * 31 ? ['-threads', '2'] : [];
}
module.exports = { probeGpu, encoderChain, videoArgs, decodeArgs };
