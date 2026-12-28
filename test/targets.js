'use strict';
// Run with node test/targets.js. Only the native file picker is replaced.
const fs = require('node:fs'), path = require('node:path');
if (!process.versions.electron) {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'hp-target-ui-'));
  const env = { ...process.env, HP_TARGET_TEST: dir };
  delete env.ELECTRON_RUN_AS_NODE;
  const result = require('node:child_process').spawnSync(require('electron'), [__filename, '--user-data-dir=' + dir], { env, stdio: 'inherit', timeout: 40000 });
  process.exitCode = result.status ?? 1;
} else {
  const { app, dialog, BrowserWindow } = require('electron');
  const dir = process.env.HP_TARGET_TEST;
  if (!dir || app.getPath('userData') !== dir) throw Error('Expected an isolated test profile');
  let file = path.join(dir, 'sample.hptargets');
  dialog.showSaveDialog = async () => ({ filePath: file });
  dialog.showOpenDialog = async () => ({ filePaths: [file] });
  require('../src/main/main');
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  app.whenReady().then(async () => {
    const find = () => BrowserWindow.getAllWindows().find(w => w.getTitle() === 'Hope Play');
    for (let i = 0; i < 100 && !find(); i++) await sleep(100);        // it opens once the graphics card has been checked
    const win = find();
    const ev = js => win.webContents.executeJavaScript(js);
    const wait = async (js, name) => {
      for (let i = 0; i < 80; i++) {
        if (await ev(js).catch(() => false)) { console.log('PASS', name); return; }
        await sleep(100);
      }
      throw Error(name + ' ' + await ev("document.querySelector('#toasts').innerText"));
    };
    const click = selector => ev("document.querySelector('" + selector + "').click()");
    const action = n => click('.targetManager button:nth-child(' + n + ')');
    const approve = () => click('dialog[open] .actions .primary');
    const password = async () => {
      await wait("!!document.querySelector('dialog[open] input[type=password]')", 'password dialog');
      await ev("document.querySelectorAll('dialog[open] input').forEach(i=>{i.value='sample password';i.dispatchEvent(new Event('input'))})");
      await approve();
    };
    await wait("!!document.querySelector('.targetManager')", 'manager loaded');
    await ev("(async()=>{S.channels.push(await call('channel:add'));patch({targets:[{id:'a',type:'rtmp',name:'Studio',url:'rtmps://example.test/live',key:'test-secret',enabled:false},{id:'b',type:'ndi',name:'Camera',url:'Camera'}]});panel()})()");
    await action(1); await password();
    await wait("document.querySelector('#toasts').innerText.includes('list saved')", 'saved');
    await action(4); await approve();
    await wait("!!document.querySelector('dialog[open] .targetReview')", 'copy review');
    await approve();
    await wait("S.channels[1].targets.length===2 && S.channels[1].targets[0].id!=='a'", 'copy with independent IDs');
    await action(5); await click('dialog[open] .targetReview button:first-child');
    await wait("!document.querySelector('dialog[open]') && ch().targets.length===2", 'cancel clear');
    await action(5); await click('dialog[open] .targetReview .air');
    await wait("ch().targets.length===0", 'clear');
    await action(2); await password();
    await wait("!!document.querySelector('dialog[open] .targetReview')", 'load review');
    await approve();
    await wait("ch().targets.length===2 && ch().targets[0].key==='test-secret' && !ch().targets[0].enabled", 'restore credentials and disabled state');
    await ev("patch({targets:ch().targets.slice(0,1)});panel()");
    await action(3); await password();
    await wait("document.querySelector('dialog[open] .targetReview')?.innerText.includes('skipped: 1')", 'duplicate detection');
    await approve();
    await wait("ch().targets.length===2 && ch().targets[1].type==='ndi'", 'merge');
    await wait("call('init').then(x=>x.channels.every(c=>c.targets.length===2))", 'both channels updated in main process');
    file = path.join(dir, 'sample.hpgraphics');
    for (const name of await ev('Object.keys(sections)')) {
      await click('#sectionsBtn');
      await click('#sectionMenu [data-section="' + name + '"]');
      await wait("document.querySelector('#sectionTitle').textContent===" + JSON.stringify(name) + " && !sectionMenu.matches(':popover-open')", 'opens ' + name);
    }
    await click('#sectionsBtn');
    await click('#sectionMenu [data-section="Graphics"]');
    await ev("patch({graphics:[{id:uid(),name:'Test title',trigger:'manual',elements:PRESETS['Lower third'](1920,1080)}]});panel()");
    await click('.sourceActions button[title="Save this graphic to a file"]');
    await wait("document.querySelector('#toasts').innerText.includes('Graphic saved to file')", 'single graphic saved');
    await click('.graphicFiles button:last-child');
    await wait("!!document.querySelector('dialog.editor[open]')", 'loaded into editor');
    const addCalendar = value => ev(`(() => {
      const menu = document.querySelector('dialog.editor[open] .calendar');
      menu.value = '${value}'; menu.dispatchEvent(new Event('change'));
    })()`);
    await addCalendar('both');
    await wait("document.querySelectorAll('dialog[open] .layer').length===6", 'clock and day are separate layers');
    await ev("[...document.querySelectorAll('dialog[open] .bar2 button')].find(b=>b.textContent==='Undo').click()");
    await wait("document.querySelectorAll('dialog[open] .layer').length===4", 'undo both together');
    await addCalendar('clock');
    await addCalendar('day');
    await click('dialog.editor[open] button.primary');
    await wait("ch().graphics.length===2 && ch().graphics[0].id!==ch().graphics[1].id", 'new independent graphic');
    await wait("ch().graphics[1].elements.slice(-2).map(e=>e.runs[0].text).join(' ')==='{time} {weekday}'", 'individual clock and day options');
    await click('.sourceActions button:nth-child(2)');
    await wait("!!document.querySelector('dialog.editor[open]')", 'edit existing graphic');
    await ev("document.querySelector('dialog.editor[open]').close()");
    await click('.graphicFiles button:first-child');
    await wait("document.querySelector('#toasts').innerText.includes('Graphics saved to file')", 'graphics set saved');
    await click('.graphicFiles button:last-child');
    await wait("!!document.querySelector('dialog[open] .actions .primary')", 'review set');
    await approve();
    await wait("ch().graphics.length===4", 'append set');
    await wait("ch().graphics[3].elements.at(-1).runs[0].text==='{weekday}'", 'day remains dynamic after file transfer');
    win.close();
  }).catch(e => { console.error(e); app.exit(1); });
}
