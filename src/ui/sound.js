'use strict';
// Listening to channels on this PC. Changes nothing in what goes to the encoder targets.
const LAG = 0.15;                                      // seconds held back so short hiccups are not heard
const ears = new Map();                                // channel id -> { gain, at }: the channels being listened to
let actx = null, master = null;
const volume = () => S.settings.monitorVolume ?? 0.8;
async function soundOutput() {
  if (!actx) return;
  try { await actx.setSinkId(S.settings.monitorOutput || ''); }
  catch (e) { await actx.setSinkId('').catch(() => {}); toast('The chosen sound output was not found. Using the Windows default.', 'error'); }
}
function hear(id, add) {
  const was = ears.has(id), only = was && ears.size === 1;
  if (!actx) { actx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' }); master = actx.createGain(); master.gain.value = volume(); master.connect(actx.destination); if (S.settings.monitorOutput) soundOutput(); }
  actx.resume();
  const off = k => { ears.get(k).gain.disconnect(); ears.delete(k); };
  if (add) { if (was) off(id); } else [...ears.keys()].forEach(off);
  if (add ? !was : !only) { const gain = actx.createGain(); gain.connect(master); ears.set(id, { gain, at: 0 }); }
  call('listen', [...ears.keys()]); earMarks();
}
api.on('sound', ({ id, pcm }) => {
  const e = ears.get(id); if (!e || !actx || actx.state !== 'running') return;
  const n = pcm.byteLength >> 2; if (!n) return;
  const v = new DataView(pcm.buffer, pcm.byteOffset, n * 4), b = actx.createBuffer(2, n, 48000), l = b.getChannelData(0), r = b.getChannelData(1);
  for (let i = 0; i < n; i++) { l[i] = v.getInt16(i * 4, true) / 32768; r[i] = v.getInt16(i * 4 + 2, true) / 32768; }
  const now = actx.currentTime;
  if (e.at > now + LAG * 3) { e.skipped = (e.skipped || 0) + 1; return; }                    // too far behind the channel: skip a little to catch up
  if (e.at < now + 0.005) { e.at = now + LAG; e.late = (e.late || 0) + 1; }
  const s = actx.createBufferSource(); s.buffer = b; s.connect(e.gain); s.start(e.at); e.at += n / 48000;
});
const earBtn = (id, cls = '') => h('button', { class: `ear ${cls}`, 'data-ear': id, onclick: e => { e.stopPropagation(); hear(id, e.ctrlKey); } }, icon('speaker'), icon('muted'));
function earMarks() {
  document.querySelectorAll('[data-ear]').forEach(b => {
    const on = ears.has(b.dataset.ear), c = S.channels.find(x => x.id === b.dataset.ear), name = c ? c.name : 'channel';
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.setAttribute('aria-label', `Listen to ${name}`);
    b.title = on ? `You are listening to ${name}. Click to stop. The broadcast is not affected.` : `Listen to ${name} on this PC. Ctrl+click to hear it together with others.`;
  });
}
function soundBar() {
  const r = h('input', { type: 'range', min: 0, max: 100, value: Math.round(volume() * 100), 'aria-label': 'Listening volume', title: 'Listening volume on this PC. The broadcast is not affected.' });
  r.oninput = () => { S.settings.monitorVolume = r.value / 100; if (master) master.gain.setTargetAtTime(volume(), actx.currentTime, 0.02); };
  r.onchange = () => call('settings', { monitorVolume: volume() });
  $('#topside').prepend(h('label', { id: 'vol' }, h('span', { class: 'lb' }, 'Listening volume'), r));
}
async function outputs() {
  const d = await navigator.mediaDevices.enumerateDevices().catch(() => []);
  const list = d.filter(x => x.kind === 'audiooutput' && x.deviceId && x.deviceId !== 'default' && x.deviceId !== 'communications').map((x, i) => [x.deviceId, x.label || `Output ${i + 1}`]), cur = S.settings.monitorOutput;
  return [['', 'Windows default'], ...list, ...(cur && !list.some(x => x[0] === cur) ? [[cur, 'Not connected now']] : [])];
}
const dbHeight = v => `${Math.min(100, Math.max(0, -(v ?? -90) / 60 * 100))}%`;
const noSound = s => `No sound ${dur(s.silent)}`;
