'use strict';
// The playlist editor window. It works on a draft; a channel only changes when the draft is sent.
const $ = s => document.querySelector(s), volume = () => S.settings.monitorVolume ?? 0.8;
const EMPTY = { name: 'New playlist', items: [], blocks: [], loop: true, next: true, startAt: '06:00:00', file: null, savedAt: 0, savedSig: 0, sentSig: 0, from: null, sentAt: 0 };
let S = { settings: {}, channels: [] }, D = clone(EMPTY), folders = [], shelf = null, find = '', anchor = null, mAnchor = null, shown = null;
const sel = new Set(), mSel = new Set(), undo = [], redo = [], thumbs = new Map();
const ctx = () => ({ blocks: D.blocks, inputs: S.channels.flatMap(c => c.inputs) });
const sig = () => hashText(JSON.stringify([endOf(D), D.items, D.blocks])), onChannel = () => { const c = D.from && S.channels.find(x => x.id === D.from.ch), l = c && c.playlists.find(x => x.id === D.from.list); return l ? { c, l } : null; };
// Sent only counts while the channel still has that playlist.
const dirty = () => { const n = sig(); return D.items.length > 0 && n !== D.savedSig && !(n === D.sentSig && onChannel()); };
const store = () => call('desk:save', { draft: D, folders });
// Every change goes through here, so it can be undone and is never lost.
const snap = () => clone({ name: D.name, items: D.items, blocks: D.blocks, loop: D.loop, next: D.next, startAt: D.startAt });
function edit(p) { undo.push(snap()); if (undo.length > 100) undo.shift(); redo.length = 0; Object.assign(D, p); for (const id of [...sel]) if (!D.items.some(i => i.id === id)) sel.delete(id); store(); draw(); }
function step(a, b) { if (!a.length) return; b.push(snap()); Object.assign(D, a.pop()); sel.clear(); store(); draw(); }
function load(d) { D = { ...clone(EMPTY), ...d }; undo.length = redo.length = 0; sel.clear(); anchor = null; store(); draw(); }
const leave = async what => !dirty() || ask(`${what} and drop this draft?`, `"${D.name}" has changes that are not saved to a file or sent to a channel. They will be lost.`, 'Drop the draft');
function putIn(clips, at = D.items.length) { if (clips.length) { sel.clear(); clips.forEach(i => sel.add(i.id)); anchor = clips[0].id; edit({ items: [...D.items.slice(0, at), ...clips, ...D.items.slice(at)] }); } }
const here = () => { const i = Math.max(-1, ...D.items.map((x, n) => sel.has(x.id) ? n : -1)); return i < 0 ? D.items.length : i + 1; };
async function addPaths(paths, at) { if (!paths.length) return; const r = await call('media:add', paths); if (!r) return; r.errors.slice(0, 5).forEach(e => toast(e, 'error')); putIn(r.clips, at); }

// ---------- draft: files and channels ----------
async function openDraft() { if (!await leave('Open another playlist')) return; const g = await call('playlist:open'); if (!g) return; (g.errors || []).slice(0, 5).forEach(e => toast(e, 'error')); const mcpl = /\.mcpl$/i.test(g.file || ''); load({ name: g.name, items: g.clips, blocks: g.blocks || [], loop: g.loop !== false, next: g.next !== false, startAt: D.startAt, ...(mcpl ? { file: g.file, savedAt: g.mtime } : {}) }); if (mcpl) { D.savedSig = sig(); store(); draw(); } }
async function saveDraft(as, force) {
  const n = sig(), r = await call('playlist:save', { name: D.name, items: D.items, blocks: D.blocks, loop: D.loop, next: D.next, ...(as ? {} : { file: D.file, mtime: D.savedAt, force }) }); if (!r) return;
  if (r.changed) { if (await ask('Replace the file?', 'The file was changed somewhere else since you opened or saved it. Saving replaces those changes. To keep both, use Save as.', 'Replace the file')) await saveDraft(false, true); return; }
  Object.assign(D, { file: r.file, savedAt: r.mtime, savedSig: n, ...(D.name === EMPTY.name ? { name: r.name } : {}) }); store(); draw(); toast(`Saved ${r.file}`);
}
const refresh = async () => { const r = await call('desk:channels'); if (r) { S = r; draw(); } };
async function fromChannel() {
  await refresh(); const all = S.channels.flatMap(c => c.playlists.map(l => ({ c, l })));
  const r = await formDialog('Copy a playlist from a channel', [{ key: 'n', label: 'Playlist', type: 'select', options: all.map((x, n) => [n, `${x.c.name}: ${x.l.name} (${count(x.l.items.length)})`]), hint: 'You get a copy. The channel keeps playing as it is until you send your changes.' }], { n: 0 }, { save: 'Copy to the editor' });
  if (!r || !await leave('Open another playlist')) return;
  const { c, l } = all[r.n], used = new Set(l.items.map(i => i.blockId));
  load({ name: l.name, items: clone(l.items), blocks: clone(c.blocks.filter(b => used.has(b.id))), loop: !!l.loop, next: l.next !== false, startAt: l.days.length ? l.startAt : D.startAt, from: { ch: c.id, list: l.id } }); D.sentSig = sig(); store(); draw();
}
async function send() {
  await refresh(); const to = S.channels.flatMap(c => [...c.playlists.map(l => ({ c, l })), { c, l: null }]), was = D.from ? to.findIndex(x => x.c.id === D.from.ch && x.l && x.l.id === D.from.list) : -1;
  const r = await formDialog('Send to channel', [{ key: 'n', label: 'Where', type: 'select', options: to.map((x, n) => [n, x.l ? `${x.c.name}: replace ${x.l.name}${x.c.playing === x.l.id ? ' (playing now)' : ''}` : `${x.c.name}: add as a new playlist`]), hint: 'A new playlist waits in the left column of the main window until you put it on air.' }], { n: was >= 0 ? was : to.findIndex(x => !x.l) }, { save: 'Send' });
  if (!r) return; const x = to[r.n], n = sig();
  if (x.l && !await ask(`Replace ${x.l.name} on ${x.c.name}?`, x.c.playing === x.l.id ? 'It is playing now. The video on air plays to its end, then the new order follows.' : `Its ${count(x.l.items.length)} are replaced by the ${count(D.items.length)} in this draft. Its name and schedule stay as they are.`, 'Replace')) return;
  const got = await call('desk:send', { to: x.c.id, listId: x.l ? x.l.id : null, list: clone({ name: D.name, items: D.items, blocks: D.blocks, loop: D.loop, next: D.next }) }); if (!got) return;
  Object.assign(D, { from: { ch: x.c.id, list: got.listId }, sentSig: n, sentAt: Date.now() }); store(); await refresh();
  toast(`Sent to ${got.channel}: ${got.name}`); if (got.left) toast(`${got.left} live or break ${got.left === 1 ? 'item was' : 'items were'} left out, because ${got.channel} does not have that input or break`, 'error');
}

// ---------- media ----------
async function go(dir) { mSel.clear(); mAnchor = null; if (!dir) { watchLibrary([]); shelf = null; media(); return; } const r = await call('folder:list', dir); if (r) { shelf = r; watchLibrary([dir]); find = ''; media(); } }
async function addFolder() { const d = await call('pick:folder'); if (!d) return; if (!folders.includes(d)) { folders.push(d); store(); } go(d); }
// Pictures load two at a time, and only for the cards you can see.
const waiting = []; let loading = 0;
const seen = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { seen.unobserve(e.target); waiting.push(e.target); next(); } }), { rootMargin: '200px' });
async function next() {
  if (loading >= 2) return;
  let e;
  do { e = waiting.shift(); } while (e && !e.isConnected);
  if (!e) return;
  loading++;
  try {
    const p = e.dataset.path; let t = thumbs.get(p);
    if (!t) { const info = await api.call('media:info', p); let url = ''; if (info.hasVideo) { const d = await api.call('media:frame', { path: p, at: info.image ? 0 : info.duration * .15, height: 96 }); if (d && d.length) url = URL.createObjectURL(new Blob([d], { type: 'image/jpeg' })); } t = { info, url };
      if (!e.isConnected || thumbs.has(p)) {
        if (url) URL.revokeObjectURL(url);
        t = thumbs.get(p);
      } else {
        thumbs.set(p, t);
        if (thumbs.size > 500) {
          const oldest = thumbs.keys().next().value, previous = thumbs.get(oldest);
          if (previous.url) URL.revokeObjectURL(previous.url);
          thumbs.delete(oldest);
        }
      } }
    if (t) face(e, t);
  } catch (x) { e.querySelector('.pic').append(h('span', { class: 'num' }, 'Not readable')); }
  loading--; next();
}
function face(e, t) { const b = e.querySelector('.pic'); b.replaceChildren(t.url ? h('img', { src: t.url, alt: '' }) : icon(t.info.hasVideo ? 'live' : 'sound'), !t.info.image && h('span', { class: 'num' }, dur(t.info.duration)) || ''); }
function media() {
  const box = $('#media'), files = shelf ? shelf.files.filter(f => f.name.toLowerCase().includes(find.toLowerCase())) : [], up = shelf && !folders.includes(shelf.path) ? shelf.parent : null;
  const pick = (e, f, n) => { if (e.shiftKey && mAnchor) { const a = files.findIndex(x => x.path === mAnchor); for (let q = Math.min(a, n); q <= Math.max(a, n); q++) if (files[q]) mSel.add(files[q].path); } else if (e.ctrlKey) { mSel.has(f.path) ? mSel.delete(f.path) : mSel.add(f.path); mAnchor = f.path; } else { mSel.clear(); mSel.add(f.path); mAnchor = f.path; view(f); } box.querySelectorAll('.card').forEach(c => c.classList.toggle('sel', mSel.has(c.dataset.path))); foot(); };
  const drag = paths => e => { startDrag(e, 'media', 'media'); media.paths = paths(); };
  const dir = (f, name) => h('div', { class: 'dirrow' }, h('button', { class: 'dir grow', title: f, draggable: true, onclick: () => go(f), ondragstart: drag(() => [f]), ondragend: () => { dragging = null; } }, icon('folder'), h('span', { class: 'cut' }, name)), !shelf && h('button', { class: 'quiet', title: 'Take this folder off the list. Nothing is deleted.', onclick: () => { folders = folders.filter(x => x !== f); store(); media(); } }, 'Remove'));
  const cards = files.map((f, n) => { const e = h('button', { class: `card ${mSel.has(f.path) ? 'sel' : ''}`, title: f.path, 'data-path': f.path, draggable: true, onclick: x => pick(x, f, n), ondblclick: () => addPaths([f.path], here()), ondragstart: x => { if (!mSel.has(f.path)) pick({}, f, n); drag(() => files.filter(y => mSel.has(y.path)).map(y => y.path))(x); }, ondragend: () => { dragging = null; } }, h('span', { class: 'pic' }), h('span', { class: 'nm' }, f.name)); const t = thumbs.get(f.path); if (t) face(e, t); else seen.observe(e); return e; });
  const add = h('button', { class: 'primary', onclick: () => addPaths(files.filter(f => mSel.has(f.path)).map(f => f.path), here()) }), foot = () => { add.disabled = !mSel.size; add.textContent = mSel.size > 1 ? `Add ${mSel.size} to playlist` : 'Add to playlist'; }; foot();
  const search = h('input', { type: 'search', value: find, placeholder: 'Find in this folder', 'aria-label': 'Find in this folder', oninput: e => { find = e.target.value; media(); const s = $('#media input'); s.focus(); s.setSelectionRange(find.length, find.length); } });
  box.querySelectorAll('.card').forEach(card => seen.unobserve(card));
  box.replaceChildren(h('div', { class: 'head' }, h('div', { class: 'row' }, shelf && h('button', { onclick: () => go(up) }, up ? 'Up' : 'All folders'), h('b', { class: 'grow cut', title: shelf ? shelf.path : '' }, shelf ? shelf.path.split(/[\\/]/).filter(Boolean).pop() : 'Media folders'), h('button', { onclick: addFolder }, 'Add folder')), h('div', { class:'row' }, h('button', { class:'grow', id:'openLibrary', onclick:openLibrary }, 'Media library'),
      h('button', { id:'draftRelink', onclick: () => {
        const {items, blocks, name} = D;
        relinkFolder({name, playlists:[D], blocks}, () => D.items === items && D.blocks === blocks,
          result => edit({items:result.playlists[0].items, blocks:result.blocks}));
      } }, 'Relink folder…')), shelf && search),
    h('div', { class: 'scroll' }, h('div', { class: 'cards' }, shelf ? [find ? [] : shelf.folders.map(f => dir(f.path, f.name)), cards] : folders.map(f => dir(f, f))), !shelf && !folders.length && h('div', { class: 'empty' }, h('p', null, 'Add the folders where you keep your programmes. You can then drag them into the playlist.')), shelf && !files.length && !(shelf.folders.length && !find) && h('div', { class: 'empty' }, h('p', null, find ? 'Nothing found in this folder.' : 'No video, sound or picture files here.'))),
    h('div', { class: 'foot' }, h('span', { class: 'dim num' }, shelf ? count(files.length).replace('clip', 'file') : ''), add));
}

// ---------- preview ----------
async function view(f) {
  const it = f.type ? f : null, box = $('#view'), old = box.querySelector('video'); if (old) { old.pause(); old.removeAttribute('src'); old.load(); }
  const mine = shown = {}; if (it && it.type !== 'file') { const [t, k] = describe(it, ctx()); box.replaceChildren(h('h2', null, t), h('p', { class: 'dim' }, k)); return; }
  const info = it ? it.info : await call('media:info', f.path); if (shown !== mine || !info) return;
  const a = it && it.in || 0, b = it && it.out || info.duration, v = h('video', { controls: true, preload: 'auto' }), img = h('img', { alt: '', hidden: true }), note = h('p', { class: 'dim', hidden: true });
  const still = async t => { const d = await call('media:frame', { path: f.path, at: t, height: 360 }); if (d && d.length && shown === mine) { v.hidden = true; img.hidden = false; img.src = URL.createObjectURL(new Blob([d], { type: 'image/jpeg' })); img.onload = () => URL.revokeObjectURL(img.src); } };
  const poor = () => { if (shown !== mine || v.hidden) return; v.hidden = true; note.textContent = 'This format cannot be played in this window. It plays normally on air.'; note.hidden = false; if (info.hasVideo) still(Math.min(a + 1, Math.max(a, b - .1))); };
  if (info.image) still(0); else {
    v.volume = volume(); if (S.settings.monitorOutput) v.setSinkId(S.settings.monitorOutput).catch(() => {});
    v.onerror = poor; v.onloadeddata = () => { if (info.hasVideo && !v.videoWidth) poor(); else if (a) v.currentTime = a; };
    v.ontimeupdate = () => { if (it && it.out && !v.paused && v.currentTime >= b) { v.pause(); v.currentTime = a; } }; v.src = fileUrl(f.path);
  }
  const facts = [info.image ? 'Picture' : dur(it ? b - a : info.duration), info.height ? `${info.width}×${info.height}` : 'Sound only', info.codec].filter(Boolean).join(', ');
  box.replaceChildren(...[h('div', { class: 'stage' }, v, img, note), h('h2', null, it ? it.title : f.name), h('p', { class: 'dim num' }, facts), it && (it.in || it.out) && h('p', { class: 'dim num' }, `Trimmed: ${fineTime(a)} to ${fineTime(b)}`),
    h('div', { class: 'row' }, info.hasVideo && !info.image && h('button', { onclick: () => filmstrip({ name: it ? it.title : f.name, path: f.path }, info) }, 'Filmstrip'), it ? h('button', { onclick: () => change(D.items.find(i => i.id === it.id)) }, info.image ? 'Edit' : 'Trim and edit') : h('button', { class: 'primary', onclick: () => addPaths([f.path], here()) }, 'Add to playlist'))].filter(Boolean));
}

// ---------- playlist ----------
async function change(i) { if (!i) return; const v = $('#view video'); if (v) v.pause(); const r = await itemForm(i, ctx()); if (!r) return; edit({ items: r === 'remove' ? D.items.filter(x => x.id !== i.id) : D.items.map(x => x.id === i.id ? r : x) }); if (r !== 'remove') view(r); }
const gone = () => { if (sel.size) edit({ items: D.items.filter(i => !sel.has(i.id)) }); };
function plan() { const now = Date.now(), start = onDay(D.startAt, now); return { start, map: planTimes({ items: D.items, blocks: D.blocks, loop: false }, { start }, now) }; }
function draw() {
  $('#dtools').replaceChildren(ibtn('newFile', 'New', { onclick: async () => { if (await leave('Start a new playlist')) load({ startAt: D.startAt }); } }), ibtn('open', 'Open', { title: 'Open a playlist file (Ctrl+O)', onclick: openDraft }), ibtn('channel', 'From channel', { title: 'Copy a playlist from a channel', onclick: fromChannel }), ibtn('save', 'Save', { title: D.file || 'Save to a file (Ctrl+S)', onclick: () => saveDraft(!D.file) }), ibtn('saveAs', 'Save as', { onclick: () => saveDraft(true) }), h('span', { class: 'sep' }),
    ibtn('undo', 'Undo', { id: 'undo', title: 'Ctrl+Z', disabled: !undo.length, onclick: () => step(undo, redo) }), ibtn('redo', 'Redo', { title: 'Ctrl+Y', disabled: !redo.length, onclick: () => step(redo, undo) }), h('span', { class: 'grow' }), ibtn('air', 'Send to channel', { id: 'send', class: 'primary', disabled: !D.items.length, onclick: send }));
  const { start, map } = plan(), ps = D.items.map(i => map.get(i.id)).filter(Boolean), end = Math.max(start, ...ps.map(p => p.end)), gaps = ps.filter(p => p.gap).length, cuts = ps.filter(p => p.cut).length, lost = ps.filter(p => p.lost).length;
  const clock = t => { const d = Math.round((onDay('00:00', t) - onDay('00:00', start)) / 864e5); return clockOf(t) + (d ? ` +${d} d` : ''); };
  const box = $('#playlist'), was = $('#rows'), top = was ? was.scrollTop : 0, focus = document.activeElement === was;
  const body = h('div', { class: 'scroll', id: 'rows', tabIndex: 0 }), cols = [['#', '40px'], ['Start', '100px'], ['End', '100px'], ['Title', ''], ['Length', '72px'], ['Category', '104px'], ['', '56px']];
  body.append(D.items.length ? h('table', null, h('colgroup', null, cols.map(([t, w]) => h('col', { class: t === 'Category' ? 'catcol' : '', style: w ? `width:${w}` : '' }))), h('thead', null, h('tr', null, cols.map(([t]) => h('th', { scope: 'col', class: t === 'Category' ? 'catcol' : '' }, t)))), h('tbody', null, D.items.map((i, n) => {
    const p = map.get(i.id) || {}, [title, kind] = describe(i, ctx());
    const r = h('tr', { class: [sel.has(i.id) && 'sel', i.disabled && 'off', p.lost && 'lost'].filter(Boolean).join(' '), draggable: true, title: i.path || kind, 'data-id': i.id,
      onclick: e => { if (e.shiftKey && anchor) { const a = D.items.findIndex(x => x.id === anchor); if (!e.ctrlKey) sel.clear(); for (let q = Math.min(a, n); q <= Math.max(a, n); q++) if (D.items[q]) sel.add(D.items[q].id); } else if (e.ctrlKey) { sel.has(i.id) ? sel.delete(i.id) : sel.add(i.id); anchor = i.id; } else { sel.clear(); sel.add(i.id); anchor = i.id; view(i); } mark(); body.focus({ preventScroll: true }); },
      ondblclick: () => change(i), ondragstart: e => { if (!sel.has(i.id)) { sel.clear(); sel.add(i.id); anchor = i.id; } startDrag(e, 'items', title); }, ondragend: () => { dragging = null; } },
    h('td', { class: 'num dim' }, n + 1), h('td', { class: 'num' }, p.at ? i.startAt ? h('b', { title: 'Fixed start time' }, clock(p.at)) : clock(p.at) : ''), h('td', { class: 'num dim' }, p.end ? clock(p.end) : ''), h('td', null, title, p.lost && h('span', { class: 'bad' }, '  not reached in time'), i.startMode === 'soft' && p.note && h('span', { class: 'warn' }, `  ${p.note}`)), h('td', { class: 'num' }, dur(itemLen(i, D.blocks))), h('td', { class: 'catcol' }, category(i, ctx())), h('td', { style: 'padding:2px 6px' }, h('button', { class: 'quiet', onclick: e => { e.stopPropagation(); change(i); } }, 'Edit')));
    return [p.gap > 0 && h('tr', { class: 'gap' }, h('td', { colSpan: 7 }, `Gap: nothing planned for ${gapText(p.gap)}`)), p.cut > 0 && h('tr', { class: 'cutin' }, h('td', { colSpan: 7 }, `Overlap: this starts ${gapText(p.cut)} before the programmes above are finished, and cuts them off`)), r];
  }))) : h('div', { class: 'empty' }, h('h2', null, 'This playlist is empty'), h('p', null, 'Drag programmes here from the left, or open a playlist. Nothing goes to a channel until you click Send to channel.')));
  dropZone(body, 'tr[data-id]', e => dragging === 'items' || dragging === 'media' || (!dragging && e.dataTransfer.types.includes('Files')), (at, e) => { const d = dragging; dragging = null; if (d === 'items') edit({ items: moveTo(D.items, sel, at) }); else addPaths(d ? media.paths : [...e.dataTransfer.files].map(f => api.pathOf(f)).filter(Boolean), at); });
  body.addEventListener('keydown', e => {
    if (e.key === 'Delete') gone(); else if (e.ctrlKey && e.key.toLowerCase() === 'a') { e.preventDefault(); D.items.forEach(i => sel.add(i.id)); mark(); } else if (e.key === 'Enter') change(D.items.find(i => i.id === anchor));
    else if (/^Arrow(Up|Down)$/.test(e.key) && D.items.length) { e.preventDefault(); const i = D.items.findIndex(x => x.id === anchor), dn = e.key === 'ArrowDown', j = Math.max(0, Math.min(D.items.length - 1, i + (dn ? 1 : -1))); if (e.altKey && i >= 0) { if (i !== j) edit({ items: moveTo(D.items, new Set([anchor]), dn ? i + 2 : i - 1) }); } else { sel.clear(); anchor = D.items[j].id; sel.add(anchor); mark(); view(D.items[j]); } const r = $('#rows tr.sel'); if (r) r.scrollIntoView({ block: 'nearest' }); }
  });
  box.replaceChildren(h('div', { class: 'plan' }, h('input', { class: 'name', value: D.name, 'aria-label': 'Playlist name', onchange: e => { const v = e.target.value.trim(); if (v) edit({ name: v }); else e.target.value = D.name; } }), h('label', { class: 'row' }, 'Starts at', h('input', { class: 'num', id: 'startAt', value: D.startAt, onchange: e => { if (isTime(e.target.value)) edit({ startAt: fullTime(e.target.value) }); else { toast('Starts at: use hh:mm:ss', 'error'); e.target.value = D.startAt; } } })), D.items.length > 0 && h('span', { class: 'num', id: 'ends' }, `Ends at ${clock(end)}`), h('span', { id: 'check', class: cuts || lost ? 'bad' : gaps ? 'warn' : 'dim' }, [gaps && `${gaps} ${gaps === 1 ? 'gap' : 'gaps'}`, cuts && `${cuts} ${cuts === 1 ? 'overlap' : 'overlaps'}`, lost && `${lost} not reached`].filter(Boolean).join(', ') || (D.items.length ? 'No gaps or overlaps' : ''))), body,
    h('div', { class: 'foot' }, h('span', { class: 'num' }, D.items.length ? `${D.items.length} ${D.items.length === 1 ? 'item' : 'items'}, ${dur(D.items.filter(i => !i.disabled).reduce((a, i) => a + itemLen(i, D.blocks), 0))} total` : ''), h('span', { class: 'row' }, h('button', { id: 'del', disabled: !sel.size, onclick: gone }, 'Remove selected'), h('label', { class: 'row' }, 'At the end', h('select', { id: 'atEnd', onchange: e => edit(endFlags(ENDS[e.target.selectedIndex][0])) }, ENDS.map(([k, t]) => h('option', { selected: k === endOf(D) }, t)))))));
  body.scrollTop = top; if (focus) body.focus({ preventScroll: true });
  const o = onChannel(), n = sig(), where = o ? `${o.c.name}, ${o.l.name}` : '';
  $('#status').replaceChildren(h('span', { class: where && n === D.sentSig ? '' : 'warn' }, where && n === D.sentSig ? `Same as on ${where}` : !D.items.length ? 'Nothing here yet' : where ? `Draft: changes not sent to ${where}` : 'Draft: not sent to a channel'), h('span', null, D.file ? `${n === D.savedSig ? 'Saved in' : 'Unsaved changes to'} ${D.file}` : 'Not saved to a file'));
}
const mark = () => { document.querySelectorAll('#rows tr[data-id]').forEach(r => r.classList.toggle('sel', sel.has(r.dataset.id))); $('#del').disabled = !sel.size; };
document.addEventListener('keydown', e => {
  if (!e.ctrlKey || e.altKey || document.querySelector('dialog[open]') || (/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName) && !/^[so]$/i.test(e.key))) return;
  const f = { z: () => e.shiftKey ? step(redo, undo) : step(undo, redo), y: () => step(redo, undo), s: () => saveDraft(!D.file), o: openDraft }[e.key.toLowerCase()]; if (f) { e.preventDefault(); f(); }
});
document.addEventListener('dragover', e => e.preventDefault()); document.addEventListener('drop', e => e.preventDefault());
window.addEventListener('focus', () => { if (!dragging && !document.querySelector('dialog[open]') && !/^(INPUT|SELECT)$/.test(document.activeElement.tagName)) refresh(); });
(async () => {
  const r = await call('desk:init'); if (!r) return; S = r; D = { ...clone(EMPTY), ...(r.state.draft || {}) }; folders = r.state.folders || [];
  $('#view').replaceChildren(h('p', { class: 'dim' }, 'Click a video to watch it here. This never affects a channel.')); media(); draw(); if (folders.length === 1) go(folders[0]);
})();
