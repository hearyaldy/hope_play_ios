'use strict';
// Button icons, drawn on a 24 x 24 grid. "f" shapes are filled, the rest are lines.
const ICONS = {
  play: 'f:M7 4.5v15l12-7.5z', pause: 'f:M6 5h4v14H6zM14 5h4v14h-4z', next: 'f:M5 5v14l9-7zM16 5h3v14h-3z', stop: 'f:M6 6h12v12H6z',
  restart: 'M5 12a7 7 0 1 0 2.3-5.2M5 4v4.5h4.5', air: 'M12 12v8M8.5 8.8a5 5 0 0 0 0 6.4M15.5 8.8a5 5 0 0 1 0 6.4M5.6 6a9 9 0 0 0 0 12M18.4 6a9 9 0 0 1 0 12|f:M12 10a2 2 0 1 0 .01 0z',
  addFiles: 'M13 4H5v16h6M13 4l5 5v3M13 4v5h5M17 15v6M14 18h6', ad: 'M4 10v4h3l8 4V6L7 10zM18 9.5a4 4 0 0 1 0 5M8 14l1.5 5', live: 'M4 7h11v10H4zM15 11l5-3v8l-5-3|f:M8 10.5a1.5 1.5 0 1 0 .01 0z',
  category: 'M4 4h8l8 8-8 8-8-8zM8.5 8.5h.01', import: 'M12 4v10M8 10l4 4 4-4M5 15v5h14v-5', open: 'M3.5 19V5h6l2 2.5h8V10M3.5 19l3-9h15l-3 9z', saveAs: 'M11 19H5V5h11l3 3v3M8 5v5h7V5M14 19l6-6 2 2-6 6h-2z', rename: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3', speaker: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11', muted: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9.5l5 5M20.5 9.5l-5 5', save: 'M5 5h11l3 3v11H5zM8 5v5h7V5M8 19v-5h8v5', clear: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13M10.5 11v5M13.5 11v5',
  addList: 'M4 6h12M4 11h12M4 16h6M17 14v7M13.5 17.5h7', list: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5', captions: 'M3.5 6h17v12h-17zM10.5 10.5a2.2 2.2 0 1 0 0 3M17 10.5a2.2 2.2 0 1 0 0 3', target: 'M12 4v11M8 8l4-4 4 4M5 14v6h14v-6',
  graphic: 'M4 5h16v14H4zM7 15h10M7 12h6', logo: 'M4 5h16v14H4zM5 17l5-5 3 3 3-3 4 4M15.5 9h.01', text: 'M5 7V5h14v2M12 5v14M9 19h6', endLive: 'M4 7h11v10H4zM15 11l5-3v8l-5-3M3 3l18 18', schedule: 'M12 4a8 8 0 1 0 .01 0zM12 8v4.5l3 2',
  about: 'M12 3.5a8.5 8.5 0 1 0 .01 0zM12 11v5.5|f:M12 6.8a1.1 1.1 0 1 0 .01 0z',
  desk: 'M4 5h10M4 10h7M4 15h5M4 20h5M13 20l1-4 6-6 3 3-6 6z', undo: 'M9 6L4 10l5 4M4 10h10a5 5 0 0 1 0 10h-3', redo: 'M15 6l5 4-5 4M20 10H10a5 5 0 0 0 0 10h3', folder: 'M3.5 19V5h6l2 2.5h9V19z', sound: 'M9 18V6l10-2v12M9 18a2.5 2.5 0 1 1-.01-1zM19 16a2.5 2.5 0 1 1-.01-1z', newFile: 'M13 4H5v16h14V9zM13 4v5h6',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', group: 'M7 3h13v11M4 7h13v13H4zM10.5 10v6M8 13.5l2.5 2.5 2.5-2.5', ungroup: 'M7 3h13v11M4 7h13v13H4zM10.5 17v-6M8 13.5l2.5-2.5 2.5 2.5',
  template: 'M4 4h16v5H4zM4 12h7v8H4zM14 12h6v8h-6z', dates: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5M12 12.5v5M9.5 15h5', days: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5M8 13.5h.01M12 13.5h.01M16 13.5h.01M8 16.8h.01M12 16.8h.01', down: 'M6 9l6 6 6-6',
  channel: 'M4 7h16v11H4zM8 21h8M12 9.5v6M9 12.5h6', settings: 'M4 7h9M17 7h3M4 12h3M11 12h9M4 17h9M17 17h3M15 5v4M9 10v4M15 15v4', switch: 'M5 8h13l-3-3M19 16H6l3 3'
};
const icon = name => {
  const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('class', 'ic');
  for (const part of ICONS[name].split('|')) { const p = document.createElementNS(NS, 'path'), f = part.startsWith('f:'); p.setAttribute('d', f ? part.slice(2) : part); if (f) p.setAttribute('class', 'f'); s.append(p); }
  return s;
};
// Large icon with a small label. The label is in its own span so it can change.
const ibtn = (name, label, props = {}) => h('button', { ...props, class: `ib ${props.class || ''}` }, icon(name), h('span', { class: 'lb' }, label));
