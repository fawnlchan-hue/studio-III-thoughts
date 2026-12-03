import * as THREE from 'three';
import { terrainSampler } from './plan-core.mjs';

const sphere = new THREE.SphereGeometry(1,9,7);
const box = new THREE.BoxGeometry(1,1,1);
const cylinder = new THREE.CylinderGeometry(1,1,1,7);
const wheelShape = new THREE.TorusGeometry(1,.055,6,18);
const up=new THREE.Vector3(0,1,0);
const shirts=['#d17645','#52648a','#dfb554','#8b4b76','#526d64','#398ba4','#d28d89'];
const skins=['#e4b48c','#a9684f','#ce8d68','#805346','#f2c8a9','#bd8159'];
const materials=new Map();

function material(color){
  if(!materials.has(color))materials.set(color,new THREE.MeshLambertMaterial({color}));
  return materials.get(color);
}
function part(parent,geometry,xyz,scale,color){
  const node=new THREE.Mesh(geometry,material(color));
  node.position.set(...xyz);node.scale.set(...scale);parent.add(node);return node;
}
function stick(parent,a,b,r,color){
  const start=new THREE.Vector3(...a),end=new THREE.Vector3(...b), middle=start.clone().lerp(end,.5);
  const node=part(parent,cylinder,middle.toArray(),[r,start.distanceTo(end),r],color);
  node.quaternion.setFromUnitVectors(up,end.sub(start).normalize());
}

function wheel(parent,x,y,z,r,color){
  part(parent,wheelShape,[x,y,z],[r,r,r],color);
  const spoke='#c5b9ae';
  stick(parent,[x-r*.8,y,z],[x+r*.8,y,z],.012,spoke);
  stick(parent,[x,y-r*.8,z],[x,y+r*.8,z],.012,spoke);
}

function golfCart(index) {
  const group = new THREE.Group();
  const color = ['#96c7a8', '#e3ae70', '#8cafc9'][index % 3];
  part(group, box, [0,.38,0], [2.15,.37,1.16], color);
  part(group, box, [.66,.59,0], [.72,.34,1.13], color);
  part(group, box, [-.21,.68,0], [.61,.17,1.02], '#4b3b45');
  part(group, box, [-.45,.94,0], [.16,.49,1.02], '#4b3b45');
  part(group, box, [-.01,1.72,0], [1.65,.11,1.18], '#f5e1aa');
  for (const side of [-1,1]) {
    for (const x of [-.73,.71]) wheel(group,x,.23,side*.52,.23,'#342a39');
    for (const x of [-.60,.62]) stick(group,[x,.61,side*.5],[x,1.67,side*.5],.044,'#5a5153');
  }
  part(group, sphere, [-.17,1.04,-.23], [.15,.22,.17], shirts[index % shirts.length]);
  part(group, sphere, [-.08,1.35,-.23], [.112,.126,.105], skins[index % skins.length]);
  part(group, sphere, [-.10,1.43,-.23], [.12,.055,.11], '#514752');
  stick(group,[-.14,1.13,-.34],[.24,1.04,-.29],.043,shirts[index % shirts.length]);
  stick(group,[-.14,1.13,-.13],[.24,1.04,-.16],.043,shirts[index % shirts.length]);
  return { group, legs: [], kind: 'cart' };
}

function sculpt(kind,index){
  if (kind === 'cart') return golfCart(index);
  const group=new THREE.Group(), legs=[];
  const rider = new THREE.Group();
  group.add(rider);
  const skin=skins[index%skins.length], shirt=shirts[index%shirts.length], pants=index%3===0?'#343246':'#334040';
  const seated=kind==='chair', cycling=kind==='bike'||kind==='ebike', hip=seated?.61:cycling?.86:.92;
  const scooter = kind === 'scooter', board = kind === 'board';
  if (scooter || board) rider.position.y = .15;
  if (board) rider.rotation.y = -.43;
  const bodyY=seated?.89:cycling?1.13:1.18;
  part(rider,sphere,[cycling?.15:0,bodyY,0],[.14,.235,.19],shirt).rotation.z=cycling?-.38:0;
  part(rider,sphere,[cycling?.28:.04,bodyY+.31,0],[.115,.125,.11],skin);
  part(rider,sphere,[cycling?.26:.025,bodyY+.36,0],[.12,.078,.113],cycling?'#e8c454':'#4d3741');
  for(const side of [-1,1]){
    const z=side*.1;
    if(seated||cycling){
      stick(group,[0,hip,z],[.23,hip-.15,z],.066,pants);
      stick(group,[.23,hip-.15,z],[cycling?.20:.31,cycling?.33:.19,z],.045,pants);
      stick(group,[.02,bodyY+.13,side*.18],[cycling?.48:.18,bodyY-.13,side*.25],.047,shirt);
      stick(group,[cycling?.48:.18,bodyY-.13,side*.25],[cycling?.59:.29,bodyY-.19,side*.25],.034,skin);
    }else{
      const leg=new THREE.Group();leg.position.set(board ? side * .21 : scooter ? side * .12 : 0,hip,z);rider.add(leg);
      stick(leg,[0,0,0],[.015,-.43,0],.057,pants);
      stick(leg,[.015,-.43,0],[-.014,-.87,0],.043,pants);
      part(leg,box,[.043,-.88,0],[.14,.075,.095],'#302635');legs.push(leg);
      const elbow = [.02,bodyY-.15,side*.24];
      const hand = scooter ? [.44,.88,side*.20] : board ? [side*.20,1.12,side*.52] : [kind==='crutches'?.15:0,bodyY-.34,side*.26];
      stick(rider,[0,bodyY+.1,side*.18],elbow,.043,shirt);
      stick(rider,elbow,hand,.033,skin);
      if(kind==='crutches'){
        stick(group,[-.12,bodyY+.10,side*.27],[.34,.04,side*.38],.025,'#9b938b');
        stick(group,[.03,bodyY-.29,side*.25],[.20,bodyY-.29,side*.25],.024,'#4c4144');
      }
    }
  }
  if(cycling){
    const frame=kind==='ebike'?'#ddaa52':index%2?'#982c56':'#447a6a';
    for(const x of [-.53,.72])wheel(group,x,.30,0,.30,'#342a39');
    const vertices=[[-.53,.30,0],[-.12,.76,0],[.15,.33,0],[.49,.65,0],[.72,.30,0]];
    for(const [a,b] of [[0,1],[1,2],[2,0],[1,3],[3,2],[3,4]])stick(group,vertices[a],vertices[b],.035,frame);
    stick(group,[.49,.65,0],[.56,.98,0],.026,frame);
    stick(group,[.56,.98,-.24],[.56,.98,.24],.025,'#46394d');
    stick(group,[-.12,.76,0],[-.12,.88,0],.026,'#46394d');
    if (kind==='ebike') part(group, box, [.17,.50,0], [.36,.11,.10], '#3e4b56').rotation.z = .39;
  }else if(seated){
    part(group,box,[.03,.55,0],[.52,.08,.43],'#594074');
    part(group,box,[-.22,.74,0],[.075,.40,.43],'#594074');
    for(const side of [-1,1]){
      wheel(group,-.12,.34,side*.32,.34,'#352939');
      wheel(group,.40,.105,side*.26,.105,'#352939');
      stick(group,[-.15,.54,side*.26],[.40,.11,side*.26],.028,'#8f8791');
    }
  } else if (scooter) {
    part(group, box, [0,.13,0], [.74,.07,.20], '#457f78');
    for (const x of [-.36,.48]) wheel(group,x,.10,0,.10,'#342a39');
    stick(group,[.48,.14,0],[.42,1.02,0],.033,'#5d5263');
    stick(group,[.42,1.02,-.21],[.42,1.02,.21],.032,'#5d5263');
  } else if (board) {
    part(group, box, [0,.135,0], [.79,.045,.26], '#d1794d');
    for (const x of [-.25,.25]) for (const z of [-.12,.12]) wheel(group,x,.053,z,.053,'#5c4058');
  }
  return { group, legs, kind };
}

const speed={bike:3.8,ebike:5,scooter:3.5,board:2.65,cart:4.2,chair:1.18,crutches:.86,walk:1.36};
function route(points,closed=false){
  if(points.length<2)return null;
  const cumulative=[0];
  for(let i=1;i<points.length;i++)cumulative.push(cumulative[i-1]+Math.hypot(points[i][0]-points[i-1][0],points[i][1]-points[i-1][1],
    Number.isFinite(points[i][2]) && Number.isFinite(points[i-1][2]) ? points[i][2]-points[i-1][2] : 0));
  const length=cumulative.at(-1);
  return length>1?{points,cumulative,length,closed}:null;
}

export function createPeople(data, tracks){
  const scene = new THREE.Group();
  scene.name='People and bikes';
  const heights=terrainSampler({objects:data.objects.filter(o=>o.group==='terrain'||o.group==='network').map(o=>({...o,group:'terrain'}))});
  const land=terrainSampler(data);
  const base=tracks.map(points=>route(points)).filter(Boolean);
  const models=[],batches=new Map();
  const roles={bike:48,walk:52,chair:12,crutches:12,ebike:10,scooter:8,board:8,cart:5};
  for(const [kind,count] of Object.entries(roles))for(let i=0;i<count;i++){
    const index=models.length;
    const model=sculpt(kind,index);
    model.laneOnly = ['ebike','scooter','board','cart'].includes(kind);
    model.baseRoute = base[index % base.length];
    model.route = model.laneOnly ? null : model.baseRoute;
    model.phase=index*15.743;
    model.isCourt=false;
    models.push(model);
    model.group.traverse(part=>{
      if(!part.isMesh)return;
      const key=part.geometry.uuid+part.material.uuid;
      if(!batches.has(key))batches.set(key,{geometry:part.geometry,material:part.material,parts:[]});
      batches.get(key).parts.push(part);
    });
  }
  for(const batch of batches.values()){
    batch.mesh=new THREE.InstancedMesh(batch.geometry,batch.material,batch.parts.length);
    batch.mesh.frustumCulled=false;
    batch.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(batch.mesh);
  }
  const courtyardPeople = [...models.filter(model => model.kind === 'walk').slice(0,38),
    ...models.filter(model => model.kind === 'chair').slice(0,7), ...models.filter(model => model.kind === 'crutches').slice(0,7)];
  const laneTraffic = models.filter(model => model.kind === 'bike' || model.laneOnly);
  function setStudyPaths(paths, lanes){
    const court=paths.map(item=>route(item.points,item.closed)).filter(Boolean);
    const rides=lanes.map(item=>route(item.points,item.closed)).filter(Boolean);
    for(const [index,body] of courtyardPeople.entries()){
      body.isCourt=index<court.length*2&&court.length>0;
      body.route=body.isCourt?court[index%court.length]:body.baseRoute;
    }
    for (const [index, model] of laneTraffic.entries()) {
      model.onLane = rides.length > 0;
      model.route = rides[index % rides.length] ?? (model.laneOnly ? null : model.baseRoute);
    }
    scene.userData.parkWalkers = courtyardPeople.filter(model => model.route?.points[0].length === 3).length;
    scene.userData.mobility = [...new Set(laneTraffic.filter(model => model.onLane).map(model => model.kind))];
  }
  function step(time,moving){
    for(const model of models){
      const {route,group,kind,legs}=model;
      group.scale.setScalar(route ? 1 : 0);
      if(!route){ group.updateMatrixWorld(true); continue; }
      const cycle=route.closed?route.length:route.length*2;
      const phase=(time*speed[kind]+model.phase)%cycle, forward=phase<route.length;
      const distance=forward?phase:cycle-phase;
      let i=route.cumulative.findIndex(value=>value>distance);
      if(i<1)i=route.points.length-1;
      const a=route.points[i-1],b=route.points[i];
      const fraction=(distance-route.cumulative[i-1])/(route.cumulative[i]-route.cumulative[i-1]||1);
      const x=THREE.MathUtils.lerp(a[0],b[0],fraction),z=THREE.MathUtils.lerp(a[1],b[1],fraction);
      const pace=moving&&!model.onLane?Math.sin(time*(kind==='crutches'?5:8)+model.phase):0;
      const height = Number.isFinite(a[2]) && Number.isFinite(b[2]) ? THREE.MathUtils.lerp(a[2],b[2],fraction) : (model.isCourt?land:heights)(x,z,-8);
      group.position.set(x,height+.03*Math.abs(pace),z);
      group.rotation.set(0,-Math.atan2(b[1]-a[1],b[0]-a[0])+(forward?0:Math.PI),0);
      if (model.onLane) group.rotateZ(Math.atan2((b[2] - a[2]) * (forward ? 1 : -1), Math.hypot(b[0] - a[0],b[1] - a[1])));
      for(const [index,leg] of legs.entries())leg.rotation.z=pace*(index?.31:-.31);
      group.updateMatrixWorld(true);
    }
    for(const {mesh,parts} of batches.values()){
      for(const [i,part] of parts.entries())mesh.setMatrixAt(i,part.matrixWorld);
      mesh.instanceMatrix.needsUpdate=true;
    }
  }
  step(0,false);
  scene.userData.population=models.filter(item=>!item.laneOnly).length;
  scene.userData.bicycles=models.filter(item=>item.kind==='bike').length;
  return {group:scene,step,setStudyPaths};
}
