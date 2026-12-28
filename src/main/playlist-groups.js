'use strict';
const { randomUUID } = require('crypto');

function groupData(name, playlists, blocks) {
  const used = new Set(playlists.flatMap(l => l.items.map(i => i.blockId)));
  return {
    version: 1, name,
    playlists: playlists.map(({ name, items, loop, next, clock, days, startAt, switchMode, fromDate, toDate }) =>
      ({ name, items, loop, next, clock, days, startAt, switchMode, fromDate, toDate })),
    blocks: blocks.filter(b => used.has(b.id))
  };
}

function restoreGroup(data) {
  const requireValid = ok => { if (!ok) throw new Error('Invalid playlist group file'); };
  requireValid(data?.version === 1 && typeof data.name === 'string' && Array.isArray(data.playlists) && data.playlists.length && Array.isArray(data.blocks));
  const ids = new Map();
  const copy = i => {
    requireValid(typeof i?.type === 'string' && (i.type !== 'file' || typeof i.path === 'string'));
    return { ...i, id: randomUUID() };
  };
  const blocks = data.blocks.map(b => {
    requireValid(b?.id && !ids.has(b.id) && Array.isArray(b.clips));
    const id = randomUUID();
    ids.set(b.id, id);
    return { ...b, id, clips: b.clips.map(copy) };
  });
  const groupId = randomUUID();
  const playlists = data.playlists.map(l => {
    requireValid(typeof l?.name === 'string' && Array.isArray(l.items) && Array.isArray(l.days) &&
      l.days.every(d => Number.isInteger(d) && d >= 0 && d <= 6) && typeof l.startAt === 'string');
    const items = l.items.map(i => {
      const item = copy(i);
      if (i.type === 'block') {
        requireValid(ids.has(i.blockId));
        item.blockId = ids.get(i.blockId);
      }
      return item;
    });
    const { name, loop, next, clock, days, startAt, switchMode, fromDate, toDate } = l;
    return { name, loop, next, clock, days, startAt, switchMode, fromDate, toDate, groupId, group: data.name, id: randomUUID(), items };
  });
  return { name: data.name, playlists, blocks };
}
module.exports = { groupData, restoreGroup };
