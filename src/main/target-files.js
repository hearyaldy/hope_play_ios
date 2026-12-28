'use strict';
const { randomBytes, randomUUID, scrypt, createCipheriv, createDecipheriv } = require('node:crypto');
const derive = require('node:util').promisify(scrypt);
const fs = require('node:fs/promises');
const path = require('node:path');

// Version 1: header, 16-byte salt, 12-byte nonce, 16-byte GCM tag, ciphertext.
const header = Buffer.from('HPTARGETS1');
const limit = 8 * 1024 * 1024;
const fields = ['type', 'name', 'url', 'enabled', 'key', 'mode', 'latency', 'passphrase', 'streamId', 'muxKbps'];
const schemes = { rtmp: /^rtmps?:\/\/\S+$/i, srt: /^srt:\/\/[^\s/]*:\d+/i, udp: /^udp:\/\/\S+:\d+/i };
function cleanTargets(list) {
  if (!Array.isArray(list) || !list.length) throw Error('The target list is empty or invalid.');
  return list.map(t => {
    const valid = t && ['rtmp', 'srt', 'udp', 'ndi', 'sdi', 'file'].includes(t.type) &&
      [t.name, t.url].every(x => typeof x === 'string' && x.trim() && !x.includes('\0')) &&
      (!schemes[t.type] || schemes[t.type].test(t.url)) &&
      (t.type !== 'file' || path.isAbsolute(t.url)) &&
      (t.enabled === undefined || typeof t.enabled === 'boolean') &&
      ['key', 'passphrase', 'streamId'].every(k => t[k] == null || typeof t[k] === 'string') &&
      (!t.mode || ['caller', 'listener'].includes(t.mode)) &&
      ['latency', 'muxKbps'].every(k => t[k] == null || (Number.isFinite(t[k]) && t[k] >= 0));
    if (!valid) throw Error('Invalid target settings. Check the target type and destination.');
    return Object.fromEntries(fields.filter(k => t[k] != null).map(k => [k, t[k]]));
  });
}
async function keyFor(password, salt) {
  if (typeof password !== 'string' || password.length < 8 || !password.trim()) throw Error('Use a password of at least 8 characters.');
  return derive(password, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
}
async function saveTargets(file, targets, password) {
  const data = Buffer.from(JSON.stringify(cleanTargets(targets)));
  if (data.length + header.length + 44 > limit) throw Error('The target list exceeds 8 MB.');
  const salt = randomBytes(16), nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', await keyFor(password, salt), nonce);
  cipher.setAAD(header);
  const encrypted = Buffer.concat([cipher.update(data), cipher.final()]);
  const tmp = file + '.' + randomUUID() + '.part';
  try {
    await fs.writeFile(tmp, Buffer.concat([header, salt, nonce, cipher.getAuthTag(), encrypted]), { flag: 'wx', mode: 0o600 });
    await fs.rename(tmp, file);
  } finally { await fs.unlink(tmp).catch(() => {}); }
}
async function readTargets(file, password) {
  if (path.extname(file).toLowerCase() !== '.hptargets' || (await fs.stat(file)).size > limit) throw Error('Select a Hope Play target list up to 8 MB.');
  const bytes = await fs.readFile(file), n = header.length;
  if (!bytes.subarray(0, n).equals(header) || bytes.length <= n + 44) throw Error('Invalid or unsupported Hope Play target list.');
  const key = await keyFor(password, bytes.subarray(n, n + 16));
  const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(n + 16, n + 28));
  decipher.setAAD(header);
  decipher.setAuthTag(bytes.subarray(n + 28, n + 44));
  let list;
  try {
    list = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(n + 44)), decipher.final()]).toString('utf8'));
  } catch { throw Error('Incorrect password or damaged target list.'); }
  return cleanTargets(list).map(t => ({ ...t, id: randomUUID() }));
}
module.exports = { saveTargets, readTargets, cleanTargets };
