'use strict';
const libraryKey = path => path.replaceAll('/', '\\').toLowerCase();
let refreshLibrary;
async function watchLibrary(roots) {
  const failed = await call('library:watch', roots);
  if (failed?.length) toast('Cannot watch ' + failed.join(', ') + '. Refresh manually.', 'error');
}
api.on('library:changed', async failed => {
  if (failed) toast('Folder watch interrupted · ' + failed, 'error');
  for (const t of thumbs.values()) if (t.url) URL.revokeObjectURL(t.url);
  thumbs.clear();
  if (refreshLibrary) return refreshLibrary();
  await refreshShelf();
});
async function refreshShelf() {
  const before = shelf;
  if (!before) return;
  const fresh = await call('folder:list', before.path);
  if (!fresh || before !== shelf || dragging) return;
  const top = $('#media .scroll').scrollTop, search = $('#media input'), focused = search === document.activeElement;
  const available = new Set(fresh.files.map(f => f.path));
  for (const path of mSel) if (!available.has(path)) mSel.delete(path);
  shelf = fresh; media(); $('#media .scroll').scrollTop = top;
  if (focused) { $('#media input').focus(); $('#media input').setSelectionRange(search.selectionStart, search.selectionEnd); }
}
function libraryUsage(channels, draft) {
  const usage = new Map();
  for (const c of [...channels, { playlists: [draft], blocks: draft.blocks }]) {
    const blocks = new Map(c.blocks.map(b => [b.id, b.clips]));
    for (const playlist of c.playlists) for (const item of playlist.items) {
      if (item.disabled) continue;
      for (const clip of item.type === 'block' ? blocks.get(item.blockId) || [] : [item]) {
        if (!clip.path || clip.disabled) continue;
        const k = libraryKey(clip.path), u = usage.get(k) || { count: 0, categories: new Set() };
        u.count++;
        const category = clip.category || item.category || (clip.isAd ? 'Ad' : '');
        if (category) u.categories.add(category);
        usage.set(k, u);
      }
    }
  }
  return usage;
}
async function filmstrip(file, info) {
  const frames = h('div', { class: 'frames' });
  const dialog = modal(h('div', { class: 'dlg wide' }, h('h2', { class: 'cut' }, file.name), frames,
    h('button', { onclick: () => dialog.close() }, 'Close')));
  for (const part of [.05,.2,.4,.6,.8,.95]) {
    const at = info.duration * part;
    const data = await call('media:frame', { path: file.path, at, height: 126 });
    if (!dialog.open) return;
    const image = h('img', { alt: 'Frame unavailable' });
    if (data?.length) {
      const url = URL.createObjectURL(new Blob([data], { type: 'image/jpeg' }));
      image.onload = image.onerror = () => URL.revokeObjectURL(url);
      image.src = url;
    }
    frames.append(h('div', null, image, fineTime(at)));
  }
}
async function openLibrary() {
  const roots = [...new Set([...folders, ...(shelf ? [shelf.path] : [])])];
  if (!roots.length) return toast('Add a media folder first.');
  let archive, files = [], page = 0, scanning = false, pending = false, skipped = 0;
  const selected = new Set(), pageSize = 50, status = h('span', { class: 'dim grow' });
  const input = (type, label, props = {}) => h('input', { type, placeholder: label, 'aria-label': label, ...props });
  const select = (label, choices) => h('select', { 'aria-label': label }, choices.map(s => h('option', null, s)));
  const find = input('search', 'Search filename or folder'), category = select('Category', ['All categories']);
  const usage = select('Usage', ['All usage', 'Unused', 'Repeated', 'Never played', 'Duplicates', 'Unreadable']);
  const low = input('number','Min seconds',{min:0}), high = input('number','Max seconds',{min:0});
  const size = select('Resolution', ['All resolutions','Audio only','Below 720p','720p','1080p','2160p and up','Other video sizes']);
  const since = input('date','Last played from'), until = input('date','Last played through');
  const filters = h('div', { class: 'libFilters' }, find, category, usage, size, low, high,
    h('label', null, 'Last played from ', since), h('label', null, 'Through ', until));
  const list = h('div', { class: 'libList' }), label = h('span'), add = h('button', { class: 'primary', onclick: async () => {
    const paths = [...selected]; dialog.close(); await addPaths(paths, here());
  } });
  const prev = h('button', { onclick: () => { page--; draw(); } }, 'Previous');
  const next = h('button', { onclick: () => { page++; draw(); } }, 'Next');
  const scan = h('button', { onclick: () => inspect(true) }, 'Find duplicates');
  const details = h('button', { onclick: () => inspect(false) }, 'Read metadata');
  const dialog = modal(h('div', { class: 'dlg library' },
    h('div', { class: 'row' }, h('h2', { class: 'grow' }, 'Media library'), details, scan,
      h('button', { onclick: reload }, 'Refresh'), h('button', { onclick: () => dialog.close() }, 'Close')),
    h('small', { class: 'dim' }, 'Usage counts enabled entries in all channel playlists and this draft. Dates use local playback logs.'),
    filters, h('div', { class: 'row' }, status, h('button', { onclick: () => {
      for (const el of filters.querySelectorAll('input,select')) el.tagName === 'SELECT' ? el.selectedIndex = 0 : el.value = '';
      page = 0; draw();
    } }, 'Reset filters')), list,
    h('div', { class: 'row' }, prev, label, next, h('span', { class: 'grow' }),
      h('button', { onclick: () => { selected.clear(); draw(); } }, 'Clear selection'), add)));
  const update = () => { add.textContent = 'Add to draft (' + selected.size + ')'; add.disabled = !selected.size; };
  function draw() {
    const term = find.value.toLowerCase();
    const result = files.filter(f => {
      if (!f.path.toLowerCase().includes(term) || (category.selectedIndex && !f.categories.includes(category.value))) return false;
      if (usage.selectedIndex && ![true, !f.count, f.count > 1, !f.last, f.duplicate, f.error][usage.selectedIndex]) return false;
      if ((since.value && f.last < since.value) || (until.value && (!f.last || f.last > until.value))) return false;
      const i = f.info;
      if ((low.value || high.value || size.selectedIndex) && !i) return false;
      if ((low.value && i.duration < +low.value) || (high.value && i.duration > +high.value)) return false;
      return !size.selectedIndex || [true,!i.hasVideo,i.hasVideo && i.height < 720,i.height === 720,i.height === 1080,i.height >= 2160,i.hasVideo && i.height > 720 && i.height < 2160 && i.height !== 1080][size.selectedIndex];
    });
    const pages = Math.max(1, Math.ceil(result.length / pageSize));
    page = Math.max(0, Math.min(page, pages - 1));
    prev.disabled = !page; next.disabled = page === pages - 1;
    label.textContent = result.length + ' files · ' + (page+1) + ' / ' + pages;
    if (!scanning) status.textContent = files.length + ' indexed · ' + files.filter(f=>f.info).length + ' with metadata' +
      (skipped ? ' · ' + skipped + ' skipped' : '') + (files.some(f=>f.hash) ? ' · ' + files.filter(f=>f.duplicate).length + ' duplicate files' : '');
    list.querySelectorAll('.libThumb').forEach(el => seen.unobserve(el));
    list.replaceChildren(...result.slice(page*pageSize, (page+1)*pageSize).map(f => {
      const i = f.info;
      const thumbnail = h('div', { class: 'libThumb', 'data-path': f.path }, h('span', { class: 'pic' }));
      if (thumbs.has(f.path)) face(thumbnail, thumbs.get(f.path));
      else seen.observe(thumbnail);
      return h('div', { class: 'libFile' },
        h('input', { type: 'checkbox', checked: selected.has(f.path), 'aria-label': f.name,
          onchange: e => { if (e.target.checked) selected.add(f.path); else selected.delete(f.path); update(); } }), thumbnail,
        h('div', { title: f.path }, h('b', { class: 'cut' }, f.name), h('small', { class: 'dim cut' }, f.path),
          h('small', null, f.categories.join(', '), f.duplicate && h('span', { class: 'warn' }, (f.categories.length ? ' · ' : '') + 'Duplicate group ' + f.duplicate))),
        h('span', null, f.error ? 'Unreadable' : i ? (i.image ? 'Image' : dur(i.duration)) + ' · ' + (i.hasVideo ? i.width + '×' + i.height : 'Audio') : '—'),
        h('span', {class:f.count>1?'warn':''}, f.count ? f.count + (f.count===1?' use':' uses') : 'Unused'),
        h('span', null, f.last ? f.last + ' · ' + f.plays + (f.plays===1?' play':' plays') : 'Never played'),
        h('button', { disabled: !!f.error, onclick: async () => {
          const info = f.info || await call('media:info', f.path);
          if (!info || !dialog.open) return;
          f.info = info;
          if (info.hasVideo && !info.image) filmstrip(f, info);
          else { dialog.close(); view(f); }
        } }, 'Preview'));
    }));
    if (!result.length) list.append(h('p', { class: 'dim' }, scanning ? 'Scanning…' : 'No matching media.'));
    list.scrollTop = 0; update();
  }
  async function inspect(duplicates) {
    if (scanning) return;
    scanning = scan.disabled = details.disabled = true;
    if (duplicates) for (const f of files) delete f.duplicate;
    const sizes = new Map(), groups = new Map();
    for (const f of files) sizes.set(f.size, (sizes.get(f.size)||0)+1);
    const todo = files.filter(f => duplicates ? f.size && sizes.get(f.size)>1 : !f.info && !f.error);
    let n = 0;
    for (const f of todo) {
      if (!dialog.open) return;
      status.textContent = (duplicates ? 'Comparing ' : 'Reading ') + (++n) + ' / ' + todo.length;
      try {
        if (duplicates) {
          f.hash ||= await api.call('library:hash', {path:f.path,size:f.size,modified:f.modified});
          if (!groups.has(f.hash)) groups.set(f.hash, []);
          groups.get(f.hash).push(f);
        } else f.info = await api.call('media:info', f.path);
      } catch { if (duplicates) skipped++; else f.error = true; }
    }
    if (duplicates) {
      let group = 0;
      for (const match of groups.values()) if (match.length>1) { group++; for (const f of match) f.duplicate = group; }
      usage.value = 'Duplicates';
    }
    scanning = scan.disabled = details.disabled = false; draw();
    if (pending) reload();
  }
  async function reload(event) {
    if (scanning) { pending = true; return; }
    pending = false; scanning = scan.disabled = details.disabled = true;
    status.textContent = 'Reading folders and playback logs…';
    const [data, history, channels] = await Promise.all([call('library:list', roots),
      !event && archive ? archive : call('library:history'), call('desk:channels')]);
    if (!dialog.open) return;
    scanning = scan.disabled = details.disabled = false;
    if (!data || !history || !channels) { status.textContent = 'Could not refresh. Try again.'; return; }
    archive = history;
    skipped = data.errors.length + history.skipped;
    const old = new Map(files.map(f=>[f.path,f])), counts = libraryUsage(channels.channels,D);
    const played = new Map(history.records.map(r=>[libraryKey(r.path),r]));
    const categories = new Set();
    files = data.files.map(f => {
      const k = libraryKey(f.path), u = counts.get(k), p = played.get(k), cached = old.get(f.path);
      const same = !event && cached && cached.modified === f.modified && cached.size === f.size;
      f.info = same ? cached.info : cached ? undefined : thumbs.get(f.path)?.info;
      if (same) f.hash = cached.hash;
      f.count = u?.count || 0; f.categories = [...(u?.categories || [])]; f.categories.forEach(x=>categories.add(x));
      f.last = p?.last || ''; f.plays = p?.plays || 0;
      return f;
    }).sort((a,b)=>a.name.localeCompare(b.name));
    const available = new Set(files.map(f=>f.path));
    for (const p of selected) if (!available.has(p)) selected.delete(p);
    const previous = category.value;
    category.replaceChildren(...['All categories', ...categories].map(x=>h('option',{selected:x===previous},x)));
    draw();
    if (pending) return reload();
    if (usage.value === 'Duplicates') inspect(true);
    else if (size.selectedIndex || low.value || high.value || usage.value==='Unreadable') inspect(false);
  }
  filters.oninput = () => {
    page = 0; draw();
    if (usage.value==='Duplicates' && !files.some(f=>f.duplicate)) inspect(true);
    else if (size.selectedIndex || low.value || high.value || usage.value==='Unreadable') inspect(false);
  };
  refreshLibrary = reload; watchLibrary(roots);
  dialog.addEventListener('close', () => {
    list.querySelectorAll('.libThumb').forEach(el => seen.unobserve(el));
    refreshLibrary = null; watchLibrary(shelf ? [shelf.path] : []); refreshShelf(); });
  reload();
}
