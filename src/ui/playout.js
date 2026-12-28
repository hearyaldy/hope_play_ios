'use strict';
function syncChannelLock() {
  const c = ch(), locked = !!c?.operatorLocked, b = $('#lockChannel');
  b.textContent = locked ? 'Unlock' : 'Lock';
  b.title = (locked ? 'Unlock ' : 'Lock ') + c.name;
  b.setAttribute('aria-pressed', String(locked));
  document.body.classList.toggle('channelLocked', locked);
  for (const el of [$('main'), $('#dock'), $('#calendar')]) el.inert = locked;
  if ($('#take')) $('#take').disabled = locked || $('#take').dataset.ready !== 'yes';
  $('#itemMenu').hidePopover();
}
document.querySelector('#lockChannel').onclick = async () => {
  const c = ch(), locked = !c.operatorLocked;
  if (!locked && !await ask('Unlock ' + c.name + '?', 'Playback controls and playlist edits will be enabled.', 'Unlock')) return;
  if (ch() !== c || !await call('channel:lock', { id: c.id, locked })) return;
  c.operatorLocked = locked;
  if (ch() === c) { syncChannelLock(); strip(); }
  toast(c.name + (locked ? ' locked. Scheduled playback continues.' : ' unlocked.'));
};

function countdownBand(s) {
  if (!s.playing || s.paused || !s.kind || !(s.remaining > 0)) return '';
  return s.remaining <= 5 ? '5' : s.remaining <= 10 ? '10' : s.remaining <= 30 ? '30' : '';
}
function updatePlayout(s) {
  const band = countdownBand(s), count = $('#countLabel');
  count.textContent = s.paused ? 'Paused' : band ? 'Final ' + band + ' s' : s.kind === 'live' && !s.remaining ? 'Live input' : 'Remaining';
  count.closest('.count').dataset.band = band;
  const queue = $('#comingUp');
  for (let i = 0; i < 3; i++) {
    const item = s.comingUp?.[i], row = queue.children[i + 1];
    const text = item ? [item.kind, item.title].filter(Boolean).join(' · ') : i ? '—' : (s.liveId ? 'Live input' : 'No items queued');
    if (row.textContent !== text) row.textContent = text;
    row.title = item ? (s.paused ? '' : clockOf(item.at) + ' · ') + text : '';
  }
}
async function takePreview(c, item, box) {
  if (c.operatorLocked || item.disabled) return;
  const targets = c.targets.filter(t => t.enabled !== false).map(t => t.name).join(', ');
  const onAir = !!st().onAir;
  const detail = 'Start “' + item.title + '” at its trim point and replace the current programme. ' +
    (onAir ? 'On air · ' + (targets || 'No enabled targets') : 'Outputs will stay off air.');
  if (!await ask('Take to ' + c.name + '?', detail, 'Take now')) return;
  if (c !== ch() || c.operatorLocked || !box.isConnected || !sel.has(item.id) || !openList().items.includes(item) ||
      !!st().onAir !== onAir || targets !== c.targets.filter(t => t.enabled !== false).map(t => t.name).join(', ')) {
    return toast('Channel or selection changed. Preview again.', 'error');
  }
  box.querySelector('video')?.pause();
  cmd('take', { listId: openList().id, id: item.id, path: item.path, in: item.in, out: item.out, onAir });
}
function standbyControls(c) {
  return h('div', { class: 'field' }, h('h3', null, 'Emergency standby'),
    h('p', { class: 'dim', title: c.standby?.path }, c.standby?.title || 'Off · Skip failed media'),
    h('div', { class: 'row' }, h('button', { id: 'chooseStandby', onclick: async () => {
      const result = await formDialog('Emergency standby · ' + c.name, [
        { key: 'path', label: 'Standby video', type: 'file', required: true, filter: videoFilter,
          hint: 'Plays on a media failure, then tries the next item. Repeats if the playlist has nothing playable.' }
      ], { path: c.standby?.path || '' }, { save: 'Use standby' });
      if (!result || c !== ch()) return;
      const report = (await call('playlist:inspect', [result.path]))?.[0];
      if (!report || c !== ch() || c.operatorLocked) return;
      if (report.error || !report.info.hasVideo || report.info.image) return toast(report.error || 'Select a video with a duration.', 'error');
      patch({ standby: { id: uid(), path: result.path, title: baseName(result.path), type: 'file', info: report.info } });
      panel();
    } }, c.standby ? 'Change video' : 'Choose video'),
    c.standby && h('button', { onclick: () => { patch({ standby: null }); panel(); } }, 'Disable')));
}
const videoFilter = { name: 'Video', extensions: ['mp4','mov','mkv','avi','mxf','ts','m2ts','mpg','mpeg','webm','wmv','flv','m4v','vob'] };
function relinkChannelFolder() {
  const c = ch(), {playlists, blocks} = c;
  relinkFolder(c, () => ch() === c && !c.operatorLocked && c.playlists === playlists && c.blocks === blocks,
    changes => { patch(changes); refreshOrder(openList().id); drawCalendar(); });
}
async function relinkSource(clip) {
  const c = ch(), previous = clip.path, all = [...allItems(c), ...c.blocks.flatMap(b => b.clips)];
  const same = i => i.type === 'file' && (i === clip || (previous && i.path === previous));
  const matches = all.filter(same);
  if (c.operatorLocked || !matches.includes(clip)) return;
  const r = await formDialog('Relink source · ' + clip.title, [
    { key: 'path', label: 'Replacement file', type: 'file', required: true, filter: { name: 'Media', extensions: [...videoFilter.extensions, 'mp3','wav','aac','m4a','flac','ogg','png','jpg','jpeg','webp','bmp'] },
      hint: 'Keeps the title, trims, schedule and overrides. Captions are read beside the replacement. A playing clip keeps its decoder until the next start.' },
    ...(matches.length > 1 ? [{ key: 'all', type: 'check', label: 'Replace all ' + matches.length + ' matching entries in playlists and blocks on ' + c.name }] : [])
  ], { path: previous || '', all: false }, { save: 'Relink' });
  if (!r || c !== ch()) return;
  const report = (await call('playlist:inspect', [r.path]))?.[0];
  if (!report || ch() !== c || c.operatorLocked) return;
  if (report.error) return toast(report.error, 'error');
  const info = report.info, picked = new Set(r.all ? matches : [clip]);
  const present = new Set([...allItems(c), ...c.blocks.flatMap(b => b.clips)]);
  for (const i of picked) {
    if (!present.has(i)) return toast('Playlist changed. Relink again.', 'error');
    const issue = replacementProblem(i, info);
    if (issue) return toast(issue, 'error');
  }
  const revision = uid();
  const replace = i => picked.has(i) ? { ...i, path: r.path, info, sourceRevision: revision } : i;
  patch({ playlists: c.playlists.map(l => l.items.some(i => picked.has(i)) ? { ...l, items: l.items.map(replace) } : l),
    blocks: c.blocks.map(b => b.clips.some(i => picked.has(i)) ? { ...b, clips: b.clips.map(replace) } : b) });
  lists(); rows(); capRefresh(); drawCalendar(); panel();
  toast('Relinked ' + count(picked.size) + ' to ' + baseName(r.path));
}
