/* Deterministic change requests: captured content -> effective reviewer draft. */
(function (root) {
 'use strict';
 const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function units(html, clean) {
  const body = clean.body ? clean.body(html) : new DOMParser().parseFromString(clean(html), 'text/html').body;
  const result=[];let inline=[];
  const flush=()=>{if(inline.some(n=>n.textContent.trim()||n.nodeName==='BR'))result.push('<p>'+inline.map(n=>n.nodeType===3?esc(n.textContent):n.outerHTML).join('')+'</p>');inline=[];};
  // Layout wrappers (including GOV.UK's govspeak div) are not editing units.
  // Keep semantic structures such as lists, tables and quotations intact.
  const visit=nodes=>{for(const n of nodes){
   if(n.nodeType===8)continue;
   if(n.nodeType===3||['A','SPAN','STRONG','B','EM','I','ABBR','BR'].includes(n.nodeName)){inline.push(n);continue;}
   flush();
   if(n.nodeName==='DIV'){visit(n.childNodes);flush();}
   else if(n.outerHTML)result.push(n.outerHTML);
  }};
  visit(body.childNodes);flush();return result;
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
  const date=new Date(generated),prepared=Number.isNaN(date.getTime())?generated:date.toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
  const publication=value=>/^\d{4}-\d{2}-\d{2}$/.test(value)?new Date(value+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}):value;
  let number=0;
  const body='<h1>Content change request</h1><p class="subtitle">'+records.length+' guide'+(records.length===1?'':'s')+' · '+total+' change'+(total===1?'':'s')+' · Prepared '+esc(prepared)+'</p><p class="notice"><strong>For review before publication.</strong> Confirm the wording and timing before submitting. Check that the existing wording below still matches the live page.</p>'+(records.length>1?'<h2>Pages in this request</h2><ul>'+records.map(p=>'<li><a href="'+esc(p.url)+'">'+esc(p.title)+'</a></li>').join('')+'</ul>':'')+records.map(p=>{
   const changed=p.sections.filter(s=>s.changes.length);
   return '<section class="guide"><h2>'+esc(p.title)+'</h2><p class="page-link"><a href="'+esc(p.url)+'">'+esc(p.url)+'</a></p><p><strong>Proposed publication:</strong> '+esc(publication(p.publicationDate))+'</p>'+(p.blockers.length?'<p class="notice"><strong>Publication checks outstanding:</strong> '+p.blockers.length+' check'+(p.blockers.length===1?'':'s')+' to resolve in the review tool before submitting.</p>':'')+(!changed.length?'<p>No wording changes in this request.</p>':'')+changed.map(s=>'<section class="chapter"><h3>'+esc(s.title)+'</h3>'+(s.url!==p.url?'<p class="page-link"><a href="'+esc(s.url)+'">'+esc(s.url)+'</a></p>':'')+s.changes.map(c=>'<article class="change"><h4>Change '+(++number)+' — '+(c.wholeChapter?'Replace the whole chapter':c.action==='Replace'?'Replace wording':c.action==='Delete'?'Remove wording':'Add wording')+'</h4>'+(c.previous?'<p class="location"><strong>After:</strong> '+esc(text(c.previous))+'</p>':'')+(c.next?'<p class="location"><strong>Before:</strong> '+esc(text(c.next))+'</p>':'')+(!c.before.length&&!c.previous?'<p>At the start of the chapter.</p>':'')+(c.before.length?'<p class="label">Existing wording</p><div class="wording existing">'+fragment(c.before.join('\n'))+'</div>':'')+(c.after.length?'<p class="label">'+(c.before.length?'Replace with':'Add')+'</p><div class="wording replacement">'+fragment(c.after.join('\n'))+'</div>':'<p><strong>Delete this wording without replacement.</strong></p>')+'<p class="label">Reason</p><p>'+esc(c.reason||'To be added before submitting.')+'</p></article>').join('')+'</section>').join('')+'</section>';
  }).join('');
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Content change request</title><style>body{font:16px/1.55 Arial,sans-serif;color:#172b35;max-width:75ch;margin:40px auto;padding:0 24px}h1,h2,h3,h4{line-height:1.25}h1{font-size:32px}h2{margin-top:40px}h3{margin-top:28px}h4{color:#005e63}.subtitle,.page-link,.location{font-size:14px}.subtitle{color:#52666f}.notice{background:#f3f6f6;padding:16px}.change{margin:28px 0;padding-top:16px;border-top:1px solid #ccd6d9}.label{font-weight:bold;margin:20px 0 8px}.wording{border-left:3px solid #ccd6d9;background:#f5f7f7;padding:16px}.replacement{border-color:#005e63}.wording>:first-child{margin-top:0}.wording>:last-child{margin-bottom:0}a{color:#005e63}.links{font-size:13px;overflow-wrap:anywhere}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccd6d9;padding:12px}li{margin:6px 0}p{overflow-wrap:anywhere}@media print{body{margin:0;max-width:none;font-size:11pt}.guide~.guide{break-before:page}h2,h3,h4,.label{break-after:avoid}a{color:inherit}}</style></head><body>'+body+'</body></html>';
 }
 function markdown(html) {
  const doc=new DOMParser().parseFromString(html,'text/html');
  const inline=s=>s.replace(/([\\`*_[\]<>])/g,'\\$1');
  function node(n,depth=0){
   if(n.nodeType===3)return inline(n.textContent);
   const children=()=>Array.from(n.childNodes,x=>node(x,depth)).join('');
   switch(n.tagName){
    case 'H1':case 'H2':case 'H3':case 'H4':return '\n\n'+'#'.repeat(Number(n.tagName[1]))+' '+children()+'\n\n';
    case 'DIV':return n.classList.contains('wording')?'\n\n'+children().trim().split('\n').map(line=>'> '+line).join('\n')+'\n\n':children();
    case 'P':return '\n\n'+(n.classList.contains('label')?'**'+children()+'**':children())+'\n\n';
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
