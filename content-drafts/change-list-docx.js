/* Convert the same change-request document to native Word content, entirely locally. */
(function(root){
 'use strict';
 async function build(html){
  const {Document,Packer,Paragraph,TextRun,ExternalHyperlink,Table,TableRow,TableCell,WidthType,HeadingLevel,LevelFormat,AlignmentType,ShadingType}=root.docx;
  const numbering=[];
  function runs(node,style={}){
   if(node.nodeType===3)return [new TextRun({...style,text:node.textContent.replace(/\s+/g,' ')})];
   if(node.tagName==='BR')return [new TextRun({...style,break:1})];
   const next={...style};
   if(['STRONG','B'].includes(node.tagName))next.bold=true;
   if(['EM','I'].includes(node.tagName))next.italics=true;
   const children=Array.from(node.childNodes,n=>runs(n,next)).flat();
   if(node.tagName==='A'&&/^(?:https?:\/\/|mailto:|tel:)/i.test(node.getAttribute('href')||''))return [new ExternalHyperlink({link:node.getAttribute('href'),children:Array.from(node.childNodes,n=>runs(n,{...next,style:'Hyperlink'})).flat()})];
   return children;
  }
  function paragraph(nodes,options={},runStyle={}){return new Paragraph({spacing:{after:140,line:276},...options,children:nodes.flatMap(n=>runs(n,runStyle))});}
  function blocks(parent,depth=0,width=9360){
   const out=[];let inline=[];
   const flush=()=>{if(inline.some(n=>n.textContent.trim()||n.nodeName==='BR'))out.push(paragraph(inline));inline=[];};
   for(const n of parent.childNodes){
    if(n.nodeType===3||['A','SPAN','STRONG','B','EM','I','ABBR','BR'].includes(n.tagName)){inline.push(n);continue;}
    flush();
    if(/^H[1-4]$/.test(n.tagName))out.push(paragraph([...n.childNodes],{heading:HeadingLevel['HEADING_'+n.tagName[1]],keepNext:true,spacing:{before:280,after:140}}));
    else if(n.tagName==='P')out.push(paragraph([...n.childNodes],{keepNext:n.classList.contains('label')},{bold:n.classList.contains('label')}));
    else if(['UL','OL'].includes(n.tagName)){
     const ordered=n.tagName==='OL',step=n.hasAttribute('reversed')?-1:1;
     let counter=n.hasAttribute('start')?Number(n.getAttribute('start')):(step<0?n.children.length:1);
     const format=ordered?({'a':LevelFormat.LOWER_LETTER,'A':LevelFormat.UPPER_LETTER,'i':LevelFormat.LOWER_ROMAN,'I':LevelFormat.UPPER_ROMAN}[n.getAttribute('type')]||LevelFormat.DECIMAL):LevelFormat.BULLET;
     for(const li of n.children){
      if(ordered&&li.hasAttribute('value'))counter=Number(li.getAttribute('value'));
      const reference='list-'+numbering.length;
      numbering.push({reference,levels:[{level:0,format,text:ordered?'%1.':'•',start:ordered?counter:1,alignment:AlignmentType.LEFT,style:{paragraph:{indent:{left:360*(depth+1),hanging:240}}}}]});
      counter+=step;
      const chunks=[];let pending=[];let first=true;
      const itemFlush=()=>{if(pending.length){chunks.push(paragraph(pending,first?{numbering:{reference,level:0}}:{indent:{left:360*(depth+1)}}));pending=[];first=false;}};
      for(const child of li.childNodes){
       if(child.nodeType===1&&['UL','OL','TABLE'].includes(child.tagName)){itemFlush();const wrap=document.createElement('div');wrap.appendChild(child.cloneNode(true));chunks.push(...blocks(wrap,depth+1,width));}
       else if(child.nodeType===1&&['P','DIV'].includes(child.tagName)){itemFlush();pending=[...child.childNodes];itemFlush();}
       else pending.push(child);
      }
      itemFlush();out.push(...chunks);
     }
    }else if(n.tagName==='TABLE'){
     const rows=Array.from(n.rows),columns=Math.max(1,...rows.map(row=>Array.from(row.cells,c=>c.colSpan).reduce((a,b)=>a+b,0))),colWidth=Math.floor(width/columns);
     if(n.caption)out.push(paragraph([...n.caption.childNodes],{keepNext:true}));
     out.push(new Table({width:{size:colWidth*columns,type:WidthType.DXA},columnWidths:Array(columns).fill(colWidth),rows:rows.map(row=>new TableRow({tableHeader:row.parentElement.tagName==='THEAD',children:Array.from(row.cells,cell=>{const content=blocks(cell,depth,colWidth*cell.colSpan-200);return new TableCell({width:{size:colWidth*cell.colSpan,type:WidthType.DXA},columnSpan:cell.colSpan,rowSpan:cell.rowSpan,shading:cell.tagName==='TH'?{type:ShadingType.CLEAR,fill:'F3F6F6'}:undefined,margins:{top:100,bottom:100,left:100,right:100},children:content.length?content:[new Paragraph('')]});})}))}));
     out.push(new Paragraph(''));
    }else if(n.tagName==='SUMMARY')out.push(paragraph([...n.childNodes],{keepNext:true}));
    else out.push(...blocks(n,depth,width));
   }
   flush();return out;
  }
  const body=new DOMParser().parseFromString(html,'text/html').body;
  const children=blocks(body);
  const doc=new Document({title:'Content change request',description:'Captured source compared with the current review draft. Not publication approval.',creator:'MWP Content review',styles:{default:{document:{run:{font:'Arial',size:22},paragraph:{spacing:{after:140,line:276}}}}},numbering:{config:numbering},sections:[{properties:{page:{size:{width:11906,height:16838},margin:{top:1273,bottom:1273,left:1273,right:1273}}},children}]});
  return Packer.toBlob(doc);
 }
 root.DraftChangeWord={build};
})(globalThis);
