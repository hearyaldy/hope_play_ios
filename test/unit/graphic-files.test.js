'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const { saveGraphics, readGraphics } = require('../../src/main/graphic-files');
const format = { width: 1920, height: 1080 };
async function tempDir(t) {
  const dir = await fs.mkdtemp(path.join(require('node:os').tmpdir(), 'hp-graphics-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}
test('graphic files include artwork, snapshot ticker text and resize editable layers', async t => {
  const dir = await tempDir(t), file = path.join(dir, 'show.hpgraphics');
  const text = path.join(dir, 'headlines.txt'), logo = path.join(dir, 'logo.png');
  await fs.writeFile(text, 'First\nSecond');
  const bytes = await fs.readFile(path.resolve(__dirname, '../../assets/icon.png'));
  await fs.writeFile(logo, bytes);
  const layer = { x: 120, y: 60, w: 300, h: 150, name: 'Layer' };
  const graphics = [{ id: 'g', name: 'News', trigger: 'clip', delay: 5, elements: [
    { ...layer, type: 'image', src: logo }, { ...layer, type: 'image', src: logo },
    { ...layer, type: 'ticker', file: text, size: 48, runs: [{ text: 'fallback' }] }
  ] }];
  await saveGraphics(file, graphics, format);
  assert.equal(graphics[0].elements[0].src, logo);
  assert.equal(JSON.parse(await fs.readFile(file, 'utf8')).images.length, 1);
  await fs.unlink(text); await fs.unlink(logo);
  const [g] = await readGraphics(file, dir, { width: 1280, height: 720 });
  assert.notEqual(g.id, 'g');
  assert.equal(g.trigger, 'clip');
  assert.equal(g.delay, 5);
  const [a, b, ticker] = g.elements;
  assert.notEqual(a.id, b.id);
  assert.equal(a.src, b.src);
  assert.deepEqual(await fs.readFile(a.src), bytes);
  assert.equal(a.x, 80);
  assert.equal(ticker.size, 32);
  assert.equal(ticker.file, undefined);
  assert.equal(ticker.runs[0].text, 'First   \u2022   Second');
});
test('loading rejects invalid files and external image references', async t => {
  const dir = await tempDir(t), file = path.join(dir, 'bad.hpgraphics');
  await fs.writeFile(file, 'broken');
  await assert.rejects(readGraphics(file, dir, format), /Unable to read/);
  const bad = { version: 1, ...format, images: [], graphics: [{ name: 'G', elements: [
    { type: 'image', name: 'Logo', src: 'external.png', x: 0, y: 0, w: 50, h: 50 }
  ] }] };
  await fs.writeFile(file, JSON.stringify(bad));
  await assert.rejects(readGraphics(file, dir, format), /embedded picture/);
  bad.width = 0;
  await fs.writeFile(file, JSON.stringify(bad));
  await assert.rejects(readGraphics(file, dir, format), /Invalid graphic/);
});
