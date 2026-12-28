'use strict';
// Puts Hope Play's icon, name and version into a copy of electron.exe (Windows resources).
const koffi = require('koffi'), fs = require('fs');
const k = koffi.load('kernel32.dll');
const Begin = k.func('void* __stdcall BeginUpdateResourceW(str16 file, bool clear)'), End = k.func('bool __stdcall EndUpdateResourceW(void* h, bool discard)');
const Put = k.func('bool __stdcall UpdateResourceW(void* h, uintptr_t type, uintptr_t name, uint16_t lang, const uint8_t* data, uint32_t size)');
const Load = k.func('void* __stdcall LoadLibraryExW(str16 file, void* f, uint32_t flags)'), Free = k.func('bool __stdcall FreeLibrary(void* h)');
const EnumProc = koffi.proto('bool __stdcall ResProc(void* m, uintptr_t type, uintptr_t name, intptr_t param)'), Enum = k.func('bool __stdcall EnumResourceNamesW(void* m, uintptr_t type, ResProc* f, intptr_t param)');
const ICON = 3, GROUP = 14, VERSION = 16, LANG = 1033;

function versionInfo(strings, version) {
  const pad = b => Buffer.concat([b, Buffer.alloc((4 - b.length % 4) % 4)]), z = s => Buffer.from(s + '\0', 'utf16le');
  const block = (key, value, text, kids = []) => {
    let b = pad(Buffer.concat([Buffer.alloc(6), z(key)])); if (value.length) b = Buffer.concat([b, value]);
    for (const c of kids) b = Buffer.concat([pad(b), c]);
    b.writeUInt16LE(b.length, 0); b.writeUInt16LE(text ? value.length / 2 : value.length, 2); b.writeUInt16LE(text ? 1 : 0, 4); return b;
  };
  const v = version.split('.').map(Number), f = Buffer.alloc(52);
  [0xFEEF04BD, 0x10000, v[0] << 16 | v[1], v[2] << 16, v[0] << 16 | v[1], v[2] << 16, 0x3f, 0, 0x40004, 1].forEach((x, i) => f.writeUInt32LE(x >>> 0, i * 4));
  const none = Buffer.alloc(0), tr = Buffer.alloc(4); tr.writeUInt16LE(LANG, 0); tr.writeUInt16LE(1200, 2);
  return block('VS_VERSION_INFO', f, false, [block('StringFileInfo', none, true, [block('040904b0', none, true, Object.entries(strings).map(([a, b]) => block(a, z(b), true)))]), block('VarFileInfo', none, true, [block('Translation', tr, false)])]);
}
function brand(exe, ico, version) {
  const m = Load(exe, null, 2), old = { [ICON]: [], [GROUP]: [], [VERSION]: [] };
  for (const t of Object.keys(old)) Enum(m, +t, (h, type, name) => { if (name < 65536) old[t].push(Number(name)); return true; }, 0);
  Free(m);
  const h = Begin(exe, false), put = (t, n, b) => { if (!Put(h, t, n, LANG, b, b ? b.length : 0)) throw new Error(`Could not change resource ${t}/${n}`); };
  for (const [t, names] of Object.entries(old)) for (const n of names) put(+t, n, null);
  const d = fs.readFileSync(ico), n = d.readUInt16LE(4), g = Buffer.alloc(6 + n * 14); d.copy(g, 0, 0, 6);
  for (let i = 0; i < n; i++) { const e = 6 + i * 16; d.copy(g, 6 + i * 14, e, e + 12); g.writeUInt16LE(i + 1, 6 + i * 14 + 12); const at = d.readUInt32LE(e + 12); put(ICON, i + 1, d.subarray(at, at + d.readUInt32LE(e + 8))); }
  put(GROUP, old[GROUP][0] || 1, g);
  put(VERSION, 1, versionInfo({ CompanyName: 'Hope Play', FileDescription: 'Hope Play', FileVersion: version, InternalName: 'Hope Play', OriginalFilename: 'Hope Play.exe', ProductName: 'Hope Play', ProductVersion: version }, version));
  if (!End(h, false)) throw new Error('Could not write the program file');
}
module.exports = { brand };
