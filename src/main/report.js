'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const escape = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

// Read the quoted CSV written by asRun, including embedded newlines and quotes.
function rows(csv) {
  const result = [];
  let quoted = false, row = [], field = '';
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i];
    if (c === '"') {
      if (quoted && csv[i + 1] === '"') { field += c; i++; }
      else quoted = !quoted;
    } else if (!quoted && (c === ',' || c === '\n')) {
      row.push(field); field = '';
      if (c === '\n') { result.push(row); row = []; }
    } else if (quoted || c !== '\r') field += c;
  }
  if (quoted) throw Error('Incomplete as-run record');
  if (field || row.length) result.push([...row, field]);
  return result;
}

async function dailyReport(dir, date) {
  if (typeof date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(date)) throw Error('Choose a report date');
  const prefix = date + '_asrun_', eventFile = date + '_events.log';
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(e => {
    if (e.code !== 'ENOENT') throw e;
    return [];
  });
  const files = entries.filter(e => e.isFile()).map(e => e.name).sort();
  const read = file => fs.readFile(path.join(dir, file), 'utf8');
  const events = files.includes(eventFile) ? await read(eventFile) : '';
  const sections = [];
  let count = 0, errors = 0;
  for (const file of files.filter(f => f.startsWith(prefix) && f.endsWith('.csv'))) {
    const [header, ...data] = rows((await read(file)).replace(/^\uFEFF/, ''));
    if (header?.length !== 8 || data.some(r => r.length !== 8 || !Number.isFinite(+r[2]))) throw Error('Check incomplete log ' + file);
    count += data.length;
    errors += data.filter(r => r[5] === 'error').length;
    const seconds = data.reduce((sum, row) => sum + Number(row[2]), 0);
    const render = (row, tag) => '<tr>' + row.map(v => '<' + tag + '>' + escape(v) + '</' + tag + '>').join('') + '</tr>';
    sections.push('<h2>' + escape(file.slice(prefix.length, -4)) + '</h2><p>' + data.length + ' entries · ' + seconds.toFixed(1) +
      ' recorded seconds</p><table><thead>' + render(header, 'th') + '</thead><tbody>' + data.map(r => render(r, 'td')).join('') + '</tbody></table>');
  }
  if (!sections.length && !events) throw Error('No logs for ' + date);
  return '<!doctype html><meta charset="utf-8"><title>Hope Play · ' + date + '</title>' +
    '<style>body{font:15px system-ui;margin:4%;color:#192843}table{width:100%;border-collapse:collapse;font-size:13px}td,th{border:1px solid #bccbd8;padding:6px;text-align:left}th{background:#edf4ff}td,pre{white-space:pre-wrap;overflow-wrap:anywhere}tr{break-inside:avoid}</style>' +
    '<h1>Hope Play · ' + date + '</h1><p>Local time · ' + count + ' as-run entries · ' + errors + ' playback errors</p>' +
    sections.join('') + '<h2>Event log</h2><pre>' + escape(events || 'No events recorded') + '</pre>';
}
module.exports = { dailyReport, rows };
