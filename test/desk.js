'use strict';
// The playlist editor window together with the main window. Never goes on air. Speakers are muted.
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), path = require('path'), os = require('os');
const { ffmpeg } = require('../src/engine/tools').findTools(), dir = fs.mkdtempSync(path.join(process.env.TEST_TMP || os.tmpdir(), 'mc-desk-')), P = n => path.join(dir, n), sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0; const check = (n, ok, d = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d !== '' ? `  (${d})` : ''}`); };
const env = { ...process.env }, PORT = 9345, J = JSON.stringify, shelf = P('Programmes'); delete env.ELECTRON_RUN_AS_NODE; fs.mkdirSync(path.join(shelf, 'Khmer ខ្មែរ'), { recursive: true });
['One', 'Two', 'Three'].forEach((n, k) => execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', `testsrc2=s=320x180:r=25:d=10,hue=h=${k * 90}`, '-f', 'lavfi', '-i', 'sine=d=10', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', path.join(shelf, `${k + 1} ${n}.mp4`)]));
fs.copyFileSync(path.join(shelf, '1 One.mp4'), path.join(shelf, 'Khmer ខ្មែរ', 'ភាគ ១.mp4')); fs.writeFileSync(path.join(shelf, 'notes.txt'), 'x');
const app = spawn(require('electron'), ['.', `--user-data-dir=${P('Hope Play')}`, `--remote-debugging-port=${PORT}`, '--mute-audio'], { cwd: path.join(__dirname, '..'), env, stdio: 'ignore' }), errors = [];
async function attach(re) {
  let ws; for (let i = 0; i < 80 && !ws; i++) { await sleep(200); try { const t = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(x => re.test(x.url)); if (t) { const s = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r, j) => { s.onopen = r; s.onerror = j; }); ws = s; } } catch (e) { /* not up yet */ } }
  if (!ws) throw new Error('no window for ' + re);
  let n = 0, data = null; const w = new Map(); ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) w.get(m.id)(m); else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); else if (m.method === 'Input.dragIntercepted') data = m.params.data; };
  const send = (method, params = {}) => new Promise(r => { w.set(++n, r); ws.send(J({ id: n, method, params })); }); await send('Runtime.enable');
  const ev = async x => { const m = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true, userGesture: true, replMode: true }); if (m.result.exceptionDetails) throw new Error(m.result.exceptionDetails.exception?.description || 'eval failed'); return m.result.result.value; };
  const until = async (x, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(x).catch(() => false)) return true; await sleep(80); } return false; };
  const shot = async f => fs.writeFileSync(P(f), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
  const drag = async (from, to, part, pic) => {
    const box = q => ev(`(() => { const r = document.querySelector(${J(q)}).getBoundingClientRect(); return [r.x + 40, r.y, r.height]; })()`), [x, y, hh] = await box(from), [tx, ty, th] = await box(to), end = { x: tx, y: ty + th * part }; data = null; await send('Input.setInterceptDrags', { enabled: true });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y: y + hh / 2, button: 'left', clickCount: 1 }); for (const d of [4, 12]) await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + d, y: y + hh / 2 + d, button: 'left', buttons: 1 });
    for (let k = 0; k < 20 && !data; k++) await sleep(60); if (!data) return false; for (const type of ['dragEnter', 'dragOver']) await send('Input.dispatchDragEvent', { type, ...end, data }); if (pic) await shot(pic);
    await send('Input.dispatchDragEvent', { type: 'drop', ...end, data }); await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...end, button: 'left', clickCount: 1 }); await sleep(400); return true;
  };
  const press = t => ev(`(() => { const d = [...document.querySelectorAll('dialog[open]')].pop() || document, b = [...d.querySelectorAll('button')].find(b => b.textContent === ${J(t)}); if (!b) throw new Error('no button ' + ${J(t)}); b.click(); })()`);
  return { ws, send, ev, until, shot, drag, press };
}
(async () => {
  let m, d; try {
    m = await attach(/ui\/index\.html/); await m.until('S.channels.length > 0 && !!$("#rows")'); await m.ev("document.querySelector('#deskBtn').click()"); d = await attach(/ui\/desk\.html/); await d.until('S.channels.length > 0 && !!$("#rows")');
    const names = () => d.ev("D.items.map(i => i.title[0]).join('')"), card = n => `.card[data-path*="${n}"]`, row = n => `#rows tbody tr[data-id]:nth-child(${n})`;
    await d.ev(`folders = [${J(shelf)}]; store(); await go(folders[0])`);
    check('the folder shows its videos and subfolder, not other files', await d.ev("document.querySelectorAll('.card').length === 3 && document.querySelectorAll('.dirrow').length === 1"));
    check('each video gets a picture and its length', await d.until("[...document.querySelectorAll('.card')].every(c => c.querySelector('img')?.naturalWidth > 0 && c.querySelector('.num').textContent === '00:10')"));
    const a = await d.drag(card('One'), '#rows', .3); await d.until('D.items.length === 1'); await d.drag(card('Two'), '#rows', .8); await d.until('D.items.length === 2'); await d.drag(card('Three'), row(1), .9, 'desk-drag.png'); await d.until('D.items.length === 3');
    check('dragging videos in puts them where the line shows', a && await names() === '132', await names());
    await d.drag(row(3), row(1), .1); check('dragging inside the playlist', await names() === '213', await names());
    await d.ev("step(undo, redo)"); const u = await names(); await d.ev('step(redo, undo)'); check('undo and redo', u === '132' && await names() === '213', u);
    await d.ev("document.querySelector('.card').click()"); check('the preview plays a video from the folder', await d.until("(() => { const v = $('#view video'); return v && v.videoWidth === 320; })()") && await d.ev("(async () => { const v = $('#view video'); await v.play(); await new Promise(r => setTimeout(r, 500)); const t = v.currentTime; v.pause(); return t > .2; })()"));
    check('the channel has not changed', await m.ev('ch().playlists.length === 1 && ch().playlists[0].items.length === 0'));
    await d.ev("$('#openLibrary').click()");
    check('library collects nested files and draft usage', await d.until("document.querySelectorAll('.libFile').length===4 && $('.libList').textContent.includes('Unused') && $('.libList').textContent.includes('1 use')"));
    await d.press('Read metadata');
    check('library reads durations and resolution across folders',await d.until("$('.library').innerText.includes('4 with metadata') && $('.libFile').innerText.includes('320×180')"));
    await d.ev("const minimum=$('.library input[type=number]');minimum.value=11;minimum.dispatchEvent(new Event('input',{bubbles:true}))");
    check('duration filter excludes short clips',await d.ev("!$('.libFile')"));
    await d.press('Reset filters'); await d.press('Find duplicates');
    check('identical copies detected despite different names',await d.until("document.querySelectorAll('.libFile').length===2 && document.querySelectorAll('.libFile .warn').length===2"));
    check('library results show thumbnails',await d.until("[...document.querySelectorAll('.libThumb img')].filter(i=>i.naturalWidth>0).length===2"));
    await d.shot('library.png');
    await d.ev("$('.libFile button').click()");
    check('filmstrip previews six frames',await d.until("[...document.querySelectorAll('.frames img')].filter(i=>i.naturalWidth>0).length===6"));
    await d.ev("$('.frames').closest('dialog').close();$('.library').closest('dialog').close()");
    await sleep(500);
    fs.copyFileSync(path.join(shelf,'1 One.mp4'),path.join(shelf,'New video.mp4'));
    check('folder monitor discovers arrivals without changing draft',await d.until("document.querySelectorAll('.card').length===4 && D.items.length===3"));
    const replacement = P('Replacement');
    fs.mkdirSync(replacement);
    for (const name of ['1 One.mp4','2 Two.mp4']) fs.copyFileSync(path.join(shelf,name),path.join(replacement,name));
    await d.ev("$('#draftRelink').click()");
    await d.ev(`const fresh=document.querySelectorAll('dialog[open] input')[1];fresh.value=${J(replacement)};fresh.dispatchEvent(new Event('input'))`);
    await d.press('Preview matches');
    check('relink preview separates missing files',await d.until("$('.relinkResults').parentNode.innerText.includes('2 ready · 1 skipped')"));
    await d.press('Relink compatible entries');
    check('folder relink applies only compatible entries',await d.ev(`D.items.filter(i=>i.path.startsWith(${J(replacement)})).length===2`));
    await d.ev('step(undo,redo)');
    check('one undo restores folder paths',await d.ev(`D.items.every(i=>i.path.startsWith(${J(shelf)}))`));
    // Times
    const t = () => d.ev("[...document.querySelectorAll('#rows tr[data-id]')].map(r => r.children[1].textContent + '-' + r.children[2].textContent).join(' ')");
    await d.ev("const e = $('#startAt'); e.value = '23:59:50'; e.dispatchEvent(new Event('change'))"); check('planned times, past midnight', await t() === '23:59:50-00:00:00 +1 d 00:00:00 +1 d-00:00:10 +1 d 00:00:10 +1 d-00:00:20 +1 d', await t());
    await d.ev("const e2 = $('#startAt'); e2.value = '6:00'; e2.dispatchEvent(new Event('change')); edit({ items: D.items.map((i, n) => n === 1 ? { ...i, startAt: '06:00:30' } : n === 2 ? { ...i, startAt: '06:00:35' } : i) })");
    check('gaps and overlaps are marked', await d.ev("document.querySelectorAll('tr.gap').length === 1 && document.querySelectorAll('tr.cutin').length === 1 && $('#check').textContent === '1 gap, 1 overlap'") && await t() === '06:00:00-06:00:10 06:00:30-06:00:35 06:00:35-06:00:45', await t()); check('no stray text on the page', await d.ev("[...document.querySelectorAll('main, main *, #dtools, #dtools *')].every(e => !/^(null|undefined|false|0+)$/.test([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join('')) && (e.tagName !== 'TBODY' || [...e.childNodes].every(n => n.nodeType === 1)))")); check('button labels are not cut off', await d.ev("[...document.querySelectorAll('#dtools .lb')].every(e => e.scrollWidth <= e.clientWidth)")); await d.shot('desk.png');
    await d.ev('step(undo, redo)');
    // Trim in the editor
    await d.ev('change(D.items[0])'); await d.until("!!document.querySelector('dialog.sheet[open]')"); await d.ev("(() => { const e = document.querySelectorAll('.side input')[1]; e.focus(); e.value = '0:04'; e.dispatchEvent(new Event('input', { bubbles: true })); })()"); await d.press('Save'); await d.until("!document.querySelector('dialog')"); check('trimming works here too', await d.ev('D.items[0].out') === 4 && (await t()).startsWith('06:00:00-06:00:04'), await t());
    // Send
    await d.ev("edit({ name: 'Morning', items: [...D.items, { id: 'liveitem', type: 'live', inputId: 'nowhere', title: 'Live', duration: 60 }] }); send()"); await d.until("!!document.querySelector('dialog[open] select')"); await d.press('Send');
    check('sent as a new playlist', await m.until("ch().playlists.length === 2 && ch().playlists[1].name === 'Morning' && ch().playlists[1].items.length === 3")); check('but it does not go on air by itself', await m.ev("airList().name") === 'Playlist 1');
    check('a live item the channel does not have is left out, with a message', await d.until("/left out/.test($('#toasts').textContent)"));
    await d.ev("edit({ items: D.items.filter(i => i.type === 'file') })");
    // Replace while it plays, with changes made in the main window in between
    await m.ev("patchList(ch().playlists[0].id, { name: 'Night' }); cmd('playlist', { id: ch().playlists[1].id, mode: 'cut' })"); await m.ev("cmd('jump', { id: ch().playlists[1].items[1].id })"); await m.until("st().playing && st().position > .5 && st().title.startsWith('1')"); const before = await m.ev('JSON.stringify([st().entryId, st().title])');
    await d.ev("edit({ items: [D.items[2], D.items[1], D.items[0]] }); send()"); await d.until("!!document.querySelector('dialog[open] select')"); check('the playing playlist is chosen and marked', await d.ev("document.querySelector('dialog[open] select').selectedOptions[0].textContent") === 'Channel 1: replace Morning (playing now)', await d.ev("document.querySelector('dialog[open] select').selectedOptions[0].textContent")); await d.press('Send'); await d.until("document.querySelectorAll('dialog[open]').length === 1 && /plays to its end/.test(document.querySelector('dialog[open]').textContent)"); await d.press('Replace');
    check('the new order arrives', await m.until("ch().playlists[1].items.map(i => i.title[0]).join('') === '312'"), await m.ev("ch().playlists[1].items.map(i => i.title[0]).join('')")); await sleep(500);
    check('the video on air keeps playing, and the new next one follows', await m.ev('JSON.stringify([st().entryId, st().title])') === before && (await m.ev('st().next')).startsWith('2'), await m.ev('st().title + " > " + st().next')); check('changes made in the main window are kept', await m.ev("ch().playlists[0].name") === 'Night');
    check('the editor says it matches the channel', await d.until("/^Same as on Channel 1, Morning/.test($('#status').textContent)"), await d.ev("$('#status').textContent")); await m.ev("cmd('stop')");
    await m.ev("patch({ playlists: [ch().playlists[0]] })"); check('sending to a deleted playlist is refused', await d.ev("await api.call('desk:send', { to: D.from.ch, listId: D.from.list, list: { name: 'x', items: [], blocks: [] } }).then(() => 'sent', e => e.message)").then(x => /no longer exists/.test(x)));
    check('the editor cannot control a channel', (await d.ev("await Promise.all(['cmd', 'channel:patch', 'settings', 'init'].map(k => api.call(k, {}).then(() => 'yes', () => 'no'))).then(x => x.join())")) === 'no,no,no,no');
    check('and is not given stream keys', !(await d.ev("JSON.stringify(await api.call('desk:channels'))")).includes('targets'));
    // Copy from a channel, save, reopen
    await m.ev("setItems([{ id: 'c1', type: 'live', title: 'x', duration: 5, inputId: 'q' }])"); await d.ev("edit({ name: 'Kept draft' })"); await d.send('Page.close'); d.ws.close(); await sleep(700); await m.ev("document.querySelector('#deskBtn').click()"); d = await attach(/ui\/desk\.html/); await d.until('S.channels.length > 0 && !!$("#rows")'); check('closing the window keeps the draft', await d.ev("D.name + D.items.length") === 'Kept draft3' && await d.ev('folders.length') === 1);
    await d.ev('fromChannel()'); await d.until("!!document.querySelector('dialog[open] select')"); await d.press('Copy to the editor'); await d.until("/Drop the draft/.test(document.querySelector('dialog[open]')?.textContent)"); await d.press('Cancel'); check('an unsent draft is not dropped without asking', await d.ev('D.name') === 'Kept draft');
    await d.ev('fromChannel()'); await d.until("!!document.querySelector('dialog[open] select')"); await d.press('Copy to the editor'); await d.until("/Drop the draft/.test(document.querySelector('dialog[open]')?.textContent)"); await d.press('Drop the draft'); check('copying a playlist from a channel', await d.until("D.name === 'Night' && D.items.length === 1"));
    await d.ev(`await go(${J(path.join(shelf, 'Khmer ខ្មែរ'))}); load({}); document.querySelector('.card').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`); check('double-click adds, also from a Khmer folder', await d.until("D.items.length === 1 && D.items[0].title === 'ភាគ ១'"));
    await d.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 640, deviceScaleFactor: 1, mobile: false }); await sleep(300); check('it fits in the smallest window', await d.ev("$('#rows tr[data-id]').children[3].clientWidth > 180 && $('#rows').scrollWidth <= $('#rows').clientWidth && document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('#dtools, .plan, .foot, main > *')].every(e => e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().bottom <= innerHeight + 1)")); await d.shot('desk-small.png'); await m.shot('desk-main.png');
    check('no errors in either window', !errors.length, errors.join().slice(0, 400));
  } catch (e) { check('the test ran to the end', false, e.message.slice(0, 500)); if (d) await d.shot('desk-fail.png').catch(() => {}); }
  app.kill(); await sleep(700); if (process.env.KEEP) fs.readdirSync(dir).filter(f => /\.png$/.test(f)).forEach(f => fs.copyFileSync(P(f), path.join(process.env.KEEP, f))); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); console.log(bad ? bad + ' FAILED' : 'ALL PASSED'); process.exit(bad ? 1 : 0);
})();
