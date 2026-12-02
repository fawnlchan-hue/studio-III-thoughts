// Orthographic, model-space drawing projection. The depth mask only classifies visible intervals;
// the exported edges and cut contours remain vector geometry.
const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const sub = (a,b) => [a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit = a => { const length=Math.hypot(...a)||1; return a.map(v=>v/length); };
const mix = (a,b,t) => a.map((value,i)=>value+(b[i]-value)*t);

function projection(spec) {
  if (spec.view === 'plan') return { right:[1,0,0], up:[0,0,-1], eye:[0,1,0], axis:spec.planCut?1:-1, sign:1 };
  const cardinal = { south:[0,0,1], north:[0,0,-1], east:[1,0,0], west:[-1,0,0] };
  const eye = spec.view === 'axo' ? unit([-1,.85,1.25]) : cardinal[spec.side];
  const right = unit(cross([0,1,0],eye)), up=unit(cross(eye,right));
  const axis = spec.view === 'section' ? (eye[0] ? 0 : 2) : -1;
  return { eye,right,up,axis,sign:axis < 0 ? 1 : eye[axis] };
}

function cutFace(points, distance) {
  const clipped=[], crossings=[];
  for(let i=0;i<points.length;i++){
    const a=points[i],b=points[(i+1)%points.length],da=distance(a),db=distance(b);
    if(da<=0)clipped.push(a);
    if((da<=0)!==(db<=0)){
      const at=mix(a,b,da/(da-db));clipped.push(at);crossings.push(at);
    }
  }
  return {clipped,crossings};
}

function cutLoops(segments) {
  const key = ([x,y]) => [Math.round(x*100),Math.round(y*100)].join(',');
  const nodes=new Map(), edges=[];
  for(const [a,b] of segments){
    const ka=key(a),kb=key(b);
    if(ka===kb)continue;
    if(!nodes.has(ka))nodes.set(ka,{point:a,edges:[]});
    if(!nodes.has(kb))nodes.set(kb,{point:b,edges:[]});
    if(nodes.get(ka).edges.some(edge=>edges[edge][0]===kb||edges[edge][1]===kb))continue;
    nodes.get(ka).edges.push(edges.length);
    nodes.get(kb).edges.push(edges.length);
    edges.push([ka,kb]);
  }
  const used=new Set(), loops=[];
  for(const [index,[start,next]] of edges.entries()){
    if(used.has(index))continue;
    let cursor=next;
    const loop=[nodes.get(start).point];
    used.add(index);
    while(cursor!==start){
      loop.push(nodes.get(cursor).point);
      const edge=nodes.get(cursor).edges.find(value=>!used.has(value));
      if(edge===undefined)break;
      used.add(edge); const ends=edges[edge]; cursor=ends[0]===cursor?ends[1]:ends[0];
    }
    if(cursor===start&&loop.length>2)loops.push(loop);
  }
  return loops;
}

export function projectDrawing(meshes, spec) {
  const basis=projection(spec);
  const project=point=>[dot(point,basis.right),-dot(point,basis.up),dot(point,basis.eye)];
  const distance=point=>basis.axis<0?-1:(point[basis.axis]-spec.cut)*basis.sign;
  const triangles=[], lines=[], cuts=[], fills=[];
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  function extent(p){
    minX=Math.min(minX,p[0]);minY=Math.min(minY,p[1]);maxX=Math.max(maxX,p[0]);maxY=Math.max(maxY,p[1]);
  }
  function line(a,b,group,role){
    if(Math.hypot(b[0]-a[0],b[1]-a[1])<.006)return;
    extent(a);extent(b);lines.push({a,b,group,role});
  }
  for(const {positions, indices, group, open, polylines} of meshes){
    if(polylines){
      for(const path of polylines)for(let i=1;i<path.length;i++){
        const a=path[i-1],b=path[i],da=distance(a),db=distance(b);
        if(da>0&&db>0)continue;
        line(project(da>0?mix(a,b,da/(da-db)):a),project(db>0?mix(a,b,da/(da-db)):b),group,'edge');
      }
      continue;
    }
    const points=[];
    for(let i=0;i<positions.length;i+=3)points.push([positions[i],positions[i+1],positions[i+2]]);
    const edges=new Map(), section=[];
    for(let i=0;i<indices.length;i+=3){
      const ids=[indices[i],indices[i+1],indices[i+2]];
      const world=ids.map(id=>points[id]);
      if(world.some(p=>!p))continue;
      const normal=unit(cross(sub(world[1],world[0]),sub(world[2],world[0])));
      const facing=dot(normal,basis.eye);
      const {clipped,crossings}=cutFace(world,distance);
      const projected=clipped.map(project);
      for(let j=1;j+1<projected.length;j++){
        if(!open)triangles.push([projected[0],projected[j],projected[j+1]]);
      }
      if(crossings.length===2){
        const cut=crossings.map(project);section.push(cut);
        extent(cut[0]);extent(cut[1]);cuts.push({a:cut[0],b:cut[1],group:'cut',role:'cut'});
      }
      for(let j=0;j<3;j++){
        const a=ids[j],b=ids[(j+1)%3];
        if(a===b)continue;
        const key=a<b?a+':'+b:b+':'+a;
        const existing=edges.get(key);
        if(!existing)edges.set(key,{a,b,normal,facing,boundary:true,hard:false,silhouette:false});
        else {
          existing.boundary=false;
          existing.hard||=dot(existing.normal,normal)<.8;
          existing.silhouette||=(existing.facing>1e-5 && facing < -1e-5)||(facing>1e-5 && existing.facing < -1e-5);
        }
      }
    }
    if(section.length&&!open){
      const loops=cutLoops(section);
      if(loops.length) fills.push(loops);
    }
    for(const edge of edges.values()){
      if(!edge.boundary&&!edge.hard&&!edge.silhouette)continue;
      let a=points[edge.a],b=points[edge.b];
      const da=distance(a),db=distance(b);
      if(da>0&&db>0)continue;
      if(da>0)a=mix(a,b,da/(da-db));
      else if(db>0)b=mix(a,b,da/(da-db));
      line(project(a),project(b),group,edge.silhouette||edge.boundary?'outline':'edge');
    }
  }
  if(!Number.isFinite(minX))return {bounds:[0,0,1,1], paths:[], fills:[]};
  const bounds=[minX,minY,maxX,maxY];
  if(!spec.occlusion)return {bounds,paths:[...lines,...cuts],fills};
  const spanX=Math.max(1,maxX-minX),spanY=Math.max(1,maxY-minY);
  const resolution=1000/Math.max(spanX,spanY);
  const w=Math.ceil(spanX*resolution)+4,h=Math.ceil(spanY*resolution)+4;
  const depth=new Float32Array(w*h).fill(-Infinity);
  const screen=p=>[(p[0]-minX)*resolution+1,(p[1]-minY)*resolution+1,p[2]];
  for(const triangle of triangles){
    const [a,b,c]=triangle.map(screen);
    const det=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1]);
    if(Math.abs(det)<.03)continue;
    const x0=Math.max(0,Math.floor(Math.min(a[0],b[0],c[0]))), x1=Math.min(w-1,Math.ceil(Math.max(a[0],b[0],c[0])));
    const y0=Math.max(0,Math.floor(Math.min(a[1],b[1],c[1]))), y1=Math.min(h-1,Math.ceil(Math.max(a[1],b[1],c[1])));
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
      const u=((b[1]-c[1])*(x-c[0])+(c[0]-b[0])*(y-c[1]))/det;
      const v=((c[1]-a[1])*(x-c[0])+(a[0]-c[0])*(y-c[1]))/det;
      if(u<-.0001||v<-.0001||u+v>1.0001)continue;
      const z=a[2]*u+b[2]*v+c[2]*(1-u-v);
      if(z>depth[y*w+x])depth[y*w+x]=z;
    }
  }
  const paths=[];
  for(const item of lines){
    const [a,b]=[item.a,item.b].map(screen);
    const count=Math.max(2,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])*1.25));
    let start=0, previous;
    for(let i=0;i<=count;i++){
      const t=i/count,p=mix(a,b,t);
      const x=Math.floor(p[0]),y=Math.floor(p[1]);
      const visible=Math.min(depth[y*w+x],depth[y*w+x+1],depth[(y+1)*w+x],depth[(y+1)*w+x+1]) <= p[2]+.27+.5/resolution;
      if(i===0){previous=visible;continue;}
      if(visible!==previous||i===count){
        const end=i===count&&visible===previous?1:(i-.5)/count;
        if((previous||spec.hidden)&&end-start>.0001)paths.push({...item,a:mix(item.a,item.b,start),b:mix(item.a,item.b,end),role:previous?item.role:'hidden'});
        start=end;previous=visible;
        if(i===count&&end<1&&(visible||spec.hidden))paths.push({...item,a:mix(item.a,item.b,end),role:visible?item.role:'hidden'});
      }
    }
  }
  return {bounds, paths:[...paths,...cuts], fills};
}

if(typeof WorkerGlobalScope!=='undefined'&&globalThis instanceof WorkerGlobalScope){
  self.onmessage=({data})=>{
    try{self.postMessage({id:data.id,result:projectDrawing(data.meshes,data.spec)});}
    catch(error){self.postMessage({id:data.id,error:error.message});}
  };
}
