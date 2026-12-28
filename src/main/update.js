'use strict';
// Installs a newer Hope Play. The work is done by update.ps1, because the app cannot replace its own files while it runs.
const fs = require('node:fs'), path = require('node:path'), { execFile, spawn } = require('node:child_process');
const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const sleep = ms => new Promise(r => setTimeout(r, ms));
function compare(a, b) {
  const [x, y] = [a, b].map(v => String(v).split('.').map(Number));
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
}
// The version in a setup file, or an error if it is something else.
async function inspect(file) {
  if (process.platform !== 'win32') throw new Error('Updating from inside the app only works with the Windows installer. Get the new version from source instead.');
  const out = await new Promise((ok, no) => execFile(powershell, ['-NoProfile', '-NonInteractive', '-Command', "[Console]::OutputEncoding = [Text.Encoding]::UTF8; $v = (Get-Item -LiteralPath $env:HOPE_PLAY_SETUP).VersionInfo; @($v.ProductName, $v.FileDescription, $v.FileVersion) | ForEach-Object { \"$_\".Trim() }"],
    { windowsHide: true, timeout: 20000, env: { ...process.env, HOPE_PLAY_SETUP: file } }, (e, o) => e ? no(new Error('This file cannot be read.')) : ok(o)));
  const [product, description, version] = out.split(/\r?\n/);
  if (product !== 'Hope Play' || description !== 'Hope Play Setup' || !/^\d+\.\d+\.\d+/.test(version || '')) throw new Error('This is not a Hope Play setup file.');
  return version.split('.').slice(0, 3).join('.');
}
// Problems that would leave the PC without a working Hope Play.
function folderReady(folder, setup) {
  const probe = path.join(folder, '.update-check');
  try { fs.writeFileSync(probe, ''); fs.unlinkSync(probe); } catch { throw new Error('Windows does not allow changes in the folder where Hope Play is installed.'); }
  const disk = fs.statfsSync(folder), need = fs.statSync(setup).size * 2;
  if (disk.bavail * disk.bsize < need) throw new Error(`There is not enough free disk space. ${Math.ceil(need / 1e9)} GB is needed.`);
}
// Starts the helper and waits until it really runs, so that nothing goes off air if Windows blocks it.
async function launch({ setup, exe, args, dir }) {
  if (process.platform !== 'win32') throw new Error('Updating from inside the app only works with the Windows installer. Get the new version from source instead.');
  const at = n => path.join(dir, n), job = at('update.json'), ready = at('update.ready'), script = at('update.ps1');
  fs.rmSync(ready, { force: true }); fs.rmSync(at('update.go'), { force: true });
  fs.copyFileSync(path.join(__dirname, 'update.ps1'), script);
  fs.writeFileSync(job, JSON.stringify({ setup, exe, args, folder: path.dirname(exe), ready, go: at('update.go'), log: at('update.log') }));
  let failed = false;
  // A direct child would end together with the app, and PowerShell does not run detached without a console. So a short-lived one starts the real one.
  const p = spawn(powershell, ['-NoProfile', '-NonInteractive', '-Command', "Start-Process -FilePath $env:HP_SHELL -WindowStyle Hidden -WorkingDirectory $env:HP_DIR -ArgumentList ('-NoProfile -NonInteractive -ExecutionPolicy Bypass -File \"' + $env:HP_SCRIPT + '\" -Job \"' + $env:HP_JOB + '\"')"],
    { cwd: dir, windowsHide: true, stdio: 'ignore', env: { ...process.env, HP_SHELL: powershell, HP_DIR: dir, HP_SCRIPT: script, HP_JOB: job } });
  p.on('error', () => { failed = true; }); p.on('exit', code => { if (code) failed = true; });
  for (let i = 0; i < 150 && !failed; i++) { if (fs.existsSync(ready)) return; await sleep(100); }
  fs.rmSync(job, { force: true });                              // a helper that starts too late finds no work
  throw new Error('Windows did not start the update. Nothing was changed.');
}
// From here the helper takes over: Hope Play is closing now.
const go = dir => fs.writeFileSync(path.join(dir, 'update.go'), '');
module.exports = { go, compare, inspect, folderReady, launch };
