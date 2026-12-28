'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { THEMES, themed, toHsl, toHex } = require('../../src/main/themes');
const { SHORTCUTS, keysOf, keysProblem } = require('../../src/ui/shortcuts');
const dir = path.join(__dirname, '../../src/ui'), files = fs.readdirSync(dir).filter(f => f.endsWith('.css')).map(f => fs.readFileSync(path.join(dir, f), 'utf8'));

test('colors survive the round trip, with their transparency', () => {
  for (const x of ['#141a23', '#ffffff', '#000000', '#e5383b', '#0a101cd9']) assert.equal(toHex(toHsl(x)), x);
  assert.equal(toHex(toHsl('#0008')), '#00000088');
});
test('the standard theme is the stylesheet itself, and others only change colors', () => {
  const plain = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/#[0-9a-f]{3,8}\b(?![^{}]*\{)|\bwhite\b|\bblack\b/gi, '#').replace(/color-scheme:\w+/, '');
  for (const css of files) {
    assert.equal(themed(css, 'standard'), css);
    for (const name of Object.keys(THEMES).slice(1)) assert.equal(plain(themed(css, name).replace(/\n:is\(#cue[^\n]*\n$/, '')), plain(css), name);
  }
});
test('light turns surfaces light and text dark, but keeps meaning and pictures', () => {
  const t = s => themed(s, 'light').replace(/\n:is\(#cue[^\n]*\n$/, '');
  const l = s => toHsl(/#[0-9a-f]{6}/.exec(s)[0]).l;
  assert.ok(l(t('.a{background:#141a23}')) > .85); assert.ok(l(t('.a{color:#eef3fa}')) < .2); assert.ok(l(t(':root{--dim:#adbccf}')) < .4);
  assert.equal(t('.a{background:#16744f;color:#fff}'), '.a{background:#16744f;color:#fff}');
  assert.equal(t('.b canvas{background:#000}'), '.b canvas{background:#000}');
  assert.match(t(':root{color-scheme:dark}'), /color-scheme:light/);
  assert.match(t('@media (max-width:9px){.a{color:#ffffff}}'), /^@media \(max-width:9px\)\{\.a\{color:#[0-9a-f]{6}\}\}/);
});
const key = (code, x = {}) => ({ code, ctrlKey: false, altKey: false, shiftKey: false, ...x });
test('shortcuts go by the place of the key, whatever the keyboard language', () => {
  assert.equal(keysOf(key('F5')), 'F5');
  assert.equal(keysOf(key('KeyK', { ctrlKey: true, shiftKey: true, key: 'គ' })), 'Ctrl+Shift+K');
  assert.equal(keysOf(key('Digit1', { ctrlKey: true })), 'Ctrl+1');
  assert.equal(keysOf(key('Enter')), ''); assert.equal(keysOf(key('ControlLeft', { ctrlKey: true })), '');
});
test('keys that are fixed, taken or used for typing are refused', () => {
  const chosen = { play: 'F5' };
  assert.equal(keysProblem('F5', chosen, 'play'), '');
  assert.match(keysProblem('F5', chosen, 'next'), /already used for “Play or resume”/);
  for (const k of ['', 'K', 'Shift+K', 'Ctrl+Z', 'Alt+3', 'F2', 'F11', 'Ctrl+Alt+K']) assert.ok(keysProblem(k, {}, 'play'), k);
  for (const k of ['Shift+F5', 'Alt+K', 'Ctrl+1', 'Ctrl+Num 1']) assert.equal(keysProblem(k, {}, 'play'), '', k);
  const seen = {}; for (const a of SHORTCUTS) if (a.suggest) { assert.equal(keysProblem(a.suggest, seen, a.id), '', a.id); seen[a.id] = a.suggest; }
  assert.equal(new Set(SHORTCUTS.map(a => a.id)).size, SHORTCUTS.length);
});
