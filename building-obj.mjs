import { Box3, DoubleSide, Group, SRGBColorSpace, Vector3 } from 'three';
import { OBJLoader } from './vendor/OBJLoader.js';

export function buildingMaterialColors(value) {
  return Object.fromEntries(Object.entries(value ?? {}).filter(([name, rgb]) =>
    name.trim() && Array.isArray(rgb) && rgb.length === 3 && rgb.every(component =>
      Number.isFinite(component) && component >= 0 && component <= 1)));
}

export function readMaterialColors(libraries) {
  const colors = new Map();
  for (const library of libraries) {
    let name = '';
    for (const line of library.split(/\r?\n/)) {
      const content = /^([^\s]+)(?:\s+(.*))?$/.exec(line.split('#', 1)[0].trim());
      if (!content) continue;
      const [, key, parameters = ''] = content;
      if (key.toLowerCase() === 'newmtl') name = parameters;
      else if (key.toLowerCase() === 'kd' && name) {
        const rgb = parameters.split(/\s+/).slice(0, 3).map(Number);
        if (rgb.length === 3 && rgb.every(Number.isFinite)) colors.set(name, rgb.map(value => Math.max(0, Math.min(1, value))));
      }
    }
  }
  return Object.fromEntries(colors);
}

function completeVertexColors(text) {
  if (!/^[ \t]*v(?:[ \t]+[^\s#]+){6}(?=[\s#]|$)/m.test(text)) return text;
  // OBJLoader expects a color for each face vertex once the asset has any embedded colors.
  return text.replace(/^[ \t]*v[ \t]+[^\r\n]*/gm, line => {
    const parts = line.split('#', 1)[0].trim().split(/\s+/);
    if (parts.length < 4) return line;
    return parts.length >= 7 ? parts.join(' ') : parts.slice(0, 4).concat('1 1 1').join(' ');
  });
}

export function parseBuildingObj(text, colors = {}) {
  const model = new OBJLoader().parse(completeVertexColors(text));
  const bounds = new Box3().setFromObject(model);
  const size = bounds.getSize(new Vector3());
  if (bounds.isEmpty() || ![size.x, size.y, size.z].every(value => Number.isFinite(value) && value > 0.0001) || !model.children.some(child => child.isMesh)) {
    throw new Error('Choose an OBJ with a solid Y-up model.');
  }
  const materialNames = new Set();
  model.traverse(node => {
    if (!node.isMesh) return;
    for (const material of [].concat(node.material)) {
      if (material.name) materialNames.add(material.name);
      const assigned = Object.hasOwn(colors, material.name);
      if (assigned) material.color.setRGB(...colors[material.name], SRGBColorSpace);
      if (assigned || material.vertexColors) {
        material.side = DoubleSide;
        material.userData.keepStudyColor = true;
      }
    }
  });
  const center = bounds.getCenter(new Vector3());
  model.position.set(-center.x, -bounds.min.y, -center.z);
  const source = new Group();
  source.add(model);
  return { source, width: size.x, depth: size.z, height: size.y, materialNames,
    needsMaterialColors: model.materialLibraries.length > 0 && [...materialNames].some(name => !Object.hasOwn(colors, name)) };
}
