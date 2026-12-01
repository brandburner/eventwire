/* Convert the same change-request document to native Word content, entirely locally. */
(function(root){
 'use strict';
 async function build(html){
  const {Document,Packer,Paragraph,TextRun,ExternalHyperlink,Table,TableRow,TableCell,WidthType,HeadingLevel,LevelFormat,AlignmentType,ShadingType,Footer,PageNumber,BorderStyle}=root.docx;
  const numbering=[];let guideCount=0;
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
  function blocks(parent,depth=0,width=9360,context={}){
   if(parent.classList?.contains('wording'))context={...context,wording:true,paragraph:{shading:{type:ShadingType.CLEAR,fill:parent.classList.contains('replacement')?'EEF5F4':'F4F5F5'},indent:{left:180,right:180}}};
   const para=(nodes,options={},runStyle={})=>paragraph(nodes,{...context.paragraph,...options},runStyle);
   const out=[];let inline=[];
   const flush=()=>{if(inline.some(n=>n.textContent.trim()||n.nodeName==='BR'))out.push(para(inline));inline=[];};
   for(const n of parent.childNodes){
    if(n.nodeType===3||['A','SPAN','STRONG','B','EM','I','ABBR','BR'].includes(n.tagName)){inline.push(n);continue;}
    flush();
    if(/^H[1-4]$/.test(n.tagName))out.push(para([...n.childNodes],context.wording?{keepNext:true,spacing:{before:180,after:100}}:{heading:HeadingLevel['HEADING_'+n.tagName[1]],keepNext:true,pageBreakBefore:n.parentElement.classList.contains('guide')&&guideCount++>0},{...(context.wording?{bold:true,size:({H1:32,H2:28,H3:24,H4:22})[n.tagName]}:{})}));
    else if(n.tagName==='P'){
     const label=n.classList.contains('label'),small=['subtitle','page-link','location'].some(c=>n.classList.contains(c));
     out.push(para([...n.childNodes],{keepNext:label||n.classList.contains('page-link'),...(n.classList.contains('notice')?{shading:{type:ShadingType.CLEAR,fill:'F0F4F4'},spacing:{before:160,after:240}}:{}),...(label?{spacing:{before:200,after:80}}:{})},{bold:label,...(small?{size:19,color:'52666F'}:{})}));
    }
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
      const itemFlush=()=>{if(pending.length){chunks.push(para(pending,first?{numbering:{reference,level:0},indent:{left:360*(depth+1)+(context.wording?180:0),hanging:240,right:context.wording?180:0}}:{indent:{left:360*(depth+1)+(context.wording?180:0),right:context.wording?180:0}}));pending=[];first=false;}};
      for(const child of li.childNodes){
       if(child.nodeType===1&&['UL','OL','TABLE'].includes(child.tagName)){itemFlush();const wrap=document.createElement('div');wrap.appendChild(child.cloneNode(true));chunks.push(...blocks(wrap,depth+1,width,context));}
       else if(child.nodeType===1&&['P','DIV'].includes(child.tagName)){itemFlush();pending=[...child.childNodes];itemFlush();}
       else pending.push(child);
      }
      itemFlush();out.push(...chunks);
     }
    }else if(n.tagName==='TABLE'){
     const rows=Array.from(n.rows),columns=Math.max(1,...rows.map(row=>Array.from(row.cells,c=>c.colSpan).reduce((a,b)=>a+b,0))),colWidth=Math.floor(width/columns);
     if(n.caption)out.push(para([...n.caption.childNodes],{keepNext:true}));
     out.push(new Table({width:{size:colWidth*columns,type:WidthType.DXA},columnWidths:Array(columns).fill(colWidth),rows:rows.map(row=>new TableRow({tableHeader:row.parentElement.tagName==='THEAD',children:Array.from(row.cells,cell=>{const content=blocks(cell,depth,colWidth*cell.colSpan-200,context);return new TableCell({width:{size:colWidth*cell.colSpan,type:WidthType.DXA},columnSpan:cell.colSpan,rowSpan:cell.rowSpan,shading:cell.tagName==='TH'?{type:ShadingType.CLEAR,fill:'F3F6F6'}:undefined,margins:{top:100,bottom:100,left:100,right:100},children:content.length?content:[new Paragraph('')]});})}))}));
     out.push(new Paragraph(''));
    }else if(n.tagName==='SUMMARY')out.push(para([...n.childNodes],{keepNext:true}));
    else out.push(...blocks(n,depth,width,context));
   }
   flush();return out;
  }
  const body=new DOMParser().parseFromString(html,'text/html').body;
  const children=blocks(body);
  const heading=(id,name,size,color,before)=>({id,name,basedOn:'Normal',next:'Normal',quickFormat:true,run:{font:'Arial',size,bold:true,color},paragraph:{keepNext:true,spacing:{before,after:140},outlineLevel:Number(id.slice(-1))-1}});
  const doc=new Document({title:'Content change request',description:'Proposed page edits for publishing-team review.',creator:'MWP Content review',styles:{default:{document:{run:{font:'Arial',size:22,color:'172B35'},paragraph:{spacing:{after:140,line:276},widowControl:true}}},paragraphStyles:[heading('Heading1','Heading 1',56,'172B35',0),heading('Heading2','Heading 2',38,'172B35',360),heading('Heading3','Heading 3',28,'172B35',280),heading('Heading4','Heading 4',24,'005E63',280)]},numbering:{config:numbering},sections:[{properties:{page:{size:{width:11906,height:16838},margin:{top:1273,bottom:1273,left:1273,right:1273}}},footers:{default:new Footer({children:[new Paragraph({alignment:AlignmentType.RIGHT,border:{top:{color:'CCD6D9',style:BorderStyle.SINGLE,size:4,space:8}},children:[new TextRun({text:'Content change request  ·  ',size:18,color:'52666F'}),new TextRun({children:[PageNumber.CURRENT],size:18,color:'52666F'})]})]})},children}]});
  return Packer.toBlob(doc);
 }
 root.DraftChangeWord={build};
})(globalThis);
