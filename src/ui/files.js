'use strict';
// Playlist files: open one as its own playlist, edit it, save back to the same file.
const baseName = f => f.split(/[\\/]/).pop();
// What a playlist looks like on disk. If this differs from the last save, there are unsaved changes.
const fileSig = l => { const used = new Set(l.items.map(i => i.blockId)); return hashText(JSON.stringify([endOf(l), l.items, ch().blocks.filter(b => used.has(b.id)), ...(l.clock ? [l.startAt] : [])])); };
const unsaved = l => !!l.file && fileSig(l) !== l.savedSig;
// An ad break in the file that this channel already has is used as it is, not added twice.
function joinBlocks(list) {
  const c = ch(), bare = b => JSON.stringify([b.name, b.clips.map(({ id, ...x }) => x)]), have = new Map(c.blocks.map(b => [bare(b), b.id])), to = new Map(), add = [];
  for (const b of list.blocks || []) { const id = have.get(bare(b)); if (id) to.set(b.id, id); else add.push(b); }
  return { ...list, clips: list.clips.map(i => to.has(i.blockId) ? { ...i, blockId: to.get(i.blockId) } : i), blocks: add };
}
async function openFile(path) {
  const got = await call('playlist:open', typeof path === 'string' ? path : undefined); if (!got) return;
  const c = ch(), same = got.file && c.playlists.find(l => l.file && l.file.toLowerCase() === got.file.toLowerCase());
  if (same) {
    openId.set(c.id, same.id); sel.clear(); anchor = null; playlist();
    if (Math.abs(same.savedAt - got.mtime) < 2 && !unsaved(same)) { toast(`${same.name} is already open`); return; }
    if (!await ask(`Load ${same.name} from the file again?`, 'The playlist here differs from the file. Loading replaces what you see here with what is in the file.', 'Load from file')) return;
  }
  const j = joinBlocks(got), mcpl = got.file && /\.mcpl$/i.test(got.file);
  (got.errors || []).slice(0, 5).forEach(e => toast(e, 'error'));
  const l = { ...(same || newList(got.name)), items: j.clips, loop: got.loop !== false, next: got.next, ...(got.clock && isTime(got.startAt) ? { clock: true, startAt: got.startAt } : {}) };
  patch({ playlists: same ? c.playlists.map(x => x.id === same.id ? l : x) : [...c.playlists, l], ...(j.blocks.length ? { blocks: [...c.blocks, ...j.blocks] } : {}) });
  if (mcpl) patchList(l.id, { file: got.file, savedAt: got.mtime, savedSig: fileSig(l) });
  openId.set(c.id, l.id); sel.clear(); anchor = null; quick(); playlist(); capRefresh();
}
async function saveFile(as, force) {
  const l = openList(), sig = fileSig(l), to = as ? {} : { file: l.file, mtime: l.savedAt, force };
  const r = await call('playlist:save', { name: l.name, items: l.items, blocks: ch().blocks, loop: l.loop, next: l.next, clock: l.clock, startAt: l.startAt, ...to }); if (!r) return;
  if (r.changed) { if (await ask(`Replace ${baseName(l.file)}?`, 'The file was changed outside this playlist since you last opened or saved it. Saving replaces those changes. To keep both, use Save as.', 'Replace the file')) await saveFile(false, true); return; }
  patchList(l.id, { file: r.file, savedAt: r.mtime, savedSig: sig, ...(as && /^Playlist \d+$/.test(l.name) ? { name: r.name } : {}) });
  lists(); saveState(); toast(`Saved ${baseName(r.file)}`);
}
function saveState() {
  const l = openList(), b = $('#saveList'); if (!b) return;
  const n = unsaved(l); b.classList.toggle('todo', n); b.title = l.file ? `${n ? 'Save changes to' : 'Saved in'} ${l.file} (Ctrl+S)` : 'Save this playlist to a file (Ctrl+S)';
  const t = document.querySelector(`#lists [data-list="${l.id}"] .file`); if (t) t.textContent = fileText(l);
}
document.querySelector('#saveGroup').onclick = async () => {
  const c = ch(), group = openList().group;
  const groupId = openList().groupId || uid();
  const selected = new Set(c.playlists.filter(l => !group || l.groupId === groupId).map(l => l.id));
  const choices = h('div', { class: 'groupChoices' }, c.playlists.map(l =>
    h('label', null, h('input', { type: 'checkbox', checked: selected.has(l.id),
      onchange: e => e.target.checked ? selected.add(l.id) : selected.delete(l.id) }), ' ', l.name)));
  const toggle = (label, checked) => h('button', { type: 'button', onclick: () => {
    for (const el of choices.querySelectorAll('input')) if (el.checked !== checked) el.click();
  } }, label);
  const result = await formDialog('Save playlist group', [{ key: 'name', label: 'Group name', required: true,
    hint: 'Includes running orders and schedules. Media files stay in their original locations.' }],
    { name: group || c.name }, { save: 'Save group', extra: () => ({
      el: h('div', null, h('div', { class: 'row' }, toggle('Select all', true), toggle('Clear selection', false)), choices),
      check: () => selected.size ? '' : 'Select at least one playlist', close() {}
    }) });
  if (!result || c !== ch()) return;
  const name = result.name.trim(), playlists = c.playlists.filter(l => selected.has(l.id));
  const file = await call('group:save', { name, playlists, blocks: c.blocks });
  if (!file || c !== ch()) return;
  patch({ playlists: c.playlists.map(l => selected.has(l.id) ? { ...l, group: name, groupId } : l) });
  if (listSearch.value === group) listSearch.value = name;
  lists(); toast('Saved ' + playlists.length + ' playlists in ' + file);
};
document.querySelector('#loadGroup').onclick = async () => {
  const c = ch(), g = await call('group:load');
  if (!g || c !== ch()) return;
  const warning = g.missing ? ' Missing media entries: ' + g.missing + '.' : '';
  if (!await ask('Load ' + g.name + '?', 'Add ' + g.playlists.length + ' playlists to ' + c.name +
    ' and enable their schedules? Existing playlists will stay in place.' + warning, 'Load group') || c !== ch()) return;
  patch({ playlists: [...c.playlists, ...g.playlists], blocks: [...c.blocks, ...g.blocks] });
  openId.set(c.id, g.playlists[0].id); sel.clear(); anchor = null;
  listSearch.value = g.name; quick(); playlist(); capRefresh();
};

// A playlist sent from the playlist editor window. It comes through here so that both windows cannot overwrite each other.
function takeDraft({ to, listId, list }) {
  const c = S.channels.find(x => x.id === to), old = c && listId && c.playlists.find(l => l.id === listId);
  if (!c || (listId && !old)) throw new Error('That channel or playlist no longer exists. Choose another one.');
  if (c.operatorLocked) throw new Error(c.name + ' is locked. Unlock the channel before sending a playlist.');
  const bare = b => JSON.stringify([b.name, b.clips.map(({ id, ...x }) => x)]), to2 = new Map(), add = [], used = new Set(list.items.map(i => i.blockId));
  for (const b of list.blocks.filter(x => used.has(x.id))) { const same = c.blocks.find(x => x.id === b.id) || c.blocks.find(x => bare(x) === bare(b)); if (same) to2.set(b.id, same.id); else add.push(b); }
  // An item may be in several playlists, but each copy needs its own id.
  const taken = new Set(c.playlists.filter(l => l !== old).flatMap(l => l.items.map(i => i.id)));
  const fits = i => i.type === 'live' ? c.inputs.some(x => x.id === i.inputId) : i.type !== 'block' || to2.has(i.blockId) || add.some(b => b.id === i.blockId);
  const items = list.items.filter(fits).map(i => ({ ...i, ...(taken.has(i.id) ? { id: uid() } : {}), ...(to2.has(i.blockId) ? { blockId: to2.get(i.blockId) } : {}) }));
  const l = { ...(old || newList(list.name)), items, loop: list.loop, next: list.next }, p = { playlists: old ? c.playlists.map(x => x === old ? l : x) : [...c.playlists, l], ...(add.length ? { blocks: [...c.blocks, ...add] } : {}) };
  commitChannel(c, p);
  if (c.id === chId) { sel.clear(); anchor = null; quick(); playlist(); update(); }
  capRefresh(); if (S.settings.autoCaption) { const had = new Set((old ? old.items : []).map(i => i.path)), fresh = items.filter(i => !had.has(i.path)); if (fresh.length) capMake(fresh); }
  toast(`${c.name}: ${l.name} ${old ? 'was updated' : 'was added'} from the playlist editor`);
  return { listId: l.id, name: l.name, channel: c.name, left: list.items.length - items.length };
}
api.on('incoming', m => { let r; try { r = takeDraft(m); } catch (e) { r = { error: e.message }; } call('desk:done', { token: m.token, ...r }); });
const fileText = l => `${baseName(l.file)}${unsaved(l) ? ' (not saved)' : ''}`;
document.addEventListener('keydown', e => { if (e.key === 'F2' && ch() && !ch().operatorLocked && !document.querySelector('dialog[open]')) { e.preventDefault(); renameList(openList().id); } });
document.addEventListener('keydown', e => {
  if (!e.ctrlKey || e.altKey || e.shiftKey || !ch() || ch().operatorLocked || document.querySelector('dialog[open]')) return;
  const k = e.key.toLowerCase(); if (k === 's') { e.preventDefault(); saveFile(false); } else if (k === 'o') { e.preventDefault(); openFile(); }
});
