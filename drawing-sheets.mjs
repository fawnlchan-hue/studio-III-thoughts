const paperSizes = {
  letter:[215.9,279.4], tabloid:[279.4,431.8], legal:[215.9,355.6],
  'arch-c':[457.2,609.6], 'arch-d':[609.6,914.4], 'arch-e':[914.4,1219.2],
  A5:[148,210], A4:[210,297], A3:[297,420], A2:[420,594], A1:[594,841], A0:[841,1189],
};
const paperLabels = {letter:'Letter · 8.5 × 11 in',tabloid:'Tabloid · 11 × 17 in',legal:'Legal · 8.5 × 14 in',
  'arch-c':'ARCH C · 18 × 24 in','arch-d':'ARCH D · 24 × 36 in','arch-e':'ARCH E · 36 × 48 in'};
const metricScales = [1,2,5,10,20,25,50,75,100,125,150,200,250,300,400,500,750,1000,1250,1500,2000,2500,5000,10000];
const archScales = [[384,'1/32'],[192,'1/16'],[128,'3/32'],[96,'1/8'],[64,'3/16'],[48,'1/4'],[32,'3/8'],[24,'1/2'],[16,'3/4'],[12,'1'],[8,'1 1/2'],[4,'3']];
export const sheetLayers = {
  study:'Generated masses & merges', landmarks:'Landmark models', massing:'Maya massing', detail:'Maya details',
  parcels:'Colored cell boundaries', network:'Source paths', routes:'Study routes', terrain:'Terrain & river', context:'Existing buildings',
};
const defaults={
  view:'plan', side:'south', scope:'project', paper:'A3', orientation:'landscape', scale:'fit', customScale:200,
  cut:0, planCut:false, occlusion:true, hidden:false, poche:'solid',
  edge:.18, outline:.36, cutPen:.55, pen:'#352337', cutInk:'#57384d', panX:0, panY:0,
  title:'West Village', number:'A-01', layers:{study:true,landmarks:true,massing:true,detail:true,parcels:true,network:true,routes:true},
};
const choices={
  view:{plan:'Plan',section:'Section',elevation:'Elevation',axo:'Axonometric'},
  side:{south:'From south (+Z)',north:'From north (−Z)',east:'From east (+X)',west:'From west (−X)'},
  scope:{project:'Project area',site:'Full site'},
  paper:Object.fromEntries(Object.keys(paperSizes).map(k=>[k,paperLabels[k]??k])),
  orientation:{landscape:'Landscape',portrait:'Portrait'},
  scale:{fit:'Fit to sheet',custom:'Custom ratio',
    ...Object.fromEntries(metricScales.map(ratio=>['metric-'+ratio,'1:'+ratio])),
    ...Object.fromEntries(archScales.map(([ratio,label])=>['arch-'+ratio,label+'" = 1′–0″'])),
    ...Object.fromEntries([10,20,30,40,50,60,80,100,200,500].map(feet=>['engineering-'+feet*12,'1″ = '+feet+'′'])),
  },
  poche:{solid:'Solid cut fill',hatch:'Hatched cut fill',none:'Cut outlines only'},
};
const fields={
  view:'Projection', side:'Viewing direction', scope:'Framing', cut:'Cut position (m)', planCut:'Cut plan at the specified height',
  occlusion:'Remove hidden lines', hidden:'Show hidden lines dashed', poche:'Cut treatment',
  paper:'Paper', orientation:'Orientation', scale:'Scale', customScale:'Custom scale denominator (1:n)', title:'Drawing title', number:'Sheet number',
  edge:'Object lineweight (mm)',outline:'Outline lineweight (mm)',cutPen:'Cut lineweight (mm)',
  pen:'Drawing ink',cutInk:'Cut ink',
};
const key='mega-fawna.sheets.v1', svgNS='http://www.w3.org/2000/svg';
const n=value=>Number(value.toFixed(3));
const options=data=>Object.entries(data).map(([value,label])=>new Option(label,value));

function load(){
  let source;
  try{source=JSON.parse(localStorage.getItem(key));}catch{}
  const current={...defaults,...source?.current,layers:{...defaults.layers,...source?.current?.layers}};
  if (/^\d+$/.test(current.scale)) current.scale='metric-'+current.scale;
  if (!Object.hasOwn(choices.scale,current.scale)) current.scale='fit';
  return {current,
    saved:source?.saved&&typeof source.saved==='object'?source.saved:{}};
}
function save(state){try{localStorage.setItem(key,JSON.stringify(state));}catch{}}
function element(tag, attributes={}, text){
  const node=document.createElementNS(svgNS,tag);
  for(const [key,value] of Object.entries(attributes))node.setAttribute(key,value);
  if(text!==undefined)node.textContent=text;
  return node;
}
function download(body,filename,type){
  const link=Object.assign(document.createElement('a'),{href:URL.createObjectURL(new Blob([body],{type})),download:filename});
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1200);
}

function layout(drawing,spec){
  const [short,long]=paperSizes[spec.paper];
  const [w,h]=spec.orientation==='landscape'?[long,short]:[short,long];
  const [left,top,right,bottom]=drawing.bounds;
  const box={x:12,y:12,w:w-24,h:h-33};
  const fit=Math.min(box.w/Math.max(1,right-left),box.h/Math.max(1,bottom-top))*.95;
  const denominator=spec.scale==='custom'?spec.customScale:Number(String(spec.scale).split('-').at(-1));
  const unit=spec.scale==='fit'?fit:1000/denominator;
  const center=[box.x+box.w/2+spec.panX,box.y+box.h/2+spec.panY];
  const map=([x,y])=>[n(center[0]+(x-(left+right)/2)*unit),n(center[1]+(y-(top+bottom)/2)*unit)];
  return {w,h,box,map,scale:spec.scale==='fit'?'Fit · approx. 1:'+Math.round(1000/unit):spec.scale==='custom'?'1:'+denominator:choices.scale[spec.scale]};
}
function stroke(role,spec){
  if(role==='cut')return {ink:spec.cutInk,width:spec.cutPen};
  if(role==='hidden')return {ink:spec.pen,width:Math.min(.14,spec.edge),dash:[2,1.5]};
  return {ink:spec.pen,width:role==='outline'?spec.outline:spec.edge};
}
const pointsPath=points=>points.map(([x,y],i)=>(i?'L':'M')+x+' '+y).join('');
function sheetSvg(drawing,spec){
  const l=layout(drawing,spec);
  const svg=element('svg',{xmlns:svgNS,width:l.w+'mm',height:l.h+'mm',viewBox:'0 0 '+l.w+' '+l.h,role:'img','aria-label':'Architectural drawing sheet'});
  const defs=element('defs');
  const clip=element('clipPath',{id:'drawing-paper-clip'});
  clip.append(element('rect',{x:l.box.x,y:l.box.y,width:l.box.w,height:l.box.h}));
  const hatch=element('pattern',{id:'drawing-cut-hatch',width:2,height:2,patternUnits:'userSpaceOnUse',patternTransform:'rotate(45)'});
  hatch.append(element('path',{d:'M0 0V2',stroke:spec.cutInk,'stroke-width':.3}));
  defs.append(clip,hatch);svg.append(defs,element('rect',{width:l.w,height:l.h,fill:'#fffefa'}));
  const viewport=element('g',{'clip-path':'url(#drawing-paper-clip)'});
  if(spec.poche!=='none')for(const part of drawing.fills){
    viewport.append(element('path',{d:part.map(loop=>pointsPath(loop.map(l.map))+'Z').join(''),
      fill:spec.poche==='hatch'?'url(#drawing-cut-hatch)':spec.cutInk,'fill-rule':'evenodd'}));
  }
  const layers=new Map();
  for(const item of drawing.paths){
    const key=item.group+':'+item.role;
    if(!layers.has(key))layers.set(key,{...item,segments:[]});
    layers.get(key).segments.push(pointsPath([l.map(item.a),l.map(item.b)]));
  }
  for(const {group,role,segments} of layers.values()){
    const style=stroke(role,spec);
    const layer=element('g',{'data-layer':group+'-'+role,fill:'none',stroke:style.ink,'stroke-width':style.width,'stroke-linecap':'round'});
    if(style.dash)layer.setAttribute('stroke-dasharray',style.dash.join(' '));
    layer.append(element('title',{},(sheetLayers[group]??'Section cuts')+' · '+role),element('path',{d:segments.join('')}));
    viewport.append(layer);
  }
  const ink={fill:spec.pen,'font-family':'Arial, sans-serif'};
  svg.append(viewport,element('rect',{x:l.box.x,y:l.box.y,width:l.box.w,height:l.box.h,fill:'none',stroke:'#ac9a97','stroke-width':.22}),
    element('text',{...ink,x:12,y:l.h-14,'font-size':5},spec.title||'Untitled drawing'),
    element('text',{...ink,x:12,y:l.h-8,'font-size':3.15},choices.view[spec.view]+'  |  '+l.scale),
    element('text',{...ink,x:l.w-12,y:l.h-14,'text-anchor':'end','font-size':4.2},spec.number),
    element('text',{...ink,x:l.w-12,y:l.h-8,'text-anchor':'end','font-size':3},'Mega Fawna’s Studio III'));
  return svg;
}

function pdf(drawing,spec){
  const l=layout(drawing,spec),pt=72/25.4;
  const x=number=>n(number*pt),y=number=>n((l.h-number)*pt);
  const coord=([a,b])=>x(a)+' '+y(b);
  const rgb=color=>color.slice(1).match(/../g).map(value=>n(parseInt(value,16)/255)).join(' ');
  const line=(a,b)=>coord(a)+' m '+coord(b)+' l';
  const text=(a,b,size,word)=>{
    const safe=word.replace(/[^\x20-\x7e]/g,'-').replace(/[\\()]/g,'\\$&');
    return 'BT /F1 '+x(size)+' Tf '+coord([a,b])+' Td ('+safe+') Tj ET';
  };
  const b=l.box;
  const drawingClip=x(b.x)+' '+y(b.y+b.h)+' '+x(b.w)+' '+x(b.h)+' re';
  const content=['q',drawingClip+' W n','1 J 1 j'];
  if(spec.poche!=='none')for(const piece of drawing.fills){
    const fill=piece.map(loop=>loop.map((point,i)=>coord(l.map(point))+(i?' l':' m')).join(' ')+' h').join(' ');
    if(spec.poche==='solid')content.push(rgb(spec.cutInk)+' rg',fill+' f*');
    else {
      content.push('q '+fill+' W* n',rgb(spec.cutInk)+' RG '+x(.3)+' w');
      for(let a=-l.h;a<l.w;a+=2.5)content.push(line([a,l.h],[a+l.h,0])+' S');
      content.push('Q');
    }
  }
  let active='';
  for(const {a,b,role} of drawing.paths){
    if(active!==role){
      const style=stroke(role,spec);
      content.push(rgb(style.ink)+' RG '+x(style.width)+' w',
        style.dash?'['+style.dash.map(x).join(' ')+'] 0 d':'[] 0 d');
      active=role;
    }
    content.push(line(l.map(a),l.map(b))+' S');
  }
  content.push('Q',rgb(spec.pen)+' rg '+rgb('#ac9a97')+' RG '+x(.22)+' w',drawingClip+' S',
    text(12,l.h-14,5,spec.title||'Untitled drawing'),text(12,l.h-8,3.15,choices.view[spec.view]+' | '+l.scale),
    text(l.w-55,l.h-14,4,spec.number),text(l.w-55,l.h-8,3,'Mega Fawna Studio III'));
  const stream=content.join('\n');
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+x(l.w)+' '+x(l.h)+'] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    '<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let file='%PDF-1.4\n';
  const offsets=[0];
  for(const [i,object] of objects.entries()){offsets.push(file.length);file+=(i+1)+' 0 obj\n'+object+'\nendobj\n';}
  const start=file.length;
  file+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('');
  return file+'trailer\n<< /Root 1 0 R /Size '+offsets.length+' >>\nstartxref\n'+start+'\n%%EOF\n';
}

export function mountSheets(stage, controls, snapshot){
  const settings=load(), inputs={}, layerInputs={};
  const status=document.createElement('p');
  status.className='hint'; status.setAttribute('role','status');
  let drawing, pending=0, timer, dragging;
  const workerUrl=new URL('./sheet-geometry.mjs',import.meta.url);
  workerUrl.search=new URL(import.meta.url).search;
  const worker=new Worker(workerUrl,{type:'module'});
  const draw=()=>{if(drawing)stage.replaceChildren(sheetSvg(drawing,settings.current));};
  function project(){
    clearTimeout(timer);
    const id=++pending;
    status.textContent='Projecting model edges…';
    svgButton.disabled=pdfButton.disabled=true;
    timer=setTimeout(()=>{
      const spec=structuredClone(settings.current);
      try{worker.postMessage({id,spec,meshes:snapshot(spec)});}
      catch(error){status.textContent=error.message;}
    },85);
  }
  worker.onmessage=({data})=>{
    if(data.id!==pending)return;
    if(data.error){status.textContent=data.error;return;}
    drawing=data.result; draw();
    svgButton.disabled=pdfButton.disabled=!drawing.paths.length;
    status.textContent=drawing.paths.length?layout(drawing,settings.current).scale+' · '+drawing.paths.length.toLocaleString()+' projected segments':'No geometry in this view. Check the cut position and layers.';
  };
  worker.onerror=()=>{status.textContent='The drawing geometry could not be computed.';};
  function persist(reproject){save(settings); if(reproject)project();else draw();}
  function showGroup(title,keys,open){
    const group=document.createElement('details');
    group.open=open; const summary=document.createElement('summary');
    summary.textContent=title; group.append(summary);
    for(const name of keys){
      const label=document.createElement('label');
      const value=defaults[name];
      const control=choices[name]?document.createElement('select'):document.createElement('input');
      control.id='sheet-'+name;
      if(name==='scale'){
        const groups={metric:'Ratio scales',arch:'Architectural (inches / foot)',engineering:'Engineering (feet / inch)'};
        control.append(new Option(choices.scale.fit,'fit'),new Option(choices.scale.custom,'custom'));
        for(const [prefix,groupLabel] of Object.entries(groups)){
          const group=Object.assign(document.createElement('optgroup'),{label:groupLabel});
          for(const [id,text] of Object.entries(choices.scale))if(id.startsWith(prefix+'-'))group.append(new Option(text,id));
          control.append(group);
        }
      } else if(choices[name])control.append(...options(choices[name]));
      else if(typeof value==='boolean')control.type='checkbox';
      else if(typeof value==='number')Object.assign(control,{type:'number',step:name==='customScale'?'1':name==='cut'?'.25':'.01',min:name==='cut'?-1500:name==='customScale'?1:.05,max:name==='cut'?1500:name==='customScale'?20000:3});
      else {control.type=name==='pen'||name==='cutInk'?'color':'text';if(control.type==='text')control.maxLength=90;}
      label.htmlFor=control.id;
      label.textContent=fields[name];
      if(control.type==='checkbox'){label.className='check';label.prepend(control);group.append(label);}
      else group.append(label,control);
      control.addEventListener('change',()=>{
        settings.current[name]=control.type==='checkbox'?control.checked:control.type==='number'?
          Math.max(Number(control.min),Math.min(Number(control.max),control.valueAsNumber||defaults[name])):control.value;
        syncInputs();
        persist(['view','side','scope','cut','planCut','occlusion','hidden'].includes(name));
      });
      inputs[name]=control;
    }
    controls.append(group);
  }
  function syncInputs(){
    for(const [name,control] of Object.entries(inputs)){
      if(control.type==='checkbox')control.checked=settings.current[name];
      else control.value=settings.current[name];
    }
    for(const [name,control] of Object.entries(layerInputs))control.checked=Boolean(settings.current.layers[name]);
    inputs.side.disabled=!['section','elevation'].includes(settings.current.view);
    inputs.planCut.disabled=settings.current.view!=='plan';
    inputs.cut.disabled=settings.current.view!=='section'&&!(settings.current.view==='plan'&&settings.current.planCut);
    inputs.hidden.disabled=!settings.current.occlusion;
    inputs.customScale.disabled=settings.current.scale!=='custom';
  }
  const title=document.createElement('h2');title.textContent='Drawing sheets';controls.append(title);
  showGroup('Projection',['view','side','scope','planCut','cut','occlusion','hidden'],true);
  showGroup('Paper & scale',['paper','orientation','scale','customScale','title','number'],true);
  showGroup('Pens & section fill',['edge','outline','cutPen','poche','pen','cutInk'],false);
  const layers=document.createElement('details');
  const label=document.createElement('summary');label.textContent='Drawing layers';layers.append(label);
  for(const [id,name] of Object.entries(sheetLayers)){
    const row=document.createElement('label'), control=Object.assign(document.createElement('input'),{type:'checkbox'});
    row.className='check';row.append(control,name);layers.append(row);layerInputs[id]=control;
    control.addEventListener('change',()=>{settings.current.layers[id]=control.checked;persist(true);});
  }
  controls.append(layers);
  const savedPanel=document.createElement('details');const summary=document.createElement('summary');
  summary.textContent='Named sheets';savedPanel.append(summary);
  const savedName=Object.assign(document.createElement('input'),{type:'text',placeholder:'Sheet name',maxLength:80});
  savedName.setAttribute('aria-label','Sheet name');
  const savedList=document.createElement('select');
  savedList.setAttribute('aria-label','Saved sheets');
  function updateList(selected){
    savedList.replaceChildren(new Option('Choose a saved sheet',''),...Object.keys(settings.saved).sort().map(name=>new Option(name,name)));
    if(selected)savedList.value=selected;
  }
  const button=(text,click)=>{const el=Object.assign(document.createElement('button'),{type:'button',textContent:text});el.addEventListener('click',click);return el;};
  const savedActions=document.createElement('div');savedActions.className='actions';
  savedActions.append(button('Save sheet',()=>{
    const name=savedName.value.trim();if(!name){savedName.focus();return;}
    settings.saved[name]=structuredClone(settings.current);save(settings);updateList(name);
  }),button('Open',()=>{
    const name=savedList.value;if(!Object.hasOwn(settings.saved,name))return;
    settings.current={...structuredClone(settings.saved[name])};savedName.value=name;syncInputs();persist(true);
  }),button('Delete',()=>{
    const name=savedList.value;if(!Object.hasOwn(settings.saved,name))return;
    delete settings.saved[name];save(settings);updateList();
  }));
  savedPanel.append(savedList,savedName,savedActions);controls.append(savedPanel);
  const actions=document.createElement('div');actions.className='actions';
  const svgButton=button('Export SVG',()=>{if(drawing)download(new XMLSerializer().serializeToString(sheetSvg(drawing,settings.current)),'west-village-sheet.svg','image/svg+xml');});
  const pdfButton=button('Export PDF',()=>{if(drawing)download(pdf(drawing,settings.current),'west-village-sheet.pdf','application/pdf');});
  actions.append(svgButton,pdfButton,button('Center on paper',()=>{settings.current.panX=0;settings.current.panY=0;persist(false);}));
  controls.append(actions,status);
  stage.addEventListener('pointerdown',event=>{
    if(event.button!==0||!drawing)return;
    const sheet=stage.querySelector('svg'), matrix=sheet?.getScreenCTM();
    if(!matrix)return;
    stage.setPointerCapture(event.pointerId);
    dragging={x:event.clientX,y:event.clientY,a:settings.current.panX,b:settings.current.panY,k:matrix.a};
  });
  stage.addEventListener('pointermove',event=>{
    if(!dragging)return;
    settings.current.panX=dragging.a+(event.clientX-dragging.x)/dragging.k;
    settings.current.panY=dragging.b+(event.clientY-dragging.y)/dragging.k;
    draw();
  });
  for(const event of ['lostpointercapture','pointerup','pointercancel'])stage.addEventListener(event,()=>{
    if(!dragging)return; dragging=null;save(settings);
  });
  updateList();syncInputs();
  return { project };
}
