'use strict';
function replacementProblem(clip, info) {
  if (!!clip.info?.image !== !!info.image || (clip.info?.hasVideo && !info.hasVideo)) return 'Choose a compatible media type.';
  if (!info.image && ((clip.in || 0) >= info.duration || (clip.out || 0) > info.duration + .05)) return 'The replacement is too short for the saved trims.';
  return '';
}
function folderMatches(clips, oldRoot, newRoot) {
  const root = p => p.replaceAll('\\', '/').replace(/\/+$/, '') + '/';
  const old = root(oldRoot), fresh = root(newRoot);
  const matches = new Map();
  for (const clip of clips) {
    const path = clip.path.replaceAll('\\', '/');
    if (!path.toLowerCase().startsWith(old.toLowerCase())) continue;
    const relative = path.slice(old.length);
    if (!relative || relative.split('/').some(s => !s || s === '..' || s === '.')) continue;
    const target = fresh + relative;
    if (path.toLowerCase() === target.toLowerCase()) continue;
    matches.set(clip, newRoot.includes('\\') ? target.replaceAll('/', '\\') : target);
  }
  return matches;
}
async function relinkFolder(c, current, apply) {
  const { playlists, blocks } = c;
  const clips = [...playlists.flatMap(l => l.items), ...blocks.flatMap(b => b.clips)].filter(i => i.type === 'file' && i.path);
  if (!clips.length) return toast('There are no media paths to relink.');
  const folders = [...new Set(clips.map(i => i.path.replace(/[^\\/]+$/, '')))].sort();
  const choice = await formDialog('Relink folder · ' + c.name, [
    { key:'old', label:'Original folder', suggest:folders, required:true, hint:'Select a saved path or enter a parent folder. Includes subfolders and existing files.' },
    { key:'fresh', label:'New folder', type:'folder', required:true, hint:'Matches the same relative paths in playlists and blocks. Files stay on disk.' }
  ], {old:folders[0]}, {save:'Preview matches'});
  if (!choice || !current()) return;
  const matches = folderMatches(clips, choice.old, choice.fresh);
  if (!matches.size) return toast('No paths would change. Check the original and new folders.', 'error');
  const paths = [...new Set(matches.values())], reports = new Map(), replacements = new Map();
  const status = h('p', {role:'status'}), results = h('div', {class:'relinkResults'});
  const save = h('button', {class:'primary',disabled:true,onclick:()=>{
    d.close();
    if (!current()) return toast('The playlist changed. Preview matches again.', 'error');
    const revision = uid();
    const replace = clip => {
      const r = replacements.get(clip);
      return r ? {...clip,path:r.file,info:r.info,sourceRevision:revision} : clip;
    };
    apply({playlists:playlists.map(l=>l.items.some(i=>replacements.has(i)) ? {...l,items:l.items.map(replace)} : l),
      blocks:blocks.map(b=>b.clips.some(i=>replacements.has(i)) ? {...b,clips:b.clips.map(replace)} : b)});
    toast('Relinked ' + replacements.size + ' entries. Undo to restore the previous paths.');
  }},'Relink compatible entries');
  const d = modal(h('div',{class:'dlg wide'},h('h2',null,'Review folder change · '+c.name),
    h('p',{class:'relinkPath'},choice.old+' → '+choice.fresh),status,results,
    h('div',{class:'actions'},h('button',{onclick:()=>d.close()},'Cancel'),save)));
  for (let n=0;n<paths.length;n+=8) {
    status.textContent = 'Checking ' + n + ' of ' + paths.length + ' files…';
    const batch = await call('playlist:inspect', paths.slice(n,n+8));
    if (!d.open) return;
    if (!batch) { status.textContent = 'Scan failed. No changes applied.'; return; }
    for (const r of batch) reports.set(r.file,r);
  }
  for (const [clip,target] of matches) {
    const report = reports.get(target);
    const issue = !report ? 'Missing' : report.error || replacementProblem(clip,report.info);
    if (!issue) replacements.set(clip,report);
    results.append(h('p',{class:issue?'warn':'',title:clip.path},(issue || 'Ready')+' · '+target));
  }
  status.textContent = replacements.size + ' ready · ' + (matches.size-replacements.size) + ' skipped. Playing clips keep their current decoder.';
  save.disabled = !replacements.size;
}
if (typeof module !== 'undefined') module.exports = { folderMatches, replacementProblem };
