import * as THREE from 'three';
import { terrainSampler } from './plan-core.mjs';

const sphere = new THREE.SphereGeometry(1,9,7);
const box = new THREE.BoxGeometry(1,1,1);
const cylinder = new THREE.CylinderGeometry(1,1,1,7);
const wheelShape = new THREE.TorusGeometry(1,.055,6,18);
const portraitSphere = new THREE.SphereGeometry(1, 22, 16);
const portraitLimb = new THREE.CylinderGeometry(.88, 1.13, 1, 12);
const spectacles = new THREE.TorusGeometry(1, .1, 6, 16).rotateY(Math.PI / 2);
const torsoShape = new THREE.LatheGeometry([[.04,-1],[.74,-.96],[.86,-.65],[.77,-.27],[.87,.22],[.99,.58],
  [.94,.82],[.64,.99],[.03,1]].map(([r,y]) => new THREE.Vector2(r,y)), 20);
const up=new THREE.Vector3(0,1,0);
const shirts=['#d17645','#52648a','#dfb554','#8b4b76','#526d64','#398ba4','#d28d89'];
const skins=['#e4b48c','#a9684f','#ce8d68','#805346','#f2c8a9','#bd8159'];
const residentPalette = { skin: '#e1b88e', shirt: '#42798a', pants: '#3f414d', hair: '#c8c5b8' };
const materials=new Map();

function material(color){
  if(!materials.has(color))materials.set(color,new THREE.MeshLambertMaterial({color}));
  return materials.get(color);
}
function part(parent,geometry,xyz,scale,color){
  const node=new THREE.Mesh(geometry,material(color));
  node.position.set(...xyz);node.scale.set(...scale);parent.add(node);return node;
}
function stick(parent,a,b,r,color,geometry=cylinder){
  const start=new THREE.Vector3(...a),end=new THREE.Vector3(...b), middle=start.clone().lerp(end,.5);
  const node=part(parent,geometry,middle.toArray(),[r,start.distanceTo(end),r],color);
  node.quaternion.setFromUnitVectors(up,end.sub(start).normalize());
  return node;
}

function finished(node, finish) { node.userData.journeyFinish = finish; return node; }

function portraitHead(group, x, y, skin, hair, cap, smiling = false) {
  const face = (point, scale, color, finish = 'skin') => finished(part(group, portraitSphere, point, scale, color), finish);
  face([x-.011,y-.138,0], [.058,.096,.064], skin);
  face([x,y,0], [.100,.128,.090], skin);
  face([x+.016,y-.056,0], [.085,.071,.065], skin);
  face([x-.023,y+.067,0], [.105,.071,.093], hair, 'fabric');
  face([x+.093,y-.010,0], [.033,.038,.022], skin);
  for (const side of [-1,1]) {
    face([x-.011,y-.008,side*.085], [.026,.039,.019], skin);
    face([x+.084,y+.021,side*.038], [.009,.006,.012], '#4a3939', 'fabric');
  }
  if (smiling) {
    face([x+.096,y-.051,0], [.013,.021,.030], '#733d3f', 'fabric');
    face([x+.105,y-.046,0], [.005,.006,.020], '#fff2dc', 'fabric');
  }
  if (cap) {
    face([x-.009,y+.113,0], [.116,.045,.103], '#4a4056', 'fabric');
    face([x+.091,y+.073,0], [.101,.011,.089], '#4a4056', 'fabric');
  }
}

function residentHead(group, x, y) {
  const { skin, hair } = residentPalette;
  portraitHead(group, x, y, skin, hair);
  const frame = '#534d48';
  for (const side of [-1, 1]) {
    part(group, spectacles, [x + .087, y + .021, side * .042], [.032, .025, .035], frame);
    stick(group, [x + .087, y + .023, side * .074], [x - .012, y + .020, side * .091], .004, frame);
  }
  stick(group, [x + .090, y + .024, -.014], [x + .090, y + .024, .014], .004, frame);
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

function sculpt(kind,index,arms,portrait = false){
  if (kind === 'cart') return golfCart(index);
  if (kind === 'family') {
    const group = new THREE.Group();
    const adult = sculpt(index % 2 ? 'stroller' : 'walk', index);
    const child = sculpt('walk', index + 3);
    child.group.scale.setScalar(.59);
    child.group.position.set(-.22, 0, .67);
    group.add(adult.group, child.group);
    if (index % 3 === 0) {
      const elder = sculpt('older', index + 7);
      elder.group.position.set(-.8, 0, -.43);
      group.add(elder.group);
      return { group, legs: [...adult.legs, ...child.legs, ...elder.legs], kind };
    }
    return { group, legs: [...adult.legs, ...child.legs], kind };
  }
  const group=new THREE.Group(), legs=[];
  const rider = new THREE.Group();
  group.add(rider);
  const olderPortrait = kind === 'older' && portrait;
  const skin = olderPortrait ? residentPalette.skin : skins[index % skins.length];
  const shirt = olderPortrait ? residentPalette.shirt : kind === 'worker' ? '#4c5368' : shirts[index % shirts.length];
  const pants = olderPortrait ? residentPalette.pants : index % 3 === 0 ? '#343246' : '#334040';
  const seated=kind==='chair', cycling=kind==='bike'||kind==='ebike', hip=seated?.61:cycling?.86:.92;
  const scooter = kind === 'scooter', board = kind === 'board';
  if (scooter || board) rider.position.y = .15;
  if (board) rider.rotation.y = -.43;
  const bodyY=seated?.89:cycling?1.13:1.18;
  if (portrait) {
    finished(part(rider, portraitSphere, [0, .938, 0], [.115,.09,.169], pants), 'fabric');
    finished(part(rider, torsoShape, [0, bodyY, 0], [.151,.254,.197], shirt), 'fabric');
    if (olderPortrait) residentHead(rider, .031, bodyY + .365);
    else portraitHead(rider, .031, bodyY + .365, skin, ['#4c372e','#332a2a','#654637'][index % 3], kind === 'visitor');
  } else {
    part(rider,sphere,[cycling?.15:0,bodyY,0],[.14,.235,.19],shirt).rotation.z=cycling?-.38:0;
    part(rider,sphere,[cycling?.28:.04,bodyY+.31,0],[.115,.125,.11],skin);
    part(rider,sphere,[cycling?.26:.025,bodyY+.36,0],[.12,.078,.113],cycling?'#e8c454':kind === 'older' ? '#c7bdb0' : '#4d3741');
  }
  for(const side of [-1,1]){
    const z=side*.1;
    if(seated||cycling){
      stick(group,[0,hip,z],[.23,hip-.15,z],.066,pants);
      stick(group,[.23,hip-.15,z],[cycling?.20:.31,cycling?.33:.19,z],.045,pants);
      stick(group,[.02,bodyY+.13,side*.18],[cycling?.48:.18,bodyY-.13,side*.25],.047,shirt);
      stick(group,[cycling?.48:.18,bodyY-.13,side*.25],[cycling?.59:.29,bodyY-.19,side*.25],.034,skin);
    }else{
      const leg=new THREE.Group();leg.position.set(board ? side * .21 : scooter ? side * .12 : 0,hip,z);rider.add(leg);
      const limb = portrait ? portraitLimb : cylinder;
      stick(leg,[0,0,0],[.015,-.43,0],portrait ? .072 : .057,pants,limb);
      stick(leg,[.015,-.43,0],[-.014,-.87,0],portrait ? .055 : .043,pants,limb);
      part(leg,portrait ? portraitSphere : box,[.043,-.88,0],portrait ? [.121,.047,.056] : [.14,.075,.095],'#302635');legs.push(leg);
      if (portrait) finished(part(leg, portraitSphere, [.015,-.43,0], [.061,.073,.060], pants), 'fabric');
      const elbow = arms?.[side]?.elbow ?? [.02,bodyY-.15,side*.24];
      const hand = arms?.[side]?.hand ?? (kind === 'stroller' ? [.44,.93,side*.19] : scooter ? [.44,.88,side*.20] : board ? [side*.20,1.12,side*.52] : [kind==='crutches'?.15:0,bodyY-.34,side*.26]);
      stick(rider,[0,bodyY+.1,side*.18],elbow,portrait ? .054 : .043,shirt,limb);
      stick(rider,elbow,hand,portrait ? .039 : .033,skin,limb);
      if (portrait) finished(part(rider, portraitSphere, hand, [.035,.044,.035], skin), 'skin');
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
  } else if (kind === 'stroller') {
    part(group, box, [.78,.47,0], [.64,.24,.42], '#455766');
    part(group, sphere, [.70,.66,0], [.24,.17,.23], '#7189a1');
    for (const side of [-1,1]) {
      for (const x of [.54,1.03]) wheel(group,x,.12,side*.20,.12,'#383640');
      stick(group,[.43,.91,side*.19],[.91,.28,side*.20],.019,'#667878');
      stick(group,[.56,.13,side*.2],[.98,.46,side*.2],.023,'#667878');
    }
  } else if (kind === 'older') {
    const hand = arms?.[1]?.hand ?? [0, bodyY - .34, .26];
    const [x, y, z] = hand;
    stick(group, [x + .048, y, z], [x + .16, .008, z + .041], .014, '#846c57');
    stick(group, [x + .052, y, z], [x - .061, y, z], .019, '#705a48');
  } else if (kind === 'dog') {
    const coat = ['#9e6d40','#8f7965','#5e4953'][index % 3];
    part(group,sphere,[.62,.32,.60],[.32,.17,.14],coat);
    part(group,sphere,[.89,.44,.60],[.15,.14,.13],coat);
    for (const x of [.44,.77]) for (const z of [.51,.69]) stick(group,[x,.27,z],[x+.03,.025,z],.035,coat);
    stick(group,[.37,.35,.6],[.17,.49,.62],.026,coat);
    stick(group,[.76,.37,.6],[.02,.85,.29],.012,'#514651');
  } else if (kind === 'student') {
    part(group, box, [-.15,1.19,0], [.16,.37,.25], '#b48a54');
  } else if (kind === 'worker') {
    part(group, box, [.02,.70,.25], [.19,.23,.12], '#675145');
  } else if (kind === 'fan' || kind === 'visitor') {
    part(group, box, [.01,1.35,0], [.22,.09,.24], kind === 'fan' ? '#d66f52' : '#e5b383');
    if (kind === 'visitor' && !portrait) part(group, box, [-.03,1.61,0], [.22,.06,.22], '#594467');
  }
  return { group, legs, kind };
}

export function journeyFigure(person) {
  const group = sculpt(person === 'elder' ? 'older' : 'visitor', 5, undefined, true).group;
  group.traverse(node => { if (node.isMesh) node.userData.retainGeometry = true; });
  return group;
}

export function walkingJourneyFigure(person) {
  const group = new THREE.Group();
  const actors = person === 'family' ? [strollerPortrait(), sculpt('walk', 0, undefined, true), sculpt('walk', 6, undefined, true)]
    : [sculpt(person === 'elder' ? 'older' : 'visitor', 5, undefined, true)];
  if (person === 'family') {
    actors[1].group.position.set(-.63, 0, .57);
    actors[2].group.position.set(-.98, 0, -.49);
    actors[2].group.scale.setScalar(.63);
  }
  group.add(...actors.map(actor => actor.group));
  return { group, step(distance, walking) {
    for (const [i, { group: body, legs }] of actors.entries()) {
      const stride = person === 'elder' ? .92 : i === 2 ? .68 : 1.22;
      const swing = walking ? Math.sin(distance * 2 * Math.PI / stride + i * 1.8) : 0;
      body.position.y = Math.abs(swing) * .024;
      for (const [side, leg] of legs.entries()) leg.rotation.z = (side ? 1 : -1) * swing * (person === 'elder' ? .21 : .34);
    }
  } };
}

export function createSplashActivity({ sprays, players }, ground, showPeople) {
  const visitors = new THREE.Group();
  visitors.visible = showPeople;
  const actors = players.map((spot, i) => {
    const arms = spot.child ? {
      '-1': { elbow: [.13,1.34,-.32], hand: [.24,1.52,-.42] },
      1: { elbow: [.16,1.20,.33], hand: [.35,1.35,.44] },
    } : undefined;
    const figure = sculpt('walk', i + 2, arms);
    if (spot.child) figure.group.scale.setScalar(.64 + i % 3 * .075);
    visitors.add(figure.group);
    return { ...figure, spot };
  });
  const dropsPerJet = 11;
  const droplets = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 7, 5),
    new THREE.MeshBasicMaterial({ color: '#d4f8ff' }), sprays.length * dropsPerJet);
  droplets.userData = { studyMaterial: true, studyGeometry: true, noShadow: true };
  droplets.frustumCulled = false;
  droplets.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const drop = new THREE.Object3D();
  function step(time, animate = true) {
    let active = 0, activeJets = 0;
    for (const [index, jet] of sprays.entries()) {
      const phase = (time + jet.zone * 3.6 + index % 3 * .42) % 12;
      if (phase > 4.8) continue;
      activeJets++;
      const burst = Math.min(1, (phase + .12) * 2, (4.85 - phase) * 2);
      for (let bead = 0; bead < dropsPerJet; bead++) {
        const flight = (bead / dropsPerJet + time * (1.1 + index % 3 * .16)) % 1;
        const direction = bead * 2.4 + index;
        const spread = (.07 + flight ** 2 * .47) * (index % 3 === 1 ? .75 : 1);
        const height = 4 * flight * (1 - flight) * jet.height * burst;
        drop.position.set(jet.x + Math.cos(direction) * spread, jet.y + height, jet.z + Math.sin(direction) * spread);
        const radius = (.073 + bead % 3 * .014) * burst;
        drop.scale.set(radius, radius * 1.5, radius);
        drop.updateMatrix();
        droplets.setMatrixAt(active++, drop.matrix);
      }
    }
    droplets.count = active;
    droplets.instanceMatrix.needsUpdate = true;
    if (visitors.visible || !animate) for (const [i, { group, legs, spot }] of actors.entries()) {
      const angle = time * (1.3 + i % 3 * .32) + i * 1.83;
      const x = spot.x + Math.cos(angle) * spot.radius * .60;
      const z = spot.z + Math.sin(angle) * spot.radius * .60;
      const running = spot.child ? Math.sin(time * 10 + i) : 0;
      group.position.set(x, ground(x, z) + (spot.child ? .23 + Math.abs(running) * .11 : .16), z);
      group.rotation.y = spot.child ? -angle - Math.PI / 2 : -(spot.turn ?? 0);
      legs.forEach((leg, side) => { leg.rotation.z = running * (side ? .43 : -.43); });
    }
    return activeJets;
  }
  step(.65, false);
  return { droplets, visitors, step, jets: sprays.length, children: players.filter(spot => spot.child).length };
}

function kneelingParent(catching = false) {
  const group = new THREE.Group();
  const coat = '#d17645', skin = '#e4b48c', pants = '#414459';
  part(group, sphere, [.22, .80, 0], [.18, .29, .19], coat).rotation.z = -.70;
  portraitHead(group, .45, .99, skin, '#573740');
  for (const side of [-1, 1]) {
    const z = side * .111;
    const knee = [side === 1 ? .40 : -.18, side === 1 ? .29 : .078, z];
    const foot = [side === 1 ? .27 : -.50, .065, z];
    stick(group, [0, .65, z], knee, .072, pants);
    stick(group, knee, foot, .055, pants);
    part(group, box, [foot[0] + .035, .045, z], [.20, .09, .12], '#332836');
    const elbow = side === 1 ? [.54, .53, .20] : [.40, .65, -.23];
    const hand = catching ? [.77, side === 1 ? .58 : .74, side * .20]
      : side === 1 ? [.87, .17, .22] : [.27, .43, -.17];
    stick(group, [.28, .92, side * .18], elbow, .055, coat);
    stick(group, elbow, hand, .048, coat);
    part(group, sphere, hand, [.047, .062, .042], skin);
  }
  return group;
}

function teddyBear() {
  const group = new THREE.Group();
  const fur = '#e0a540';
  part(group, sphere, [0, .115, 0], [.095, .101, .074], fur);
  part(group, sphere, [.018, .234, 0], [.085, .081, .077], fur);
  part(group, sphere, [.086, .208, 0], [.042, .034, .044], '#f9d296');
  for (const side of [-1, 1]) {
    part(group, sphere, [0, .295, side * .052], [.033, .034, .032], '#c2783e');
    part(group, sphere, [.02, .060, side * .069], [.053, .043, .041], fur);
    part(group, sphere, [.01, .132, side * .086], [.053, .038, .033], fur);
  }
  part(group, sphere, [.125, .219, 0], [.015, .015, .018], '#654138');
  part(group, box, [.056, .169, 0], [.070, .029, .126], '#bb4b51');
  return group;
}

const slideCenter = new THREE.CatmullRomCurve3([
  [.05, .14], [.41, .17], [.78, .30], [1.13, .56], [1.43, .96], [1.73, 1.34], [2.03, 1.52], [2.38, 1.53],
].map(([x, y]) => new THREE.Vector3(x, y, 0)));
const slideDeck = (() => {
  const positions = [], indices = [];
  for (let i = 0; i <= 30; i++) {
    const { x, y } = slideCenter.getPoint(i / 30);
    positions.push(x, y, -.35, x, y, .35);
    if (i) indices.push(2*i-2, 2*i-1, 2*i, 2*i-1, 2*i+1, 2*i);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
})();
const slideRail = new THREE.TubeGeometry(slideCenter, 30, .047, 8, false);
const slideChuteMaterial = new THREE.MeshLambertMaterial({ color: '#ca6256', side: THREE.DoubleSide });

function slidingChild() {
  const group = new THREE.Group();
  const shirt = '#d28d89', skin = '#e4b48c', pants = '#414459';
  part(group, portraitSphere, [-.065, .31, 0], [.112, .181, .133], shirt).rotation.z = .43;
  portraitHead(group, -.089, .52, skin, '#654637', false, true);
  for (const side of [-1, 1]) {
    const z = side * .093, hand = [.15, .60, side * .31];
    stick(group, [0, .17, z], [.17, .15, z], .048, pants, portraitLimb);
    stick(group, [.17, .15, z], [.33, .075, z], .032, pants, portraitLimb);
    part(group, portraitSphere, [.37, .082, z], [.074, .039, .041], '#655148');
    stick(group, [-.087, .36, side * .113], [.026, .42, side * .22], .037, shirt, portraitLimb);
    stick(group, [.026, .42, side * .22], hand, .025, skin, portraitLimb);
    part(group, portraitSphere, hand, [.026, .042, .023], skin);
  }
  return group;
}

export function playgroundEquipment(group, includePad = false) {
  const frame = '#778d8c', slide = '#ca6256', step = '#edae59';
  if (includePad) finished(part(group, roundPad, [0, .018, -.55], [3.95, .065, 2.95], '#b89277'), 'paving');
  const chute = new THREE.Mesh(slideDeck, slideChuteMaterial);
  chute.position.z = -.57;
  group.add(chute);
  for (const z of [-.92, -.22]) part(group, slideRail, [0, .052, z], [1, 1, 1], '#ad4c43');
  part(group, box, [2.48, 1.48, -.57], [.59, .12, .80], step);
  for (const x of [2.20, 2.75]) for (const z of [-.95, -.19]) {
    stick(group, [x, .03, z], [x, 2.14, z], .049, frame);
  }
  for (const z of [-.95, -.19]) {
    stick(group, [2.19, 2.09, z], [2.76, 2.09, z], .038, slide);
    stick(group, [3.39, .04, z], [2.75, 1.53, z], .035, frame);
  }
  for (let i = 1; i <= 4; i++) {
    const x = 3.39 - i * .132, y = i * .295;
    stick(group, [x, y, -.95], [x, y, -.19], .038, step);
  }
  for (const x of [-2.62, -.64]) {
    stick(group, [x, .04, -2.65], [x, 2.12, -1.97], .052, frame);
    stick(group, [x, .04, -1.30], [x, 2.12, -1.97], .052, frame);
  }
  stick(group, [-2.76, 2.11, -1.97], [-.50, 2.11, -1.97], .062, slide);
  for (const x of [-2.07, -1.17]) {
    for (const edge of [-.15, .15]) stick(group, [x + edge, 2.10, -1.97], [x + edge, .54, -1.88], .016, '#6b5755');
    part(group, box, [x, .51, -1.88], [.37, .068, .29], step);
  }
}

function strollerPortrait() {
  const pusher = sculpt('stroller', 5, undefined, true);
  part(pusher.group, sphere, [.94, .65, 0], [.13, .12, .12], '#d17f68');
  part(pusher.group, sphere, [.98, .80, 0], [.068, .072, .067], '#f2c8a9');
  part(pusher.group, sphere, [.97, .842, 0], [.072, .048, .07], '#d49d4d');
  for (const side of [-1, 1]) {
    stick(pusher.group, [.94, .625, side * .06], [1.10, .585, side * .07], .033, '#685c83');
    part(pusher.group, box, [1.12, .581, side * .07], [.10, .052, .061], '#fff1d4');
  }
  return pusher;
}

export function familyJourneyScene(staging, level, live = false, worldPlayground = false) {
  const group = new THREE.Group();
  const pusher = strollerPortrait();
  const parent = sculpt('walk', 0, undefined, true), child = sculpt('walk', 6, undefined, true);
  pusher.group.scale.setScalar(1.04);
  parent.group.scale.setScalar(1.12);
  child.group.scale.setScalar(.63);
  function at(figure, x, z, direction = 0, lift = 0) {
    figure.position.set(x, level(x, z) + lift, z);
    figure.rotation.y = -direction;
    group.add(figure);
  }
  if (staging === 'stroll') {
    for (const [i, actor] of [pusher, parent, child].entries()) {
      actor.legs.forEach((leg, side) => { leg.rotation.z = (side ? 1 : -1) * (i === 1 ? -.18 : .15); });
    }
    at(pusher.group, .61, .10, -.19);
    at(parent.group, -.69, .98, -.18);
    at(child.group, -1.21, 1.27, -.23);
    gardenTree(group, -3.68, level(-3.68, -.68), -.68, 5.4, 147);
    gardenTree(group, 6.15, level(6.15, -.96), -.96, 4.60, 168);
    meadow(group, -3.15, -.60, 1.34, .61, level, 258);
    meadow(group, 5.53, -1.04, 1.18, .54, level, 319);
  } else if (staging === 'retrieve') {
    at(pusher.group, 2.34, -1.64, Math.PI - .22);
    at(child.group, 2.82, -1.32, Math.PI + .20);
    at(kneelingParent(), -.93, .70, -.02);
    const toy = teddyBear();
    at(toy, .14, .98, -.46, .097);
    toy.rotateX(-Math.PI / 2);
    if (live) group.userData.step = time => {
      toy.position.y = level(toy.position.x, toy.position.z) + .097 + .22 * THREE.MathUtils.smoothstep(time, .5, 2.5);
      toy.rotation.x = -Math.PI / 2 * (1 - THREE.MathUtils.smoothstep(time, .5, 2.5));
    };
    else {
      meadow(group, -1.8, -1.49, .93, .39, level, 864);
      meadow(group, 2.9, -1.70, .78, .30, level, 872);
    }
  } else {
    if (!worldPlayground) playgroundEquipment(group, true);
    at(pusher.group, -2.04, -1.23, .35);
    at(kneelingParent(true), -.14, .25, -.45);
    const sliding = slidingChild(), position = new THREE.Vector3();
    at(sliding, 1.11, -.57, 2.68, .53);
    if (live) group.userData.step = time => {
      const t = 1 - THREE.MathUtils.smoothstep(time % 9, .7, 3.1);
      slideCenter.getPoint(t, position);
      sliding.position.set(position.x, position.y + .04, -.57);
    };
    else {
      gardenTree(group, -3.15, .025, -1.85, 3.75, 171);
      gardenTree(group, 2.70, .025, -2.45, 3.4, 301);
      meadow(group, -.38, -2.37, 2.66, .57, level, 19);
      meadow(group, 2.91, .47, .58, .83, level, 26);
      meadow(group, -2.75, 1.24, .53, .37, level, 31);
    }
  }
  group.traverse(node => { if (node.isMesh) { node.castShadow = true; node.receiveShadow = true; } });
  return group;
}

const roundPad = new THREE.CylinderGeometry(1, 1, 1, 36);
const waterRipples = new THREE.RingGeometry(.95, 1, 28).rotateX(-Math.PI / 2);
const newspaperPage = new THREE.PlaneGeometry(.56, .38);
const leafCluster = new THREE.IcosahedronGeometry(1, 1);
const grassBlade = (() => {
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([
    -.045,0,0, .045,0,0, .039,.38,.023, -.023,.40,.019, .052,.79,.15,
  ], 3));
  geometry.setIndex([0,1,2,0,2,3,3,2,4]);
  geometry.computeVertexNormals();
  return geometry;
})();
const grassShade = new THREE.MeshLambertMaterial({ color: '#a3ad83', side: THREE.DoubleSide });
let newsprint;

function landscapeRandom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function meadow(group, x, z, width, depth, level, seed) {
  const random = landscapeRandom(seed);
  const count = Math.min(950, Math.ceil(width * depth * 170));
  const blades = finished(new THREE.InstancedMesh(grassBlade, grassShade, count), 'foliage');
  blades.castShadow = blades.receiveShadow = true;
  const stem = new THREE.Object3D(), color = new THREE.Color();
  const shades = ['#839460', '#a6ab73', '#a69e65', '#758a60', '#c0a775'];
  for (let i = 0; i < count; i++) {
    const angle = random() * Math.PI * 2, r = Math.sqrt(random());
    const px = x + width * Math.cos(angle) * r, pz = z + depth * Math.sin(angle) * r;
    const height = .13 - r * .08 + .43 * random() ** 2;
    stem.position.set(px, level(px, pz) + .027, pz);
    stem.rotation.set((random() - .5) * .52, angle + 1.17, (random() - .5) * .48);
    stem.scale.set(.28 + random() * .7, height, .72);
    stem.updateMatrix();
    blades.setMatrixAt(i, stem.matrix);
    blades.setColorAt(i, color.set(shades[i % shades.length]));
  }
  group.add(blades);
}

function gardenTree(group, x, y, z, height, seed) {
  const tree = new THREE.Group();
  group.add(tree);
  const birch = seed % 2 === 0;
  const bark = birch ? '#c5b7a7' : '#776552';
  const crown = height * (birch ? .24 : .33);
  const trunkEnd = [x + .05, y + height * .77, z + .05];
  finished(stick(tree, [x, y, z], trunkEnd, .068 * height / 3.5, bark, portraitLimb), 'timber');
  const branches = [[-.45, .24, .72], [.31, .32, .80], [.43, -.16, .84], [.07, -.46, .78], [0, .02, .98]];
  const leaves = finished(new THREE.InstancedMesh(leafCluster, material('#91a17d'), branches.length * 29), 'foliage');
  leaves.castShadow = leaves.receiveShadow = true;
  const matrix = new THREE.Object3D(), color = new THREE.Color();
  const greens = birch ? ['#bac58f', '#a1b479', '#889c68', '#b6b777', '#90a668']
    : ['#b4b895','#819b71','#91a874','#c1b47e','#789572'];
  const random = landscapeRandom(seed);
  let i = 0;
  for (const [dx, dz, top] of branches) {
    const tip = [x + dx * crown, y + height * top, z + dz * crown];
    finished(stick(tree, [x, y + height * .54, z], tip, .026, bark, portraitLimb), 'timber');
    for (let n = 0; n < 29; n++) {
      const turn = random() * Math.PI * 2, radius = Math.sqrt(random()) * .62 * crown;
      const size = (.085 + .18 * random()) * crown;
      matrix.position.set(tip[0] + Math.cos(turn) * radius, tip[1] + (random() - .46) * crown * .78, tip[2] + Math.sin(turn) * radius);
      matrix.rotation.set(turn * .3, turn, random());
      matrix.scale.set(size * 1.22, size * (birch ? .86 : .64), size);
      matrix.updateMatrix();
      leaves.setMatrixAt(i, matrix.matrix);
      leaves.setColorAt(i++, color.set(greens[Math.floor(random() * greens.length)]));
    }
  }
  tree.add(leaves);
}

function bench(group) {
  const timber = '#9c7857', frame = '#625c56';
  for (const z of [-.55, .55]) {
    stick(group, [-.21, .02, z], [-.21, .82, z], .031, frame);
    stick(group, [.16, .02, z], [.16, .44, z], .03, frame);
  }
  for (const x of [-.18, -.04, .10]) finished(part(group, box, [x, .45, 0], [.13, .045, 1.37], timber), 'timber');
  for (const y of [.64, .78]) finished(part(group, box, [-.23, y, 0], [.05, .11, 1.37], timber), 'timber');
}

function paperInHand(group) {
  if (!newsprint) {
    const canvas = Object.assign(document.createElement('canvas'), { width: 256, height: 174 });
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff4d6'; ctx.fillRect(0, 0, 256, 174);
    ctx.fillStyle = '#4e514f'; ctx.font = 'bold 32px Georgia'; ctx.fillText('VILLAGE NEWS', 14, 42);
    ctx.fillRect(14, 49, 228, 3);
    ctx.fillStyle = '#9b9c8c'; ctx.fillRect(16, 63, 64, 41);
    for (const x of [16, 92, 166]) for (let y = x === 16 ? 115 : 63; y < 159; y += 9) ctx.fillRect(x, y, 55 + (y % 7), 2);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    newsprint = new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide });
  }
  const paper = new THREE.Mesh(newspaperPage, newsprint);
  paper.position.set(.47, .88, 0);
  paper.rotation.set(0, Math.PI / 2 + .07, -.18);
  group.add(paper);
}

function sittingResident(group, reading) {
  const { shirt, pants, skin } = residentPalette;
  finished(part(group, torsoShape, [0, .80, 0], [.145, .243, .19], shirt), 'fabric').rotation.z = -.11;
  residentHead(group, .066, 1.145);
  for (const side of [-1, 1]) {
    const z = side * .105;
    stick(group, [0, .49, z], [.39, .46, z], .063, pants);
    stick(group, [.39, .46, z], [.43, .07, z], .048, pants);
    part(group, box, [.49, .048, z], [.19, .08, .10], '#46373a');
    const elbow = reading ? [.22, .73, side * .24] : [.24, .64, side * .24];
    const hand = reading ? [.47, .77, side * .264] : side > 0 ? [.78, .61, .28] : [.37, .54, -.12];
    stick(group, [.03, .91, side * .16], elbow, .046, shirt);
    stick(group, elbow, hand, .035, skin);
    part(group, sphere, hand, [.052, .036, .035], skin);
  }
  stick(group, [-.07, .72, -.64], [.32, .045, -.74], .019, '#8a6655');
  stick(group, [-.13, .72, -.64], [.025, .72, -.64], .024, '#8a6655');
  if (reading) paperInHand(group);
}

function pondDuck(group, x, z, heading, pale) {
  const duck = new THREE.Group();
  duck.position.set(x, .10, z);
  duck.rotation.y = -heading;
  const body = pale ? '#e4d7b7' : '#8c755f', head = pale ? '#efe6c8' : '#386b5c';
  part(duck, sphere, [0, .08, 0], [.22, .105, .118], body);
  part(duck, sphere, [-.05, .12, .027], [.143, .062, .091], pale ? '#bdaf92' : '#5f7369');
  part(duck, sphere, [.128, .164, 0], [.063, .116, .068], head);
  part(duck, sphere, [.173, .235, 0], [.083, .072, .073], head);
  part(duck, sphere, [.255, .208, 0], [.084, .026, .043], '#d99248');
  for (const side of [-1, 1]) part(duck, sphere, [.195, .252, side * .060], [.015, .015, .015], '#332c2c');
  group.add(duck);
  for (const ripple of [1, 1.38]) part(group, waterRipples, [x, .087, z], [.30 * ripple, 1, .20 * ripple], '#9dbec1');
  return duck;
}

function duckPond(group, live) {
  part(group, roundPad, [2.08, .022, -.35], [2.77, .09, 1.78], '#b6aa8b');
  finished(part(group, roundPad, [2.08, .044, -.35], [2.58, .08, 1.59], '#62969f'), 'water');
  const ducks = [[1.27, .29, 3.01, false], [2.45, .56, 2.7, true], [2.72, -.60, 2.35, false]];
  const flock = ducks.map(([x, z, heading, pale]) => pondDuck(group, x, z, heading, pale));
  if (live) group.userData.step = time => {
    for (const [i, duck] of flock.entries()) {
      const [x, z, heading] = ducks[i], phase = time * .8 + i * 1.8;
      duck.position.set(x + .17 * Math.sin(phase), .10 + .013 * Math.cos(phase * 3), z + .15 * Math.cos(phase));
      duck.rotation.y = -heading + .36 * Math.cos(phase);
    }
  };
  else {
    meadow(group, 1.95, -2.12, 1.53, .35, () => 0, 478);
    meadow(group, 4.34, .81, .38, .59, () => 0, 234);
    gardenTree(group, -1.18, 0, -1.60, 3.62, 95);
  }
  for (let i = 0; i < 14; i++) {
    const angle = i * .19 + 2.5;
    const size = .074 + (i % 4) * .021;
    const rock = part(group, leafCluster, [2.08 + Math.cos(angle) * 2.61, .081, -.35 + Math.sin(angle) * 1.66],
      [size * 1.7, size * .62, size], ['#a69884', '#999181', '#c4b29a'][i % 3]);
    rock.rotation.y = angle * 1.5;
  }
  for (const [x, z, radius] of [[.44,-1.14,.17],[.70,-1.22,.11],[3.68,.61,.13],[3.94,.53,.20],[4.18,.39,.11]])
    finished(part(group, roundPad, [x, .091, z], [radius, .008, radius * .81], '#688b59'), 'foliage');
  for (const [x, y, z] of [[.10,.61,.88],[.33,.54,.78],[.55,.43,.67],[.80,.29,.54],[1.05,.15,.43],[1.20,.10,.44]]) {
    part(group, sphere, [x, y, z], [.022, .018, .02], '#ebc387');
  }
  for (const [x, z] of [[.10,-1.47],[.45,-1.71],[1.04,-1.92],[3.16,-1.73],[4.03,-1.21],[4.60,-.66],[3.64,.97]]) {
    for (const [dx, dz, height] of [[-.12,.06,.43],[.06,.07,.62],[.17,-.10,.51]]) {
      stick(group, [x, .015, z], [x + dx, height, z + dz], .016, '#70896b');
      part(group, sphere, [x + dx, height, z + dz], [.024, .077, .026], '#a18656');
    }
  }
}

const gardenBend = x => .72 * Math.sin(x * .52);
const gardenPath = (() => {
  const points = [], triangles = [];
  for (let i = 0; i <= 25; i++) {
    const x = -5 + i * .4, z = gardenBend(x);
    points.push(x, .060, z - .87, x, .060, z + .87);
    if (i) triangles.push(2*i-2, 2*i-1, 2*i, 2*i-1, 2*i+1, 2*i);
  }
  const mesh = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  mesh.setIndex(triangles);
  mesh.computeVertexNormals();
  return mesh;
})();

function landscapedWalk(group) {
  finished(part(group, roundPad, [0, .014, 0], [5.45, .050, 3.08], '#718d69'), 'public');
  finished(part(group, gardenPath, [0, 0, 0], [1, 1, 1], '#e8ddbc'), 'paving');
  for (const [i, [x, z, height]] of [[-3,1.72,3.8],[-1.5,-1.75,3.26],[.4,1.85,4],[2.1,-1.72,3.4],[3.52,1.82,3.75],[4.1,-1.11,3.24]].entries()) {
    gardenTree(group, x, .04, z, height, 23 + i * 33);
    part(group, roundPad, [x,.051,z], [.70,.06,.46], '#a89677');
  }
  for (const side of [-1, 1]) for (let i = 0; i < 16; i++) {
    const x = -4.1 + i * .50, z = gardenBend(x) + side * (1.19 + .17 * Math.cos(i * 1.8));
    const size = .15 + .10 * (i % 3) / 2;
    finished(part(group, leafCluster, [x, .10, z], [.22 + size * .49, size, .24], ['#72936f','#a1ad6e','#567d61'][i % 3]), 'foliage');
  }
  for (const side of [-1, 1]) for (const x of [-3.3, -.9, 1.5, 3.55]) {
    meadow(group, x, gardenBend(x) + side * 1.43, .74, .30, () => .065, Math.floor(100 * (x + 8) + side));
  }
}

export function olderJourneyScene(staging, fieldScale = 1, live = false) {
  const group = new THREE.Group();
  if (staging === 'garden-walk') {
    const planting = new THREE.Group();
    landscapedWalk(planting);
    planting.scale.set(fieldScale, 1, fieldScale);
    group.add(planting);
    const resident = sculpt('older', 5, {
      '-1': { elbow: [-.06, 1.03, -.21], hand: [-.16, .86, -.23] },
      '1': { elbow: [.12, 1.02, .22], hand: [.23, .86, .25] },
    }, true);
    resident.group.position.set(-.40 * fieldScale, .057, gardenBend(-.40) * fieldScale);
    resident.group.rotation.y = -.20;
    resident.legs[0].rotation.z = -.23;
    group.add(resident.group);
  } else {
    const seat = new THREE.Group();
    seat.position.set(-.84, .03, staging === 'duck-pond' ? .66 : 0);
    bench(seat);
    sittingResident(seat, staging === 'newspaper');
    group.add(seat);
    if (staging === 'newspaper' && !live) {
      finished(part(group, roundPad, [-.61, .013, .12], [1.21, .045, .93], '#bcb39e'), 'paving');
      gardenTree(group, -1.55, 0, -1.22, 3.4, 78);
      meadow(group, -1.70, -.93, 1.10, .63, () => 0, 362);
      meadow(group, .42, -.80, .57, .33, () => 0, 366);
    }
    if (staging === 'duck-pond') duckPond(group, live);
  }
  group.traverse(node => { if (node.isMesh) { node.castShadow = node.geometry !== waterRipples; node.receiveShadow = true; } });
  return group;
}

const visitorArms = {
  directions: {
    '-1': { elbow: [.09, .95, -.22], hand: [.38, 1.00, -.14] },
    '1': { elbow: [.08, .96, .22], hand: [.38, 1.00, .12] },
  },
  'river-selfie': {
    '-1': { elbow: [.22, 1.34, -.39], hand: [.54, 1.66, -.62] },
    '1': { elbow: [-.10, .94, .24], hand: [.10, 1.01, .28] },
  },
};

function foldedMap(group) {
  const map = new THREE.Group();
  map.position.set(.385, 1.025, 0);
  map.rotation.z = -.24;
  part(map, box, [0, 0, 0], [.25, .018, .33], '#f5eacf');
  part(map, box, [.025, .012, -.079], [.082, .006, .13], '#90ada2');
  stick(map, [-.10, .019, -.07], [.045, .019, -.02], .011, '#798faa');
  stick(map, [.045, .019, -.02], [.08, .019, .13], .010, '#798faa');
  group.add(map);
}

function shopNames() {
  const canvas = Object.assign(document.createElement('canvas'), { width: 576, height: 48 });
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#445463'; ctx.fillRect(0, 0, 576, 48);
  ctx.font = '600 24px system-ui'; ctx.textAlign = 'center'; ctx.fillStyle = '#f7e8c4';
  for (const [i, label] of ['MARKET', 'CAFE', 'BOOKS'].entries()) ctx.fillText(label, 96 + i * 192, 33);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide });
}

const storeSign = new THREE.PlaneGeometry(8.3, .36);
const shopGlass = new THREE.MeshLambertMaterial({ color: '#a6d4e7', transparent: true, opacity: .23, depthWrite: false });
const storeLight = new THREE.MeshBasicMaterial({ color: '#ffe6af' });
let storeSignMaterial;

function podiumStorefront(group) {
  const concrete = '#e5d9c1', edge = '#afa694', trim = '#647982';
  finished(part(group, box, [0, .014, -.90], [10.8, .09, 5.6], '#c9bda7'), 'paving');
  part(group, box, [0, 4.13, -1.45], [10.75, .32, 5.38], concrete);
  part(group, box, [0, 4.34, -1.52], [10.42, .17, 5.12], edge);
  part(group, box, [0, 5.33, -2.03], [9.75, 1.85, 3.30], '#89acbf');
  part(group, box, [0, 6.27, -2.02], [10.03, .20, 3.48], concrete);
  for (const x of [-4.7,-1.56,1.56,4.7]) {
    part(group, cylinder, [x, 1.44, .91], [.135, 2.88, .15], concrete);
    part(group, podiumCapital, [x, 3.42, .91], [.35, 1.06, .37], concrete);
    part(group, cylinder, [x, .09, .91], [.22, .16, .23], edge);
  }
  part(group, box, [0, 1.48, -2.23], [9.03, 2.95, .17], '#b9a288');
  for (const x of [-2.77, 0, 2.77]) {
    finished(part(group, box, [x, .61, -1.84], [1.88, 1.05, .61], '#b6825d'), 'timber');
    part(group, box, [x, 2.58, -1.66], [1.9, .10, .32], '#f3d4a4');
    const lightStrip = new THREE.Mesh(box, storeLight);
    lightStrip.position.set(x, 2.515, -1.66);
    lightStrip.scale.set(1.77, .024, .049);
    group.add(lightStrip);
    const displayLight = new THREE.PointLight('#ffce92', 9, 5.3, 1.85);
    displayLight.position.set(x, 2.31, -1.52);
    group.add(displayLight);
    for (let i = 0; i < 5; i++) {
      const color = ['#cc7754', '#c5b77e', '#8fa991', '#e2c295', '#7c938f'][i];
      part(group, box, [x - .70 + i * .34, 1.31 + i % 2 * .055, -1.79], [.21, .36 + i % 2 * .15, .24], color);
    }
    const glass = new THREE.Mesh(box, shopGlass);
    glass.position.set(x, 1.43, -1.30); glass.scale.set(2.69, 2.86, .033);
    group.add(glass);
    for (const u of [-1.36, -.38, .38, 1.36]) part(group, box, [x + u, 1.48, -1.26], [.045, 2.91, .058], trim);
    part(group, box, [x, 1.0, -1.22], [.40, .045, .055], '#c3a378');
  }
  part(group, box, [0, 3.00, -1.28], [8.44, .13, .10], trim);
  storeSignMaterial ??= shopNames();
  const sign = new THREE.Mesh(storeSign, storeSignMaterial);
  sign.position.set(0, 3.18, -1.20);
  group.add(sign);
}

const podiumCapital = new THREE.CylinderGeometry(1, .39, 1, 9);

function shoppingBag(group, color) {
  finished(part(group, box, [.005, .57, .27], [.22, .30, .105], color), 'fabric');
  for (const z of [.23, .31]) {
    stick(group, [-.073, .71, z], [-.032, .835, .267], .008, '#8c6850');
    stick(group, [.074, .71, z], [.030, .835, .267], .008, '#8c6850');
  }
}

function riverRail(group, level) {
  const top = '#987b5e', steel = '#5e716d';
  const spans = [];
  for (const z of [-4.2, -2.1, 0, 2.1, 4.2]) {
    const x = -1.47 + z * .13;
    const y = level(x, z);
    stick(group, [x, y, z], [x, y + 1.04, z], .025, steel, portraitLimb);
    spans.push([x, y, z]);
  }
  for (let i = 1; i < spans.length; i++) {
    const [a, b] = [spans[i - 1], spans[i]];
    for (const height of [.30, .61, .92, 1.08]) {
      const cap = height === 1.08;
      stick(group, [a[0], a[1] + height, a[2]], [b[0], b[1] + height, b[2]], cap ? .041 : .012, cap ? top : steel);
    }
  }
}

export function visitorJourneyScene(staging, level, fieldScale, live = false) {
  const group = new THREE.Group();
  function actor(kind, variant, x, z, angle, arms, size = 1) {
    const { group: figure, legs } = sculpt(kind, variant, arms, true);
    x *= fieldScale;
    z *= fieldScale;
    figure.position.set(x, level(x, z), z);
    figure.rotation.y = -angle;
    figure.scale.setScalar(size);
    if (!arms) legs.forEach((leg, i) => { leg.rotation.z = (i ? 1 : -1) * .11; });
    group.add(figure);
    return figure;
  }
  if (staging === 'directions') {
    const visitor = actor('visitor', 5, .84, -.13, 2.72, visitorArms.directions);
    foldedMap(visitor);
    const personPointing = actor('walk', 0, .13, .23, 2.7, { '-1': { elbow: [.24, 1.25, -.22], hand: [.59, 1.49, -.33] } });
    stick(personPointing, [.591, 1.50, -.338], [.695, 1.572, -.346], .012, skins[0], portraitLimb);
    const crowd = [[-2.1,-.80], [2.22,-.62], [-1.45,-1.65], [1.53,-1.28], [-2.40,-1.69], [-.54,-1.84], [.40,-2.25],
      [2.43,-2.12], [-1.65,-2.90], [.01,-3.14], [1.31,-2.60], [3.08,-1.22], [-3.00,-.62], [2.03,-3.45], [-2.55,-3.24], [.92,-3.76]];
    for (const [i, [x, z]] of (live ? crowd.slice(0, 4) : crowd).entries()) actor(i % 5 === 0 ? 'student' : i % 7 === 0 ? 'older' : 'walk', i + 6,
      x, z, [2.4, .46, 3.84, 1.30][i % 4] + .07 * i, undefined, .88 + .035 * (i % 6));
    if (live) group.userData.step = time => { personPointing.rotation.y = -2.7 + .24 * Math.sin(time * 1.2); };
    else gardenTree(group, -2.75 * fieldScale, level(-2.75 * fieldScale, -2.54 * fieldScale), -2.54 * fieldScale, 3.85, 149);
  } else if (staging === 'podium-shops') {
    if (!live) podiumStorefront(group);
    shoppingBag(actor('visitor', 5, .78, .91, 1.43), '#cba986');
    shoppingBag(actor('walk', 4, -1.21, .33, .83), '#a97961');
    actor('worker', 8, 2.67, -1.37, 2.60, undefined, .95);
    actor('walk', 3, -2.46, -1.17, .48, undefined, .94);
  } else {
    const visitor = actor('visitor', 5, 0, .46, -.17, visitorArms['river-selfie']);
    const phone = new THREE.Group();
    phone.position.set(.55, 1.715, -.623);
    phone.rotation.y = .24;
    phone.rotation.z = -.12;
    part(phone, box, [0, 0, 0], [.020, .159, .084], '#453747');
    part(phone, box, [.011, .048, -.019], [.006, .027, .026], '#786775');
    part(phone, sphere, [.015, .052, -.020], [.004, .007, .007], '#26283c');
    visitor.add(phone);
    if (live) group.userData.step = time => { visitor.rotation.y = .17 + .21 * Math.sin(time * 1.1); };
    else {
      riverRail(group, level);
      meadow(group, -1.22, -1.26, 1.09, .61, level, 807);
      meadow(group, -1.50, 1.41, 1.25, .43, level, 340);
    }
  }
  group.traverse(node => { if (node.isMesh) { node.castShadow = !node.material.transparent; node.receiveShadow = true; } });
  return group;
}

export function journeyEventFigure(person, staging, { parcel, setting, water } = {}) {
  if (!staging || ['stroll', 'garden-walk', 'community-visit'].includes(staging)
    || (!parcel && ['newspaper', 'duck-pond', 'playground'].includes(staging))) return null;
  const stage = new THREE.Group();
  if (setting === 'reading-bench') {
    sittingResident(stage, true);
    return { group: stage };
  }
  if (setting === 'park-pond' && water) {
    const visitor = sculpt('older', 5, {
      '-1': { elbow: [.15, 1.05, -.24], hand: [.42, .94, -.22] },
      '1': { elbow: [.02, .98, .23], hand: [.10, .77, .29] },
    }, true);
    stage.add(visitor.group);
    const birds = new THREE.Group();
    birds.position.set(water.reach - water.radius * .54, water.rise, 0);
    stage.add(birds);
    const flock = [[0, .37], [.72, -.5], [.53, 1.05]].map(([x, z], i) => pondDuck(birds, x, z, Math.PI - .22 * i, i === 1));
    const feed = Array.from({ length: 6 }, () => part(stage, sphere, [0, 0, 0], [.023, .019, .021], '#ebc387'));
    return { group: stage, step(time) {
      const phase = time % 9;
      const crouch = THREE.MathUtils.smoothstep(phase, .65, 2.4) * (1 - THREE.MathUtils.smoothstep(phase, 5.7, 7.4));
      visitor.group.scale.y = 1 - .20 * crouch;
      visitor.group.rotation.z = -.19 * crouch;
      for (const [i, leg] of visitor.legs.entries()) leg.rotation.z = (.14 - i * .22) * crouch;
      for (const [i, bird] of flock.entries()) {
        bird.position.y = .10 + .015 * Math.sin(time * 4 + i);
        bird.rotation.y = Math.PI + .22 * i + .2 * Math.cos(time + i);
      }
      for (const [i, crumb] of feed.entries()) {
        const t = (phase - 2.7 - i * .093) / .75;
        crumb.visible = t > 0 && t < 1;
        if (crumb.visible) crumb.position.set(.48 + t * birds.position.x, .76 * (1 - t) + (water.rise + .10) * t
          + Math.sin(t * Math.PI) * .52, -.22 + (.08 + .06 * i) * t);
      }
    } };
  }
  const subject = person === 'family' ? familyJourneyScene(staging, () => 0, true, setting === 'park-playground')
    : person === 'elder' ? olderJourneyScene(staging, 1, true)
      : visitorJourneyScene(staging, () => 0, .62, true);
  if (staging === 'duck-pond') subject.position.x = -1.25;
  if (person !== 'solo') subject.scale.set(.73, 1, .73);
  stage.add(subject);
  return { group: stage, step: subject.userData.step };
}

let communitySign;
export function communityEntrance({ x, y, z, angle }) {
  const group = new THREE.Group();
  const trim = '#637c83';
  group.position.set(x, y, z);
  group.rotation.y = -angle;
  part(group, box, [0, 1.13, 0], [1.86, 2.26, .16], trim);
  for (const side of [-1, 1]) {
    part(group, box, [.44 * side, 1.17, 0], [.80, 1.98, .19], '#87adbd');
    part(group, box, [.11 * side, 1.06, 0], [.032, .25, .26], '#ded9bc');
  }
  if (!communitySign) {
    const canvas = Object.assign(document.createElement('canvas'), { width: 512, height: 96 });
    const ink = canvas.getContext('2d');
    ink.fillStyle = '#344d55';
    ink.fillRect(0, 0, canvas.width, canvas.height);
    ink.fillStyle = '#fff8e2';
    ink.font = '600 36px system-ui';
    ink.textAlign = 'center';
    ink.fillText('Community centre', 256, 59);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    communitySign = new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide });
  }
  for (const side of [-1, 1]) {
    const sign = new THREE.Mesh(storeSign, communitySign);
    sign.scale.set(.225, .86, 1);
    sign.position.set(0, 2.42, .095 * side);
    sign.rotation.y = side === -1 ? Math.PI : 0;
    group.add(sign);
  }
  return group;
}

const speed={bike:3.8,ebike:5,scooter:3.5,board:2.65,cart:4.2,chair:1.18,crutches:.86,walk:1.36,
  family:1.04,stroller:1.07,older:.79,dog:1.17,student:1.33,worker:1.45,fan:1.38,visitor:1.17};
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
  const roles={bike:48,walk:28,chair:12,crutches:12,ebike:10,scooter:8,board:8,cart:5,
    family:8,stroller:6,older:9,dog:8,student:9,worker:10,fan:9,visitor:8};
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
  const courtyardPeople = [...models.filter(model => ['family','stroller','older','dog','student','walk'].includes(model.kind)),
    ...models.filter(model => model.kind === 'chair').slice(0,7), ...models.filter(model => model.kind === 'crutches').slice(0,7)];
  const laneTraffic = models.filter(model => model.kind === 'bike' || model.laneOnly);
  function setStudyPaths(paths, lanes, destinations = {}, siteRoutes = []){
    const roam=siteRoutes.map(item=>route(item.points,item.closed)).filter(Boolean);
    const court=paths.map(item=>route(item.points,item.closed)).filter(Boolean);
    const rides=lanes.map(item=>route(item.points,item.closed)).filter(Boolean);
    if (roam.length) models.forEach((model, i) => {
      model.baseRoute = roam[i % roam.length];
      if (!model.laneOnly) model.route = model.baseRoute;
      model.phase = model.baseRoute.length * ((i * .61803398875) % 1);
    });
    for(const [index,body] of courtyardPeople.entries()){
      const excursion = index % 3 === 0 && court.length ? court[Math.floor(index / 3) % court.length] : null;
      body.route=excursion ?? body.baseRoute;
      body.isCourt=Boolean(excursion);
      if (excursion && roam.length) body.phase = excursion.length * ((index * .61803398875) % 1);
    }
    for (const [index, model] of laneTraffic.entries()) {
      model.onLane = rides.length > 0;
      model.route = rides[index % rides.length] ?? (model.laneOnly ? null : model.baseRoute);
    }
    for (const kind of ['worker', 'fan', 'visitor']) {
      const routes = (destinations[kind] ?? []).map(points => route(points)).filter(Boolean);
      models.filter(model => model.kind === kind).forEach((model, i) => { model.route = routes[i % routes.length] ?? model.baseRoute; });
    }
    scene.userData.mobility = [...new Set(laneTraffic.filter(model => model.onLane).map(model => model.kind))];
    scene.userData.roamingRoutes = roam.length;
    scene.userData.roamingVisits = court.length + Object.values(destinations).flat().length;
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
