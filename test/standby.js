'use strict';
// Uses only a local recording target and generated test video.
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { execFileSync } = require('node:child_process');
const { Channel } = require('../src/engine/channel');
const { ffmpeg, ffprobe } = require('../src/engine/tools').findTools();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hope-standby-'));
const clip = (id, color) => {
  const file = path.join(dir, id + '.mp4');
  if (color) execFileSync(ffmpeg, ['-v','error','-f','lavfi','-i','color=c=' + color + ':s=320x180:d=2:r=25','-c:v','libx264','-pix_fmt','yuv420p',file]);
  return { id, title:id, path:file, type:'file', info:{duration:2,hasVideo:true,hasAudio:false,width:320,height:180} };
};
const standby = clip('standby','red'), missing = clip('missing'), show = clip('show','blue');
const cfg = { id:'channel',name:'Test',format:{width:320,height:180,fps:'25'},encode:{codec:'libx264',videoKbps:700,audioKbps:96,gop:1},
  targets:[{id:'local',name:'local',type:'file',url:dir,enabled:true}],standby,
  playlists:[{id:'list',items:[missing,show],loop:false,next:false}] };
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
async function test() {
  const messages = [];
  const c = new Channel(cfg, { ffmpeg,preview:false }, m => { if (['log','status','asrun'].includes(m.t)) messages.push(m); });
  try {
    c.cmd({cmd:'onAir',on:true});
    for (let i=0;i<100 && !messages.some(m=>m.targets?.local?.state==='live');i++) await sleep(100);
    assert.ok(messages.some(m=>m.targets?.local?.state==='live'), 'Recording started');
    c.cmd({cmd:'play'});
    for (let i=0;i<120 && !messages.some(m=>m.row?.title==='show');i++) await sleep(100);
    await sleep(1500); // Allow the encoder to drain the final programme frames.
  } finally { c.close(); }
  await sleep(900);
  const logs = messages.filter(m=>m.t==='log').map(m=>m.text);
  console.log(logs);
  assert.ok(logs.some(x=>x.includes('Cannot play "missing"')));
  assert.ok(logs.some(x=>x.includes('Emergency standby started')));
  assert.deepEqual(messages.filter(m=>m.row).map(m=>m.row.title),['missing','standby','show']);
  assert.ok(messages.some(m=>m.kind==='standby' && m.onAir));
  const files = fs.readdirSync(dir).filter(f=>f.endsWith('.ts'));
  assert.equal(files.length,1);
  const file = path.join(dir,files[0]);
  const seconds = Number(execFileSync(ffprobe,['-v','error','-show_entries','format=duration','-of','csv=p=0',file]));
  assert.ok(seconds>3, 'Recording duration ' + seconds);
  const frames = execFileSync(ffmpeg,['-v','error','-i',file,'-vf','fps=5,scale=1:1','-pix_fmt','rgb24','-f','rawvideo','-']);
  let seenRed = false, thenBlue = false;
  for (let i=0;i<frames.length;i+=3) {
    if (frames[i]>150 && frames[i+2]<60) seenRed = true;
    if (seenRed && frames[i+2]>150 && frames[i]<60) thenBlue = true;
  }
  assert.ok(thenBlue, 'Recorded standby then programme');
  console.log('PASS standby and recovery in a single local recording');
}
test().catch(e=>{ console.error(e); process.exitCode=1; });
