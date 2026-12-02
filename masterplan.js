import * as THREE from 'three';
import { OBJLoader } from './vendor/OBJLoader.js';
import { createViewport, groups } from './model-view.mjs';
import { buildCells, generateMassing, pathOracle, mergeAcrossPath, mergeDefaults } from './cell-massing.mjs';
import {
  tiers, profiles, uses, parcelUses, landmarks, fillDefaults, landmarkDefaults, meters,
  tierGround, groundConditions, connectorKinds, groundLevel, buildLayeredNetwork,
  trianglesOf, terrainSampler, footprint, fits, groundBase, route,
} from './plan-core.mjs';

const $ = id => document.getElementById(id);
const map = $('map');
const key = 'west-village-masterplan-1';
const fillFields = {
  envelope: ['Fill pattern', { contour: 'Follow cell edges', clusters: 'Space out clusters' }],
  setback: ['Setback from paths', 0, 18, .5, ' m'],
  occupancy: ['Interior coverage', 45, 100, 1, '%'],
  roundness: ['Corner radius', .2, 10, .2, ' m'],
  courtyards: ['Courtyards', { none: 'None', cell: 'Whole cell', modules: 'Individual modules', both: 'Cell and modules' }],
  courtDepth: ['Cell courtyard edge depth', 2, 26, .5, ' m'],
  moduleCourtDepth: ['Module courtyard edge depth', 1, 14, .5, ' m'],
  split: ['Split pattern', { continuous: 'Single continuous form', bands: 'Curved bands', paired: 'Paired ribbons', staggered: 'Staggered ribbons', fan: 'Radial fan' }],
  density: ['Split count', 1, 12, 1, ''],
  turn: ['Split rotation', -90, 90, 1, '°'],
  bend: ['Seam curvature', -100, 100, 1, '%'],
  seam: ['Seam width', 0, 12, .25, ' m'],
  diversity: ['Split diversity', 0, 100, 5, '%'],
  height: ['Typical height', 3, 70, 1, ' m'],
  depthProfile: ['Height profile', { flat: 'Even', crest: 'Raised centre', terrace: 'Rising terrace' }],
  roofFlow: ['Roof flow', 0, 100, 5, '%'],
  heightVariation: ['Height variation', 0, 100, 5, '%'],
};
const subdivisionSettings = new Set(['density', 'turn', 'bend', 'seam', 'diversity']);
const placementFields = {
  rotation: ['Rotation', -180, 180, 1, '°'],
  scale: ['Scale', 5, 250, 1, '%'],
  x: ['Offset X', -120, 120, 1, ' m'],
  z: ['Offset Z', -120, 120, 1, ' m'],
  entrance: ['Entrance bearing', -180, 180, 1, '°'],
  forecourt: ['Forecourt depth', 0, 45, 1, ' m'],
  frontage: ['Forecourt width', 2, 60, 1, ' m'],
};
const groundFields = {
  condition: ['Ground condition', groundConditions],
  elevation: ['Elevation / datum', -45, 55, .5, ' m'],
  width: ['Path ground width', 1, 25, .5, ' m'],
  shiftX: ['Plan shift X', -100, 100, 1, ' m'],
  shiftZ: ['Plan shift Z', -100, 100, 1, ' m'],
};
const mergeFields = {
  width: ['Span width', 3, 30, .5, ' m'],
  clearance: ['Passage clearance', 2.5, 12, .25, ' m'],
  roofDepth: ['Connecting mass depth', 1.5, 10, .5, ' m'],
  landing: ['Overlap into each cell', 1, 8, .5, ' m'],
};
const drawingLayers = { river: 'River', guide: 'Maya network guide', cells: 'Parcel boundaries', massing: 'Proposed massing', merges: 'Overhead merges', envelopes: 'Parent form outlines', routes: 'Route hierarchy', test: 'Tested walk', notes: 'Callouts' };
const profileLabels = { resident: 'Resident', visitor: 'Visitor', event: 'Event crowd' };
const sceneLayers = [
  ['show-terrain', 'terrain', 'Terrain'], ['show-river', 'river', 'River'],
  ['show-context', 'context', 'Existing buildings'], ['show-cells', 'parcels', 'Colored cells'],
  ['show-guide', 'network', 'Maya path network'], ['show-source-massing', 'massing', 'Maya massing'],
  ['show-details', 'detail', 'Maya building details'], ['show-figures', 'figures', 'Scale figures'],
  ['show-generated', 'generated', 'Study massing & landmarks'], ['show-routes', 'routes', 'Study routes'],
  ['show-fauna', 'fauna', 'Fauna'],
];
const readSceneLayers = source => Object.fromEntries(sceneLayers.map(([, key]) => [key, source?.[key] !== false]));

function blankStudy() {
  return { version: 2, fills: {}, placed: {}, merges: [], nodes: [], edges: [], grounds: {}, links: [], separate: {}, notes: [], assets: {}, walk: null,
    context3D: readSceneLayers(),
    site: { enabled: false, rules: {} }, programRules: {}, classifications: {}, excluded: {}, drawing: {
    title: 'West Village · Ground connections',
    layers: Object.fromEntries(Object.keys(drawingLayers).map(name => [name, name !== 'envelopes'])),
  } };
}

function svg(tag, attrs = {}, text) {
  const el = document.createElementNS(map.namespaceURI, tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  if (text) el.textContent = text;
  return el;
}

function download(contents, type, name) {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function loadDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(key, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('studies');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function withStudy(db, mode, operation) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('studies', mode);
    const request = operation(transaction.objectStore('studies'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = transaction.onerror = () => reject(transaction.error);
  });
}

function options(select, entries, placeholder) {
  const previous = select.value;
  select.replaceChildren();
  if (placeholder !== undefined) select.append(new Option(placeholder, ''));
  for (const [value, name] of entries) select.append(new Option(name, value));
  if ([...select.options].some(option => option.value === previous)) select.value = previous;
}

function bindFields(container, fields, callback, live = true) {
  const controls = {};
  const show = {};
  let section = container;
  const sections = { envelope: 'Boundary & fill', split: 'Subdivision', height: 'Height' };
  for (const [name, [label, values, max, step, suffix]] of Object.entries(fields)) {
    if (fields === fillFields && sections[name]) {
      section = document.createElement('details');
      section.open = name !== 'height';
      const heading = document.createElement('summary');
      heading.textContent = sections[name];
      section.append(heading);
      container.append(section);
    }
    const row = document.createElement('div');
    row.className = Number.isFinite(values) ? 'range-field' : '';
    const caption = document.createElement('label');
    caption.textContent = label;
    caption.htmlFor = container.id + '-' + name;
    const control = document.createElement(Number.isFinite(values) ? 'input' : 'select');
    control.id = caption.htmlFor;
    row.append(caption);
    if (Number.isFinite(values)) {
      Object.assign(control, { type: 'range', min: values, max, step });
      const output = document.createElement('output');
      row.append(output);
      controls[name] = value => {
        control.value = value;
        output.textContent = value + suffix;
      };
      control.addEventListener('input', () => {
        output.textContent = control.value + suffix;
        if (live) callback(name, control.valueAsNumber);
      });
      if (!live) control.addEventListener('change', () => callback(name, control.valueAsNumber));
    } else {
      options(control, Object.entries(values).map(([id, value]) => [id, Array.isArray(value) ? value[0] : value]));
      controls[name] = value => { control.value = value; };
      control.addEventListener('change', () => callback(name, control.value));
    }
    row.append(control);
    section.append(row);
    if (name === 'courtDepth' || name === 'moduleCourtDepth' || subdivisionSettings.has(name)) show[name] = row;
  }
  return values => {
    for (const [name, update] of Object.entries(controls)) update(values[name]);
    for (const [name, row] of Object.entries(show)) {
      row.hidden = name === 'courtDepth' ? !['cell', 'both'].includes(values.courtyards)
        : name === 'moduleCourtDepth' ? !['modules', 'both'].includes(values.courtyards)
          : values.split === 'continuous' && values.envelope !== 'clusters';
    }
  };
}

function meshDrawing(meshes) {
  return meshes.map(object => {
    const coords = object.positions;
    return object.parts.map(part => {
      const path = [];
      for (let i = 0; i < part.triangles.length; i += 3) {
        let [a, b, c] = part.triangles.slice(i, i + 3).map(index => index * 3);
        if ((coords[b] - coords[a]) * (coords[c + 2] - coords[a + 2]) - (coords[c] - coords[a]) * (coords[b + 2] - coords[a + 2]) < 0) [b, c] = [c, b];
        path.push([a, b, c].map((index, next) => (next ? 'L' : 'M') + coords[index].toFixed(2) + ' ' + coords[index + 2].toFixed(2)).join('') + 'Z');
      }
      return path.join('');
    }).join('');
  }).join('');
}

const ringPath = rings => rings.map(ring => 'M' + ring.map(point => point.join(',')).join('L') + 'Z').join('');
const massPath = rings => ringPath(rings.map(ring => ring.map(point => [point.x.toFixed(3), point.z.toFixed(3)])));

function parseArena(text) {
  const model = new OBJLoader().parse(text);
  const bounds = new THREE.Box3().setFromObject(model);
  const size = bounds.getSize(new THREE.Vector3());
  if (bounds.isEmpty() || ![size.x, size.y, size.z].every(value => Number.isFinite(value) && value > 0.0001) || !model.children.some(child => child.isMesh)) {
    throw new Error('Choose an OBJ with a solid Y-up model.');
  }
  const center = bounds.getCenter(new THREE.Vector3());
  model.position.set(-center.x, -bounds.min.y, -center.z);
  const source = new THREE.Group();
  source.add(model);
  return { source, width: size.x, depth: size.z, height: size.y };
}

function organicGeometry(polygon, holes, x, z) {
  const loops = [polygon, ...holes];
  const rings = loops.map(loop => loop.map(point => new THREE.Vector2(point.x - x, point.z - z)));
  const caps = THREE.ShapeUtils.triangulateShape(rings[0], rings.slice(1));
  if (!caps.length) return null;
  const points = rings.flat();
  const roof = loops.flat();
  const count = points.length;
  const positions = points.flatMap(point => [point.x, 0, point.y]);
  for (const [index, point] of points.entries()) positions.push(point.x, roof[index].roof, point.y);
  const triangles = [];
  for (const [a, b, c] of caps) triangles.push(a, b, c, c + count, b + count, a + count);
  let start = 0;
  for (const ring of rings) {
    for (let index = 0; index < ring.length; index++) {
      const i = start + index, j = start + (index + 1) % ring.length;
      triangles.push(i, j + count, j, i, i + count, j + count);
    }
    start += ring.length;
  }
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  return geometry;
}

const XY = point => point.x.toFixed(2) + ',' + point.z.toFixed(2);
const outline = points => points.map(XY).join(' ');
const pointValid = point => Number.isFinite(point?.x) && Number.isFinite(point?.z);
const bound = (value, min, max, fallback) => Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
const nameOf = node => node.name || 'Junction ' + (node.node ?? node.id);

function readStudy(value, cells, legacyCenters) {
  if (![1, 2].includes(value?.version) || !Array.isArray(value.nodes) || !Array.isArray(value.edges)) throw new Error('Choose a West Village masterplan study.');
  const result = blankStudy();
  const used = new Set();
  result.nodes = value.nodes.filter(node => pointValid(node) && Number.isSafeInteger(node.id) && node.id > 0 && !used.has(node.id) && used.add(node.id)).map(node => ({
    x: node.x, z: node.z, id: node.id, name: String(node.name ?? '').slice(0, 60),
    use: Object.hasOwn(uses, node.use) ? node.use : '',
    tier: Object.hasOwn(tiers, node.tier) ? node.tier : 'high',
  }));
  result.edges = value.edges.filter(edge => edge && used.has(edge.a) && used.has(edge.b) && edge.a !== edge.b && Object.hasOwn(tiers, edge.tier))
    .map(({ a, b, tier }) => ({ a, b, tier }));
  for (const [tier, values] of Object.entries(value.grounds ?? {})) {
    if (!Object.hasOwn(tiers, tier) || !values) continue;
    const ground = tierGround(tier);
    for (const [name, [, min, max]] of Object.entries(groundFields)) {
      ground[name] = typeof min === 'number' ? bound(values[name], min, max, ground[name])
        : Object.hasOwn(min, values[name]) ? values[name] : ground[name];
    }
    ground.visible = values.visible !== false;
    ground.walkable = values.walkable !== false;
    result.grounds[tier] = ground;
  }
  for (const id of used) if (value.separate?.[id] === true) result.separate[id] = true;
  const portKeys = new Set(result.edges.flatMap(edge => [edge.a + ':' + edge.tier, edge.b + ':' + edge.tier]));
  if (Array.isArray(value.links)) {
    result.links = value.links.filter(link => link && portKeys.has(link.a) && portKeys.has(link.b) && link.a !== link.b && Object.hasOwn(connectorKinds, link.kind))
      .map(({ a, b, kind }) => ({ a, b, kind }));
  }
  result.notes = (Array.isArray(value.notes) ? value.notes : []).filter(pointValid).map(note => ({ x: note.x, z: note.z, text: String(note.text ?? '').slice(0, 90) }));
  function readRules(fill) {
    const next = {};
    for (const [name, [, allowed, max]] of Object.entries(fillFields)) {
      if (typeof allowed === 'number') {
        if (Number.isFinite(fill?.[name])) {
          const input = name === 'seam' && value.version === 1 ? fill[name] * .3 : fill[name];
          next[name] = bound(input, allowed, max, fillDefaults[name]);
        }
      } else if (Object.hasOwn(allowed, fill?.[name])) next[name] = fill[name];
    }
    if (fill?.envelope === 'courtyard' && !next.courtyards) next.courtyards = 'cell';
    return next;
  }
  result.site.enabled = value.site?.enabled === true;
  result.context3D = readSceneLayers(value.context3D);
  result.site.rules = readRules(value.site?.rules);
  for (const [use, rules] of Object.entries(value.programRules ?? {})) {
    if (!Object.hasOwn(parcelUses, use) || !rules) continue;
    result.programRules[use] = readRules(rules);
    if (typeof rules.enabled === 'boolean') result.programRules[use].enabled = rules.enabled;
  }
  for (const [id, use] of Object.entries(value.classifications ?? {})) {
    if (!Object.hasOwn(parcelUses, use)) continue;
    if (cells.has(id)) result.classifications[id] = use;
    if (value.version === 1) {
      for (const cell of cells.values()) if (cell.source === id) result.classifications[cell.id] = use;
    }
  }
  for (const [id, excluded] of Object.entries(value.excluded ?? {})) {
    if (cells.has(id) && excluded === true) result.excluded[id] = true;
  }
  for (const [id, fill] of Object.entries(value.fills ?? {})) {
    if (!cells.has(id) || !fill) continue;
    const next = readRules(fill);
    if (Number.isFinite(fill.seed)) next.seed = bound(Math.round(fill.seed), 1, 2147483647, 1);
    if (Object.hasOwn(parcelUses, fill.use) && !result.classifications[id]) result.classifications[id] = fill.use;
    result.fills[id] = next;
  }
  const moved = new Map();
  for (const [id, placed] of Object.entries(value.placed ?? {})) {
    if (!placed || !Object.hasOwn(landmarks, placed.kind)) continue;
    const next = { ...landmarkDefaults, kind: placed.kind };
    next.keepMassing = placed.keepMassing === true;
    for (const [name, [, min, max]] of Object.entries(placementFields)) next[name] = bound(placed[name], min, max, next[name]);
    next.connection = used.has(Number(placed.connection)) || portKeys.has(placed.connection) ? String(placed.connection) : '';
    let target = cells.get(id);
    if (value.version === 1 && legacyCenters.has(id)) {
      const old = legacyCenters.get(id);
      const world = { x: old.x + next.x, z: old.z + next.z };
      target = [...cells.values()].find(cell => cell.source === id && cell.inCell(world.x, world.z)) ?? target;
      if (target) {
        next.x = bound(world.x - target.center.x, -120, 120, next.x);
        next.z = bound(world.z - target.center.z, -120, 120, next.z);
      }
    }
    if (target) {
      result.placed[target.id] = next;
      moved.set(id, target.id);
    }
  }
  if (Array.isArray(value.merges)) {
    const pairs = new Set();
    for (const item of value.merges) {
      if (!item || !cells.has(item.a) || !cells.has(item.b) || item.a === item.b) continue;
      const key = JSON.stringify([item.a, item.b].sort());
      if (pairs.has(key)) continue;
      pairs.add(key);
      const merge = { a: item.a, b: item.b };
      for (const [name, [, min, max]] of Object.entries(mergeFields)) merge[name] = bound(item[name], min, max, mergeDefaults[name]);
      result.merges.push(merge);
    }
  }
  for (const [id, asset] of Object.entries(value.assets ?? {})) {
    if (Object.hasOwn(landmarks, id) && typeof asset?.text === 'string' && asset.text.length <= 12_000_000 && typeof asset.name === 'string') {
      parseArena(asset.text);
      result.assets[id] = { text: asset.text, name: asset.name.slice(0, 180) };
    }
  }
  if (typeof value.drawing?.title === 'string') result.drawing.title = value.drawing.title.slice(0, 90);
  for (const name of Object.keys(drawingLayers)) {
    if (typeof value.drawing?.layers?.[name] === 'boolean') result.drawing.layers[name] = value.drawing.layers[name];
  }
  if (value.walk && (used.has(Number(value.walk.from)) || portKeys.has(value.walk.from)) && Object.hasOwn(profiles, value.walk.profile) && typeof value.walk.to === 'string') {
    const raw = value.walk.to;
    const target = raw.startsWith('landmark:') && moved.has(raw.slice(9)) ? 'landmark:' + moved.get(raw.slice(9)) : raw;
    if (used.has(Number(target)) || portKeys.has(target) || (target.startsWith('landmark:') && Object.hasOwn(result.placed, target.slice(9)))) {
      result.walk = { from: String(value.walk.from), to: target, profile: value.walk.profile };
    }
  }
  return result;
}


async function run(model, partition, arenaText) {
  const cells = buildCells(partition);
  const legacyCenters = new Map();
  for (const object of model.objects.filter(item => item.group === 'parcels')) {
    const largest = trianglesOf(object).reduce((best, triangle) => !best || Math.abs(triangle.det) > Math.abs(best.det) ? triangle : best, null);
    if (largest) {
      const { p } = largest;
      legacyCenters.set(object.path, { x: (p[0] + p[3] + p[6]) / 3, z: (p[2] + p[5] + p[8]) / 3 });
    }
  }
  const piecesBySource = Map.groupBy(cells.values(), cell => cell.source);
  const sample = terrainSampler(model);
  const corridorObjects = model.objects.filter(object => object.group === 'network');
  const samplePath = terrainSampler({ objects: [
    ...model.objects.filter(object => object.group === 'terrain'),
    ...corridorObjects.map(object => ({ ...object, group: 'terrain' })),
  ] });
  const onPath = pathOracle(partition);
  const database = await loadDatabase().catch(() => null);
  let state = blankStudy();
  if (database) {
    try {
      const saved = await withStudy(database, 'readonly', store => store.get('active'));
      if (saved) state = readStudy(saved, cells, legacyCenters);
    } catch {
      $('status').textContent = 'Saved study could not be read.';
    }
  }

  let mode = 'development';
  let tool = 'parcels';
  let view = 'plan';
  let selected = '';
  let tracing = false;
  let tail = null;
  let edgeSelection = null;
  let addingNote = false;
  let walk = state.walk;
  let view3D, frame3D = 'project';
  let savedCamera;
  let sheets;
  let sheetsLoading;
  let drawingTab = 'sheets';
  let restoring = true;
  let restored = {};
  try { restored = JSON.parse(localStorage.getItem(key + '.workspace')) ?? {}; } catch {}
  let displayed = new Map();
  let graph = buildLayeredNetwork(state, sample);
  const massingCache = new Map();
  const spanCache = new Map();
  const groundGeometry = new Map();
  let mergeDraft = { ...mergeDefaults };
  let activeMerge = null;
  let mergeRun = 0;
  let pickingMerge = false;
  let checkingNeighbors = false;
  const mergeTargets = new Map();
  let mergeOverlay;
  let spans = [];
  const arena = parseArena(arenaText);
  const assets = new Map();
  const cellGraphics = new Map();
  const networkBase = Object.entries({ blue: '#6879ad', lightBlue: '#adbfe4', white: '#fffefa' })
    .map(([name, color]) => [ringPath(partition.paths[name].flat()), color]);
  const riverBase = meshDrawing(model.objects.filter(object => object.group === 'river'));
  const named = [...cells].map(([id, cell]) => [id, cell.label]);
  options($('cell'), named, 'Choose a cell');
  options($('landmark'), Object.entries(landmarks).map(([id, item]) => [id, item[0]]));
  const tierItems = Object.entries(tiers).map(([id, item]) => [id, item.label]);
  options($('tier'), tierItems);
  options($('ground-tier'), tierItems);
  options($('transfer-kind'), Object.entries(connectorKinds));
  options($('destination-use'), Object.entries(uses).map(([id, item]) => [id, item[0]]), 'Junction');
  const programItems = Object.entries(parcelUses).map(([id, item]) => [id, item[0]]);
  options($('cell-use'), programItems);
  options($('rule-scope'), [['site', 'Entire site'], ...programItems]);
  for (const [id, [label, color]] of Object.entries(parcelUses)) {
    const swatch = document.createElement('span');
    swatch.className = 'swatch';
    swatch.style.setProperty('--swatch', color);
    const item = document.createElement('li');
    item.append(swatch, label);
    item.dataset.program = id;
    $('plan-legend').append(item);
  }

  const boundary = [...cells.values()].reduce(([a, b, c, d], { box }) => [Math.min(a, box[0]), Math.min(b, box[1]), Math.max(c, box[2]), Math.max(d, box[3])], [Infinity, Infinity, -Infinity, -Infinity]);
  const frames = { site: [boundary[0] - 80, boundary[1] - 95, boundary[2] - boundary[0] + 160, boundary[3] - boundary[1] + 185], project: [-465, -65, 365, 300] };
  let frame = [...frames.project];
  const workspaceInputs = ['rule-scope', 'ground-tier', 'tier', 'profile', 'junction', 'from', 'to',
    'landmark', 'transfer-from', 'transfer-to', 'transfer-kind', 'note', 'destination', 'destination-use'];
  const updateFrame = () => {
    map.setAttribute('viewBox', frame.join(' '));
    saveWorkspace();
  };

  function saveWorkspace() {
    if (restoring) return;
    const inputs = Object.fromEntries(workspaceInputs.map(id => [id, $(id).value]));
    const details = Object.fromEntries([...document.querySelectorAll('.plan-tools summary')].map(
      item => [item.closest('.plan-tools').id + '/' + (item.closest('[id]')?.id ?? '') + '/' + item.textContent, item.parentElement.open],
    ));
    try {
      localStorage.setItem(key + '.workspace', JSON.stringify({
        mode, tool, view, selected, frame, frame3D, camera: savedCamera, inputs, details, drawingTab,
        fillDraft, mergeDraft, mergeNeighbor: activeMerge && (activeMerge.a === selected ? activeMerge.b : activeMerge.a),
      }));
    } catch {}
  }

  for (const [id, cell] of cells) cellGraphics.set(id, ringPath(cell.rings));

  async function stash() {
    saveWorkspace();
    if (!database) {
      $('status').textContent = 'Browser storage unavailable. Download a study to keep edits.';
      return;
    }
    $('status').textContent = 'Saving study…';
    try {
      await withStudy(database, 'readwrite', store => store.put(state, 'active'));
      $('status').textContent = 'Study saved in this browser';
    } catch {
      $('status').textContent = 'Browser storage is full. Download a study to keep edits.';
    }
  }

  function getAsset(kind) {
    const entry = state.assets[kind];
    if (!entry) return kind === 'arena' ? arena : null;
    if (assets.get(kind)?.text !== entry.text) assets.set(kind, { text: entry.text, parsed: parseArena(entry.text) });
    return assets.get(kind).parsed;
  }

  function placementFor(id, config) {
    const cell = cells.get(id);
    const info = landmarks[config.kind];
    const asset = getAsset(config.kind);
    const x = cell.center.x + config.x, z = cell.center.z + config.z;
    const scale = config.scale / 100;
    const w = (asset?.width ?? info[2]) * scale;
    const d = (asset?.depth ?? info[3]) * scale;
    const height = (asset?.height ?? info[4]) * scale;
    const rotation = THREE.MathUtils.degToRad(config.rotation);
    const polygon = footprint(x, z, w, d, rotation);
    const y = groundBase(sample, cell, x, z, polygon);
    const bearing = THREE.MathUtils.degToRad(config.entrance);
    const sideX = Math.sin(bearing), sideZ = Math.cos(bearing);
    const distance = Math.min(w / (2 * Math.abs(sideX)), d / (2 * Math.abs(sideZ)));
    const entrance = {
      x: x + distance * (Math.cos(rotation) * sideX + Math.sin(rotation) * sideZ),
      z: z + distance * (-Math.sin(rotation) * sideX + Math.cos(rotation) * sideZ),
    };
    // The forecourt starts at the entry threshold and extends along the chosen bearing.
    const outwardX = Math.cos(rotation) * sideX + Math.sin(rotation) * sideZ;
    const outwardZ = -Math.sin(rotation) * sideX + Math.cos(rotation) * sideZ;
    const depth = config.forecourt;
    const plazaX = entrance.x + outwardX * depth / 2;
    const plazaZ = entrance.z + outwardZ * depth / 2;
    const plaza = depth > 0 ? footprint(plazaX, plazaZ, config.frontage, depth, rotation + bearing) : [];
    const nearest = nodes => nodes.reduce((best, item) => !best || meters(item, entrance) < meters(best, entrance) ? item : best, null);
    const node = graph.ports.get(config.connection) ?? nearest(graph.byNode.get(Number(config.connection)) ?? graph.nodes);
    const grade = sample(x, z, cell.y);
    const entranceGrade = sample(entrance.x, entrance.z, cell.y);
    return { id, x, z, y, grade, entranceGrade, w, d, height, polygon, rotation, scale, asset, entrance, node, plaza,
      fit: fits(cell, polygon), plazaFits: !plaza.length || fits(cell, plaza), label: info[0], color: info[1] };
  }

  function fitPlacement(config) {
    const cell = cells.get(selected);
    const { w, d, rotation, x, z } = placementFor(selected, { ...config, scale: 100 });
    for (let size = 250; size >= 5; size--) {
      if (fits(cell, footprint(x, z, w * size / 100, d * size / 100, rotation))) {
        config.scale = size;
        return;
      }
    }
    config.scale = 5;
  }

  function freshPlacement(kind) {
    const config = { ...landmarkDefaults, kind };
    fitPlacement(config);
    return config;
  }

  function updateAsset() {
    const kind = $('landmark').value;
    const asset = state.assets[kind];
    $('asset-info').textContent = asset?.name ?? (kind === 'arena' ? 'Arena.obj · Maya study scale' : 'Conceptual massing · import your own OBJ when ready');
  }

  function cellUse(id) {
    return state.classifications[id] ?? cells.get(id).use;
  }

  function programEnabled(use) {
    return state.programRules[use]?.enabled ?? true;
  }

  function effectiveRules(id, extra = state.fills[id]) {
    const use = cellUse(id);
    const seed = [...id].reduce((hash, char) => (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0, 1) % 2147483647 || 1;
    return { ...fillDefaults, seed, ...state.site.rules, ...state.programRules[use], ...extra, use };
  }

  function hasMassing(id) {
    return !state.excluded[id] && (!state.placed[id] || state.placed[id].keepMassing)
      && (Object.hasOwn(state.fills, id) || (state.site.enabled && programEnabled(cellUse(id))));
  }

  function updateCell() {
    $('cell').value = selected;
    $('cell-controls').hidden = !selected;
    if (!selected) {
      $('cell-summary').textContent = 'Select a parcel on the plan or in the list.';
      return;
    }
    const cell = cells.get(selected);
    $('cell-use').value = cellUse(selected);
    const generated = massingCache.get(selected);
    const count = displayed.get(selected)?.length ?? 0;
    const coverage = generated?.availableArea ? Math.round(generated.builtArea / generated.availableArea * 100) : 0;
    const placed = state.placed[selected];
    const origin = placed && !placed.keepMassing ? 'Landmark only' : state.excluded[selected] ? 'Kept open'
      : state.fills[selected] && hasMassing(selected) ? 'Cell override' : hasMassing(selected) ? 'Inherited massing' : 'Unpopulated';
    const gap = hasMassing(selected) && !count
      ? generated?.availableArea < 3 ? ' · The setback leaves too little room' : ' · Subdivision leaves no usable footprint' : '';
    const off = state.site.enabled && !programEnabled(cellUse(selected)) && !state.fills[selected] && !state.excluded[selected]
      ? ' · This program is turned off in Site rules' : '';
    $('cell-summary').textContent = cell.label + ' · ' + origin + ' · ' + Math.round(cell.area) + ' m²' + off + gap
      + (hasMassing(selected) && count ? ' · ' + count + ' forms · ' + coverage + '% of setback area covered' : '');
    $('placement').hidden = !placed;
    if (placed) {
      $('keep-massing').checked = placed.keepMassing === true;
      const result = placementFor(selected, placed);
      const approach = result.node ? Math.round(meters(result.entrance, result.node)) + ' m to ' + nameOf(result.node) : 'No traced connection';
      const fit = result.fit ? 'Inside parcel' : 'Footprint crosses the parcel edge';
      $('placement-info').textContent = fit + ' · ' + approach + ' · ' + Math.max(0, result.y - result.entranceGrade).toFixed(1) + ' m entry grade change.' + (result.plazaFits ? '' : ' Forecourt crosses the parcel edge.');
    }
  }

  function updateNodes() {
    graph = buildLayeredNetwork(state, sample);
    const nodes = state.nodes.map(node => [String(node.id), nameOf(node)]);
    const ports = graph.nodes.map(port => [port.id, nameOf(port) + ' · ' + tiers[port.tier].label]);
    options($('junction'), nodes, 'Select a junction');
    options($('from'), [...nodes, ...ports], 'Select origin');
    options($('connection'), [...nodes, ...ports], 'Nearest junction (automatic)');
    options($('transfer-from'), ports, 'Select origin tier and junction');
    options($('transfer-to'), ports, 'Select destination tier and junction');
    const placed = Object.entries(state.placed).map(([id, data]) => ['landmark:' + id, landmarks[data.kind][0] + ' · ' + cells.get(id).label]);
    options($('to'), [...nodes, ...ports, ...placed], 'Select destination');
    if (selected && state.placed[selected]) $('connection').value = state.placed[selected].connection;
    const active = state.nodes.find(node => String(node.id) === $('junction').value);
    $('destination').value = active?.name ?? '';
    $('destination-use').value = active?.use ?? '';
    $('separate-junction').checked = Boolean(active && state.separate[active.id]);
    $('separate-junction').disabled = !active;
  }

  function reviseNetwork() {
    updateNodes();
    state.links = state.links.filter(link => graph.ports.has(link.a) && graph.ports.has(link.b));
    refresh(true);
  }

  const showFill = bindFields($('fill-fields'), fillFields, (name, value) => {
    if (!selected) return;
    fillDraft[name] = value;
    saveWorkspace();
    if (name === 'envelope' || name === 'split' || name === 'courtyards') showFill(effectiveRules(selected, fillDraft));
    if (hasMassing(selected)) {
      state.fills[selected] = { ...fillDraft };
      refresh(true);
    }
  }, false);
  const showPlacement = bindFields($('placement-fields'), placementFields, (name, value) => {
    const item = state.placed[selected];
    if (!item) return;
    item[name] = value;
    showPlacement(item);
    refresh(true);
  });
  const showGround = bindFields($('ground-fields'), groundFields, (name, value) => {
    const tier = $('ground-tier').value;
    const ground = state.grounds[tier] ??= tierGround(tier);
    ground[name] = value;
    refresh(true);
  }, false);
  function updateGround() {
    const tier = $('ground-tier').value;
    const ground = { ...tierGround(tier), ...state.grounds[tier] };
    showGround(ground);
    $('ground-visible').checked = ground.visible;
    $('ground-walkable').checked = ground.walkable;
  }

  function updateTransfers() {
    const from = graph.ports.get($('transfer-from').value);
    const to = graph.ports.get($('transfer-to').value);
    const kind = $('transfer-kind').value;
    const different = Boolean(from && to && from.tier !== to.tier);
    $('add-transfer').disabled = !different;
    const run = different ? meters(from, to) : 0;
    const rise = different ? Math.abs(from.y - to.y) : 0;
    $('transfer-info').textContent = different
      ? Math.round(run) + ' m in plan · ' + rise.toFixed(1) + ' m level change.'
        + (kind === 'direct' && (run > 2 || rise > .6) ? ' An at-grade transfer will be disconnected.' : '')
        + (kind === 'ramp' ? run > .1 ? ' Straight-line grade ' + Math.round(rise / run * 100) + '%.' : ' Move the ends apart to study a ramp run.' : '')
      : 'Trace paths on two tiers, then link their junctions.';
    const list = $('transfers');
    list.replaceChildren();
    for (const [index, link] of state.links.entries()) {
      const record = graph.connections.find(item => !item.automatic && item.a.id === link.a && item.b.id === link.b && item.kind === link.kind);
      if (!record) continue;
      const row = document.createElement('li');
      const label = connectorKinds[link.kind] + ' · ' + tiers[record.a.tier].label + ' to ' + tiers[record.b.tier].label;
      const title = document.createElement('span');
      title.textContent = label + (record.valid ? '' : ' · Disconnected');
      const remove = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Remove' });
      remove.setAttribute('aria-label', 'Remove ' + label);
      remove.addEventListener('click', () => {
        state.links.splice(index, 1);
        refresh(true);
      });
      row.append(title, remove);
      list.append(row);
    }
  }
  let fillDraft = {};

  const showRule = bindFields($('rule-fields'), fillFields, (name, value) => {
    const scope = $('rule-scope').value;
    const rules = scope === 'site' ? state.site.rules : (state.programRules[scope] ??= {});
    rules[name] = value;
    if (name === 'envelope' || name === 'split' || name === 'courtyards') updateRules();
    refresh(true);
  }, false);

  const showMerge = bindFields($('merge-fields'), mergeFields, (name, value) => {
    mergeDraft[name] = value;
    if (pickingMerge) startMergePick();
    else if (activeMerge) {
      activeMerge[name] = value;
      refresh(true);
    }
    saveWorkspace();
  }, false);

  function loadMerge(pair = null) {
    activeMerge = pair;
    mergeDraft = { ...mergeDefaults, ...pair };
    showMerge(mergeDraft);
    updateMergeStatus();
    saveWorkspace();
  }

  function updateMergeStatus() {
    const span = activeMerge && spans.find(item => item.config === activeMerge);
    const button = $('merge-apply');
    button.textContent = pickingMerge ? 'Cancel merge' : 'Merge cells';
    button.setAttribute('aria-pressed', pickingMerge);
    $('merge-info').textContent = pickingMerge
      ? mergeTargets.size ? 'Click a highlighted cell to join it.' : checkingNeighbors ? 'Finding nearby cells…' : 'No nearby cells fit these span settings.'
      : span?.error ?? (span
        ? Math.round(span.distance) + ' m crossing · ' + Number(activeMerge.clearance.toFixed(2)) + ' m clear above the path.'
        : '');
  }

  function renderMerges() {
    const list = $('cell-merges');
    list.replaceChildren();
    for (const pair of state.merges.filter(item => item.a === selected || item.b === selected)) {
      const other = cells.get(pair.a === selected ? pair.b : pair.a);
      const row = document.createElement('li');
      const edit = Object.assign(document.createElement('button'), { type: 'button', textContent: other.label });
      edit.setAttribute('aria-pressed', pair === activeMerge);
      edit.setAttribute('aria-label', 'Edit merge with ' + other.label);
      edit.addEventListener('click', () => {
        cancelMergePick();
        loadMerge(pair);
        $('merge-fields').closest('details').open = true;
        renderMerges();
      });
      const remove = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Delete' });
      remove.setAttribute('aria-label', 'Delete merge with ' + other.label);
      remove.addEventListener('click', () => {
        state.merges = state.merges.filter(item => item !== pair);
        if (activeMerge === pair) loadMerge();
        cancelMergePick();
        refresh(true);
      });
      row.append(edit, remove);
      list.append(row);
    }
  }

  function cancelMergePick() {
    if (!pickingMerge) return;
    mergeRun++;
    pickingMerge = checkingNeighbors = false;
    mergeTargets.clear();
    updateMergeStatus();
    instruction();
    draw();
  }

  function mergeProposal(a, b) {
    if ([a, b].some(id => state.placed[id] && !state.placed[id].keepMassing)) return null;
    const config = { ...mergeDraft, a, b };
    const forms = id => displayed.get(id) ?? generateMassing(cells.get(id), effectiveRules(id), sample, parcelUses).masses;
    const proposal = computeSpan(config, forms(a), forms(b));
    return proposal.error ? null : config;
  }

  async function startMergePick() {
    if (!selected) return;
    if (activeMerge) loadMerge();
    const run = ++mergeRun;
    pickingMerge = checkingNeighbors = true;
    mergeTargets.clear();
    setView('plan');
    const origin = cells.get(selected);
    const [x0, z0, x1, z1] = origin.box;
    if (origin.center.x < frame[0] || origin.center.x > frame[0] + frame[2]
      || origin.center.z < frame[1] || origin.center.z > frame[1] + frame[3] || frame[2] < 140) {
      const width = Math.max(frame[2], 200);
      const height = width * frame[3] / frame[2];
      frame = [origin.center.x - width / 2, origin.center.z - height / 2, width, height];
      updateFrame();
    }
    updateMergeStatus();
    instruction();
    draw();
    const merged = new Set(state.merges.filter(pair => pair.a === origin.id || pair.b === origin.id)
      .map(pair => pair.a === origin.id ? pair.b : pair.a));
    const candidates = [];
    for (const cell of cells.values()) {
      if (cell.id === origin.id || merged.has(cell.id)) continue;
      const [a, b, c, d] = cell.box;
      const gap = Math.hypot(Math.max(0, a - x1, x0 - c), Math.max(0, b - z1, z0 - d));
      if (gap <= 58) candidates.push([cell.id, gap, meters(origin.center, cell.center)]);
    }
    candidates.sort((a, b) => a[1] - b[1] || a[2] - b[2]);
    for (const [id] of candidates) {
      await new Promise(resolve => requestAnimationFrame(resolve));
      if (run !== mergeRun || !pickingMerge) return;
      const config = mergeProposal(origin.id, id);
      if (!config) continue;
      mergeTargets.set(id, config);
      updateMergeStatus();
      appendMergeTarget(id);
    }
    checkingNeighbors = false;
    updateMergeStatus();
  }

  function mergeWith(id) {
    if (!mergeTargets.has(id)) return;
    const config = mergeProposal(selected, id);
    if (!config) {
      mergeTargets.delete(id);
      updateMergeStatus();
      draw();
      return;
    }
    for (const cell of [config.a, config.b]) {
      if (!hasMassing(cell)) state.fills[cell] ??= {};
      delete state.excluded[cell];
    }
    state.merges.push(config);
    cancelMergePick();
    loadMerge(config);
    refresh(true);
  }

  function computeSpan(pair, formsA = displayed.get(pair.a), formsB = displayed.get(pair.b)) {
    return mergeAcrossPath(formsA, formsB, pair, onPath, (x, z) => samplePath(x, z, 0));
  }

  function updateRules() {
    $('context-enabled').checked = state.site.enabled;
    const scope = $('rule-scope').value;
    $('rule-fill-row').hidden = $('reset-program').hidden = scope === 'site';
    $('rule-fill').checked = programEnabled(scope);
    showRule({ ...fillDefaults, ...state.site.rules, ...state.programRules[scope] });
  }

  function selectCell(id) {
    cancelMergePick();
    selected = cells.has(id) ? id : '';
    loadMerge(state.merges.find(pair => pair.a === selected || pair.b === selected));
    if (selected) {
      fillDraft = { ...state.fills[selected] };
      showFill(effectiveRules(selected, fillDraft));
      if (state.placed[selected]) {
        showPlacement(state.placed[selected]);
        $('landmark').value = state.placed[selected].kind;
      }
    }
    updateAsset();
    updateNodes();
    refresh();
    saveWorkspace();
  }

  function computeWalk(test = walk) {
    if (!test) return null;
    const target = test.to.startsWith('landmark:') ? test.to.slice(9) : '';
    const landmark = target && state.placed[target] ? placementFor(target, state.placed[target]) : null;
    const resolve = key => graph.ports.has(key) ? [graph.ports.get(key)] : graph.byNode.get(Number(key)) ?? [];
    const starts = resolve(test.from), ends = target ? (landmark?.node ? [landmark.node] : []) : resolve(test.to);
    let result = null;
    for (const start of starts) {
      for (const end of ends) {
        const candidate = route(graph, start.id, end.id, test.profile);
        if (candidate && (!result || candidate.cost < result.cost)) result = candidate;
      }
    }
    if (!result) return { message: 'No connected walk. Join the paths or attach the entrance to a connected junction.' };
    const points = [...result.points];
    const approach = landmark ? Math.hypot(meters(landmark.entrance, landmark.node), landmark.y - landmark.node.y) : 0;
    if (landmark) points.push({ ...landmark.entrance, y: landmark.y });
    const distance = result.length + approach;
    const direct = meters(points[0], points.at(-1));
    const detail = Object.entries(result.paths).filter(([, length]) => length > 0.01).map(([tier, length]) => tiers[tier].label + ' ' + Math.round(length) + ' m').join(' · ');
    const transitions = [...new Set(result.transfers)].map(kind => connectorKinds[kind]).join(', ');
    const detour = direct > 1 ? distance / direct : null;
    return { points, distance, detour, high: result.paths.high, message: Math.round(distance) + ' m walk' + (detour ? ' · ' + detour.toFixed(2) + '× direct' : '') + (detail ? ' · ' + detail : '') + (transitions ? ' · ' + transitions : '') + (landmark ? ' · ' + Math.round(approach) + ' m approach' : '') };
  }

  function compareWalks() {
    const comparison = $('walk-comparison');
    comparison.hidden = !walk;
    if (!walk) return;
    const rows = [];
    for (const [profile, label] of Object.entries(profileLabels)) {
      const result = computeWalk({ ...walk, profile });
      const row = document.createElement('tr');
      const title = document.createElement('th');
      title.scope = 'row';
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.setAttribute('aria-pressed', profile === walk.profile);
      button.addEventListener('click', () => {
        walk = state.walk = { ...walk, profile };
        $('profile').value = profile;
        refresh(true);
      });
      title.append(button);
      row.append(title);
      const values = result?.points
        ? [Math.round(result.distance) + ' m', Math.round(result.high) + ' m', result.detour ? result.detour.toFixed(2) + '×' : '—']
        : ['No route', '—', '—'];
      for (const value of values) {
        const cell = document.createElement('td');
        cell.textContent = value;
        row.append(cell);
      }
      rows.push(row);
    }
    $('comparison-rows').replaceChildren(...rows);
  }

  function restoreWalkControls() {
    if (!walk) return;
    $('from').value = walk.from;
    $('to').value = walk.to;
    $('profile').value = walk.profile;
  }

  function drawingLayer(name) {
    return mode !== 'drawing' || state.drawing.layers[name];
  }

  function appendMergeTarget(id) {
    mergeOverlay?.append(svg('path', { d: cellGraphics.get(id), fill: '#ffd568', 'fill-opacity': '.72',
      stroke: '#80491d', 'stroke-width': 1.75, 'fill-rule': 'evenodd', 'data-merge-target': id,
      tabindex: 0, role: 'button', 'aria-label': 'Merge with ' + cells.get(id).label }));
  }

  function draw() {
    const svgGroup = (name, attrs) => {
      if (!drawingLayer(name)) return null;
      const node = svg('g', { 'data-layer': name, ...attrs });
      map.append(node);
      return node;
    };
    map.replaceChildren(svg('rect', { x: -10000, y: -10000, width: 20000, height: 20000, fill: '#f4efe7' }));
    svgGroup('river')?.append(svg('path', { d: riverBase, fill: '#c6d7d9' }));
    const guide = svgGroup('guide');
    if (guide) for (const [d, color] of networkBase) guide.append(svg('path', { d, fill: color, 'fill-rule': 'evenodd' }));
    const parcels = svgGroup('cells', { stroke: '#b4a8ac', 'stroke-width': '0.55', 'stroke-linejoin': 'round' });
    if (parcels) {
      for (const [id, d] of cellGraphics) {
        const color = parcelUses[cellUse(id)][1];
        const active = selected === id && mode === 'development';
        parcels.append(svg('path', { d, fill: color, 'fill-rule': 'evenodd', 'fill-opacity': active ? '.92' : '.65',
          stroke: active ? '#251629' : 'none', 'stroke-width': active ? 1.4 : 0, 'data-cell': id, 'data-program': cellUse(id) }));
      }
    }
    const massing = svgGroup('massing', { stroke: '#483847', 'stroke-width': '.55' });
    if (massing) {
      for (const [id, forms] of displayed) for (const form of forms) {
        massing.append(svg('path', { d: massPath([form.polygon, ...form.holes]), 'fill-rule': 'evenodd',
          fill: form.color, 'stroke-linejoin': 'round', 'data-cell': id, 'data-mass': id }));
      }
      for (const [id, config] of Object.entries(state.placed)) {
        const item = placementFor(id, config);
        massing.append(svg('polygon', { points: outline(item.polygon), fill: item.color, stroke: item.fit ? '#531f4b' : '#a2292d', 'stroke-width': 1.3, 'data-cell': id }));
        if (item.plaza.length) massing.append(svg('polygon', { points: outline(item.plaza), fill: '#e4be7c', stroke: item.plazaFits ? '#8c683c' : '#a2292d', 'data-cell': id }));
        if (item.node && drawingLayer('routes')) massing.append(svg('line', { x1: item.entrance.x, y1: item.entrance.z, x2: item.node.x, y2: item.node.z, stroke: '#625047', 'stroke-width': 1.2, 'stroke-dasharray': '2 2' }));
        massing.append(svg('circle', { cx: item.entrance.x, cy: item.entrance.z, r: 2.5, fill: '#fff9e8', stroke: '#6d3b4b' }));
        massing.append(svg('text', { x: item.x, y: item.z, 'text-anchor': 'middle', 'font-family': 'sans-serif', 'font-size': 5.5, fill: 'white', stroke: 'none', 'pointer-events': 'none' }, item.label));
      }
    }
    const overhead = svgGroup('merges', { 'stroke-linejoin': 'round' });
    if (overhead) for (const span of spans) {
      if (span.error) continue;
      overhead.append(svg('path', {
        d: massPath([span.polygon]), fill: span.color, 'fill-opacity': '.42',
        stroke: '#4b2c4a', 'stroke-width': 1.15, 'stroke-dasharray': '3 2', 'data-overpath': span.config.a,
      }));
    }
    if (mode === 'development' ? selected && (tool === 'parcels' || tool === 'rules') : drawingLayer('envelopes')) {
      const envelopes = svgGroup('envelopes', { fill: 'none', stroke: '#44253f', 'stroke-width': 1.1,
        'stroke-dasharray': '3 2', 'pointer-events': 'none' });
      for (const id of mode === 'development' ? [selected] : displayed.keys()) {
        const envelope = displayed.has(id) ? massingCache.get(id)?.envelope : null;
        if (envelope?.length) envelopes?.append(svg('path', { d: massPath(envelope) }));
      }
    }
    const routes = svgGroup('routes', { fill: 'none', 'stroke-linecap': 'round' });
    if (routes) {
      for (const { a, b, tier, index } of graph.guides) {
        if (!graph.grounds[tier].visible) continue;
        const style = tiers[tier];
        routes.append(svg('line', { x1: a.x, y1: a.z, x2: b.x, y2: b.z, stroke: style.color,
          'stroke-width': graph.grounds[tier].width, 'stroke-opacity': '.22', 'pointer-events': 'none' }));
        routes.append(svg('line', { x1: a.x, y1: a.z, x2: b.x, y2: b.z, stroke: edgeSelection === index && mode === 'development' ? '#291524' : style.color,
          'stroke-width': edgeSelection === index && mode === 'development' ? style.width + 1.5 : style.width,
          'stroke-dasharray': style.dash ?? 'none', 'data-edge': index }));
      }
      for (const connection of graph.connections.filter(link => !link.automatic)) {
        const { a, b, kind, valid, run } = connection;
        if (!graph.grounds[a.tier].visible || !graph.grounds[b.tier].visible) continue;
        const stroke = valid ? '#372032' : '#bc3030';
        const graphic = run > .4
          ? svg('line', { x1: a.x, y1: a.z, x2: b.x, y2: b.z, stroke, 'stroke-width': 1.7, 'stroke-dasharray': '3 2' })
          : svg('circle', { cx: a.x, cy: a.z, r: 5.4, stroke, 'stroke-width': 1.2, 'stroke-dasharray': '2 2' });
        graphic.append(svg('title', {}, connectorKinds[kind]));
        routes.append(graphic);
      }
    }
    const result = computeWalk();
    $('test-result').textContent = result?.message ?? 'Trace connected paths to compare walks.';
    if (result?.points) svgGroup('test')?.append(svg('polyline', { points: outline(result.points), fill: 'none', stroke: '#dc951c', 'stroke-width': 3.4, 'stroke-linejoin': 'round', 'stroke-dasharray': '4 2' }));
    if (routes) {
      const drawn = new Set();
      for (const node of graph.nodes) {
        if (!graph.grounds[node.tier].visible) continue;
        const signature = node.node + '/' + XY(node);
        if (drawn.has(signature)) continue;
        drawn.add(signature);
        routes.append(svg('circle', { cx: node.x, cy: node.z, r: tail === node.node ? 4.4 : 2.8, fill: uses[node.use]?.[1] ?? '#fffdfa', stroke: '#403243', 'stroke-width': '.8', 'data-node': node.node }));
        if (node.name) routes.append(svg('text', { x: node.x + 5, y: node.z - 4, 'font-size': 5.5, 'font-family': 'sans-serif', fill: '#332533', stroke: '#fffdfa', 'stroke-width': 1.2, 'paint-order': 'stroke', 'pointer-events': 'none' }, node.name));
      }
    }
    mergeOverlay = null;
    if (pickingMerge && mode === 'development') {
      mergeOverlay = svg('g');
      map.append(mergeOverlay);
      for (const id of mergeTargets.keys()) appendMergeTarget(id);
    }
    const notes = svgGroup('notes', { 'font-family': 'sans-serif', stroke: '#fbf5ed', 'paint-order': 'stroke' });
    if (notes) for (const item of state.notes) {
      notes.append(svg('path', { d: 'M' + XY(item) + 'l7 -8h4', stroke: '#5b3b51', fill: 'none', 'stroke-width': 1 }));
      notes.append(svg('text', { x: item.x + 13, y: item.z - 7, fill: '#49243c', 'font-size': 6, 'stroke-width': 1.6 }, item.text));
    }
  }


  let currentGroup;
  function rebuild3D() {
    if (!view3D || view !== '3d') return;
    for (const [id, key] of sceneLayers) $(id).setAttribute('aria-pressed', state.context3D[key]);
    view3D.showFauna(state.context3D.fauna);
    view3D.apply({
      layers: { ...Object.fromEntries(Object.keys(groups).map(group => [group, true])), ...state.context3D, parcels: false },
      cut: { axis: 'off', level: 0 }, edits: {},
    });
    if (currentGroup) {
      currentGroup.traverse(node => {
        if (node.userData.studyGeometry) node.geometry?.dispose();
        if (node.userData.studyMaterial) node.material?.dispose();
      });
    }
    currentGroup = new THREE.Group();
    for (const [id, cell] of state.context3D.parcels ? cells : []) {
      if (!groundGeometry.has(id)) {
        const rings = cell.rings.map(ring => ring.map(([x, z]) => new THREE.Vector2(x, z)));
        const faces = THREE.ShapeUtils.triangulateShape(rings[0], rings.slice(1));
        const positions = rings.flat().flatMap(({ x, y: z }) => [x, sample(x, z, cell.y) + .15, z]);
        const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geometry.setIndex(faces.flat());
        geometry.computeVertexNormals();
        groundGeometry.set(id, geometry);
      }
      const material = new THREE.MeshLambertMaterial({ color: parcelUses[cellUse(id)][1], side: THREE.DoubleSide, transparent: true, opacity: .57 });
      const surface = new THREE.Mesh(groundGeometry.get(id), material);
      surface.userData = { cellId: id, studyMaterial: true };
      currentGroup.add(surface);
    }
    const addSoftMass = ({ x, y, z, color, polygon, holes }, parent = currentGroup) => {
      const geometry = organicGeometry(polygon, holes, x, z);
      if (!geometry) return;
      const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide }));
      mesh.position.set(x, y, z);
      mesh.userData = { studyGeometry: true, studyMaterial: true };
      parent.add(mesh);
    };
    if (state.context3D.generated) {
      for (const forms of displayed.values()) for (const form of forms) addSoftMass(form);
      for (const span of spans) if (!span.error) addSoftMass(span);
    }
    for (const [id, config] of state.context3D.generated ? Object.entries(state.placed) : []) {
      const item = placementFor(id, config);
      const pivot = new THREE.Group();
      pivot.rotation.y = item.rotation;
      pivot.position.set(item.x, item.y, item.z);
      if (item.asset) {
        const geometry = item.asset.source.clone(true);
        const material = new THREE.MeshLambertMaterial({ color: item.color, side: THREE.DoubleSide });
        geometry.traverse(node => { if (node.isMesh) node.material = material; });
        geometry.userData.studyMaterial = true;
        geometry.material = material;
        geometry.scale.setScalar(item.scale);
        pivot.add(geometry);
      } else {
        const polygon = Array.from({ length: 44 }, (_, index) => {
          const angle = index / 44 * Math.PI * 2;
          return { x: Math.cos(angle) * item.w / 2, z: Math.sin(angle) * item.d / 2, roof: item.height };
        });
        addSoftMass({ x: 0, y: 0, z: 0, color: item.color, polygon, holes: [] }, pivot);
      }
      currentGroup.add(pivot);
      if (item.plaza.length) {
        const vertices = item.plaza.flatMap(point => [point.x, sample(point.x, point.z, item.grade) + .18, point.z]);
        const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
        geometry.setIndex([0, 1, 3, 1, 2, 3, 3, 4, 5, 3, 5, 7, 5, 6, 7]);
        geometry.computeVertexNormals();
        const plaza = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color: '#d5a962', side: THREE.DoubleSide }));
        plaza.userData = { studyGeometry: true, studyMaterial: true };
        currentGroup.add(plaza);
      }
      const marker = new THREE.Mesh(new THREE.SphereGeometry(1.6, 10, 8), new THREE.MeshLambertMaterial({ color: '#f4d369' }));
      marker.position.set(item.entrance.x, item.y + 1.5, item.entrance.z);
      marker.userData = { studyGeometry: true, studyMaterial: true };
      currentGroup.add(marker);
      if (item.node && state.context3D.routes) addPath({ ...item.entrance, y: item.y }, item.node, '#f1c77a');
    }
    for (const { a, b, tier } of state.context3D.routes ? graph.guides : []) {
      if (!graph.grounds[tier].visible) continue;
      const ground = graph.grounds[tier];
      addGroundStrip(a, b, tiers[tier].color, ground);
      addPath(a, b, tiers[tier].color, ground);
    }
    for (const connection of state.context3D.routes ? graph.connections.filter(item => !item.automatic && item.valid) : []) {
      if (graph.grounds[connection.a.tier].visible && graph.grounds[connection.b.tier].visible) addPath(connection.a, connection.b, '#362238');
    }
    const tested = computeWalk();
    if (state.context3D.routes && tested?.points) for (let i = 1; i < tested.points.length; i++) addPath(tested.points[i - 1], tested.points[i], '#f4ca5a');

    function addPath(a, b, color, ground) {
      const points = [];
      const length = Math.max(1, Math.ceil(meters(a, b) / 8));
      for (let i = 0; i <= length; i++) {
        const fraction = i / length;
        const x = THREE.MathUtils.lerp(a.x, b.x, fraction), z = THREE.MathUtils.lerp(a.z, b.z, fraction);
        const y = ground ? groundLevel(ground, x, z, sample) : THREE.MathUtils.lerp(a.y, b.y, fraction);
        points.push(new THREE.Vector3(x, y + .6, z));
      }
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color, depthTest: false }));
      line.userData = { studyGeometry: true, studyMaterial: true };
      line.renderOrder = 5;
      currentGroup.add(line);
    }
    function addGroundStrip(a, b, color, ground) {
      const run = meters(a, b);
      if (run < .1) return;
      const xShift = (b.z - a.z) / run * ground.width / 2;
      const zShift = -(b.x - a.x) / run * ground.width / 2;
      const vertices = [], triangles = [];
      const count = Math.max(1, Math.ceil(run / 6));
      for (let i = 0; i <= count; i++) {
        const fraction = i / count;
        for (const side of [-1, 1]) {
          const x = THREE.MathUtils.lerp(a.x, b.x, fraction) + xShift * side;
          const z = THREE.MathUtils.lerp(a.z, b.z, fraction) + zShift * side;
          vertices.push(x, groundLevel(ground, x, z, sample) + .35, z);
        }
        const left = i * 2;
        if (i < count) triangles.push(left, left + 1, left + 2, left + 1, left + 3, left + 2);
      }
      const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
      geometry.setIndex(triangles);
      geometry.computeVertexNormals();
      const strip = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: .66 }));
      strip.userData = { studyGeometry: true, studyMaterial: true };
      currentGroup.add(strip);
    }
    if (selected) {
      const cell = cells.get(selected);
      const points = cell.rings.flatMap(ring => ring.flatMap((point, index) => {
        return [point, ring[(index + 1) % ring.length]].map(([x, z]) => new THREE.Vector3(x, sample(x, z, cell.y) + .6, z));
      }));
      const geometry = new THREE.BufferGeometry().setFromPoints(points);
      const outline = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: '#ffed70', depthTest: false, depthWrite: false }));
      outline.userData = { studyGeometry: true, studyMaterial: true };
      outline.renderOrder = 20;
      currentGroup.add(outline);
    }
    $('selection-marker').hidden = !selected;
    if (selected) $('selection-name').textContent = cells.get(selected).label + ' · ' + parcelUses[cellUse(selected)][0];
    view3D.setStudyObjects(currentGroup);
  }

  function refresh(persist = false) {
    graph = buildLayeredNetwork(state, sample);
    displayed = new Map();
    for (const [id, cell] of cells) {
      if (!hasMassing(id)) continue;
      const config = effectiveRules(id);
      const key = JSON.stringify(config);
      if (massingCache.get(id)?.key !== key) massingCache.set(id, { key, ...generateMassing(cell, config, sample, parcelUses) });
      const { masses } = massingCache.get(id);
      if (masses.length) displayed.set(id, masses);
    }
    spans = state.merges.map(config => {
      const a = displayed.has(config.a) ? massingCache.get(config.a).key : '';
      const b = displayed.has(config.b) ? massingCache.get(config.b).key : '';
      const key = JSON.stringify([config, a, b]);
      if (!spanCache.has(key)) {
        if (spanCache.size > 70) spanCache.clear();
        spanCache.set(key, computeSpan(config));
      }
      return { ...spanCache.get(key), config };
    });
    updateCell();
    if (selected) { updateMergeStatus(); renderMerges(); }
    draw();
    if (tool === 'network') compareWalks();
    if (tool === 'network') updateTransfers();
    rebuild3D();
    if (mode === 'drawing' && drawingTab === 'sheets') sheets?.project();
    $('apply-tier').disabled = $('delete-edge').disabled = edgeSelection === null || !state.edges[edgeSelection];
    const tight = [...cells.keys()].filter(id => hasMassing(id) && !displayed.has(id)).length;
    $('readout').textContent = state.edges.length + ' segments · ' + displayed.size + ' populated cells'
      + (tight ? ' · ' + tight + ' with no fit' : '') + ' · ' + Object.keys(state.placed).length + ' landmarks';
    if (persist) stash();
  }

  function setView(next) {
    if (next === '3d') cancelMergePick();
    view = next;
    $('plan-stage').hidden = view !== 'plan' || (mode === 'drawing' && drawingTab === 'sheets');
    $('stage').hidden = view !== '3d';
    $('model-layers').hidden = view !== '3d';
    $('plan-view').setAttribute('aria-pressed', view === 'plan');
    $('model-view').setAttribute('aria-pressed', view === '3d');
    $('zoom-in').disabled = $('zoom-out').disabled = view === '3d';
    if (view === '3d') {
      if (!view3D) {
        try {
          view3D = createViewport($('stage'), model, (id, { x, z }) => {
            if (tool !== 'parcels') return;
            if (cells.has(id) && cells.get(id).inCell(x, z)) { selectCell(id); return; }
            const pieces = piecesBySource.get(id) ?? [];
            const match = pieces.find(cell => cell.inCell(x, z)) ?? [...cells.values()].find(cell => cell.inCell(x, z));
            selectCell(match?.id ?? '');
          }, {
            pickGroups: ['parcels', 'network'], roamingTracks: partition.roamingTracks ?? [],
            onCameraChange(camera) { savedCamera = camera; saveWorkspace(); },
            onMiss() { if (tool === 'parcels' && selected) selectCell(''); },
          });
        } catch {
          $('status').textContent = '3D preview needs WebGL 2.';
          setView('plan');
          return;
        }
      }
      if (savedCamera) view3D.restoreCamera(savedCamera);
      else view3D.setView('axo', frame3D);
      rebuild3D();
    }
    saveWorkspace();
  }

  function drawingSnapshot(spec) {
    const result = [];
    const [x0, z0, width, depth] = frames.project;
    const inProject = points => spec.scope === 'site'
      || (Math.min(...points.map(p => p[0])) <= x0 + width && Math.max(...points.map(p => p[0])) >= x0
       && Math.min(...points.map(p => p[2])) <= z0 + depth && Math.max(...points.map(p => p[2])) >= z0);
    function addMesh(positions, indices, group) {
      if (spec.scope === 'site') {
        result.push({ positions, indices, group });
        return;
      }
      const faces = [];
      for (let i = 0; i < indices.length; i += 3) {
        const points = [];
        for (let j = 0; j < 3; j++) {
          const v = indices[i + j] * 3;
          points.push([positions[v], positions[v + 1], positions[v + 2]]);
        }
        if (inProject(points)) faces.push(indices[i], indices[i + 1], indices[i + 2]);
      }
      if (faces.length) result.push({ positions, indices: faces, group });
    }
    function trace(ring, group, height, close = true) {
      const lines = [];
      for (let i = 0; i < ring.length - (close ? 0 : 1); i++) {
        const ends = [ring[i], ring[(i + 1) % ring.length]].map(([x, z]) => [x, height(x, z), z]);
        if (inProject(ends)) lines.push(ends);
      }
      if (lines.length) result.push({ group, polylines: lines });
    }
    function solid(item, group) {
      const geometry = organicGeometry(item.polygon, item.holes, item.x, item.z);
      if (!geometry) return;
      const points = geometry.attributes.position.array;
      const positions = points.map((value, index) => value + [item.x, item.y, item.z][index % 3]);
      addMesh(positions, geometry.index.array, group);
      geometry.dispose();
    }
    for (const object of model.objects) {
      const group = ({river:'terrain',terrain:'terrain',context:'context',massing:'massing',detail:'detail'})[object.group];
      if (group && spec.layers[group]) addMesh(object.positions, object.parts.flatMap(part => part.triangles), group);
    }
    if (spec.layers.parcels) for (const cell of cells.values()) {
      for (const ring of cell.rings) trace(ring, 'parcels', (x,z) => sample(x,z,cell.y));
    }
    if (spec.layers.network) for (const pieces of Object.values(partition.paths)) for (const rings of pieces) {
      for (const ring of rings) trace(ring, 'network', (x,z) => samplePath(x,z,0));
    }
    if (spec.layers.routes) for (const {a,b,tier} of graph.guides) {
      trace([[a.x,a.z],[b.x,b.z]], 'routes', (x,z) => groundLevel(graph.grounds[tier],x,z,sample), false);
    }
    if (spec.layers.study) {
      for (const forms of displayed.values()) for (const item of forms) solid(item, 'study');
      for (const item of spans) if (!item.error) solid(item, 'study');
    }
    if (spec.layers.landmarks) for (const [id, config] of Object.entries(state.placed)) {
      const item = placementFor(id, config);
      if (!item.asset) {
        const polygon = item.polygon.map(point => ({...point,roof:item.height}));
        solid({...item,polygon,holes:[]},'landmarks');
        continue;
      }
      const root = new THREE.Group();
      const instance = item.asset.source.clone(true);
      instance.scale.setScalar(item.scale);
      root.position.set(item.x,item.y,item.z);
      root.rotation.y=item.rotation;
      root.add(instance);
      root.updateMatrixWorld(true);
      root.traverse(mesh => {
        if (!mesh.isMesh) return;
        const attribute=mesh.geometry.attributes.position;
        const positions=[], indices=[], weld=new Map(), point=new THREE.Vector3();
        const indicesSource=mesh.geometry.index?.array;
        for(let i=0;i<(indicesSource?.length??attribute.count);i++){
          point.fromBufferAttribute(attribute,indicesSource?indicesSource[i]:i).applyMatrix4(mesh.matrixWorld);
          const key=point.toArray().map(value=>Math.round(value*1000)).join(',');
          if(!weld.has(key)){weld.set(key,positions.length/3);positions.push(point.x,point.y,point.z);}
          indices.push(weld.get(key));
        }
        addMesh(positions,indices,'landmarks');
      });
    }
    return result;
  }

  function showDrawingTab(tab) {
    drawingTab = tab;
    const sheet = mode === 'drawing' && tab === 'sheets';
    $('sheet-stage').hidden = $('sheet-controls').hidden = !sheet;
    $('diagram-controls').hidden = sheet;
    $('map-framing').hidden = sheet;
    $('plan-stage').hidden = sheet || view !== 'plan';
    $('plan-view').setAttribute('aria-pressed', !sheet && view === 'plan');
    $('open-sheets').setAttribute('aria-pressed', sheet);
    if (sheet) {
      sheetsLoading ??= import('./drawing-sheets.mjs').then(module => {
        sheets = module.mountSheets($('sheet-stage'), $('sheet-controls'), drawingSnapshot);
      });
      sheetsLoading.then(() => { if (mode === 'drawing' && drawingTab === 'sheets') sheets.project(); })
        .catch(error => { $('sheet-controls').textContent = error.message; sheetsLoading = null; });
    }
    instruction();
    saveWorkspace();
  }

  function setFrame(name) {
    frame = [...frames[name]];
    frame3D = name;
    savedCamera = null;
    updateFrame();
    if (view === '3d') view3D.setView('axo', name);
  }

  function setTracing(next) {
    tracing = next;
    tail = null;
    $('trace').textContent = tracing ? 'End path' : 'Trace path';
    $('trace').setAttribute('aria-pressed', tracing);
    instruction();
    draw();
  }

  function instruction() {
    $('instruction').textContent = pickingMerge ? 'Select a highlighted neighbor. Escape cancels.' : mode === 'drawing'
      ? drawingTab === 'sheets' ? 'Drag to position the drawing on the sheet.' : addingNote ? 'Click to anchor the callout.' : 'Plan diagram · zoom or drag to compose.'
      : tool === 'network'
        ? tracing ? 'Trace points or click an existing junction. Escape ends the path.' : 'Trace a path or choose a junction to edit.'
        : 'Click or select a parcel to start. Drag to pan.';
  }

  $('cell').addEventListener('change', event => selectCell(event.target.value));
  $('cell-use').addEventListener('change', event => {
    if (!selected) return;
    if (event.target.value === cells.get(selected).use) delete state.classifications[selected];
    else state.classifications[selected] = event.target.value;
    showFill(effectiveRules(selected, fillDraft));
    refresh(true);
  });
  $('landmark').addEventListener('change', updateAsset);
  $('populate').addEventListener('click', () => {
    if (!selected) return;
    state.fills[selected] = { ...fillDraft };
    delete state.excluded[selected];
    refresh(true);
  });
  $('shuffle').addEventListener('click', () => {
    if (!selected) return;
    fillDraft.seed = effectiveRules(selected, fillDraft).seed % 2147483647 + 1;
    $('populate').click();
  });
  $('clear-fill').addEventListener('click', () => {
    delete state.fills[selected];
    state.excluded[selected] = true;
    fillDraft = {};
    showFill(effectiveRules(selected));
    refresh(true);
  });
  $('inherit-fill').addEventListener('click', () => {
    delete state.fills[selected];
    delete state.excluded[selected];
    fillDraft = {};
    showFill(effectiveRules(selected));
    refresh(true);
  });
  $('merge-apply').addEventListener('click', () => {
    if (pickingMerge) cancelMergePick();
    else startMergePick();
  });
  $('context-enabled').addEventListener('change', event => {
    state.site.enabled = event.target.checked;
    refresh(true);
  });
  $('rule-scope').addEventListener('change', updateRules);
  $('rule-fill').addEventListener('change', event => {
    const scope = $('rule-scope').value;
    if (scope === 'site') return;
    (state.programRules[scope] ??= {}).enabled = event.target.checked;
    refresh(true);
  });
  $('reset-program').addEventListener('click', () => {
    const scope = $('rule-scope').value;
    const enabled = state.programRules[scope]?.enabled;
    if (enabled === undefined) delete state.programRules[scope];
    else state.programRules[scope] = { enabled };
    updateRules();
    refresh(true);
  });
  $('place').addEventListener('click', () => {
    if (!selected) return;
    const kind = $('landmark').value;
    state.placed[selected] = freshPlacement(kind);
    showPlacement(state.placed[selected]);
    updateNodes();
    refresh(true);
  });
  $('fit-model').addEventListener('click', () => {
    const placement = state.placed[selected];
    if (!placement) return;
    fitPlacement(placement);
    showPlacement(placement);
    refresh(true);
  });
  $('remove-model').addEventListener('click', () => {
    delete state.placed[selected];
    updateNodes();
    refresh(true);
  });
  $('connection').addEventListener('change', event => {
    if (!state.placed[selected]) return;
    state.placed[selected].connection = event.target.value;
    refresh(true);
  });
  $('keep-massing').addEventListener('change', event => {
    if (!state.placed[selected]) return;
    state.placed[selected].keepMassing = event.target.checked;
    refresh(true);
  });
  $('replace-model').addEventListener('click', () => $('obj-file').click());
  $('obj-file').addEventListener('change', async event => {
    const file = event.target.files[0];
    const kind = $('landmark').value;
    event.target.value = '';
    if (!file) return;
    try {
      if (file.size > 12_000_000) throw new Error('Choose an OBJ smaller than 12 MB.');
      const text = await file.text();
      const parsed = parseArena(text);
      state.assets[kind] = { name: file.name, text };
      assets.set(kind, { text, parsed });
      if (state.placed[selected]?.kind === kind) {
        fitPlacement(state.placed[selected]);
        showPlacement(state.placed[selected]);
      }
      updateAsset();
      refresh(true);
    } catch (error) {
      $('status').textContent = error.message;
    }
  });

  for (const button of document.querySelectorAll('[data-tool]')) button.addEventListener('click', () => {
    if (button.dataset.tool !== 'parcels') cancelMergePick();
    tool = button.dataset.tool;
    for (const item of document.querySelectorAll('[data-tool]')) item.setAttribute('aria-pressed', item === button);
    $('parcels-panel').hidden = tool !== 'parcels';
    $('rules-panel').hidden = tool !== 'rules';
    $('network-panel').hidden = tool !== 'network';
    if (tool === 'parcels' && selected) showFill(effectiveRules(selected, fillDraft));
    if (tool === 'rules') updateRules();
    if (tool === 'network') { compareWalks(); updateTransfers(); }
    if (tool === 'network') setView('plan');
    setTracing(false);
  });
  for (const button of document.querySelectorAll('[data-mode]')) button.addEventListener('click', () => {
    cancelMergePick();
    mode = button.dataset.mode;
    addingNote = false;
    $('add-note').setAttribute('aria-pressed', 'false');
    for (const item of document.querySelectorAll('[data-mode]')) item.setAttribute('aria-pressed', item === button);
    $('dev-tools').hidden = mode === 'drawing';
    $('draw-tools').hidden = mode !== 'drawing';
    $('model-view').hidden = mode === 'drawing';
    $('open-sheets').hidden = mode !== 'drawing';
    $('plan-view').textContent = mode === 'drawing' ? 'Plan diagram' : 'Plan';
    $('mode-caption').textContent = mode === 'drawing' ? 'Compose and export a presentation plan' : 'Edit parcels and test pedestrian routes';
    setView('plan');
    showDrawingTab(drawingTab);
    setTracing(false);
  });
  $('plan-view').addEventListener('click', () => {
    setView('plan');
    if (mode === 'drawing') showDrawingTab('diagram');
  });
  $('open-sheets').addEventListener('click', () => showDrawingTab('sheets'));
  $('model-view').addEventListener('click', () => setView('3d'));
  for (const [id, group, label] of sceneLayers) {
    const button = Object.assign(document.createElement('button'), { type: 'button', id, textContent: label });
    button.addEventListener('click', () => {
      state.context3D[group] = !state.context3D[group];
      refresh(true);
    });
    $('model-layer-options').append(button);
  }
  $('frame-cell').addEventListener('click', () => {
    const cell = cells.get(selected);
    if (!cell || !view3D) return;
    const [x0, z0, x1, z1] = cell.box;
    const heights = cell.rings.flat().map(([x, z]) => sample(x, z, cell.y));
    const box = new THREE.Box3(new THREE.Vector3(x0, Math.min(...heights), z0), new THREE.Vector3(x1, Math.max(...heights), z1));
    const masses = displayed.get(selected) ?? [];
    for (const block of masses) box.max.y = Math.max(box.max.y, block.y + block.height);
    const placed = state.placed[selected];
    if (placed) {
      const position = placementFor(selected, placed);
      box.max.y = Math.max(box.max.y, position.y + position.height);
    }
    box.expandByVector(new THREE.Vector3(10, 4, 10));
    view3D.setView('axo', frame3D, box);
  });
  $('project').addEventListener('click', () => setFrame('project'));
  $('site').addEventListener('click', () => setFrame('site'));

  function zoom(factor, focus = { x: frame[0] + frame[2] / 2, z: frame[1] + frame[3] / 2 }) {
    factor = bound(frame[2] * factor, 25, 3400, frame[2]) / frame[2];
    frame = [focus.x + (frame[0] - focus.x) * factor, focus.z + (frame[1] - focus.z) * factor, frame[2] * factor, frame[3] * factor];
    updateFrame();
  }
  $('zoom-in').addEventListener('click', () => zoom(.8));
  $('zoom-out').addEventListener('click', () => zoom(1.25));

  function planPoint(event) {
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(map.getScreenCTM().inverse());
    return { x: point.x, z: point.y };
  }

  map.addEventListener('wheel', event => {
    event.preventDefault();
    zoom(Math.exp(Math.max(-400, Math.min(400, event.deltaY)) * .0015), planPoint(event));
  }, { passive: false });

  let gesture;
  map.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    gesture = { x: event.clientX, y: event.clientY, frame: [...frame], scale: map.getScreenCTM().a, target: event.target, moved: false };
    map.setPointerCapture(event.pointerId);
  });
  map.addEventListener('pointermove', event => {
    if (!gesture) return;
    const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
    if (Math.hypot(dx, dy) < 4 && !gesture.moved) return;
    gesture.moved = true;
    frame[0] = gesture.frame[0] - dx / gesture.scale;
    frame[1] = gesture.frame[1] - dy / gesture.scale;
    updateFrame();
  });
  map.addEventListener('pointerup', event => {
    if (!gesture) return;
    const { target, moved } = gesture;
    gesture = null;
    if (moved) return;
    if (pickingMerge) {
      const candidate = target.closest('[data-merge-target]')?.dataset.mergeTarget;
      if (candidate) mergeWith(candidate);
      else if (!target.closest('[data-cell]')) selectCell('');
      return;
    }
    const point = planPoint(event);
    if (mode === 'drawing') {
      if (!addingNote) return;
      const text = $('note').value.trim();
      if (text) state.notes.push({ ...point, text });
      addingNote = false;
      $('add-note').setAttribute('aria-pressed', 'false');
      instruction();
      refresh(true);
      return;
    }
    if (tool !== 'network') {
      const id = target.closest('[data-cell]')?.dataset.cell;
      if (id) {
        if (tool === 'rules') document.querySelector('[data-tool="parcels"]').click();
        selectCell(id);
      } else if (selected) selectCell('');
      return;
    }
    let id = Number(target.closest('[data-node]')?.dataset.node) || null;
    if (tracing) {
      const tier = $('tier').value;
      const ground = graph.grounds[tier];
      const anchor = { x: point.x - ground.shiftX, z: point.z - ground.shiftZ };
      const radius = 9 / map.getScreenCTM().a;
      const nearby = state.nodes.filter(node => meters(node, anchor) < radius).sort((a, b) => meters(a, anchor) - meters(b, anchor));
      id ||= nearby[0]?.id;
      if (!id) {
        id = state.nodes.reduce((max, node) => Math.max(max, node.id), 0) + 1;
        state.nodes.push({ id, ...anchor, name: '', use: '', tier });
      }
      if (tail && tail !== id) {
        const a = tail, b = id;
        const duplicate = state.edges.find(edge => edge.tier === tier && ((edge.a === a && edge.b === b) || (edge.a === b && edge.b === a)));
        if (!duplicate) state.edges.push({ a, b, tier });
      }
      tail = id;
      updateNodes();
      refresh(true);
    }
    if (!tracing) {
      const value = target.closest('[data-edge]')?.dataset.edge;
      edgeSelection = value === undefined ? null : Number(value);
      if (edgeSelection !== null) $('tier').value = state.edges[edgeSelection].tier;
      refresh();
    }
    if (id) {
      $('junction').value = String(id);
      updateNodes();
    }
  });
  map.addEventListener('pointercancel', () => { gesture = null; });
  map.addEventListener('keydown', event => {
    const id = event.target.closest('[data-merge-target]')?.dataset.mergeTarget;
    if (!id || !['Enter', ' '].includes(event.key)) return;
    event.preventDefault();
    mergeWith(id);
  });

  $('trace').addEventListener('click', () => setTracing(!tracing));
  $('apply-tier').addEventListener('click', () => {
    const edge = state.edges[edgeSelection];
    if (!edge) return;
    edge.tier = $('tier').value;
    reviseNetwork();
  });
  $('delete-edge').addEventListener('click', () => {
    if (edgeSelection === null) return;
    state.edges.splice(edgeSelection, 1);
    edgeSelection = null;
    reviseNetwork();
  });
  $('undo-route').addEventListener('click', () => {
    edgeSelection = null;
    const edge = state.edges.pop();
    if (edge && tracing) tail = edge.a;
    reviseNetwork();
  });
  $('junction').addEventListener('change', updateNodes);
  $('separate-junction').addEventListener('change', event => {
    const id = Number($('junction').value);
    if (!id) return;
    if (event.target.checked) state.separate[id] = true;
    else delete state.separate[id];
    refresh(true);
  });
  $('ground-tier').addEventListener('change', updateGround);
  for (const field of ['visible', 'walkable']) {
    $('ground-' + field).addEventListener('change', event => {
      const tier = $('ground-tier').value;
      const ground = state.grounds[tier] ??= tierGround(tier);
      ground[field] = event.target.checked;
      refresh(true);
    });
  }
  for (const id of ['transfer-from', 'transfer-to', 'transfer-kind']) $(id).addEventListener('change', updateTransfers);
  $('add-transfer').addEventListener('click', () => {
    const a = $('transfer-from').value, b = $('transfer-to').value, kind = $('transfer-kind').value;
    if (!graph.ports.has(a) || !graph.ports.has(b) || graph.ports.get(a).tier === graph.ports.get(b).tier) return;
    const existing = state.links.find(link => (link.a === a && link.b === b) || (link.a === b && link.b === a));
    if (existing) existing.kind = kind;
    else state.links.push({ a, b, kind });
    refresh(true);
  });
  $('rename-node').addEventListener('click', () => {
    const node = state.nodes.find(item => String(item.id) === $('junction').value);
    if (!node) return;
    node.name = $('destination').value.trim();
    node.use = $('destination-use').value;
    updateNodes();
    refresh(true);
  });
  $('delete-node').addEventListener('click', () => {
    const id = Number($('junction').value);
    if (!id || !window.confirm('Delete this junction and its connected segments?')) return;
    state.nodes = state.nodes.filter(node => node.id !== id);
    edgeSelection = null;
    state.edges = state.edges.filter(edge => edge.a !== id && edge.b !== id);
    state.links = state.links.filter(link => !link.a.startsWith(id + ':') && !link.b.startsWith(id + ':'));
    delete state.separate[id];
    for (const placed of Object.values(state.placed)) if (Number(placed.connection.split(':')[0]) === id) placed.connection = '';
    if (tail === id) tail = null;
    updateNodes();
    refresh(true);
  });
  $('test-walk').addEventListener('click', () => {
    if (!$('from').value || !$('to').value) {
      $('test-result').textContent = 'Choose a start and destination.';
      return;
    }
    walk = state.walk = { from: $('from').value, to: $('to').value, profile: $('profile').value };
    refresh(true);
  });
  $('clear-walk').addEventListener('click', () => { walk = state.walk = null; refresh(true); });
  window.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    cancelMergePick();
    if (tracing) setTracing(false);
    addingNote = false;
    $('add-note').setAttribute('aria-pressed', 'false');
    instruction();
  });


  for (const [name, label] of Object.entries(drawingLayers)) {
    const row = document.createElement('label');
    row.className = 'check';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.dataset.drawingLayer = name;
    input.addEventListener('change', () => {
      state.drawing.layers[name] = input.checked;
      refresh(true);
    });
    row.append(input, label);
    $('drawing-layers').append(row);
  }

  function updateDrawing() {
    for (const input of $('drawing-layers').querySelectorAll('input')) input.checked = state.drawing.layers[input.dataset.drawingLayer];
    $('sheet-title').value = state.drawing.title;
  }

  $('sheet-title').addEventListener('input', event => {
    state.drawing.title = event.target.value.trim();
    stash();
  });
  $('add-note').addEventListener('click', () => {
    if (!$('note').value.trim()) {
      $('note').focus();
      return;
    }
    addingNote = !addingNote;
    $('add-note').setAttribute('aria-pressed', addingNote);
    instruction();
  });
  $('undo-note').addEventListener('click', () => { state.notes.pop(); refresh(true); });
  $('export-svg').addEventListener('click', () => {
    const width = 1200, pad = 28, mapWidth = width - pad * 2;
    const [, , w, h] = frame;
    const mapHeight = mapWidth * h / w;
    const sheetHeight = mapHeight + 158;
    const sheet = svg('svg', { xmlns: map.namespaceURI, width, height: sheetHeight, viewBox: '0 0 ' + width + ' ' + sheetHeight });
    sheet.append(svg('rect', { width: '100%', height: '100%', fill: '#fffaf4' }));
    sheet.append(svg('text', { x: pad, y: 31, 'font-size': 23, 'font-family': 'Georgia, serif', fill: '#37283a' }, state.drawing.title || 'West Village'));
    const plan = map.cloneNode(true);
    plan.removeAttribute('id');
    plan.removeAttribute('aria-label');
    for (const [key, value] of Object.entries({ x: pad, y: 48, width: mapWidth, height: mapHeight })) plan.setAttribute(key, value);
    sheet.append(plan);
    const legendY = mapHeight + 82;
    let legendX = pad;
    if (state.drawing.layers.routes && state.edges.length) {
      for (const [tier, style] of Object.entries(tiers)) {
        if (!graph.grounds[tier].visible) continue;
        sheet.append(svg('line', { x1: legendX, y1: legendY - 4, x2: legendX + 29, y2: legendY - 4,
          stroke: style.color, 'stroke-width': style.width, 'stroke-dasharray': style.dash ?? 'none' }));
        sheet.append(svg('text', { x: legendX + 36, y: legendY, 'font-size': 14, 'font-family': 'sans-serif', fill: '#37283a' }, style.label));
        legendX += 109;
      }
    }
    if (state.drawing.layers.cells) {
      let left = pad;
      for (const [label, color] of Object.values(parcelUses)) {
        sheet.append(svg('rect', { x: left, y: legendY + 12, width: 10, height: 10, fill: color }));
        sheet.append(svg('text', { x: left + 15, y: legendY + 22, 'font-size': 12, 'font-family': 'sans-serif', fill: '#37283a' }, label));
        left += label.length * 6.7 + 32;
      }
    }
    const bar = w >= 480 ? 100 : w >= 180 ? 50 : w >= 70 ? 20 : 5;
    const span = bar * (mapWidth / w);
    const end = width - pad;
    sheet.append(svg('path', { d: 'M' + (end - span) + ' ' + (legendY - 4) + 'v7h' + span + 'v-7', fill: 'none', stroke: '#342638' }));
    sheet.append(svg('text', { x: end, y: legendY + 19, 'text-anchor': 'end', fill: '#342638', 'font-size': 13, 'font-family': 'sans-serif' }, bar + ' m'));
    const result = state.drawing.layers.test ? computeWalk() : null;
    if (result?.points) sheet.append(svg('text', { x: pad, y: legendY + 47, 'font-family': 'sans-serif', 'font-size': 13, fill: '#5e4f5c' }, result.message));
    download(new XMLSerializer().serializeToString(sheet), 'image/svg+xml', 'west-village-masterplan.svg');
  });

  $('save').addEventListener('click', () => download(JSON.stringify(state), 'application/json', 'west-village-masterplan.json'));
  $('open').addEventListener('click', () => $('open-file').click());
  $('open-file').addEventListener('change', async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
      state = readStudy(JSON.parse(await file.text()), cells, legacyCenters);
      assets.clear();
      edgeSelection = null;
      walk = state.walk;
      setTracing(false);
      updateDrawing();
      updateRules();
      updateGround();
      selectCell('');
      restoreWalkControls();
      refresh(true);
    } catch (error) {
      $('status').textContent = error.message;
    }
  });

  const searchItems = [
    ['context-enabled', 'Fill the site', 'Site rules', 'rules', 'context populate all master plan'],
    ['rule-scope', 'Program rules', 'Site rules', 'rules', 'use category scope overrides'],
    ['cell-use', 'Parcel program', 'Selected parcel', 'parcels', 'land use colour color'],
    ['landmark', 'Place a landmark', 'Selected parcel', 'parcels', 'arena stadium casino residential tower obj import'],
    ['replace-model', 'Import OBJ', 'Selected parcel', 'parcels', 'replace upload custom mesh'],
    ['connection', 'Connect the entrance', 'Selected parcel', 'parcels', 'landmark threshold approach junction'],
    ['merge-apply', 'Merge cells', 'Selected cell', 'parcels', 'tunnel bridge join adjacent neighboring cell'],
    ['scene-layer-toggle', 'Scene layers', 'Masterplan 3D', 'scene', 'terrain buildings cells routes fauna visibility hide show'],
    ['tier', 'Route hierarchy', 'Network', 'network', 'high moderate low trace tiers'],
    ['ground-tier', 'Network layers', 'Network', 'network', 'stack vertical horizontal elevated recessed underlying'],
    ['ground-visible', 'Show a network layer', 'Network', 'network', 'hide visibility tier isolate'],
    ['ground-walkable', 'Include a layer in route tests', 'Network', 'network', 'exclude isolate single network'],
    ['transfer-kind', 'Network transfer', 'Network', 'network', 'stairs bridge ramp integration connection'],
    ['separate-junction', 'Separate a junction', 'Network', 'network', 'unlinked crossing grade isolate'],
    ['profile', 'Compare pedestrians', 'Network', 'network', 'resident visitor event crowd testing route access'],
    ['sheet-title', 'Drawing title', 'Drawing', 'drawing', 'sheet presentation'],
    ['note', 'Drawing callout', 'Drawing', 'drawing', 'label annotations'],
    ['export-svg', 'Export SVG', 'Drawing', 'drawing', 'vector plan download'],
  ];
  for (const [name, [label]] of Object.entries(fillFields)) {
    const keywords = name === 'turn' ? 'rotation orientation' : name === 'density' ? 'number count segmentation' : '';
    searchItems.push(['rule-fields-' + name, label, 'Site or program', 'rules', keywords]);
    searchItems.push(['fill-fields-' + name, label, 'Selected parcel', 'parcels', keywords]);
  }
  for (const [name, [label]] of Object.entries(placementFields)) {
    searchItems.push(['placement-fields-' + name, label, 'Landmark placement', 'parcels', 'arena casino tower ground entrance']);
  }
  for (const [name, [label]] of Object.entries(mergeFields)) {
    searchItems.push(['merge-fields-' + name, label, 'Cell merge', 'parcels', 'tunnel overhead span bridge clearance']);
  }
  for (const [name, [label]] of Object.entries(groundFields)) {
    searchItems.push(['ground-fields-' + name, label, 'Network layers', 'network', 'ground vertical horizontal offset stack']);
  }
  const search = $('settings-search');
  const results = $('settings-results');
  function searchSettings() {
    const words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    results.replaceChildren();
    results.hidden = !words.length;
    if (results.hidden) return;
    const ordered = searchItems.map(item => {
      const [, name, context, , keywords] = item;
      const haystack = (name + ' ' + context + ' ' + keywords).toLowerCase();
      return { item, match: words.every(word => haystack.includes(word)), rank: words.filter(word => name.toLowerCase().includes(word)).length };
    }).filter(value => value.match).sort((a, b) => b.rank - a.rank).slice(0, 10);
    for (const { item: [id, label, context, panel] } of ordered) {
      const row = document.createElement('li');
      const button = Object.assign(document.createElement('button'), { type: 'button', textContent: label });
      const scope = document.createElement('small');
      scope.textContent = context;
      button.append(scope);
      button.addEventListener('click', () => {
        if (panel === 'drawing') {
          document.querySelector('[data-mode="drawing"]').click();
          showDrawingTab('diagram');
        }
        else if (panel === 'scene') {
          if (mode !== 'development') document.querySelector('[data-mode="development"]').click();
          setView('3d');
          if (view === '3d') $('model-layers').open = true;
        }
        else {
          if (mode !== 'development') document.querySelector('[data-mode="development"]').click();
          document.querySelector('[data-tool="' + panel + '"]').click();
        }
        results.hidden = true;
        let target = $(id);
        if (panel === 'parcels' && !selected) target = $('cell');
        else if (id.startsWith('placement-fields') && !state.placed[selected]) target = $('place');
        else if (target.closest('[hidden]') && id.startsWith('rule-fields')) target = $(/CourtDepth|courtDepth/.test(id) ? 'rule-fields-courtyards' : 'rule-fields-split');
        else if (target.closest('[hidden]') && id.startsWith('fill-fields')) target = $(/CourtDepth|courtDepth/.test(id) ? 'fill-fields-courtyards' : 'fill-fields-split');
        for (let parent = target.parentElement; parent; parent = parent.parentElement) if (parent.tagName === 'DETAILS') parent.open = true;
        target.focus();
        target.scrollIntoView({ block: 'nearest' });
      });
      row.append(button);
      results.append(row);
    }
    if (!ordered.length) {
      const row = document.createElement('li');
      row.textContent = 'No matching settings.';
      results.append(row);
    }
  }
  search.addEventListener('input', searchSettings);
  search.addEventListener('focus', searchSettings);
  search.addEventListener('keydown', event => {
    if (event.key === 'Escape') results.hidden = true;
    if (event.key === 'Enter' || event.key === 'ArrowDown') {
      event.preventDefault();
      const first = results.querySelector('button');
      if (event.key === 'Enter') first?.click();
      else first?.focus();
    }
  });
  document.addEventListener('pointerdown', event => {
    if (!event.target.closest('.settings-search')) results.hidden = true;
  });

  document.addEventListener('change', saveWorkspace);
  document.addEventListener('toggle', saveWorkspace, true);
  for (const id of ['note', 'destination']) $(id).addEventListener('input', saveWorkspace);
  if (Array.isArray(restored.frame) && restored.frame.length === 4 && restored.frame.every(Number.isFinite)
    && restored.frame[2] > 0 && restored.frame[3] > 0) frame = restored.frame;
  if (['site', 'project'].includes(restored.frame3D)) frame3D = restored.frame3D;
  savedCamera = restored.camera;
  updateFrame();
  updateDrawing();
  updateRules();
  updateGround();
  selectCell(restored.selected);
  restoreWalkControls();
  for (const id of workspaceInputs) {
    const value = restored.inputs?.[id];
    const input = $(id);
    if (typeof value === 'string' && (!input.options || [...input.options].some(option => option.value === value))) input.value = value;
  }
  updateRules();
  updateGround();
  if (selected && restored.fillDraft) {
    fillDraft = { ...fillDraft, ...restored.fillDraft };
    showFill(effectiveRules(selected, fillDraft));
  }
  const restoredMerge = state.merges.find(pair =>
    (pair.a === selected && pair.b === restored.mergeNeighbor) || (pair.b === selected && pair.a === restored.mergeNeighbor));
  if (restoredMerge) loadMerge(restoredMerge);
  if (selected) renderMerges();
  if (selected && restored.mergeDraft) {
    mergeDraft = { ...mergeDraft, ...restored.mergeDraft };
    showMerge(mergeDraft);
  }
  document.querySelector('[data-tool="' + (['parcels', 'rules', 'network'].includes(restored.tool) ? restored.tool : 'parcels') + '"]').click();
  const entry = new URLSearchParams(location.search);
  drawingTab = restored.drawingTab === 'diagram' ? 'diagram' : 'sheets';
  if (entry.get('mode') === 'drawing' || (entry.get('view') !== '3d' && restored.mode === 'drawing')) document.querySelector('[data-mode="drawing"]').click();
  else if (entry.get('view') === '3d' || restored.view === '3d') setView('3d');
  for (const item of document.querySelectorAll('.plan-tools summary')) {
    const id = item.closest('.plan-tools').id + '/' + (item.closest('[id]')?.id ?? '') + '/' + item.textContent;
    if (typeof restored.details?.[id] === 'boolean') item.parentElement.open = restored.details[id];
  }
  restoring = false;
  instruction();
  $('status').textContent = database ? 'Masterplan ready' : 'Masterplan ready · download studies to save';
}

try {
  const [model, partition, arena] = await Promise.all([
    fetch(new URL('./data/west-village.json', import.meta.url)),
    fetch(new URL('./data/path-cells.json', import.meta.url)),
    fetch(new URL('./data/arena.obj', import.meta.url)),
  ]);
  if (!model.ok || !partition.ok || !arena.ok) throw new Error('The path, cell, or arena data could not load.');
  await run(await model.json(), await partition.json(), await arena.text());
} catch (error) {
  $('status').textContent = error.message;
  console.error(error);
}
