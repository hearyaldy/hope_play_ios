'use strict';
const fs = require('fs').promises;
const path = require('path');
const { randomUUID, createHash } = require('crypto');
const { promisify } = require('util');
const zip = promisify(require('zlib').gzip), unzip = promisify(require('zlib').gunzip);
const captions = require('../engine/captions');
const { probe } = require('../engine/probe');
const { groupData, restoreGroup } = require('./playlist-groups');

// Keep disk I/O and compression ordered, outside the channel configuration handler.
class PlaylistBackups {
  constructor(root, warn, limit = 20) {
    this.root = root; this.warn = warn; this.limit = limit; this.pending = Promise.resolve();
  }
  directory(id) {
    return path.join(this.root, createHash('sha256').update(id).digest('hex'));
  }
  async files(id) {
    const dir = this.directory(id);
    await fs.mkdir(dir, { recursive: true });
    return (await fs.readdir(dir)).filter(f => /^\d+-[a-f0-9-]+\.json\.gz$/.test(f)).sort().reverse();
  }
  save(channel) {
    const { id, name, playlists, blocks } = channel;
    this.last = Math.max(Date.now(), (this.last || 0) + 1);
    const token = this.last + '-' + randomUUID() + '.json.gz';
    this.pending = this.pending.then(async () => {
      const dir = this.directory(id);
      await fs.mkdir(dir, { recursive: true });
      const file = path.join(dir, token);
      const bytes = await zip(JSON.stringify(groupData(name, playlists, blocks)), { level: 1 });
      await fs.writeFile(file + '.part', bytes);
      await fs.rename(file + '.part', file);
      for (const old of (await this.files(id)).slice(this.limit)) await fs.unlink(path.join(dir, old));
    }).catch(e => this.warn('Playlist backup failed for ' + name + ' — ' + e.message));
  }
  async versions(id) {
    await this.pending;
    return (await this.files(id)).map(token => ({ token, at: Number(token.split('-')[0]) }));
  }
  async read(id, token, index) {
    await this.pending;
    if (!(await this.files(id)).includes(token)) throw new Error('This backup is no longer available');
    const data = JSON.parse((await unzip(await fs.readFile(path.join(this.directory(id), token)))).toString());
    if (index === undefined) return data.playlists.map(l => ({ name: l.name, count: l.items.length, date: l.fromDate }));
    const list = data.playlists[index];
    if (!Number.isInteger(index) || !list) throw new Error('Playlist missing from backup');
    const restored = restoreGroup(groupData(data.name, [list], data.blocks));
    const l = restored.playlists[0];
    delete l.group; delete l.groupId; delete l.fromDate; delete l.toDate;
    l.days = []; l.next = false; l.name += ' (recovered)';
    return { list: l, blocks: restored.blocks };
  }
}

async function inspectMedia(ffprobe, paths) {
  const files = [...new Set(paths)], results = [];
  let next = 0;
  await Promise.all(Array.from({ length: 2 }, async () => {
    while (next < files.length) {
      const file = files[next++], report = { file };
      results.push(report);
      try {
        if (!file || !(await fs.stat(file)).isFile()) { report.error = 'Missing media file'; continue; }
        const info = await probe(ffprobe, file);
        report.info = info;
        if (!info.image && !(info.duration > 0)) report.error = 'No usable media duration';
        if (info.hasVideo && !info.image) {
          const track = await captions.find(file);
          if (!track) report.caption = 'Missing captions';
          else if (!(await captions.read(track.file)).length) report.caption = 'No valid caption cues';
        }
      } catch (e) {
        report.error = e.code === 'ENOENT' && !e.syscall?.startsWith('spawn') ? 'Missing media file' : 'Cannot read media — ' + e.message;
      }
    }
  }));
  return results;
}
module.exports = { PlaylistBackups, inspectMedia };
