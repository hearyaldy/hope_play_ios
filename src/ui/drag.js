'use strict';
// Where a dragged row would land: a line shows above or below the nearest row.
let dragging = null;                                   // 'items' or 'lists' while something is being dragged
function dropZone(box, rowsOf, takes, drop) {
  const clear = () => box.querySelectorAll('.above, .below').forEach(e => e.classList.remove('above', 'below'));
  const where = y => { const r = [...box.querySelectorAll(rowsOf)], i = r.findIndex(e => { const b = e.getBoundingClientRect(); return y < b.top + b.height / 2; }); return { r, i: i < 0 ? r.length : i }; };
  box.addEventListener('dragover', e => {
    if (!takes(e)) return;
    e.preventDefault(); e.dataTransfer.dropEffect = dragging ? 'move' : 'copy'; clear();
    const { r, i } = where(e.clientY); if (i < r.length) r[i].classList.add('above'); else if (r.length) r[i - 1].classList.add('below');
  });
  box.addEventListener('dragleave', e => { if (!box.contains(e.relatedTarget)) clear(); });
  box.addEventListener('drop', e => { if (!takes(e)) return; e.preventDefault(); e.stopPropagation(); clear(); drop(where(e.clientY).i, e); });
}
const startDrag = (e, what, text) => { dragging = what; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', text); };
function moveList(id, index) { patch({ playlists: moveTo(ch().playlists, new Set([id]), index) }); lists(); }
