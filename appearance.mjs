import * as THREE from 'three';
import { parcelUses, tiers } from './plan-core.mjs';

export const pathRoles = { blue:'high',lightBlue:'moderate',white:'low' };
const originalPathColors = { high:'#6879ad',moderate:'#adbfe4',low:'#fffefa' };
const deckThickness = { high: .75, moderate: .50, low: .25 };
export const textures = { solid:'Solid', hatch:'Diagonal hatch', grid:'Crosshatch', dots:'Dots', bands:'Parallel bands', pavers:'Paving joints', grain:'Fine grain' };
export const makeAppearance = source => ({
  programs:Object.fromEntries(Object.entries(parcelUses).map(([id, info])=>[id, style(source?.programs?.[id],info[1])])),
  paths:Object.fromEntries(Object.keys(tiers).map(id=>{
    const path = source?.paths?.[id];
    const thickness = Number.isFinite(path?.thickness) ? Math.min(6, Math.max(0, path.thickness)) : deckThickness[id];
    return [id, { ...style(path,originalPathColors[id]), thickness, deckVisible: path?.deckVisible !== false }];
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

const textures3d = new Map();

export const glazingRepeat = { bays: 8, floors: 8, bayWidth: 2.45, floorHeight: 3.3 };
let apartmentTextures;

export function apartmentGlazing(color) {
  if (!apartmentTextures) {
    const tile = 24;
    const { bays, floors } = glazingRepeat;
    const images = [0, 1].map(() => Object.assign(document.createElement('canvas'), { width: tile * bays, height: tile * floors }));
    const [facade, light] = images.map(image => image.getContext('2d'));
    facade.fillStyle = '#515762';
    facade.fillRect(0, 0, images[0].width, images[0].height);
    light.fillStyle = '#000000';
    light.fillRect(0, 0, images[1].width, images[1].height);
    for (let floor = 0; floor < floors; floor++) for (let bay = 0; bay < bays; bay++) {
      const x = bay * tile, y = floor * tile;
      const choice = (bay * 13 + floor * 17 + bay * floor * 7) % 19;
      const lit = [2, 5, 8, 12, 16].includes(choice);
      const grad = facade.createLinearGradient(x, y, x + tile, y + tile);
      grad.addColorStop(0, lit ? '#dbb58a' : choice % 3 ? '#788a9b' : '#5c6879');
      grad.addColorStop(1, lit ? '#ad805e' : '#3e4958');
      facade.fillStyle = grad;
      facade.fillRect(x + 2, y + 3, tile - 4, tile - 6);
      facade.fillStyle = lit ? '#8b695b' : '#555f71';
      facade.fillRect(x + 12, y + 3, 1, tile - 6);
      if (lit) {
        light.fillStyle = choice % 2 ? '#746454' : '#89796a';
        light.fillRect(x + 3, y + 5, tile - 6, tile - 10);
      }
    }
    const [map, emissiveMap] = images.map(image => {
      const texture = new THREE.CanvasTexture(image);
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      return texture;
    });
    apartmentTextures = { map, emissiveMap };
  }
  const tint = new THREE.Color(color).lerp(new THREE.Color('#dce5ed'), .72);
  return new THREE.MeshLambertMaterial({ ...apartmentTextures, color: tint, emissive: '#ffd8a4', emissiveIntensity: .46, side: THREE.DoubleSide });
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
