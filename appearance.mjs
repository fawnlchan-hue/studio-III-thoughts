import * as THREE from 'three';
import { parcelUses, tiers } from './plan-core.mjs';

export const pathRoles = { blue:'high',lightBlue:'moderate',white:'low' };
export const networkMaterials = {
  high: [.174, .2107, .5225],
  moderate: [.2684, .321, .762],
  low: [.5782, .7754, .9661],
};
const originalPathColors = Object.fromEntries(Object.entries(networkMaterials)
  .map(([tier, channels]) => [tier, '#' + new THREE.Color(...channels).getHexString()]));
const previousPathDefaults = { high:'#6879ad', moderate:'#adbfe4', low:'#fffefa' };
const deckThickness = { high: .75, moderate: .50, low: .25 };
export const textures = { solid:'Solid', hatch:'Diagonal hatch', grid:'Crosshatch', dots:'Dots', bands:'Parallel bands', pavers:'Paving joints', grain:'Fine grain' };
export const makeAppearance = source => ({
  programs:Object.fromEntries(Object.entries(parcelUses).map(([id, info])=>[id, style(source?.programs?.[id],info[1])])),
  paths:Object.fromEntries(Object.keys(tiers).map(id=>{
    const path = source?.paths?.[id];
    const thickness = Number.isFinite(path?.thickness) ? Math.min(6, Math.max(0, path.thickness)) : deckThickness[id];
    const migrated = typeof path?.color === 'string' && path.color.toLowerCase() === previousPathDefaults[id]
      ? { ...path, color: originalPathColors[id] } : path;
    return [id, { ...style(migrated,originalPathColors[id]), thickness, deckVisible: path?.deckVisible !== false }];
  })),
});
function style(value, fallback){
  return {
    color:/^#[a-fA-F0-9]{6}$/.test(value?.color??'') ? value.color : fallback,
    texture:Object.hasOwn(textures, value?.texture)?value.texture:'solid',
    scale:Number.isFinite(value?.scale)?Math.min(30,Math.max(1,value.scale)):6,
  };
}

const paths={
  hatch:'M-4 4L4 -4 M-2 10L10 -2 M4 12L12 4',
  grid:'M-4 4L4 -4 M-2 10L10 -2 M4 12L12 4 M-4 4L4 12 M-2 -2L10 10 M4 -4L12 4',
  bands:'M0 0.3H8 M0 3.8H8',
  pavers:'M0 0H8 M0 4H8 M0 8H8 M4 0V4 M0 4V8 M8 4V8',
};
const dots={dots:[[2,2,.75],[6,6,.75]],grain:[[.7,2.4,.25],[1.8,5.9,.35],[3,1.2,.23],[4.5,4.1,.32],[7.1,6.2,.31],[5.6,7.6,.2],[6.8,2.1,.24]]};

export function patternDefinitions(root, svg, appearance) {
  const defs=svg('defs');
  for(const [family,styles] of Object.entries(appearance))for(const [id,item] of Object.entries(styles)){
    if(item.texture==='solid')continue;
    const pattern=svg('pattern',{id:'style-'+family+'-'+id,patternUnits:'userSpaceOnUse',width:item.scale,height:item.scale,viewBox:'0 0 8 8'});
    pattern.append(svg('rect',{width:8,height:8,fill:item.color}));
    if(paths[item.texture])pattern.append(svg('path',{d:paths[item.texture],stroke:'#26182e','stroke-opacity':'.49','stroke-width':'.48',fill:'none'}));
    for(const [x,y,r] of dots[item.texture]??[])pattern.append(svg('circle',{cx:x,cy:y,r,fill:'#26182e','fill-opacity':'.62'}));
    defs.append(pattern);
  }
  root.append(defs);
}

export function planPaint(appearance,family,id) {
  const item=appearance[family][id];
  return item.texture==='solid'?item.color:'url(#style-'+family+'-'+id+')';
}

export function mobilityHue(color) {
  const tint = new THREE.Color(color);
  const { h, s, l } = tint.getHSL({}, THREE.SRGBColorSpace);
  const lightness = l < .72 ? l + .037 : l - .045;
  return '#' + tint.setHSL(h - .035, s, lightness, THREE.SRGBColorSpace).getHexString();
}

export function terrainPaint([west, north, east, south], baseColor) {
  const border = 2;
  const x0 = west - border, z0 = north - border;
  const width = east - west + 2 * border, depth = south - north + 2 * border;
  const density = 4096 / Math.max(width, depth);
  const canvas = Object.assign(document.createElement('canvas'), {
    width: Math.ceil(width * density), height: Math.ceil(depth * density),
  });
  const pen = canvas.getContext('2d', { willReadFrequently: true });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  map.repeat.set(1 / width, -1 / depth);
  map.offset.set(-x0 / width, (z0 + depth) / depth);
  map.updateMatrix();
  map.userData.alphaAt = uv => pen.getImageData(
    Math.min(canvas.width - 1, Math.floor(uv.x * canvas.width)),
    Math.min(canvas.height - 1, Math.floor(uv.y * canvas.height)), 1, 1,
  ).data[3] / 255;

  function drawRings(rings) {
    pen.beginPath();
    for (const ring of rings) {
      const [[x, z], ...rest] = ring;
      pen.moveTo(x, z);
      for (const [px, pz] of rest) pen.lineTo(px, pz);
      pen.closePath();
    }
    pen.fill('evenodd');
  }
  function paint(showTerrain, parcels, planting, replacements) {
    pen.resetTransform();
    pen.clearRect(0, 0, canvas.width, canvas.height);
    if (showTerrain) {
      pen.fillStyle = baseColor;
      pen.fillRect(0, 0, canvas.width, canvas.height);
    }
    const sx = canvas.width / width, sz = canvas.height / depth;
    pen.setTransform(sx, 0, 0, sz, -x0 * sx, -z0 * sz);
    pen.globalAlpha = showTerrain ? .57 : 1;
    for (const { rings, color } of parcels) {
      pen.fillStyle = color;
      drawRings(rings);
    }
    pen.globalAlpha = 1;
    for (const { rings, color } of planting) {
      pen.fillStyle = color;
      drawRings(rings);
    }
    pen.globalCompositeOperation = 'destination-out';
    pen.fillStyle = '#000';
    pen.beginPath();
    for (const { positions, indices } of replacements) for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
      pen.moveTo(positions[a], positions[a + 2]);
      // Keep a consistent winding when ground and path patches cover the same area.
      const clockwise = (positions[b] - positions[a]) * (positions[c + 2] - positions[a + 2])
        > (positions[c] - positions[a]) * (positions[b + 2] - positions[a + 2]);
      for (const index of clockwise ? [b, c] : [c, b]) pen.lineTo(positions[index], positions[index + 2]);
      pen.closePath();
    }
    pen.fill();
    pen.globalCompositeOperation = 'source-over';
    map.needsUpdate = true;
  }
  return { map, paint };
}

const textures3d = new Map();

let stoneJointMap;
export function pavingFinish() {
  if (stoneJointMap) return stoneJointMap;
  const tile = Object.assign(document.createElement('canvas'), { width: 128, height: 128 });
  const pen = tile.getContext('2d');
  for (const [row, col, value] of [[0,0,251],[0,1,248],[1,0,246],[1,1,252]]) {
    pen.fillStyle = `rgb(${value}, ${value}, ${value})`;
    pen.fillRect(col * 64, row * 64, 64, 64);
  }
  pen.strokeStyle = '#dededc';
  pen.lineWidth = 1.4;
  pen.beginPath();
  for (const at of [0, 64, 128]) {
    pen.moveTo(at, 0); pen.lineTo(at, 128);
    pen.moveTo(0, at); pen.lineTo(128, at);
  }
  pen.stroke();
  stoneJointMap = new THREE.CanvasTexture(tile);
  stoneJointMap.wrapS = stoneJointMap.wrapT = THREE.RepeatWrapping;
  stoneJointMap.colorSpace = THREE.SRGBColorSpace;
  stoneJointMap.anisotropy = 4;
  return stoneJointMap;
}

export function textureFor(item){
  if(item.texture==='solid')return null;
  const key=item.texture+':'+item.scale;
  if(textures3d.has(key))return textures3d.get(key);
  const tile=Object.assign(document.createElement('canvas'),{width:96,height:96});
  const pen=tile.getContext('2d');
  pen.scale(12,12);
  pen.fillStyle='#ffffff';pen.fillRect(0,0,8,8);
  pen.strokeStyle='rgba(25,17,31,.54)';pen.fillStyle='rgba(25,17,31,.62)';pen.lineWidth=.48;
  if(paths[item.texture])pen.stroke(new Path2D(paths[item.texture]));
  for(const [x,y,r] of dots[item.texture]??[]){pen.beginPath();pen.arc(x,y,r,0,Math.PI*2);pen.fill();}
  const texture=new THREE.CanvasTexture(tile);
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  texture.colorSpace=THREE.SRGBColorSpace;
  texture.repeat.setScalar(6/item.scale);
  textures3d.set(key,texture);
  if(textures3d.size>90){
    const oldest=textures3d.keys().next().value;
    textures3d.get(oldest).dispose();textures3d.delete(oldest);
  }
  return texture;
}
