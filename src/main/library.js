'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { rows } = require('./report');
const key = p => process.platform === 'win32' ? p.toLowerCase() : p;

async function catalogue(roots, extensions) {
  const pending = [...roots], seen = new Set(), files = [], errors = [];
  while (pending.length) {
    const dir = path.resolve(pending.pop());
    if (seen.has(key(dir))) continue;
    seen.add(key(dir));
    let entries;
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); }
    catch { errors.push(dir); continue; }
    const media = [];
    for (const entry of entries) {
      if (/^[.$]|^System Volume Information$/.test(entry.name)) continue;
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) pending.push(file);
      if (entry.isFile() && extensions.includes(path.extname(file).slice(1).toLowerCase())) media.push(file);
    }
    for (let n = 0; n < media.length; n += 16) {
      await Promise.all(media.slice(n, n + 16).map(async file => {
        try {
          const stat = await fs.promises.stat(file);
          files.push({ path: file, name: path.basename(file), size: stat.size, modified: stat.mtimeMs });
        } catch { errors.push(file); }
      }));
    }
  }
  return { files, errors };
}

// Only hash same-size candidates, one stream at a time in the editor's scan.
async function fingerprint(file, extensions) {
  if (!extensions.includes(path.extname(file.path).slice(1).toLowerCase())) throw Error('Unsupported media');
  const check = async () => {
    const s = await fs.promises.stat(file.path);
    if (!s.isFile() || file.modified !== s.mtimeMs || file.size !== s.size) throw Error('File changed');
  };
  await check();
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file.path, { highWaterMark: 256 * 1024 })) hash.update(chunk);
  await check();
  return hash.digest('hex');
}

async function playbackHistory(dir) {
  const data = new Map();
  let skipped = 0;
  const files = await fs.promises.readdir(dir).catch(err => { if (err.code !== 'ENOENT') throw err; return []; });
  for (const file of files.filter(f => /^\d{4}-\d\d-\d\d_asrun_.*\.csv$/i.test(f))) {
    try {
      const day = file.slice(0,10);
      const records = rows(await fs.promises.readFile(path.join(dir, file), 'utf8'));
      for (const row of records.slice(1)) {
        if (!row[6] || row[5] === 'error' || !(Number(row[2]) > 0)) continue;
        const id = key(row[6]), item = data.get(id) || { path: row[6], plays: 0, last: '' };
        item.plays++;
        if (day > item.last) item.last = day;
        data.set(id, item);
      }
    } catch { skipped++; }
  }
  return { records: [...data.values()], skipped };
}

function watchFolders(roots, notify) {
  const watchers = [], failed = [];
  let timer;
  function changed() {
    // Wait for bursts of writes (such as an incoming copy) to settle.
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; notify(); }, 900);
  }
  for (const dir of new Set(roots)) {
    try {
      const watcher = fs.watch(dir, { recursive: process.platform === 'win32' }, changed);
      watcher.on('error', () => { watcher.close(); notify(dir); });
      watchers.push(watcher);
    } catch { failed.push(dir); }
  }
  return { failed, close() { clearTimeout(timer); for (const w of watchers) w.close(); } };
}
module.exports = { catalogue, fingerprint, playbackHistory, watchFolders };
