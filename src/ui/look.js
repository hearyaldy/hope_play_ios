'use strict';
// Theme and density, shared by every window. The main process makes the colors.
const applyLook = look => {
  if (!look) return;
  document.documentElement.dataset.theme = look.theme; document.body.dataset.density = look.density;
  for (const link of document.querySelectorAll('link[rel=stylesheet]')) {
    const css = look.css?.[link.getAttribute('href')], old = link.nextElementSibling?.matches('style[data-theme]') ? link.nextElementSibling : null;
    if (css === undefined) { link.disabled = false; old?.remove(); continue; }
    const style = old || document.createElement('style');
    style.dataset.theme = look.theme; style.textContent = css;
    if (!old) link.after(style);
    link.disabled = true;
  }
};
api.on('look', applyLook);
api.call('look').then(applyLook).catch(() => {});
