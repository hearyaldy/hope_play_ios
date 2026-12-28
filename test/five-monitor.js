'use strict';
// Exercise five simultaneous local encodes using motion, black and static programme video.
const { Channel } = require('../src/engine/channel');
const { ffmpeg } = require('../src/engine/tools').findTools();
const { execFileSync } = require('node:child_process');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hope-five-'));
const channels = [];
async function run() {
  const sources = ['testsrc2', 'color=black', 'color=red'];
  for (const [i, filter] of sources.entries()) {
    execFileSync(ffmpeg, ['-v','error','-f','lavfi','-i',filter+(i?':':'=')+'s=320x180:r=25:d=12','-c:v','libx264','-threads','2',path.join(dir,i+'.mp4')]);
  }
  const stats = [];
  try {
    for (let i=0;i<5;i++) {
      const folder = path.join(dir,'channel'+i);
      fs.mkdirSync(folder);
      const clip = { id:'video', type:'file', title:'test', path:path.join(dir,i%3+'.mp4'), info:{duration:12,hasVideo:true,hasAudio:false,width:320,height:180} };
      const cfg = { id:String(i), name:'Test '+i, format:{width:320,height:180,fps:'25'},alertSeconds:{black:2,freeze:2,silence:0},
        encode:{codec:'libx264',videoKbps:700,audioKbps:96,gop:1},targets:[{id:'local',type:'file',url:folder,name:'Test',enabled:true}],
        playlists:[{id:'list',items:[clip],loop:false,next:false}] };
      const channel = new Channel(cfg, {ffmpeg}, m => { if (m.t==='status') stats[i] = m; });
      channels.push(channel);
      channel.cmd({cmd:'onAir',on:true}); channel.cmd({cmd:'play'});
    }
    await new Promise(resolve=>setTimeout(resolve,8000));
    console.table(stats.map(s=>({kbps:s.kbps, late:s.late, dropped:s.dropped, alert:s.pictureAlert, connection:s.targets.local?.state})));
    assert.equal(stats.filter(s=>s.playing && s.targets.local?.state==='live').length,5);
    assert.deepEqual(stats.map(s=>s.pictureAlert),['','Black screen','Frozen picture','','Black screen']);
  } finally { for(const c of channels) c.close(); }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
