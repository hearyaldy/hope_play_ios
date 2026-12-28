'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const maxBytes = 128 * 1024 * 1024;
const imageType = /^\.(png|jpe?g|webp|bmp|gif)$/i;

function validate(graphics, format) {
  const valid = Array.isArray(graphics) && graphics.length && graphics.length <= 500 &&
    [format?.width, format?.height].every(n => Number.isInteger(n) && n > 0 && n <= 16384) &&
    graphics.every(g => typeof g?.name === 'string' && ['manual', 'always', 'clip', 'end', 'timed', 'emergency'].includes(g.trigger ?? 'manual') &&
      (g.titles === undefined || (Array.isArray(g.titles) && g.titles.length <= 500 && g.titles.every(t => t && ['line1', 'line2', 'line3'].every(k => t[k] === undefined || (typeof t[k] === 'string' && t[k].length <= 500))))) &&
      Array.isArray(g.elements) && g.elements.length <= 1000 && g.elements.every(e =>
        ['image', 'text', 'ticker', 'shape'].includes(e?.type) && typeof e.name === 'string' &&
        [e.x, e.y, e.w, e.h].every(n => Number.isFinite(n) && Math.abs(n) <= 100000) &&
        e.w > 0 && e.h > 0 && (e.type === 'image' || e.type === 'shape' ||
          (Array.isArray(e.runs) && e.runs.every(r => typeof r?.text === 'string')))));
  if (!valid) throw Error('Invalid graphic dimensions, layers or text.');
}

async function saveGraphics(file, source, { width, height }) {
  const graphics = structuredClone(source), images = [], refs = new Map();
  validate(graphics, { width, height });
  let bytes = 0;
  for (const g of graphics) for (const e of g.elements) {
    if (e.type === 'image') {
      if (!refs.has(e.src)) {
        const ext = path.extname(e.src).toLowerCase();
        if (!imageType.test(ext) || (await fs.stat(e.src)).size > 60e6) throw Error('Unsupported picture or picture larger than 60 MB.');
        const data = (await fs.readFile(e.src)).toString('base64');
        bytes += data.length;
        if (bytes > maxBytes) throw Error('Graphics file exceeds 128 MB.');
        refs.set(e.src, images.length);
        images.push({ ext, data });
      }
      e.src = refs.get(e.src);
    }
    if (e.type === 'ticker' && e.file) {
      if (!/\.(txt|csv|md)$/i.test(e.file)) throw Error('Unsupported ticker file.');
      const text = (await fs.readFile(e.file, 'utf8')).slice(0, 20000);
      e.runs = [{ text: text.split(/\r?\n/).map(s => s.trim()).filter(Boolean).join('   \u2022   ') }];
    }
    delete e.file;
  }
  const data = JSON.stringify({ version: 1, width, height, graphics, images });
  if (Buffer.byteLength(data) > maxBytes) throw Error('Graphics file exceeds 128 MB.');
  const tmp = file + '.' + randomUUID() + '.part';
  try {
    await fs.writeFile(tmp, data, { flag: 'wx' });
    await fs.rename(tmp, file);
  } finally { await fs.unlink(tmp).catch(() => {}); }
}

// New IDs, and layers sized from one picture format to another.
function adaptGraphic(g, from, to) {
  const sx = to.width / from.width, sy = to.height / from.height;
  g.id = randomUUID();
  for (const t of g.titles || []) t.id = randomUUID();
  for (const e of g.elements) {
    e.id = randomUUID();
    if (sx === 1 && sy === 1) continue;
    const scale = (obj, keys, factor) => {
      for (const k of keys) if (Number.isFinite(obj?.[k])) obj[k] *= factor;
    };
    scale(e, ['x', 'w', 'speed', 'gap', 'spacing'], sx);
    scale(e, ['y', 'h', 'size', 'padding', 'radius'], sy);
    scale(e.box, ['border', 'radius'], sy);
    scale(e.stroke, ['width'], sy);
    scale(e.shadow, ['x'], sx);
    scale(e.shadow, ['y', 'blur'], sy);
    if (Array.isArray(e.runs)) for (const r of e.runs) scale(r, ['size'], sy);
  }
  return g;
}

async function readGraphics(file, dir, format) {
  if ((await fs.stat(file)).size > maxBytes) throw Error('Graphics file exceeds 128 MB.');
  let data;
  try { data = JSON.parse(await fs.readFile(file, 'utf8')); }
  catch { throw Error('Unable to read the graphics file.'); }
  if (data?.version !== 1 || !Array.isArray(data.images)) throw Error('Unsupported graphics file.');
  validate(data.graphics, data);
  const paths = new Map();
  for (const g of data.graphics) {
    for (const e of g.elements) {
      // Never follow an imported path on the receiving computer.
      delete e.file;
      if (e.type === 'image') {
        const asset = data.images[e.src];
        if (!Number.isInteger(e.src) || !asset || typeof asset.ext !== 'string' || !imageType.test(asset.ext) ||
            typeof asset.data !== 'string' || !asset.data.length || asset.data.length > 80e6) throw Error('Missing or invalid embedded picture.');
        if (!paths.has(e.src)) {
          const bytes = Buffer.from(asset.data, 'base64');
          if (!bytes.length) throw Error('Invalid embedded picture.');
          const name = createHash('sha256').update(bytes).digest('hex') + asset.ext;
          const dest = path.join(dir, name);
          await fs.mkdir(dir, { recursive: true });
          await fs.writeFile(dest, bytes, { flag: 'wx' }).catch(err => { if (err.code !== 'EEXIST') throw err; });
          paths.set(e.src, dest);
        }
        e.src = paths.get(e.src);
      }
    }
    adaptGraphic(g, data, format);
  }
  return data.graphics;
}
module.exports = { saveGraphics, readGraphics, adaptGraphic };
