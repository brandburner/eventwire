'use strict';
function changeListRecord(p) {
 const st=saved[p.id]||{edits:{}};
 return DraftChangeList.pageRecord(p,st,s=>draftFor(s,p,st),clean);
}
function updateChangeListScope() {
 const count=queueSelection().length;
 $('changeListScope').options[1].textContent='Guides in the filtered list ('+count+')';
 $('changeListScopeNote').textContent=$('changeListScope').value==='filtered'?count+' guides will be included, with all their chapters. Review the page filters before downloading.':'Only '+current().title+' will be included, with all its chapters.';
}
function renderChangeListPanel() {
 updateChangeListScope();
 let record;
 try {record=changeListRecord(current());}
 catch(error){$('changeListReasons').textContent='Cannot prepare this guide: '+error.message;return;}
 const openKeys=new Set(Array.from($('changeListReasons').querySelectorAll('details[open]'),el=>el.dataset.reasonKey));
 const changes=record.sections.flatMap(s=>s.changes.map(c=>({s,c})));
 $('changeListReasons').innerHTML='<h3>Reasons for changes in this guide</h3><p>'+changes.length+' change(s). Reasons are optional while preparing the request. Missing reasons are marked in the download; your private review notes are not included.</p>'+changes.map(({s,c},i)=>'<details class="change-list-reason"><summary>'+escape(s.title)+' · '+c.action+' · '+escape(DraftChangeList.locator(c))+'</summary><div class="change-list-wording"><h4>Change</h4>'+(c.before.length?c.before.join(''):'<p>Addition — no existing wording.</p>')+'<h4>To</h4>'+(c.after.length?c.after.join(''):'<p>Delete without replacement.</p>')+'</div><label for="changeReason'+i+'">Reason for this change</label><textarea id="changeReason'+i+'" data-change-reason="'+i+'" rows="3" placeholder="Explain why the publishing team should make this edit">'+escape(c.reason)+'</textarea></details>').join('');
 $('changeListReasons').querySelectorAll('details').forEach((el,i)=>{el.dataset.reasonKey=changes[i].c.key;el.open=openKeys.has(el.dataset.reasonKey)});
 document.querySelectorAll('[data-change-reason]').forEach(el=>el.oninput=()=>{
  const st=state();st.changeReasons=st.changeReasons||{};
  const key=changes[Number(el.dataset.changeReason)].c.key;
  if(el.value)st.changeReasons[key]=el.value;else delete st.changeReasons[key];
  persist();
 });
}
async function downloadChangeList(format) {
 const buttons=[$('downloadChangeList'),$('downloadChangeMarkdown')];
 buttons.forEach(b=>b.disabled=true);
 try {
  // Snapshot before asynchronous hashing; later edits cannot change this export.
  const records=($('changeListScope').value==='filtered'?queueSelection().map(i=>pages[i]):[current()]).map(changeListRecord);
  if(!records.length)throw Error('No guides match the filters. Clear a filter or choose this guide.');
  $('changeListStatus').textContent='Preparing change list…';
  await DraftChangeList.fingerprint(records);
  const html=DraftChangeList.render(records), content=format==='md'?DraftChangeList.markdown(html):html;
  const blob=format==='docx'?await DraftChangeWord.build(html):new Blob([content],{type:format==='md'?'text/markdown;charset=utf-8':'text/html;charset=utf-8'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;a.download=(records.length===1?records[0].id:'mwp-guides')+'-change-list.'+format;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  const count=records.reduce((n,p)=>n+p.sections.reduce((m,s)=>m+s.changes.length,0),0);
  $('changeListStatus').textContent='Downloaded '+count+' change(s) across '+records.length+' guide(s). Check the reasons and publication checks before sending.';
 } catch(error) {$('changeListStatus').textContent='Could not prepare the change list. '+error.message;}
 finally {buttons.forEach(b=>b.disabled=false);}
}
$('changeListScope').onchange=updateChangeListScope;
$('downloadChangeList').onclick=()=>downloadChangeList('docx');
$('downloadChangeMarkdown').onclick=()=>downloadChangeList('md');
