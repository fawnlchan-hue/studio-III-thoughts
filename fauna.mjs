import * as THREE from 'three';
import { terrainSampler, trianglesOf } from './plan-core.mjs';

const fur = {
  mammoth: ['#95654b', '#c89869'],
  bison: ['#442525', '#93583f'],
  elk: ['#a26640', '#c38c60'],
  sloth: ['#8c5947', '#cda478'],
  rhino: ['#4b4955', '#84777f'],
  glyptodon: ['#59643e', '#bfa367'],
  cat: ['#a66232', '#dcaa5f'],
  bear: ['#4f3140', '#977176'],
  camel: ['#8b563b', '#c98b59'],
  beaver: ['#66503f', '#a77a52'],
};
const gear = new Map();
const sphere = new THREE.SphereGeometry(1, 12, 9);
const limb = new THREE.CylinderGeometry(.65, 1, 1, 8);
const axis = new THREE.Vector3(0, 1, 0);

function material(color) {
  if (!gear.has(color)) gear.set(color, new THREE.MeshLambertMaterial({ color, flatShading: true }));
  return gear.get(color);
}

function ellipsoid(parent, position, dimensions, color, angle = 0) {
  const part = new THREE.Mesh(sphere, material(color));
  part.position.set(...position);
  part.scale.set(...dimensions);
  part.rotation.z = angle;
  parent.add(part);
  return part;
}

function rod(parent, from, to, radius, color) {
  const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
  const part = new THREE.Mesh(limb, material(color));
  part.position.copy(a).lerp(b, .5);
  part.quaternion.setFromUnitVectors(axis, b.clone().sub(a).normalize());
  part.scale.set(radius, a.distanceTo(b), radius);
  parent.add(part);
}

function antler(parent, side, blooms) {
  const color = '#ded1a9';
  const root = [2.16, 3.19, side * .29], joint = [1.91, 3.74, side * .58], crown = [1.16, 4.42, side * 1.09];
  rod(parent, root, joint, .13, color);
  rod(parent, joint, crown, .105, color);
  for (const [a, b] of [
    [[1.78, 3.9, side * .68], [1.92, 4.49, side * .96]],
    [[1.54, 4.11, side * .85], [1.45, 4.72, side * 1.03]],
    [[1.3, 4.27, side * 1.01], [.89, 4.51, side * 1.33]],
  ]) rod(parent, a, b, .072, color);
  for (const [index, point] of [crown,[1.92,4.49,side*.96],[1.45,4.72,side*1.03]].entries()) {
    const bloom = new THREE.Group();
    bloom.position.set(...point);
    bloom.rotation.set(.3, side*.25, side*.30);
    parent.add(bloom);
    const hue = ['#ff9dba','#ffe295','#d7a0f5'][index];
    for(let petal=0;petal<5;petal++){
      const t=petal/5*Math.PI*2;
      ellipsoid(bloom,[Math.cos(t)*.17,Math.sin(t)*.17,0],[.155,.115,.075],hue,t);
    }
    ellipsoid(bloom,[0,0,.06],[.104,.104,.074],'#ffcc62');
    blooms.push(bloom);
  }
}

function rareCreature(kind) {
  const body = new THREE.Group(), legs = [];
  const [dark, light] = fur[kind];
  const proportions = {
    sloth:[1.55,.97,.79,2.1,1.35,3.14],
    rhino:[1.62,.94,1,1.91,1.94,1.83],
    glyptodon:[1.64,.87,1.10,1.3,1.65,1.08],
    cat:[1.72,.53,.53,1.62,1.68,1.82],
    bear:[1.44,.88,.85,1.83,1.49,2.23],
    camel:[1.46,.73,.65,2.31,2,3.59],
    beaver:[1.43,.68,.72,1.12,1.42,1.23],
  };
  const [length,girth,width,height,nose,headY] = proportions[kind];
  ellipsoid(body, [-.26,height,0],[length,girth,width],light, kind==='sloth'?.43:0);
  ellipsoid(body, [.53,height+.16,0],[.9,girth*.82,width*.89],dark);
  ellipsoid(body, [nose,headY,0],[.61,.49,width*.58],dark, -.1);
  ellipsoid(body, [nose+.48,headY-.16,0],[.34,.26,width*.48],light);
  if(kind==='sloth'||kind==='camel'){
    rod(body,[.75,height+.16,0],[nose,headY,0],kind==='sloth'?.49:.30,light);
    ellipsoid(body,[kind==='camel'?-.2:.42,height+.65,0],[.88,.72,width*.83],dark,.2);
  }
  for(const side of [-1,1]){
    ellipsoid(body,[nose+.24,headY+.13,side*width*.49],[.075,.073,.045],'#251a22');
    ellipsoid(body,[nose-.28,headY+.38,side*width*.32],[.15,.22,.10],dark,.2);
    if(kind==='cat')rod(body,[nose+.59,headY-.25,side*.21],[nose+.62,headY-.68,side*.20],.075,'#f6e9d0');
    if(kind==='beaver')ellipsoid(body,[nose+.76,headY-.28,side*.08],[.055,.14,.09],'#efc684');
  }
  if(kind==='rhino'){
    rod(body,[nose+.66,headY+.07,0],[nose+.96,headY+.76,0],.22,'#d7c5a2');
    rod(body,[nose+.37,headY+.24,0],[nose+.55,headY+.68,0],.145,'#d7c5a2');
  }
  if(kind==='glyptodon'){
    ellipsoid(body,[-.42,height+.36,0],[1.64,.99,1.16],dark);
    for(let i=0;i<5;i++)for(let j=-2;j<=2;j++){
      const x=-1.58+i*.55, z=j*.38;
      const shell=1-((x+.42)/1.64)**2-(z/1.16)**2;
      if(shell>.12)ellipsoid(body,[x,height+.39+Math.sqrt(shell)*.93,z],[.24,.105,.22],light);
    }
    rod(body,[-1.79,height*.82,0],[-2.56,height*.45,0],.24,dark);
  }else if(kind==='beaver'){
    ellipsoid(body,[-2.16,.41,0],[.92,.14,.49],dark,.1);
  }else if(kind==='cat') {
    rod(body,[-1.71,height,0],[-2.69,height+.23,0],.1,dark);
    rod(body,[-2.69,height+.23,0],[-3.07,height+.48,0],.085,light);
  }else rod(body,[-1.58,height,0],[-2.01,height-.46,0],.11,dark);
  for(const x of [-length*.67,length*.63])for(const z of [-width*.61,width*.61]){
    const leg=new THREE.Group(), reach=kind==='sloth'&&x>0?.48:.09;
    leg.position.set(x,height*.9,z);
    rod(leg,[0,0,0],[reach,.15-height*.9,0],kind==='sloth'?.29:kind==='camel'?.135:.23,dark);
    ellipsoid(leg,[reach+.15,.14-height*.9,0],[.28,.14,.19],light);
    if(kind==='sloth'&&x>0)for(const side of [-1,0,1])rod(leg,[reach+.32,.16-height*.9,side*.10],
      [reach+.49,.065-height*.9,side*.10],.042,'#e7c69d');
    body.add(leg);legs.push(leg);
  }
  return {body,legs};
}

function creature(kind) {
  if (!['mammoth','bison','elk'].includes(kind)) return rareCreature(kind);
  const body = new THREE.Group(), blooms = [];
  const [dark, light] = fur[kind];
  const mammoth = kind === 'mammoth';
  const bison = kind === 'bison';
  const girth = mammoth ? 1.18 : bison ? .93 : .67;
  const ribY = mammoth ? 2.42 : bison ? 2.04 : 1.9;
  ellipsoid(body, [-.32, ribY, 0], [mammoth ? 1.85 : 1.52, girth, girth], light, -.09);
  ellipsoid(body, [.7, ribY + .48, 0], [mammoth ? 1.07 : .76, mammoth ? 1 : .73, girth], dark, .13);
  const muzzle = kind === 'elk' ? [2.25, 2.88, 0] : [1.97, bison ? 2.07 : 2.8, 0];
  ellipsoid(body, [1.25, ribY + .17, 0], [.96, .54, girth * .6], dark, .35);
  ellipsoid(body, muzzle, [mammoth ? .79 : .66, mammoth ? .72 : .49, mammoth ? .63 : .43], dark, -.2);
  ellipsoid(body, [muzzle[0] + .47, muzzle[1] - .17, 0], [.37, .22, .31], light);
  for (const side of [-1, 1]) {
    ellipsoid(body, [muzzle[0] + .18, muzzle[1] + .19, side * (mammoth ? .53 : .36)], [.09, .085, .045], '#211a16');
    ellipsoid(body, [muzzle[0] - .32, muzzle[1] + .24, side * .53], [mammoth ? .45 : .2, mammoth ? .62 : .25, .14], dark, -.3);
    if (mammoth) {
      const start = [2.39, 2.72, side * .37], bend = [2.92, 2.39, side * .53], end = [3.55, 2.7, side * .62];
      rod(body, start, bend, .19, '#f1deae');
      rod(body, bend, end, .13, '#f1deae');
    } else if (bison) {
      const start = [1.71, 2.42, side * .37], bend = [1.95, 2.54, side * .7], end = [2.1, 2.9, side * .77];
      rod(body, start, bend, .13, '#ede1c5');
      rod(body, bend, end, .082, '#ede1c5');
    } else antler(body, side, blooms);
  }
  if (mammoth) {
    const trunk = [[2.56, 2.63, 0], [2.75, 1.9, 0], [2.65, .98, 0], [2.32, .68, 0], [2.5, .46, 0]];
    for (let i = 1; i < trunk.length; i++) rod(body, trunk[i - 1], trunk[i], .34 - i * .039, dark);
  }
  rod(body, [-1.73, ribY + .13, 0], [-2.2, ribY - .63, 0], .095, dark);
  const legs = [];
  for (const [side, front] of [[-1, true], [1, true], [-1, false], [1, false]]) {
    const joint = new THREE.Group();
    const height = ribY - girth * .45;
    joint.position.set(front ? .95 : -1.24, height, side * girth * .58);
    ellipsoid(joint, [0, -.25, 0], [mammoth ? .36 : .23, .56, mammoth ? .33 : .23], dark);
    rod(joint, [0, -.22, 0], [.08, .15 - height, 0], mammoth ? .28 : bison ? .19 : .14, light);
    ellipsoid(joint, [.14, .13 - height, 0], [mammoth ? .29 : .23, .15, mammoth ? .23 : .18], dark);
    body.add(joint);
    legs.push(joint);
  }
  return { body, legs, blooms };
}

function riverGuests(data, group) {
  const river = data.objects.filter(item => item.group === 'river');
  const bed = terrainSampler({ objects: river.map(item => ({...item,group:'terrain'})) });
  const triangles = river.flatMap(trianglesOf);
  function water(x) {
    const z = [];
    for (const {p} of triangles) for (const [a,b] of [[0,3],[3,6],[6,0]]) {
      if ((p[a] <= x && p[b] > x) || (p[b] <= x && p[a] > x)) {
        const t=(x-p[a])/(p[b]-p[a]);z.push(p[a+2]+(p[b+2]-p[a+2])*t);
      }
    }
    if (z.length < 2) return null;
    const center=(Math.min(...z)+Math.max(...z))/2;
    return [x,bed(x,center,0),center];
  }
  const guests = ['Nessie','Ogopogo'].map((name,index)=>{
    const body=new THREE.Group();body.name=name;body.visible=false;group.add(body);
    const skin=index?'#397b73':'#467665', highlight=index?'#758e69':'#9aa265';
    const humps=[];
    for(let i=0;i<(index?5:3);i++)humps.push(ellipsoid(body,[-i*2.7,.65,Math.sin(i*.45)*.8],[2,1.45-.15*i,.93],i%2?highlight:skin));
    if(index){
      const neck=[[1,.5,0],[2.9,.85,0],[3.7,1.48,0],[4.2,1.84,0]];
      for(let i=1;i<neck.length;i++)rod(body,neck[i-1],neck[i],.48-i*.066,skin);
      ellipsoid(body,[4.47,1.86,0],[.76,.46,.51],skin);
      for(const side of [-1,1]){
        ellipsoid(body,[4.62,2.01,side*.38],[.11,.10,.07],'#272c32');
        rod(body,[4.16,2.09,side*.27],[3.84,2.54,side*.40],.09,'#ecd8a5');
      }
    }else{
      const neck=[[.8,.65,0],[2.1,1.75,0],[2.3,3.1,.03],[2.56,4.19,.04]];
      for(let i=1;i<neck.length;i++)rod(body,neck[i-1],neck[i],.57-i*.07,skin);
      ellipsoid(body,[2.94,4.23,.04],[.76,.36,.46],skin,.15);
      for(const side of [-1,1])ellipsoid(body,[3.22,4.33,side*.37],[.10,.10,.06],'#272c32');
    }
    return {body,humps,index};
  });
  return (time,moving)=>{
    for(const {body,humps,index} of guests){
      const phase=(time-(index?24:6))%88;
      const visible=moving&&phase>0&&phase<13.5;
      body.visible=visible;
      if(!visible)continue;
      const t=phase/13.5;
      const here=water(index?-244-t*112:-452+t*112);
      if(!here){body.visible=false;continue;}
      const dip=Math.min(1,t*4,(1-t)*4);
      body.position.set(here[0],here[1]-(1-dip)*4.5,here[2]+(index?4:-3)+Math.sin(phase*.55)*.8);
      body.rotation.y=index?Math.PI:0;
      for(const [i,hump] of humps.entries())hump.position.y=.55+Math.sin(phase*2-i*.9)*.38;
    }
  };
}

export function createFauna(data, tracks) {
  const group = new THREE.Group();
  group.name = 'Mega Fawna';
  const terrain = terrainSampler({ objects: data.objects.filter(object => object.group === 'terrain' || object.group === 'network')
    .map(object => ({ ...object, group: 'terrain' })) });
  const beasts = [];
  const family = Object.keys(fur);
  const batches = new Map();
  for (const [index, points] of [...tracks,...tracks,...tracks,...tracks].entries()) {
    if (points.length < 3) continue;
    const distances = [0];
    for (let i = 1; i < points.length; i++) distances.push(distances.at(-1) + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
    const kind = family[index % family.length];
    const { body, legs, blooms=[] } = creature(kind);
    body.scale.setScalar(kind === 'mammoth' || kind === 'sloth' ? 1.46 : 1.23 + index % 3 * .1);
    body.traverse(part=>{
      if(!part.isMesh)return;
      const key=part.geometry.uuid+part.material.uuid;
      if(!batches.has(key))batches.set(key,{ geometry:part.geometry, material:part.material, parts:[] });
      batches.get(key).parts.push(part);
    });
    beasts.push({ body, legs, blooms, points, distances, length: distances.at(-1), index });
  }
  for(const batch of batches.values()){
    batch.mesh=new THREE.InstancedMesh(batch.geometry,batch.material,batch.parts.length);
    batch.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    batch.mesh.frustumCulled=false;
    group.add(batch.mesh);
  }
  group.userData.population=beasts.length;
  group.userData.species=[...new Set(beasts.map(animal=>family[animal.index%family.length]))];
  group.userData.riverGuests=['Nessie','Ogopogo'];
  const swim=riverGuests(data,group);

  function step(seconds, moving) {
    for (const { body, legs, blooms, points, distances, length, index } of beasts) {
      const progress = (seconds * (1.6 + index % 3 * .32) + index * 19.7 + 4) % (2 * length);
      const forward = progress < length;
      const distance = forward ? progress : 2 * length - progress;
      let i = distances.findIndex(value => value > distance);
      if (i < 1) i = distances.length - 1;
      const a = points[i - 1], b = points[i];
      const t = (distance - distances[i - 1]) / (distances[i] - distances[i - 1]);
      const x = THREE.MathUtils.lerp(a[0], b[0], t), z = THREE.MathUtils.lerp(a[1], b[1], t);
      const stride = moving ? Math.sin(seconds * 6 + index * 1.3) : 0;
      body.position.set(x, terrain(x, z, -8) + Math.abs(stride) * .11, z);
      body.rotation.y = -Math.atan2(b[1] - a[1], b[0] - a[0]) + (forward ? 0 : Math.PI);
      for (const [leg, joint] of legs.entries()) joint.rotation.z = stride * (leg === 0 || leg === 3 ? .27 : -.27);
      for (const [i, bloom] of blooms.entries()) {
        const growth=THREE.MathUtils.smoothstep(seconds, 3+i*2+index%4, 14+i*2+index%4);
        bloom.scale.setScalar(.12+.88*growth);
      }
      body.updateMatrixWorld(true);
    }
    for(const {mesh,parts} of batches.values()){
      for(const [index,part] of parts.entries())mesh.setMatrixAt(index,part.matrixWorld);
      mesh.instanceMatrix.needsUpdate=true;
    }
    swim(seconds,moving);
  }
  step(0, false);
  return { group, step };
}
