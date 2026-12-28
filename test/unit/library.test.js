'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const { catalogue, fingerprint, playbackHistory } = require('../../src/main/library');
const { folderMatches, replacementProblem } = require('../../src/ui/relink-folder');

test('folder remapping respects path boundaries, subfolders and trim constraints', () => {
  const clips = ['D:\\old\\reel\\A.mp4', 'D:/older/A.mp4', 'D:/old/../A.mp4', 'D:/old/a.mp4'].map(path=>({path}));
  const result = folderMatches(clips,'d:\\OLD','E:\\new\\');
  assert.deepEqual([...result.values()], ['E:\\new\\reel\\A.mp4','E:\\new\\a.mp4']);
  const original = {info:{hasVideo:true},in:1,out:10};
  assert.match(replacementProblem(original, {duration:12}),/compatible/);
  assert.match(replacementProblem(original, {duration:3,hasVideo:true}),/short/);
  assert.equal(replacementProblem(original,{duration:12,hasVideo:true}),'');
});

test('overlapping library roots, exact copies and playback dates', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'hope-library-'));
  const child = path.join(dir,'sub'); await fs.mkdir(child);
  const header = 'Start,End,Seconds,Type,Title,Status,File,Category\r\n';
  const row = (s) => '"00:00:00","00:00:05","5","main","Show","'+s+'","C:\\a,b.mp4",""\r\n';
  const data = {'a.mp4':'abc','sub/b.mp4':'abc','c.mp4':'def',
    '2026-01-02_asrun_A.csv':header+row('complete'),
    '2026-01-03_asrun_B.csv':header+row('cut'),
    '2026-01-04_asrun_A.csv':header+row('error')};
  t.after(async()=>{for(const file of Object.keys(data)) await fs.unlink(path.join(dir,file)); await fs.rmdir(child); await fs.rmdir(dir);});
  for(const [name,text] of Object.entries(data)) await fs.writeFile(path.join(dir,name),text);
  const ext = ['mp4'];
  const result = await catalogue([dir,child],ext);
  assert.equal(result.files.length,3);
  const fingerprints = await Promise.all(result.files.map(f=>fingerprint(f,ext)));
  assert.equal(new Set(fingerprints).size,2);
  await assert.rejects(fingerprint({...result.files[0],size:99},ext),/changed/);
  assert.deepEqual((await playbackHistory(dir)).records,[{path:'C:\\a,b.mp4',plays:2,last:'2026-01-03'}]);
});
