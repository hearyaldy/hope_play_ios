'use strict';
// Renders assets/*.svg to icon.png and icon.ico. Run: npm run icon
const { app, BrowserWindow } = require('electron'), fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '../assets');
app.setPath('userData', path.join(app.getPath('temp'), 'hope-play-icon'));
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false }); await w.loadURL('data:text/html,<p>');
  const png = async (file, s) => Buffer.from(await w.webContents.executeJavaScript(`new Promise((ok, no) => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'); c.width = c.height = ${s}; c.getContext('2d').drawImage(i, 0, 0, ${s}, ${s}); ok(c.toDataURL('image/png').split(',')[1]); }; i.onerror = no; i.src = 'data:image/svg+xml;base64,${fs.readFileSync(path.join(dir, file)).toString('base64')}'; })`), 'base64');
  const sizes = [16, 20, 24, 32, 48, 64, 128, 256], im = [];
  for (const s of sizes) im.push(await png(s <= 32 ? 'icon-small.svg' : 'icon.svg', s));
  const head = Buffer.alloc(6 + 16 * sizes.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
  let off = head.length;
  im.forEach((b, i) => { const p = 6 + 16 * i; head[p] = head[p + 1] = sizes[i] & 255; head.writeUInt16LE(1, p + 4); head.writeUInt16LE(32, p + 6); head.writeUInt32LE(b.length, p + 8); head.writeUInt32LE(off, p + 12); off += b.length; });
  fs.writeFileSync(path.join(dir, 'icon.ico'), Buffer.concat([head, ...im]));
  fs.writeFileSync(path.join(dir, 'icon.png'), await png('icon.svg', 1024));
  if (process.env.SHEET) fs.writeFileSync(process.env.SHEET, Buffer.from(await w.webContents.executeJavaScript(`(async () => { const c = document.createElement('canvas'); c.width = 760; c.height = 300; const x = c.getContext('2d'); x.fillStyle = '#e8e8e8'; x.fillRect(0, 0, 380, 300); x.fillStyle = '#1c1c1c'; x.fillRect(380, 0, 380, 300); const L = ${JSON.stringify(im.map(b => b.toString('base64')))}; const S = ${JSON.stringify(sizes)}; for (const o of [0, 380]) { let y = 10; for (let k = 0; k < 8; k++) { const i = new Image(); i.src = 'data:image/png;base64,' + L[k]; await i.decode(); if (k === 7) x.drawImage(i, o + 90, 22); else if (k < 6) { x.drawImage(i, o + 14, y); y += S[k] + 10; } } } return c.toDataURL().split(',')[1]; })()`), 'base64'));
  app.exit(0);
});
