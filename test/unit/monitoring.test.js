'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
const { PictureWatch } = require('../../src/engine/picture');
const { Silence } = require('../../src/engine/silence');
const { dailyReport } = require('../../src/main/report');
test('picture warnings distinguish black, static and moving output, reset off air and respect zero', () => {
  const watch = new PictureWatch(), frame = Buffer.alloc(320*180);
  const step = (y, now, active = true, limits = {black:2, freeze:3}) => watch.step(frame.fill(y),320,180,active,now,limits);
  for (let i=0;i<20;i++) assert.equal(step(60+i*5,i*500),undefined);
  step(16,10000);
  assert.equal(step(16,11500),undefined);
  assert.equal(step(16,12000),'Black screen');
  assert.equal(step(16,12500),undefined);
  assert.equal(step(100,13000),'Picture alert cleared');
  assert.equal(step(100,16000),'Frozen picture');
  assert.equal(step(100,16100,false),'Picture alert cleared');
  step(100,17000); step(100,23000,true,{freeze:0});
  assert.equal(watch.state,'');
  const silence = new Silence();
  silence.step(0,true,500,2);
  assert.equal(silence.step(0,true,2500,2),'start');
  assert.equal(silence.step(0,true,2600,0),'end');
});
test('daily report reconciles quoted as-run and event log records and excludes other days', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'hope-report-'));
  const date = '2027-01-01', header = '\ufeffStart,End,Seconds,Type,Title,Status,File,Category\r\n';
  const files = {
    '_events.log':'00:00:00 [A] warn: <script> & test\r\n',
    '_asrun_A.csv':header+'"00:00:00","00:00:15","15.0","file","One, ""two""\nthree","complete","a.mp4",""\r\n"00:00:15","00:00:18","3.0","file","Missing","error","b.mp4",""\r\n',
    '_asrun_B.csv':header+'"00:00:00","00:00:10","10.0","live","Live","complete","",""\r\n'
  };
  t.after(async()=>{ for(const file of Object.keys(files)) await fs.unlink(path.join(dir,date+file)); await fs.rmdir(dir); });
  for (const [file,data] of Object.entries(files)) await fs.writeFile(path.join(dir,date+file),data);
  const html = await dailyReport(dir,date);
  for(const text of ['3 as-run entries','1 playback error','18.0 recorded seconds','10.0 recorded seconds','One, "two"\nthree','&lt;script&gt; &amp; test']) assert.ok(html.includes(text),text);
  await assert.rejects(dailyReport(dir,'2027-01-02'),/No logs/);
  await assert.rejects(dailyReport(dir,'../'),/date/);
});
