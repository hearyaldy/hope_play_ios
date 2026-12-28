'use strict';
// Ready-made graphics, and the gallery to choose from. Designed on 1920 x 1080 and fitted to the channel's picture.
// {line1} to {line3} are filled from the graphic's list of titles, so one lower third serves every name.
const INK = '#101820', WHITE = '#ffffff', SOFT = '#d5dde8', GOLD = '#e6c67a';
const onColor = hex => { const n = parseInt(hex.slice(1), 16), [r, g, b] = [n >> 16, n >> 8 & 255, n & 255]; return r * .299 + g * .587 + b * .114 > 160 ? INK : WHITE; };
const bar = (name, x, y, w, h, color, alpha = 1, more = {}) => ({ type: 'shape', name, x, y, w, h, box: { on: true, color, alpha, radius: 0, ...more } });
const words = (name, x, y, w, h, size, text, more = {}) => ({ type: 'text', name, x, y, w, h, size, padding: 0, runs: [{ text }], ...more });
const thin = { bold: false }, mid = { align: 'center' }, lift = { shadow: { on: true, color: '#000000', alpha: .8, blur: 10, x: 2, y: 3 } };
// name: {group, make(accent, text color on it), and how it shows}
const TEMPLATES = {
  // ---------- lower thirds ----------
  'Accent line': { group: 'Lower thirds', make: a => [bar('Panel', 110, 806, 900, 160, INK, .88), bar('Accent', 110, 806, 12, 160, a), words('Name', 150, 814, 840, 80, 58, '{line1}'), words('Title', 150, 892, 840, 58, 36, '{line2}', { ...thin, color: SOFT })] },
  'Clean': { group: 'Lower thirds', make: a => [words('Name', 110, 800, 1100, 88, 66, '{line1}', lift), bar('Accent', 110, 894, 180, 7, a), words('Title', 110, 908, 1100, 58, 38, '{line2}', { ...thin, ...lift })] },
  'White card': { group: 'Lower thirds', make: a => [bar('Card', 110, 804, 860, 164, WHITE, .97, { radius: 20 }), bar('Accent', 134, 830, 10, 112, a, 1, { radius: 5 }), words('Name', 168, 816, 780, 78, 54, '{line1}', { color: INK }), words('Title', 168, 890, 780, 58, 34, '{line2}', { ...thin, color: '#46515f' })] },
  'Fading bar': { group: 'Lower thirds', make: (a, t) => [bar('Name bar', 0, 806, 1300, 96, a, .96, { color2On: true, color2: a, alpha2: 0 }), bar('Title bar', 0, 902, 1100, 62, INK, .9, { color2On: true, color2: INK, alpha2: 0 }), words('Name', 110, 806, 900, 96, 56, '{line1}', { color: t }), words('Title', 110, 902, 800, 62, 34, '{line2}', thin)] },
  'News strap': { group: 'Lower thirds', sample: ['The headline of the story', 'One line with more detail'], make: (a, t) => [bar('Label bar', 110, 770, 220, 54, a), words('Label', 110, 770, 220, 54, 30, 'NEWS', { ...mid, color: t }), bar('Headline bar', 110, 824, 1700, 92, WHITE, .97), bar('Detail bar', 110, 916, 1700, 58, INK, .95), words('Headline', 140, 824, 1640, 92, 54, '{line1}', { color: INK }), words('Detail', 140, 916, 1640, 58, 32, '{line2}', thin)] },
  'Two ribbons': { group: 'Lower thirds', make: (a, t) => [bar('Title bar', 180, 890, 800, 66, WHITE, .97), bar('Name bar', 110, 804, 800, 92, a), words('Name', 140, 804, 740, 92, 54, '{line1}', { color: t }), words('Title', 210, 894, 740, 62, 34, '{line2}', { ...thin, color: INK })] },
  'Gold frame': { group: 'Lower thirds', make: () => [bar('Frame', 110, 804, 900, 164, '#14110c', .92, { radius: 4, border: 3, borderColor: GOLD }), words('Name', 144, 814, 832, 80, 54, '{line1}', { font: 'Georgia', color: GOLD }), words('Title', 144, 892, 832, 58, 34, '{line2}', { font: 'Georgia', bold: false, italic: true, color: '#f3ead6' })] },
  'Centered pill': { group: 'Lower thirds', make: a => [bar('Pill', 460, 810, 1000, 156, INK, .88, { radius: 78, border: 4, borderColor: a }), words('Name', 530, 818, 860, 80, 54, '{line1}', mid), words('Title', 530, 894, 860, 56, 34, '{line2}', { ...mid, ...thin, color: SOFT })] },
  'Glass': { group: 'Lower thirds', make: () => [bar('Glass', 110, 804, 880, 164, WHITE, .3, { radius: 24, border: 2, borderColor: '#f2f6fb', color2On: true, color2: WHITE, alpha2: .08, angle: 60 }), words('Name', 150, 814, 800, 80, 56, '{line1}', lift), words('Title', 150, 892, 800, 58, 36, '{line2}', { ...thin, ...lift })] },
  'Three lines': { group: 'Lower thirds', make: a => [bar('Panel', 110, 752, 980, 216, INK, .9), bar('Accent', 110, 752, 980, 8, a), words('Name', 144, 768, 912, 78, 56, '{line1}'), words('Role', 144, 846, 912, 54, 36, '{line2}', { color: SOFT }), words('Place', 144, 900, 912, 52, 32, '{line3}', { ...thin, color: SOFT })] },
  'Right corner': { group: 'Lower thirds', make: a => [bar('Panel', 1010, 816, 800, 150, INK, .88, { color2On: true, color2: INK, alpha2: 0, angle: 180 }), bar('Accent', 1800, 816, 10, 150, a), words('Name', 1030, 822, 744, 78, 52, '{line1}', { align: 'right' }), words('Title', 1030, 896, 744, 56, 34, '{line2}', { ...thin, align: 'right', color: SOFT })] },
  'Topic and speaker': { group: 'Lower thirds', sample: ['The topic of the talk', 'First Last'], make: (a, t) => [bar('Topic bar', 110, 778, 1300, 112, INK, .92), bar('Speaker bar', 110, 890, 760, 72, a), words('Topic', 146, 778, 1228, 112, 62, '{line1}'), words('Speaker', 146, 890, 700, 72, 38, '{line2}', { color: t })] },
  // ---------- information ----------
  'Breaking news': { group: 'Information', make: (a, t) => [bar('Label bar', 110, 822, 350, 100, a), words('Label', 110, 822, 350, 100, 46, 'BREAKING', { ...mid, color: t }), bar('Headline bar', 460, 822, 1350, 100, WHITE, .97), words('Headline', 492, 822, 1290, 100, 52, 'Type the headline here', { color: INK }), bar('Detail bar', 110, 922, 1700, 56, INK, .95), words('Detail', 142, 922, 1640, 56, 32, 'One line with more detail', thin)] },
  'Live badge': { group: 'Information', make: () => [bar('Badge', 96, 64, 190, 66, '#d4141c', 1, { radius: 10 }), bar('Dot', 118, 87, 20, 20, WHITE, 1, { radius: 10 }), words('Live', 148, 64, 128, 66, 40, 'LIVE', mid)] },
  'Location': { group: 'Information', make: a => [bar('Panel', 96, 64, 620, 72, INK, .85, { radius: 8 }), bar('Dot', 118, 89, 22, 22, a, 1, { radius: 11 }), words('Place', 158, 64, 540, 72, 38, 'City, Country')] },
  'Quote': { group: 'Information', make: a => [bar('Panel', 210, 300, 1500, 480, INK, .9, { radius: 24 }), words('Mark', 260, 330, 160, 210, 200, '“', { font: 'Georgia', color: a, valign: 'top', lineHeight: 1 }), words('Quote', 420, 350, 1200, 270, 58, 'Write the words of the quote here, over two or three lines.', { font: 'Georgia', bold: false, italic: true, lineHeight: 1.35 }), words('Name', 420, 660, 1200, 64, 38, 'Name of the speaker', { color: SOFT })] },
  'Bible verse': { group: 'Information', make: a => [bar('Panel', 160, 706, 1600, 264, INK, .88, { radius: 16 }), bar('Accent', 160, 730, 10, 216, a), words('Verse', 210, 722, 1500, 164, 46, 'For God so loved the world, that he gave his only begotten Son.', { font: 'Georgia', bold: false, lineHeight: 1.35 }), words('Reference', 210, 890, 1500, 60, 38, 'John 3:16', { color: GOLD, align: 'right' })] },
  'Song words': { group: 'Information', sample: ['The first line of the song', 'and the second line'], make: () => [words('Words', 160, 790, 1600, 190, 64, '{line1}\n{line2}', { ...mid, lineHeight: 1.35, stroke: { width: 3, color: '#000000' }, ...lift })] },
  'Call to action': { group: 'Information', make: (a, t) => [bar('Panel', 110, 814, 1100, 150, a, .97, { radius: 16 }), words('Phone', 150, 822, 1020, 78, 54, 'Call us: 000 000 000', { color: t }), words('Website', 150, 896, 1020, 56, 36, 'www.example.com', { ...thin, color: t })] },
  'Social media': { group: 'Information', make: (a, t) => [bar('Circle', 110, 832, 128, 128, a, 1, { radius: 64 }), words('Sign', 110, 832, 128, 128, 76, '@', { ...mid, color: t }), bar('Panel', 258, 842, 800, 108, INK, .88, { radius: 54 }), words('Account', 300, 846, 720, 58, 42, 'yourchannel'), words('Places', 300, 900, 720, 44, 28, 'Facebook, YouTube and Instagram', { ...thin, color: SOFT })] },
  'Event': { group: 'Information', make: (a, t) => [bar('Date bar', 110, 776, 210, 190, a), words('Day', 110, 782, 210, 120, 96, '24', { ...mid, color: t }), words('Month', 110, 896, 210, 56, 40, 'DEC', { ...mid, color: t }), bar('Panel', 320, 776, 1080, 190, INK, .9), words('Event', 360, 788, 1000, 88, 56, 'Name of the event'), words('Place', 360, 878, 1000, 66, 38, '19:00, name of the place', { ...thin, color: SOFT })] },
  'Programme title': { group: 'Information', trigger: 'clip', make: a => [bar('Accent', 110, 826, 10, 140, a), words('Heading', 146, 826, 1400, 46, 30, 'YOU ARE WATCHING', { ...lift, spacing: 3 }), words('Programme', 146, 872, 1500, 94, 66, '{now}', lift)] },
  'Key points': { group: 'Information', make: (a, t) => [bar('Panel', 1140, 180, 670, 700, INK, .9), bar('Heading bar', 1140, 180, 670, 104, a), words('Heading', 1180, 180, 590, 104, 50, 'Key points', { color: t }), words('Points', 1180, 320, 590, 520, 42, '•  First point\n•  Second point\n•  Third point\n•  Fourth point', { ...thin, valign: 'top', lineHeight: 1.9 })] },
  'Sponsor': { group: 'Information', make: a => [bar('Panel', 560, 800, 800, 166, WHITE, .97, { radius: 16 }), bar('Accent', 560, 958, 800, 8, a), words('Heading', 590, 812, 740, 48, 30, 'This programme is supported by', { ...thin, ...mid, color: '#46515f' }), words('Sponsor', 590, 862, 740, 84, 56, 'Sponsor name', { ...mid, color: INK })] },
  'Score': { group: 'Information', make: (a, t) => [bar('Panel', 96, 64, 760, 76, INK, .92, { radius: 8 }), bar('Score bar', 386, 64, 180, 76, a), words('Home', 116, 64, 250, 76, 38, 'HOME', { align: 'right' }), words('Score', 386, 64, 180, 76, 46, '0 - 0', { ...mid, color: t }), words('Away', 586, 64, 250, 76, 38, 'AWAY')] },
  'Viewer advice': { group: 'Information', make: a => [bar('Panel', 1310, 64, 514, 84, INK, .88, { radius: 10 }), bar('Mark', 1322, 76, 92, 60, WHITE, 1, { radius: 6 }), words('Rating', 1322, 76, 92, 60, 38, 'PG', { ...mid, color: INK }), words('Advice', 1434, 64, 380, 84, 32, 'Parental guidance', thin)] },
  'Time left': { group: 'Information', make: a => [bar('Panel', 1480, 64, 344, 104, INK, .88, { radius: 12 }), bar('Accent', 1480, 156, 344, 12, a, 1, { radius: 6 }), words('Heading', 1500, 70, 304, 32, 22, 'TIME LEFT', { ...mid, color: SOFT, spacing: 2 }), words('Time', 1500, 100, 304, 56, 46, '{remaining}', { ...mid, font: 'Bahnschrift' })] },
  // ---------- full screen ----------
  'Starting soon': { group: 'Full screen', make: a => [bar('Background', 0, 0, 1920, 1080, INK, 1, { color2On: true, color2: a, alpha2: 1, angle: 35 }), words('Channel', 260, 340, 1400, 70, 44, '{channel}', { ...mid, color: SOFT }), words('Message', 160, 420, 1600, 180, 128, 'Starting soon', mid), words('Detail', 260, 620, 1400, 70, 44, 'Please stay with us', { ...mid, ...thin, color: SOFT })] },
  'Short break': { group: 'Full screen', make: a => [bar('Background', 0, 0, 1920, 1080, INK), bar('Accent', 860, 610, 200, 10, a), words('Message', 160, 420, 1600, 170, 116, 'We will be right back', mid), words('Next', 160, 650, 1600, 80, 46, 'Next: {next}', { ...mid, ...thin, color: SOFT })] },
  'Thank you': { group: 'Full screen', make: (a, t) => [bar('Background', 0, 0, 1920, 1080, a), bar('Panel', 260, 300, 1400, 480, WHITE, .97, { radius: 32 }), words('Message', 300, 390, 1320, 150, 104, 'Thank you for watching', { ...mid, color: INK }), words('Detail', 300, 570, 1320, 90, 48, 'www.example.com', { ...mid, ...thin, color: '#46515f' })] },
  'Opening title': { group: 'Full screen', make: a => [bar('Shade', 0, 0, 1920, 1080, '#000000', .55), bar('Line above', 660, 390, 600, 6, a), words('Title', 160, 416, 1600, 160, 112, 'Name of the programme', { ...mid, font: 'Georgia' }), bar('Line below', 660, 596, 600, 6, a), words('Detail', 160, 620, 1600, 80, 46, 'Episode title', { ...mid, ...thin, font: 'Georgia', italic: true })] },
  'Contact details': { group: 'Full screen', make: (a, t) => [bar('Background', 0, 0, 1920, 1080, INK), bar('Side', 0, 0, 620, 1080, a), words('Heading', 60, 380, 500, 320, 88, 'Contact us', { color: t }), words('Details', 720, 260, 1100, 560, 56, 'Phone: 000 000 000\nEmail: name@example.com\nWeb: www.example.com\nAddress: street and city', { ...thin, lineHeight: 2.1 })] },
  // ---------- clocks and tickers ----------
  'News bar with clock': { group: 'Clocks and tickers', trigger: 'always', hideInAds: true, make: (a, t) => [bar('Bar', 0, 990, 1920, 90, INK, .96), { ...words('Ticker', 260, 990, 1420, 90, 40, 'First story   •   Second story   •   Third story', thin), type: 'ticker', speed: 190, gap: 240 }, bar('Label bar', 0, 990, 260, 90, a), words('Label', 0, 990, 260, 90, 42, 'NEWS', { ...mid, color: t }), bar('Clock bar', 1680, 990, 240, 90, WHITE), words('Clock', 1680, 990, 240, 90, 48, '{time-short}', { ...mid, color: INK })] },
  'Ticker with label': { group: 'Clocks and tickers', trigger: 'always', hideInAds: true, make: (a, t) => [bar('Bar', 0, 984, 1920, 72, WHITE, .97), { ...words('Ticker', 330, 984, 1590, 72, 38, 'Type the announcement that scrolls here', { color: INK }), type: 'ticker', speed: 180, gap: 260 }, bar('Label bar', 0, 984, 330, 72, a), words('Label', 0, 984, 330, 72, 34, 'ANNOUNCEMENT', { ...mid, color: t })] },
  'Clock and date': { group: 'Clocks and tickers', trigger: 'always', make: a => [bar('Panel', 96, 64, 470, 130, INK, .85, { radius: 12 }), bar('Accent', 96, 84, 8, 90, a), words('Clock', 126, 70, 420, 76, 62, '{time-short}', { font: 'Bahnschrift' }), words('Date', 126, 144, 420, 40, 27, '{date}', { ...thin, color: SOFT })] },
  'Clock and day': { group: 'Clocks and tickers', trigger: 'always', make: (a, t) => [bar('Clock bar', 1430, 64, 180, 72, INK, .9), bar('Day bar', 1610, 64, 214, 72, a), words('Clock', 1430, 64, 180, 72, 42, '{time-short}', mid), words('Day', 1610, 64, 214, 72, 34, '{weekday}', { ...mid, color: t })] },
  'Channel and clock': { group: 'Clocks and tickers', trigger: 'always', make: a => [bar('Panel', 1300, 64, 524, 72, INK, .85, { radius: 36 }), bar('Dot', 1330, 91, 18, 18, a, 1, { radius: 9 }), words('Channel', 1364, 64, 280, 72, 32, '{channel}'), words('Clock', 1650, 64, 146, 72, 38, '{time-short}', { align: 'right' })] }
};
const TEMPLATE_GROUPS = ['Lower thirds', 'Information', 'Full screen', 'Clocks and tickers'];
const OLD_GROUPS = { 'Lower third': 0, 'Lower third with titles': 0, 'Coming up next': 1, 'Programme guide': 1, 'Now and next': 1, 'Emergency slate': 2, 'News ticker': 3, 'Clock': 3 };
const templateNames = group => [...Object.keys(TEMPLATES).filter(n => TEMPLATES[n].group === group), ...Object.keys(OLD_GROUPS).filter(n => TEMPLATE_GROUPS[OLD_GROUPS[n]] === group)];
const ACCENT = '#1f6fd6', templateAccent = () => { const a = localStorage.getItem('templateAccent'); return /^#[0-9a-f]{6}$/i.test(a) ? a : ACCENT; };
// The layers of a template in this picture size. Anything as wide or high as the picture stays so in every format.
function templateLayers(name, W, H, accent = templateAccent()) {
  if (!TEMPLATES[name]) return PRESETS[name](W, H);
  const k = Math.min(W / 1920, H / 1080), full = TEMPLATES[name].group === 'Full screen', layers = TEMPLATES[name].make(accent, onColor(accent));
  const top = Math.min(...layers.map(l => l.y)), bottom = Math.max(...layers.map(l => l.y + l.h)), s = n => n * k;
  const oy = bottom <= 540 ? 0 : top >= 540 ? H - 1080 * k : (H - 1080 * k) / 2, ox = (W - 1920 * k) / 2;
  return layers.map(l => {
    const e = { ...l, x: Math.round(ox + s(l.x)), y: Math.round(oy + s(l.y)), w: Math.round(s(l.w)), h: Math.round(s(l.h)) };
    if (l.x === 0 && l.w === 1920) { e.x = 0; e.w = W; } if (full && l.y === 0 && l.h === 1080) { e.y = 0; e.h = H; }
    for (const n of ['size', 'speed', 'gap', 'spacing']) if (l[n]) e[n] = Math.round(s(l[n]) * 10) / 10;
    if (l.box) e.box = { ...l.box, radius: s(l.box.radius || 0), ...(l.box.border ? { border: Math.max(1, s(l.box.border)) } : {}) };
    if (l.stroke) e.stroke = { ...l.stroke, width: s(l.stroke.width) };
    if (l.shadow) e.shadow = { ...l.shadow, blur: s(l.shadow.blur), x: s(l.shadow.x), y: s(l.shadow.y) };
    return l.type === 'shape' ? el.shape(W, H, e) : l.type === 'ticker' ? el.ticker(W, H, { ...e, box: { on: false, color: INK, alpha: 1, radius: 0 } }) : el.text(W, H, e);
  });
}
const sampleData = channel => ({ date: new Date(), now: 'Current programme', next: 'Next programme', remaining: 125, channel, line1: 'First Last', line2: 'Role or location', line3: 'Third line',
  programmes: ['Evening News', 'The Late Film', 'Music Hour', 'Morning Show'].map((title, i) => ({ title, at: new Date().setHours(20 + i, 0, 0, 0) })) });
// A picture of the template over a neutral scene, drawn by the same code that draws it on air.
// Small artwork is shown closer, so its words can be read.
function templatePicture(cv, name, c, accent) {
  const { width: W, height: H } = c.format, layers = templateLayers(name, W, H, accent), x = cv.getContext('2d'); cv.height = Math.round(H * cv.width / W);
  const l = Math.min(...layers.map(e => e.x)), t = Math.min(...layers.map(e => e.y)), r = Math.max(...layers.map(e => e.x + e.w)), b = Math.max(...layers.map(e => e.y + e.h)), room = W * .05;
  const vw = Math.min(W, Math.max(W * .36, r - l + 2 * room, (b - t + 2 * room) * W / H)), vh = vw * H / W, k = cv.width / vw;
  const vx = Math.max(0, Math.min(W - vw, (l + r - vw) / 2)), vy = Math.max(0, Math.min(H - vh, (t + b - vh) / 2)), [line1, line2] = TEMPLATES[name]?.sample || [];
  const g = x.createLinearGradient(0, 0, 0, cv.height); g.addColorStop(0, '#7f97a8'); g.addColorStop(.55, '#a9a08c'); g.addColorStop(1, '#4f5a4c'); x.fillStyle = g; x.fillRect(0, 0, cv.width, cv.height);
  x.scale(k, k); x.translate(-vx, -vy); for (const e of layers) CG.draw(x, e, { ...sampleData(c.name), ...(line1 ? { line1, line2 } : {}) }, new Map(), k);
}
function templateGallery(c) {
  let accent = templateAccent(), group = localStorage.getItem('templateGroup'); if (!TEMPLATE_GROUPS.includes(group)) group = TEMPLATE_GROUPS[0];
  const grid = h('div', { class: 'templateGrid' }), hint = h('p', { class: 'dim' }), tabs = h('div', { class: 'row', role: 'group', 'aria-label': 'Kind of template' });
  const draw = () => grid.querySelectorAll('canvas').forEach(cv => templatePicture(cv, cv.dataset.name, c, accent));
  const show = () => {
    tabs.replaceChildren(...TEMPLATE_GROUPS.map(g => h('button', { 'aria-pressed': String(g === group), onclick: () => { group = g; localStorage.setItem('templateGroup', g); show(); } }, g)));
    hint.textContent = { 'Lower thirds': 'Names and roles are added later with Titles, so one graphic serves everyone.', Information: 'Change the words in the editor.', 'Full screen': 'These cover the whole picture until you hide them.', 'Clocks and tickers': 'These stay on screen from the moment you save them. You can change that in the editor.' }[group];
    grid.replaceChildren(...templateNames(group).map(name => h('button', { class: 'templateCard', 'data-template': name, onclick: () => { d.close(); createGraphic(c, name); } }, h('canvas', { width: 480, 'data-name': name, 'aria-hidden': 'true' }), h('span', null, name))));
    grid.scrollTop = 0; draw();
  };
  const color = h('input', { type: 'color', value: accent, 'aria-label': 'Accent color', oninput: e => { accent = e.target.value; localStorage.setItem('templateAccent', accent); draw(); } });
  const d = modal(h('div', { class: 'dlg gallery' }, h('h2', null, 'Graphic templates'), h('div', { class: 'row galleryBar' }, tabs, h('label', { class: 'row' }, 'Accent color', color, h('button', { onclick: () => { accent = ACCENT; color.value = accent; localStorage.removeItem('templateAccent'); draw(); } }, 'Reset'))), hint, grid, h('div', { class: 'actions' }, h('button', { onclick: () => d.close() }, 'Close'))));
  show();
}
