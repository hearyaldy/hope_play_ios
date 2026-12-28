'use strict';
function targetManager(c) {
  const empty = !c.targets.length;
  const button = (label, title, onclick, disabled = false) =>
    h('button', { title, 'aria-label': title, disabled, onclick }, label);
  return h('div', { class: 'targetManager', role: 'group', 'aria-label': 'Target manager' },
    button('Save', 'Save encrypted target list', () => exportTargets(c), empty),
    button('Load', 'Replace targets from a file', () => importTargets(c, false)),
    button('Import', 'Merge targets from a file', () => importTargets(c, true)),
    button('Copy', 'Copy targets to another channel', () => copyTargets(c), empty || S.channels.length < 2),
    button('Clear', 'Clear targets', () => applyTargets(c, [], 'Clear'), empty));
}

async function exportTargets(c) {
  const r = await formDialog('Save targets from ' + c.name, [
    { key: 'password', type: 'password', label: 'Password', required: true,
      hint: 'The entire file is encrypted, including stream keys. Keep this password to load the file on any PC.',
      check: x => x.length < 8 ? 'Use at least 8 characters.' : '' },
    { key: 'again', type: 'password', label: 'Confirm password', required: true,
      check: (x, v) => x !== v.password ? 'Passwords do not match.' : '' }
  ], {}, { save: 'Choose file' });
  if (r && await call('targets:save', { id: c.id, password: r.password })) toast('Encrypted target list saved');
}

async function importTargets(c, merge) {
  const file = await call('pick:file', { name: 'Hope Play targets', extensions: ['hptargets'] });
  if (!file) return;
  const r = await formDialog(merge ? 'Import targets' : 'Load targets', [
    { key: 'password', type: 'password', label: 'File password', required: true, hint: baseName(file) }
  ], {}, { save: 'Review targets' });
  if (!r) return;
  const targets = await call('targets:read', { file, password: r.password });
  if (targets) await applyTargets(c, targets, merge ? 'Import' : 'Load');
}

async function copyTargets(c) {
  const options = S.channels.filter(x => x !== c).map(x => [x.id, x.name]);
  if (!options.length) return;
  const r = await formDialog('Copy targets from ' + c.name, [
    { key: 'destination', type: 'select', label: 'Destination channel', options,
      hint: 'Existing destinations are kept. Matching destinations are skipped.' }
  ], {}, { save: 'Review targets' });
  const dest = r && S.channels.find(x => x.id === r.destination);
  if (dest) await applyTargets(dest, c.targets.map(t => ({ ...clone(t), id: uid() })), 'Copy');
}

// Two RTMP accounts can share a server. SRT streams can share a host and port.
function targetDestination(t) {
  const url = t.type === 'file' ? t.url.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase() : t.url;
  return JSON.stringify([t.type, url, t.type === 'rtmp' ? t.key || '' : '',
    t.type === 'srt' ? [t.mode || 'caller', t.streamId || ''] : '']);
}

async function applyTargets(c, incoming, action) {
  const before = c.targets, merge = action === 'Import' || action === 'Copy';
  const known = new Set(before.map(targetDestination));
  const added = merge ? incoming.filter(t => {
    const key = targetDestination(t);
    if (known.has(key)) return false;
    known.add(key);
    return true;
  }) : incoming;
  if (merge && !added.length) return toast('All destinations already exist on ' + c.name);
  const next = merge ? [...before, ...added] : added;
  const onAir = () => !!live.get(c.id)?.onAir;
  const wasLive = onAir(), skipped = incoming.length - added.length;
  const message = merge ? 'Add ' + added.length + ' and keep ' + before.length + ' existing targets.' :
    action === 'Clear' ? 'Remove all ' + before.length + ' targets from this channel?' :
    'Replace ' + before.length + ' existing targets with ' + added.length + ' from the file?';
  const approved = await new Promise(resolve => {
    let yes = false;
    const d = modal(h('div', { class: 'dlg targetReview' },
      h('h2', null, action + ' targets ' + (action === 'Clear' ? 'from ' : 'to ') + c.name),
      h('p', null, message, skipped ? ' Matching destinations skipped: ' + skipped + '.' : ''),
      wasLive && h('b', { class: 'err' }, 'This channel is on air. Changes take effect immediately and may start or stop outputs.'),
      h('div', { class: 'targetSummary' }, (action === 'Clear' ? before : added).map(t =>
        h('div', null, h('b', null, t.name), ' / ', TYPE[t.type], t.enabled === false ? ' (disabled)' : '',
          h('div', { class: 'dim' }, sourceAddress(t))))),
      h('div', { class: 'actions' }, h('button', { onclick: () => d.close() }, 'Cancel'),
        h('button', { class: wasLive || action === 'Clear' ? 'air' : 'primary', onclick: () => { yes = true; d.close(); } }, action))));
    d.addEventListener('close', () => resolve(yes));
  });
  if (!approved) return;
  if (!S.channels.includes(c) || c.targets !== before || onAir() !== wasLive) return toast('Channel changed. Review the targets again.', 'error');
  if (!await call('channel:patch', { id: c.id, patch: { targets: next } })) return;
  c.targets = next;
  if (ch() === c && tab === 'Targets') panel();
  toast(c.name + ' now has ' + next.length + (next.length === 1 ? ' target' : ' targets'));
}
