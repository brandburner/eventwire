/* Deterministic change requests: captured content -> effective reviewer draft. */
(function (root) {
 'use strict';
 const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function units(html, clean) {
  const body = clean.body ? clean.body(html) : new DOMParser().parseFromString(clean(html), 'text/html').body;
  const result=[];let inline=[];
  const flush=()=>{if(inline.some(n=>n.textContent.trim()||n.nodeName==='BR'))result.push('<p>'+inline.map(n=>n.nodeType===3?esc(n.textContent):n.outerHTML).join('')+'</p>');inline=[];};
  for(const n of body.childNodes){
   if(n.nodeType===8)continue;
   if(n.nodeType===3||['A','SPAN','STRONG','B','EM','I','ABBR','BR'].includes(n.nodeName)){inline.push(n);continue;}
   flush();if(n.outerHTML)result.push(n.outerHTML);
  }
  flush();return result;
 }
 const equal=(a,b)=>a.length===b.length&&a.every((value,index)=>value===b[index]);
 function changes(before, after) {
  if (equal(before,after)) return [];
  let prefix=0,suffix=0;
  while(prefix<before.length&&prefix<after.length&&before[prefix]===after[prefix])prefix++;
  while(suffix<before.length-prefix&&suffix<after.length-prefix&&before[before.length-1-suffix]===after[after.length-1-suffix])suffix++;
  const original=before,originalAfter=after;
  before=before.slice(prefix,before.length-suffix);after=after.slice(prefix,after.length-suffix);
  // A very long chapter is still fully represented without an unbounded matrix.
  if (before.length * after.length > 1000000) return [{start:0,end:original.length,before:original,after:originalAfter,previous:'',next:'',wholeChapter:true}];
  const dp = Array.from({length:before.length+1}, () => new Uint32Array(after.length+1));
  for(let i=before.length-1;i>=0;i--) for(let j=after.length-1;j>=0;j--) dp[i][j]=before[i]===after[j]?1+dp[i+1][j+1]:Math.max(dp[i+1][j],dp[i][j+1]);
  const result=[]; let i=0,j=0,hunk=null;
  const flush=()=>{if(hunk){hunk.end=prefix+i;hunk.next=original[prefix+i]||'';result.push(hunk);hunk=null;}};
  while(i<before.length || j<after.length){
   if(i<before.length && j<after.length && before[i]===after[j]){flush();i++;j++;continue;}
   if(!hunk)hunk={start:prefix+i,before:[],after:[],previous:original[prefix+i-1]||'',next:''};
   if(j<after.length && (i===before.length || dp[i][j+1]>=dp[i+1][j]))hunk.after.push(after[j++]);
   else hunk.before.push(before[i++]);
  }
  flush();return result;
 }
 // Per-sanitizer, per-section caches hold the baseline and only the latest draft.
 // Reasons and reviewer metadata never enter this cache. Exact inputs invalidate it.
 let comparisonCaches=new WeakMap();
 function resetCache(){comparisonCaches=new WeakMap()}
 function compareSection(section,draft,clean,{cache=true}={}) {
  let entries=comparisonCaches.get(clean);
  if(!entries&&cache){entries=new WeakMap();comparisonCaches.set(clean,entries)}
  const previous=cache&&entries.get(section);
  if(previous&&previous.source===section.before&&previous.draft===draft)return previous.value;
  const before=previous&&previous.source===section.before?previous.value.before:Object.freeze(units(section.before,clean));
  const after=section.before===draft?before:Object.freeze(units(draft,clean));
  const edits=changes(before,after).map(c=>Object.freeze({...c,before:Object.freeze(c.before),after:Object.freeze(c.after)}));
  const value=Object.freeze({before,after,changes:Object.freeze(edits)});
  if(cache)entries.set(section,{source:section.before,draft,value});
  return value;
 }
 function pageRecord(page, state, effective, clean, options) {
  const sections=page.sections.map((s,index)=>{
   const {before,after,changes:edits}=compareSection(s,effective(s),clean,options);
   return {slug:s.slug,title:s.title,url:page.sections.length===1?page.url:page.url.replace(/\/$/,'')+'/'+s.slug,before,after,manual:Object.hasOwn(state.edits||{},s.slug),changes:edits.map(c=>{
    const key=JSON.stringify([s.slug,c.start,c.before,c.after]);
    return {...c,key,reason:(state.changeReasons||{})[key]||'',action:c.before.length?(c.after.length?'Replace':'Delete'):'Insert'};
   }),index};
  });
  return {id:page.id,title:page.title,url:page.url,captured:page.captured,captureHash:page.sha256,measure:page.measure,publicationDate:page.publicationDate||'Not confirmed',releaseBasis:page.releaseBasis||'',blockers:[...(page.blockers||[])],rationale:page.rationale||'',sections};
 }
 function text(html) {return new DOMParser().parseFromString(html,'text/html').body.textContent.trim();}
 function locator(c) {
  if(c.wholeChapter)return 'Replace the complete chapter body.';
  if(c.before.length)return 'Captured content block'+(c.before.length===1?' ':'s ')+(c.start+1)+(c.before.length>1?'–'+c.end:'')+'.';
  return c.start===0?'Insert at the start of the chapter, before captured block 1.':'Insert after captured block '+c.start+'.';
 }
 function links(html) {
  const doc=new DOMParser().parseFromString(html,'text/html');
  return [...new Set(Array.from(doc.querySelectorAll('a[href]'),a=>a.textContent+' → '+a.getAttribute('href')))];
 }
 function fragment(html) {
  const refs=links(html);
  return html+(refs.length?'<p class="label">Link destinations</p><ul class="links">'+refs.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>':'');
 }
 function render(records, generated=new Date().toISOString()) {
  const total=records.reduce((n,p)=>n+p.sections.reduce((m,s)=>m+s.changes.length,0),0);
  let number=0;
  const body='<h1>Content change request</h1><p>Prepared '+esc(generated)+'. '+records.length+' guide(s); '+total+' numbered change(s).</p><p>For review before submission. This document does not approve publication. Compare with the live pages before applying: the baseline is the captured source, not a fresh page check.</p><p>Changes reflect the current draft, including local chapter edits and selected writing corrections. Unchanged content is omitted. Lists and tables are replaced as complete blocks. Apply each numbered change once against the captured baseline; block numbers refer to that baseline.</p><h2>Pages in this request</h2><ul>'+records.map(p=>'<li><a href="'+esc(p.url)+'">'+esc(p.title)+'</a> — '+esc(p.url)+'</li>').join('')+'</ul>'+records.map(p=>{
   const changed=p.sections.filter(s=>s.changes.length);
   return '<section class="guide"><h2>'+esc(p.title)+'</h2><p>'+esc(p.url)+'</p><p>Captured: '+esc(p.captured)+'<br>Intended publication: '+esc(p.publicationDate)+(p.releaseBasis?'<br>Release basis: '+esc(p.releaseBasis.replaceAll('_',' ')):'')+'<br>Measure scope: '+esc(p.measure)+'</p>'+(p.blockers.length?'<h3>Checks before publication</h3><ul>'+p.blockers.map(b=>'<li>'+esc(b)+'</li>').join('')+'</ul>':'')+(p.rationale?'<h3>Supplied drafting rationale</h3><p>'+esc(p.rationale)+'</p><p>This explains the supplied proposal; it has not been revalidated against subsequent designer edits.</p>':'')+(!changed.length?'<p>No changes against the captured source. This is not a finding that the page is error-free.</p>':'')+changed.map(s=>'<section><h3>'+esc(s.title)+'</h3><p><a href="'+esc(s.url)+'">'+esc(s.url)+'</a></p><p>'+(s.manual?'Includes designer-edited wording.':'Uses supplied wording and selected writing corrections.')+'</p>'+s.changes.map(c=>'<article class="change"><h4>#'+(++number)+' · '+c.action+'</h4><p>'+esc(locator(c))+'</p>'+(c.previous?'<p><strong>After this unchanged block:</strong> '+esc(text(c.previous))+'</p>':'')+(c.next?'<p><strong>Before this unchanged block:</strong> '+esc(text(c.next))+'</p>':'')+'<p class="label">Change</p><div class="wording">'+(c.before.length?fragment(c.before.join('\n')):'<p>No existing wording — addition.</p>')+'</div><p class="label">To</p><div class="wording">'+(c.after.length?fragment(c.after.join('\n')):'<p>Delete this wording without replacement.</p>')+'</div><p class="label">Reason</p><p>'+esc(c.reason||'Not recorded for this change. Add a reason before submitting.')+'</p></article>').join('')+'</section>').join('')+'<details><summary>Source and draft identifiers</summary><p>Source capture SHA-256: '+esc(p.captureHash)+'</p>'+p.sections.map(s=>'<p>'+esc(s.title)+'<br>Captured chapter SHA-256: '+esc(s.beforeHash||'Not computed')+'<br>Revised chapter SHA-256: '+esc(s.afterHash||'Not computed')+'</p>').join('')+'</details></section>';
  }).join('');
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Content change request</title><style>body{font:17px/1.6 Arial,sans-serif;color:#172b35;max-width:75ch;margin:40px auto;padding:0 24px}h1,h2,h3,h4{line-height:1.25}h2{margin-top:48px}h3{margin-top:32px}.change{margin:32px 0;padding-top:16px;border-top:1px solid #ccd6d9}.label{font-weight:bold;margin:24px 0 8px}.wording{border:1px solid #ccd6d9;padding:16px}.wording>:first-child{margin-top:0}.wording>:last-child{margin-bottom:0}a{color:#005e63}.links,details{font-size:14px;overflow-wrap:anywhere}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccd6d9;padding:12px}li{margin:6px 0}p{overflow-wrap:anywhere}@media print{body{margin:0;max-width:none;font-size:11pt}.guide{break-before:page}h2,h3,h4,.label{break-after:avoid}details{display:none}a{color:inherit}}</style></head><body>'+body+'</body></html>';
 }
 function markdown(html) {
  const doc=new DOMParser().parseFromString(html,'text/html');
  const inline=s=>s.replace(/([\\`*_[\]<>])/g,'\\$1');
  function node(n,depth=0){
   if(n.nodeType===3)return inline(n.textContent);
   const children=()=>Array.from(n.childNodes,x=>node(x,depth)).join('');
   switch(n.tagName){
    case 'H1':case 'H2':case 'H3':case 'H4':return '\n\n'+'#'.repeat(Number(n.tagName[1]))+' '+children()+'\n\n';
    case 'P':return '\n\n'+children()+'\n\n';
    case 'BR':return '  \n';
    case 'STRONG':case 'B':return '**'+children()+'**';
    case 'EM':case 'I':return '*'+children()+'*';
    case 'A':return '['+children()+'](<'+(n.getAttribute('href')||'')+'>)';
    case 'UL':case 'OL':if(n.querySelector('ol,ul')||n.tagName==='OL'&&(n.attributes.length||n.querySelector('li[value]')))return '\n\n'+n.outerHTML+'\n\n';return '\n\n'+Array.from(n.children,(li,i)=>'  '.repeat(depth)+(n.tagName==='OL'?(i+1)+'. ':'- ')+Array.from(li.childNodes,x=>node(x,depth+1)).join('').trim()).join('\n')+'\n\n';
    case 'TABLE':return '\n\n'+n.outerHTML+'\n\n'; // Preserve spans and header structure exactly.
    case 'SUMMARY':return '\n\n**'+children()+'**\n\n';
    default:return children();
   }
  }
  return node(doc.body).replace(/\n{3,}/g,'\n\n').trim()+'\n';
 }
 async function fingerprint(records, subtle=root.crypto?.subtle) {
  const hash=async s=>Array.from(new Uint8Array(await subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
  for(const p of records)for(const s of p.sections){
   try {if(!subtle)throw Error('WebCrypto unavailable');s.beforeHash=await hash(s.before.join('\n'));s.afterHash=equal(s.before,s.after)?s.beforeHash:await hash(s.after.join('\n'));}
   catch(error){s.beforeHash=s.afterHash='Unavailable — browser could not compute SHA-256';}
  }
  return records;
 }
 root.DraftChangeList={units,equal,changes,compareSection,resetCache,pageRecord,render,markdown,fingerprint,locator};
})(globalThis);
