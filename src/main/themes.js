'use strict';
// Makes the other themes from the standard dark styles, so a color only has to be written once.
const THEMES = { standard: 'Standard dark blue', grey: 'Neutral dark grey', contrast: 'High contrast', light: 'Light' };
// Pictures, video and level meters keep their own dark surroundings in every theme.
const MEDIA = /canvas|video|img|\.stage|\.screen|#cue|\.pic|monitorLabel|\.ear\.big|\.meter|\.mini|backdrop|\.trim|\.line|\.strip|\.shade|\.head\b|\.grip|\.keep/;
const INK_VARS = /^--(text|dim|blue|green|amber|red)$/, LINE_VARS = /^--line$/;
const ACCENT_VAR = /var\(--(accent|red|blue|green|amber)\)/;

function toHsl(hex) {
  let x = hex.slice(1); if (x.length < 5) x = [...x].map(c => c + c).join('');
  const [r, g, b] = [0, 2, 4].map(i => parseInt(x.slice(i, i + 2), 16) / 255), max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s: d ? d / (1 - Math.abs(2 * l - 1)) : 0, l, a: x.slice(6) };
}
function toHex({ h, s, l, a }) {
  const f = n => { const k = (n + h / 30) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); };
  return '#' + f(0) + f(8) + f(4) + a;
}
// Buttons such as Play and Go on air mean something by their color, so they keep it.
const isAccent = c => c.s >= .6 && c.l >= .25 && c.l < .85;
const PAINT = {
  grey: { back: c => c.l < .42 && c.h > 160 && c.h < 300 ? { ...c, s: c.s * .12 } : c, line: c => c.l < .5 && c.h > 160 && c.h < 300 ? { ...c, s: c.s * .12 } : c, ink: c => c },
  contrast: { back: c => ({ ...c, l: c.l < .5 ? c.l * .4 : c.l }), line: c => ({ ...c, l: c.l < .5 ? c.l + .3 : c.l }), ink: c => isAccent(c) || c.l <= .4 ? c : { ...c, l: c.l + (1 - c.l) * .55 } },
  light: {
    back: c => c.l < .5 ? { ...c, s: Math.min(c.s, .45), l: 1 - .62 * c.l } : c,
    line: c => ({ ...c, l: c.l < .5 ? .82 - .35 * c.l : .45 }),
    ink: c => c.l <= .4 ? c : c.l > .85 ? { ...c, s: Math.min(c.s, .3), l: .14 } : { ...c, s: Math.min(c.s, .85), l: c.s < .5 ? .3 : c.h > 35 && c.h < 170 ? .23 : .34 }
  }
};
function themed(css, name) {
  const paint = PAINT[name];
  if (!paint) return css;
  return css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/([^{}]*)\{([^{}]*)\}/g, (rule, selector, body) => {
    if (MEDIA.test(selector)) return rule;
    const back = /(?:^|;)\s*background(?:-color)?\s*:([^;]*)/.exec(body)?.[1] || '';
    const onAccent = ACCENT_VAR.test(back) || (back.match(/#[0-9a-f]{3,8}\b/gi) || []).some(x => isAccent(toHsl(x)));
    return selector + '{' + body.replace(/([\w-]+)(\s*:\s*)([^;]*)/g, (all, prop, colon, value) => {
      if (prop === 'color-scheme') return prop + colon + (name === 'light' ? 'light' : value);
      const shadow = prop === 'box-shadow';
      if (shadow && !/inset/.test(value)) return all;
      const kind = LINE_VARS.test(prop) || /^(border|outline)/.test(prop) ? 'line' : shadow || INK_VARS.test(prop) || /^(color|stroke|fill)$/.test(prop) ? 'ink' : /^(background|--)/.test(prop) ? 'back' : '';
      if (!kind || (kind === 'ink' && onAccent && !prop.startsWith('--'))) return all;
      return prop + colon + value.replace(/#[0-9a-f]{3,8}\b|\b(white|black)\b(?!-)/gi, x => {
        const c = toHsl({ white: '#ffffff', black: '#000000' }[x.toLowerCase()] || x);
        return kind !== 'ink' && isAccent(c) ? x : toHex(paint[kind](c));
      });
    }) + '}';
  }) + (name === 'light' ? '\n:is(#cue,.stage,.screen,.pic) {--text:#eef3fa;--dim:#adbccf;color:#eef3fa}\n' : '');
}
module.exports = { THEMES, themed, toHsl, toHex };
