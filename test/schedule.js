'use strict';
// Phase 5 in the real window: timeline, repeat rule, copying to dates and templates. Never goes on air.
const { spawn } = require('child_process'), fs = require('fs'), path = require('path'), os = require('os');
const dir = fs.mkdtempSync(path.join(process.env.TEST_TMP || os.tmpdir(), 'mc-schedule-')), P = n => path.join(dir, n), sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0; const check = (n, ok, d = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d !== '' ? `  (${d})` : ''}`); };
const env = { ...process.env }, PORT = 9346, J = JSON.stringify; delete env.ELECTRON_RUN_AS_NODE;
const app = spawn(require('electron'), ['.', `--user-data-dir=${P('Hope Play')}`, `--remote-debugging-port=${PORT}`, '--mute-audio'], { cwd: path.join(__dirname, '..'), env, stdio: 'ignore' });
const errors = [], waiting = new Map(); let ws, n = 0, dragData = null;
const send = (method, params = {}) => new Promise(r => { waiting.set(++n, r); ws.send(J({ id: n, method, params })); });
const ev = async x => { const m = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true, userGesture: true, replMode: true }); if (m.result.exceptionDetails) throw new Error((m.result.exceptionDetails.exception?.description || 'eval failed') + ' in ' + x.slice(0, 120)); return m.result.result.value; };
const until = async (x, ms = 5000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(x).catch(() => false)) return true; await sleep(60); } return false; };
const shot = async f => fs.writeFileSync(P(f), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
const press = t => ev(`(() => { const d = [...document.querySelectorAll('dialog[open]')].pop() || document, b = [...d.querySelectorAll('button')].find(b => b.textContent === ${J(t)}); if (!b) throw new Error('no button ' + ${J(t)}); b.click(); })()`);
const field = (type, value) => ev(`(() => { const f = [...document.querySelectorAll('dialog[open]')].pop().querySelector(${J(type)}); f.value = ${J(value)}; f.dispatchEvent(new Event('input')); })()`);
const order = () => ev("openList().items.map(i => i.title).join('')");
async function drag(from, to, part) {
  const box = q => ev(`(() => { const r = document.querySelector(${J(q)}).getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })()`);
  const [x, y, w, hh] = await box(from), [tx, ty, tw, th] = await box(to), a = { x: x + w / 2, y: y + hh / 2 }, end = { x: tx + tw * part, y: ty + th / 2 };
  dragData = null; await send('Input.setInterceptDrags', { enabled: true });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...a, button: 'left', clickCount: 1 });
  for (const d of [4, 12]) await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: a.x + d, y: a.y, button: 'left', buttons: 1 });
  for (let k = 0; k < 20 && !dragData; k++) await sleep(50);
  if (!dragData) throw new Error('drag did not start');
  for (const type of ['dragEnter', 'dragOver', 'drop']) await send('Input.dispatchDragEvent', { type, ...end, data: dragData });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...end, button: 'left', clickCount: 1 }); await sleep(200);
}
(async () => {
  for (let i = 0; i < 60 && !ws; i++) { await sleep(200); try { const t = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(x => /ui\/index\.html/.test(x.url)); if (t) { const s = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r, j) => { s.onopen = r; s.onerror = j; }); ws = s; } } catch (e) { /* not up yet */ } }
  if (!ws) throw new Error('The app did not start');
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) waiting.get(m.id)(m); else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); else if (m.method === 'Input.dragIntercepted') dragData = m.params.data; };
  await send('Runtime.enable'); await until("S.channels.length > 0 && !!$('#rows')");
  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  // A dated day, two weeks from now, so that no date used here is in the past.
  await ev(`const T0 = addDays(localDate(new Date()), 14);
    const mk = (title, hours, extra = {}) => ({ id: uid(), type: 'file', title, path: 'X:\\\\' + title + '.mp4', info: { duration: hours * 3600, hasVideo: true, width: 1920, height: 1080 }, ...extra });
    patch({ playlists: [...ch().playlists, newList('Source', { fromDate: T0, toDate: T0, days: [noon(T0).getDay()], startAt: '06:00:00', clock: true, items: [mk('A', 1), mk('B', 2), mk('C', 1), mk('D', .5, { startAt: '12:00:00' })] })] });
    openId.set(chId, ch().playlists.at(-1).id); playlist();`);
  await ev("document.querySelector('#timeline').click()");
  const clipOf = t => ev(`openList().items.find(i => i.title === ${J(t)}).id`), at = async t => `.tlClip[data-id="${await clipOf(t)}"]`;
  check('timeline shows 24 hours from the start of the day', await ev("document.querySelectorAll('.tlHours time').length === 24 && document.querySelector('.tlHours time').textContent === '06:00'"));
  check('a two-hour programme fills two lines, and gaps are marked', await ev(`document.querySelectorAll(${J(await at('B'))}).length === 2 && [...document.querySelectorAll('.tlGap')].filter(e => e.textContent).length === 2`));
  await drag(await at('C'), await at('A'), .2);
  check('dragging to the left half moves it before', await order() === 'CABD', await order());
  await drag(await at('C'), await at('A'), .8);
  check('dragging to the right half moves it after', await order() === 'ACBD', await order());
  await drag(await at('A'), '.tlGap', .5);
  check('dropping in a gap puts it before the fixed start', await order() === 'CBAD', await order());
  await drag(await at('D'), await at('C'), .2);
  check('a fixed start is not moved by accident', await order() === 'CBAD' && await ev("document.querySelector('#toasts').textContent.includes('fixed start')"), await order());
  check('nothing is left dragging', await ev('dragging === null'));
  await press('Undo');
  check('undo works inside the timeline', await until("openList().items.map(i => i.title).join('') === 'ACBD'") && await until(`document.querySelectorAll('.tlClip')[0].dataset.id === ${J(await clipOf('A'))}`));
  await ev(`document.querySelector(${J(await at('A'))}).click()`);
  for (const alt of [true]) await ev(`document.querySelector('.tlHours').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: ${alt}, bubbles: true }))`);
  check('Alt+arrow moves the selected programme', await order() === 'CABD', await order());
  await press('Set time…'); await field('input', '10:30'); await press('Save');
  check('a start time can be set', await until("openList().items.find(i => i.title === 'A').startAt === '10:30:00'") && await until("[...document.querySelectorAll('.tlDetail button')].some(b => b.textContent === 'Change time…')"));
  await press('Undo'); await until("!openList().items.find(i => i.title === 'A').startAt");
  // Repeats
  await ev("setItems([...openList().items.slice(0, 3), mk('C', 1), openList().items[3]]); rows()");
  await press('Repeat rule…'); await field('input', '6'); await press('Save');
  check('close repeats are marked', await until("ch().repeatHours === 6 && new Set([...document.querySelectorAll('.tlClip.again')].map(e => e.dataset.id)).size === 2"));
  await shot('timeline.png');
  check('timeline fits the window', await ev("(() => { const r = document.querySelector('.timeline').getBoundingClientRect(); return r.right <= innerWidth && r.bottom <= innerHeight && document.querySelector('.timeline').scrollWidth <= document.querySelector('.timeline').clientWidth + 1; })()"));
  await press('Close'); await sleep(80);
  await ev("document.querySelector('#listViews button:last-child').click()");
  check('Intelligence lists the repeats', await ev("document.querySelector('#listInsights').textContent.includes('Same file at least 6 h apart') && [...document.querySelectorAll('#listInsights .warn')].filter(b => b.textContent.includes('also')).length === 2"));
  await ev("document.querySelector('#listViews button').click()");
  // Copy to dates
  await ev("document.querySelector('#copyDates').click()");
  check('past days and the source day cannot be chosen', await ev("document.querySelector(`[data-date='${T0}']`).disabled && [...document.querySelectorAll('.dateGrid button')].every(b => b.disabled === (b.dataset.date < localDate(new Date()) || b.dataset.date === T0))"));
  const pickDay = k => ev(`(() => { const d = addDays(T0, ${k}); const f = () => document.querySelector('.dateGrid [data-date="' + d + '"]'); if (!f()) [...document.querySelectorAll('.dates button')].find(b => b.textContent === '›').click(); f().click(); })()`);
  await pickDay(1); await pickDay(2);
  check('the summary counts before anything changes', await ev("document.querySelector('.dates [role=status]').textContent === '2 dates · 2 new' && ch().playlists.length === 2"), await ev("document.querySelector('.dates [role=status]').textContent"));
  await shot('dates.png');
  await press('Copy');
  check('copies are independent dated playlists', await until("(() => { const a = [1, 2].map(k => ch().playlists.find(l => l.fromDate === addDays(T0, k))); return a.every(l => l && l.items.length === 5 && l.startAt === '06:00:00' && l.clock) && new Set([openList(), ...a].flatMap(l => l.items.map(i => i.id))).size === 15; })()"));
  await ev("document.querySelector('#undoOrder').click()");
  check('one undo removes all copies', await until('ch().playlists.length === 2'));
  // Templates
  await ev("document.querySelector('#templates').click()"); await press('Save open playlist as template…'); await field('input', 'Weekday'); await press('Save');
  check('a template is saved', await until("ch().templates?.length === 1 && document.querySelector('.template').textContent.includes('Weekday')"));
  await press('Use…');
  await ev("(() => { const f = document.querySelector('.dates fieldset'); [1, 3].forEach(i => f.querySelectorAll('.days input')[i].click()); const [a, b] = f.querySelectorAll('input[type=date]'); a.value = addDays(T0, 7); b.value = addDays(T0, 34); f.querySelector('select').value = '2'; f.querySelector('#selectPattern').click(); })()");
  const expected = await ev("patternDates({ from: addDays(T0, 7), to: addDays(T0, 34), days: [1, 3], every: 2 })");
  check('a weekday pattern selects every other week', expected.length === 4 && await ev(`document.querySelector('.dates [role=status]').textContent.startsWith('4 dates')`), expected.join());
  await press('Copy');
  check('the template makes those days and remembers its pattern', await until(`${J(expected)}.every(d => ch().playlists.some(l => l.fromDate === d && l.group === 'Weekday' && l.items.length === 5)) && ch().templates[0].rule.every === 2 && ch().templates[0].rule.days.join() === '1,3'`));
  // Existing programmes are kept unless asked.
  await ev(`patch({ playlists: ch().playlists.map(l => l.fromDate === ${J(expected[0])} ? { ...l, items: l.items.slice(0, 1) } : l) }); document.querySelector('#templates').click()`);
  await shot('templates.png'); await press('Use…');
  await ev(`(() => { const f = () => document.querySelector('.dateGrid [data-date="${expected[0]}"]'); while (!f()) [...document.querySelectorAll('.dates button')].find(b => b.textContent === '›').click(); f().click(); })()`);
  check('a day with programmes is kept by default', await ev("document.querySelector('.dates [role=status]').textContent.includes('1 kept') && document.querySelector('.dates .primary').disabled"));
  await ev("document.querySelector('.dates .check input').click()"); await press('Copy');
  check('and replaced when asked, in the same playlist', await until(`ch().playlists.filter(l => l.fromDate === ${J(expected[0])}).length === 1 && ch().playlists.find(l => l.fromDate === ${J(expected[0])}).items.length === 5`));
  await ev("setWorkspace('Scheduling')"); await shot('calendar.png');
  check('the calendar has the templates button', await ev("[...document.querySelectorAll('#calendar button')].some(b => b.textContent === 'Templates')"));
  await ev("setWorkspace('Playout')"); await send('Emulation.setDeviceMetricsOverride', { width: 1180, height: 700, deviceScaleFactor: 1, mobile: false }); await sleep(200); await shot('small.png');
  check('playlist tools fit in a small window', await ev("[...document.querySelectorAll('.orderTools > *, .groupTools > *')].every(e => e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().right <= e.parentNode.getBoundingClientRect().right + 1)"));
  await sleep(500);
  const file = JSON.parse(fs.readFileSync(path.join(P('Hope Play'), 'playout.json'), 'utf8')).channels[0];
  check('templates and the repeat rule are saved', file.templates.length === 1 && file.repeatHours === 6);
  check('no script errors', !errors.length, errors.join(' ').slice(0, 400));
  console.log('Screenshots', dir, bad ? bad + ' FAILED' : 'ALL PASSED'); app.kill(); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('ERROR', e.message, errors.join(' ').slice(0, 300)); app.kill(); process.exit(1); });
