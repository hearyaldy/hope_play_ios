'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { saveTargets, readTargets, cleanTargets } = require('../../src/main/target-files');
const targets = [
  { type: 'rtmp', url: 'rtmps://example.test/live', key: 'private-stream-key', enabled: false },
  { type: 'srt', url: 'srt://:9000', passphrase: 'private-passphrase', latency: 200, mode: 'listener', streamId: 'feed' },
  { type: 'udp', url: 'udp://239.1.1.1:5000', muxKbps: 9000 },
  { type: 'file', url: path.resolve('Recordings') },
  { type: 'ndi', url: 'Studio A' },
  { type: 'sdi', url: 'DeckLink' }
].map((t, i) => ({ ...t, name: 'Destination ' + i, id: String(i) }));
const password = 'example password';
async function tempFile(t) {
  const dir = await fs.mkdtemp(path.join(require('node:os').tmpdir(), 'hp-target-test-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return path.join(dir, 'backup.hptargets');
}
test('encrypted list preserves all output types and assigns fresh IDs', async t => {
  const file = await tempFile(t);
  await saveTargets(file, targets, password);
  const data = await fs.readFile(file);
  for (const field of ['private-stream-key', 'private-passphrase', 'example.test', 'Destination', password]) assert.equal(data.includes(field), false);
  const result = await readTargets(file, password);
  assert.deepEqual(result.map(({ id, ...rest }) => rest), targets.map(({ id, ...rest }) => rest));
  assert.equal(new Set(result.map(x => x.id)).size, targets.length);
  assert.notEqual(result[0].id, targets[0].id);
  await saveTargets(file, targets.slice(0, 1), password);
  assert.equal((await readTargets(file, password)).length, 1);
});
test('incorrect passwords and damaged or unrecognized files fail closed', async t => {
  const file = await tempFile(t);
  await saveTargets(file, targets, password);
  await assert.rejects(readTargets(file, 'wrong password'), /Incorrect password/);
  const data = await fs.readFile(file);
  data[data.length - 1] ^= 1;
  await fs.writeFile(file, data);
  await assert.rejects(readTargets(file, password), /damaged/);
  await fs.writeFile(file, 'not a target list');
  await assert.rejects(readTargets(file, password), /unsupported/);
});
test('invalid targets cannot overwrite a saved file', async t => {
  const file = await tempFile(t);
  await fs.writeFile(file, 'original');
  for (const list of [[], [null], [{ ...targets[0], type: 'other' }], [{ ...targets[0], url: 'bad' }]]) {
    await assert.rejects(saveTargets(file, list, password));
  }
  await assert.rejects(saveTargets(file, targets, 'short'), /8 characters/);
  assert.equal(await fs.readFile(file, 'utf8'), 'original');
  assert.equal(cleanTargets([{ ...targets[0], extra: true }])[0].extra, undefined);
});
