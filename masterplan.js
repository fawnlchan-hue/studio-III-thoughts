import * as THREE from 'three';
import { OBJLoader } from './vendor/OBJLoader.js';
import { createViewport, groups } from './model-view.mjs';
import {
  tiers, profiles, uses, parcelUses, landmarks, fillDefaults, landmarkDefaults, meters,
  tierGround, groundConditions, connectorKinds, groundLevel, buildLayeredNetwork,
  buildCells, terrainSampler, generateMassing, footprint, fits, groundBase, route,
} from './plan-core.mjs';

const $ = id => document.getElementById(id);
const map = $('map');
const key = 'west-village-masterplan-1';
const fillFields = {
  shape: ['Massing family', { organic: 'Organic modules', mixed: 'Mixed blocks', block: 'Block', bar: 'Bar', court: 'Courtyard' }],
  envelope: ['Parent form', { petal: 'Petal', ribbon: 'Ribbon', lobed: 'Double lobe' }],
  turn: ['Turn from parcel axis', -90, 90, 1, '°'],
  bend: ['Spine bend', -75, 75, 1, '%'],
  taper: ['End taper', -85, 85, 1, '%'],
  occupancy: ['Parcel fit', 35, 98, 1, '%'],
  aspect: ['Parent proportions', 22, 95, 1, '%'],
  split: ['Split pattern', { bands: 'Cross bands', paired: 'Paired rows', staggered: 'Staggered rows' }],
  density: ['Split count / density', 1, 12, 1, ''],
  seam: ['Seam spacing', 0, 16, 1, '%'],
  height: ['Typical height', 3, 70, 1, ' m'],
  depthProfile: ['Height profile', { flat: 'Even', crest: 'Raised centre', terrace: 'Rising terrace' }],
  roofFlow: ['Roof flow', 0, 100, 5, '%'],
  heightVariation: ['Height variation', 0, 100, 5, '%'],
  diversity: ['Split diversity', 0, 100, 5, '%'],
};
const organicSettings = new Set(['envelope', 'turn', 'bend', 'taper', 'occupancy', 'aspect', 'split', 'seam', 'depthProfile', 'roofFlow']);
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
const drawingLayers = { river: 'River', guide: 'Maya network guide', cells: 'Parcel boundaries', massing: 'Proposed massing', envelopes: 'Parent form outlines', routes: 'Route hierarchy', test: 'Tested walk', notes: 'Callouts' };
const profileLabels = { resident: 'Resident', visitor: 'Visitor', event: 'Event crowd' };

function blankStudy() {
  return { version: 1, fills: {}, placed: {}, nodes: [], edges: [], grounds: {}, links: [], separate: {}, notes: [], assets: {}, walk: null,
    context3D: { terrain: true, network: true },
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
  const sections = { shape: 'Parent form', split: 'Subdivision', height: 'Height' };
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
    if (organicSettings.has(name)) show[name] = row;
  }
  return values => {
    for (const [name, update] of Object.entries(controls)) update(values[name]);
    for (const row of Object.values(show)) row.hidden = values.shape !== 'organic';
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

function parcelOutline(cell) {
  const edges = new Map();
  for (const { p } of cell.triangles) {
    const points = [0, 3, 6].map(index => p[index].toFixed(2) + ',' + p[index + 2].toFixed(2));
    for (let i = 0; i < 3; i++) {
      const a = points[i], b = points[(i + 1) % 3];
      if (a === b) continue;
      const key = a < b ? a + '/' + b : b + '/' + a;
      const entry = edges.get(key);
      if (entry) entry.count++;
      else edges.set(key, { a, b, count: 1 });
    }
  }
  return [...edges.values()].filter(edge => edge.count === 1);
}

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

function organicGeometry(polygon, x, z) {
  const unique = polygon.filter((point, index) => meters(point, polygon[(index + polygon.length - 1) % polygon.length]) > 1e-5);
  if (unique.length < 3) return null;
  const points = unique.map(point => new THREE.Vector2(point.x - x, point.z - z));
  const clockwise = THREE.ShapeUtils.isClockWise(points);
  const caps = THREE.ShapeUtils.triangulateShape(points, []);
  if (!caps.length) return null;
  const count = points.length;
  const positions = points.flatMap(point => [point.x, 0, point.y]);
  for (const [index, point] of points.entries()) positions.push(point.x, unique[index].roof, point.y);
  const triangles = [];
  for (const [a, b, c] of caps) triangles.push(a, b, c, c + count, b + count, a + count);
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count;
    if (clockwise) triangles.push(i, j, j + count, i, j + count, i + count);
    else triangles.push(i, j + count, j, i, i + count, j + count);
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

function readStudy(value, cells) {
  if (value?.version !== 1 || !Array.isArray(value.nodes) || !Array.isArray(value.edges)) throw new Error('Choose a West Village masterplan study.');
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
        if (Number.isFinite(fill?.[name])) next[name] = Math.round(bound(fill[name], allowed, max, fillDefaults[name]));
      } else if (Object.hasOwn(allowed, fill?.[name])) next[name] = fill[name];
    }
    return next;
  }
  result.site.enabled = value.site?.enabled === true;
  result.context3D = { terrain: value.context3D?.terrain !== false, network: value.context3D?.network !== false };
  result.site.rules = readRules(value.site?.rules);
  for (const [use, rules] of Object.entries(value.programRules ?? {})) {
    if (!Object.hasOwn(parcelUses, use) || !rules) continue;
    result.programRules[use] = readRules(rules);
    if (typeof rules.enabled === 'boolean') result.programRules[use].enabled = rules.enabled;
  }
  for (const [id, use] of Object.entries(value.classifications ?? {})) {
    if (cells.has(id) && Object.hasOwn(parcelUses, use)) result.classifications[id] = use;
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
  for (const [id, placed] of Object.entries(value.placed ?? {})) {
    if (!cells.has(id) || !placed || !Object.hasOwn(landmarks, placed.kind)) continue;
    const next = { ...landmarkDefaults, kind: placed.kind };
    next.keepMassing = placed.keepMassing === true;
    for (const [name, [, min, max]] of Object.entries(placementFields)) next[name] = bound(placed[name], min, max, next[name]);
    next.connection = used.has(Number(placed.connection)) || portKeys.has(placed.connection) ? String(placed.connection) : '';
    result.placed[id] = next;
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
    const target = value.walk.to;
    if (used.has(Number(target)) || portKeys.has(target) || (target.startsWith('landmark:') && Object.hasOwn(result.placed, target.slice(9)))) {
      result.walk = { from: String(value.walk.from), to: target, profile: value.walk.profile };
    }
  }
  return result;
}


async function run(model, arenaText) {
  const cells = buildCells(model);
  const sample = terrainSampler(model);
  const database = await loadDatabase().catch(() => null);
  let state = blankStudy();
  if (database) {
    try {
      const saved = await withStudy(database, 'readonly', store => store.get('active'));
      if (saved) state = readStudy(saved, cells);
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
  let saveTimer;
  let displayed = new Map();
  let graph = buildLayeredNetwork(state, sample);
  const massingCache = new Map();
  const arena = parseArena(arenaText);
  const assets = new Map();
  const cellGraphics = new Map();
  const networkBase = meshDrawing(model.objects.filter(object => object.group === 'network'));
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
  const updateFrame = () => map.setAttribute('viewBox', frame.join(' '));

  for (const object of model.objects) {
    const cell = cells.get(object.path);
    if (cell) {
      const edges = parcelOutline(cell);
      cellGraphics.set(object.path, {
        fill: meshDrawing([object]), edges,
        outline: edges.map(edge => 'M' + edge.a + 'L' + edge.b).join(''),
      });
    }
  }

  function stash() {
    clearTimeout(saveTimer);
    if (!database) {
      $('status').textContent = 'Browser storage unavailable. Download a study to keep edits.';
      return;
    }
    $('status').textContent = 'Saving study…';
    saveTimer = setTimeout(async () => {
      try {
        await withStudy(database, 'readwrite', store => store.put(state, 'active'));
        $('status').textContent = 'Study saved in this browser';
      } catch {
        $('status').textContent = 'Browser storage is full. Download a study to keep edits.';
      }
    }, 160);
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
    return state.programRules[use]?.enabled ?? (use !== 'public' && use !== 'unassigned');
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
    const blockCount = displayed.get(selected)?.length ?? 0;
    const placed = state.placed[selected];
    const origin = placed && !placed.keepMassing ? 'Landmark only' : state.excluded[selected] ? 'Kept open'
      : state.fills[selected] && hasMassing(selected) ? 'Cell override' : hasMassing(selected) ? 'Inherited massing' : 'Unpopulated';
    $('cell-summary').textContent = cell.label + ' · ' + origin + (hasMassing(selected) ? ' · ' + blockCount + ' masses' : '');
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
    if (name === 'shape') showFill(effectiveRules(selected, fillDraft));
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
    if (name === 'shape') updateRules();
    refresh(true);
  }, false);

  function updateRules() {
    $('context-enabled').checked = state.site.enabled;
    const scope = $('rule-scope').value;
    $('rule-fill-row').hidden = $('reset-program').hidden = scope === 'site';
    $('rule-fill').checked = programEnabled(scope);
    showRule({ ...fillDefaults, ...state.site.rules, ...state.programRules[scope] });
  }

  function selectCell(id) {
    selected = cells.has(id) ? id : '';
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

  function draw() {
    const svgGroup = (name, attrs) => {
      if (!drawingLayer(name)) return null;
      const node = svg('g', { 'data-layer': name, ...attrs });
      map.append(node);
      return node;
    };
    map.replaceChildren(svg('rect', { x: -10000, y: -10000, width: 20000, height: 20000, fill: '#f4efe7' }));
    svgGroup('river')?.append(svg('path', { d: riverBase, fill: '#c6d7d9' }));
    svgGroup('guide')?.append(svg('path', { d: networkBase, fill: '#c2bccc', 'fill-opacity': '.72' }));
    const parcels = svgGroup('cells', { stroke: '#b4a8ac', 'stroke-width': '0.55', 'stroke-linejoin': 'round' });
    if (parcels) {
      for (const [id, graphic] of cellGraphics) {
        const color = parcelUses[cellUse(id)][1];
        const active = selected === id && mode === 'development';
        parcels.append(svg('path', { d: graphic.fill, fill: color, 'fill-opacity': active ? '.92' : '.65',
          stroke: 'none', 'data-cell': id, 'data-program': cellUse(id) }));
        parcels.append(svg('path', { d: graphic.outline, fill: 'none', stroke: active ? '#251629' : '#f7edeb',
          'stroke-width': active ? 1.4 : .6, 'pointer-events': 'none' }));
      }
    }
    const massing = svgGroup('massing', { stroke: '#483847', 'stroke-width': '.55' });
    if (massing) {
      for (const [id, blocks] of displayed) {
        for (const block of blocks) {
          if (block.shape === 'court') {
            const inner = footprint(block.x, block.z, block.w * .48, block.d * .48);
            const path = 'M' + outline(block.polygon) + 'ZM' + outline(inner) + 'Z';
            massing.append(svg('path', { d: path, 'fill-rule': 'evenodd', fill: block.color, 'data-cell': id }));
          } else massing.append(svg('polygon', { points: outline(block.polygon), fill: block.color, 'data-cell': id }));
        }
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
    if (mode === 'development' ? selected && (tool === 'parcels' || tool === 'rules') : drawingLayer('envelopes')) {
      const envelopes = svgGroup('envelopes', { fill: 'none', stroke: '#44253f', 'stroke-width': 1.1,
        'stroke-dasharray': '3 2', 'pointer-events': 'none' });
      for (const id of mode === 'development' ? [selected] : displayed.keys()) {
        const envelope = displayed.has(id) ? massingCache.get(id)?.envelope : null;
        if (envelope?.length) envelopes?.append(svg('polygon', { points: outline(envelope) }));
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
    const notes = svgGroup('notes', { 'font-family': 'sans-serif', stroke: '#fbf5ed', 'paint-order': 'stroke' });
    if (notes) for (const item of state.notes) {
      notes.append(svg('path', { d: 'M' + XY(item) + 'l7 -8h4', stroke: '#5b3b51', fill: 'none', 'stroke-width': 1 }));
      notes.append(svg('text', { x: item.x + 13, y: item.z - 7, fill: '#49243c', 'font-size': 6, 'stroke-width': 1.6 }, item.text));
    }
  }


  let currentGroup;
  function rebuild3D() {
    if (!view3D || view !== '3d') return;
    $('show-terrain').setAttribute('aria-pressed', state.context3D.terrain);
    $('show-guide').setAttribute('aria-pressed', state.context3D.network);
    view3D.apply({
      layers: { ...Object.fromEntries(Object.keys(groups).map(group => [group, true])), ...state.context3D },
      cut: { axis: 'off', level: 0 }, edits: {},
    });
    if (currentGroup) {
      currentGroup.traverse(node => {
        if (node.userData.studyGeometry) node.geometry?.dispose();
        if (node.userData.studyMaterial) node.material?.dispose();
      });
    }
    currentGroup = new THREE.Group();
    const addBox = (x, y, z, w, height, d, color, parent = currentGroup) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, height, d), new THREE.MeshLambertMaterial({ color }));
      mesh.position.set(x, y + height / 2, z);
      mesh.userData = { studyGeometry: true, studyMaterial: true };
      parent.add(mesh);
    };
    for (const blocks of displayed.values()) {
      for (const { x, y, z, w, d, height, shape, color, polygon } of blocks) {
        if (shape === 'organic') {
          const geometry = organicGeometry(polygon, x, z);
          if (!geometry) continue;
          const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide }));
          mesh.position.set(x, y, z);
          mesh.userData = { studyGeometry: true, studyMaterial: true };
          currentGroup.add(mesh);
        } else if (shape !== 'court') addBox(x, y, z, w, height, d, color);
        else {
          for (const sign of [-1, 1]) {
            addBox(x, y, z + sign * d * .37, w, height, d * .26, color);
            addBox(x + sign * w * .37, y, z, w * .26, height, d * .48, color);
          }
        }
      }
    }
    for (const [id, config] of Object.entries(state.placed)) {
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
      } else addBox(0, 0, 0, item.w, item.height, item.d, item.color, pivot);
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
      if (item.node) addPath({ ...item.entrance, y: item.y }, item.node, '#f1c77a');
    }
    for (const { a, b, tier } of graph.guides) {
      if (!graph.grounds[tier].visible) continue;
      const ground = graph.grounds[tier];
      addGroundStrip(a, b, tiers[tier].color, ground);
      addPath(a, b, tiers[tier].color, ground);
    }
    for (const connection of graph.connections.filter(item => !item.automatic && item.valid)) {
      if (graph.grounds[connection.a.tier].visible && graph.grounds[connection.b.tier].visible) addPath(connection.a, connection.b, '#362238');
    }
    const tested = computeWalk();
    if (tested?.points) for (let i = 1; i < tested.points.length; i++) addPath(tested.points[i - 1], tested.points[i], '#f4ca5a');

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
      const points = cellGraphics.get(selected).edges.flatMap(edge => {
        return [edge.a, edge.b].map(position => {
          const [x, z] = position.split(',').map(Number);
          return new THREE.Vector3(x, sample(x, z, cell.y) + .6, z);
        });
      });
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
      if (massingCache.get(id)?.key !== key) massingCache.set(id, { key, ...generateMassing(cell, config, sample) });
      const { masses } = massingCache.get(id);
      if (masses.length) displayed.set(id, masses);
    }
    updateCell();
    draw();
    if (tool === 'network') compareWalks();
    if (tool === 'network') updateTransfers();
    rebuild3D();
    $('apply-tier').disabled = $('delete-edge').disabled = edgeSelection === null || !state.edges[edgeSelection];
    $('readout').textContent = state.edges.length + ' segments · ' + displayed.size + ' populated cells · ' + Object.keys(state.placed).length + ' landmarks';
    if (persist) stash();
  }

  function setView(next) {
    view = next;
    $('plan-stage').hidden = view !== 'plan';
    $('stage').hidden = view !== '3d';
    $('model-layers').hidden = view !== '3d';
    $('plan-view').setAttribute('aria-pressed', view === 'plan');
    $('model-view').setAttribute('aria-pressed', view === '3d');
    $('zoom-in').disabled = $('zoom-out').disabled = view === '3d';
    if (view === '3d') {
      if (!view3D) {
        try {
          view3D = createViewport($('stage'), model, id => {
            if (tool === 'parcels' && cells.has(id)) selectCell(id);
          }, { pickGroups: ['parcels'] });
        } catch {
          $('status').textContent = '3D preview needs WebGL 2.';
          setView('plan');
          return;
        }
      }
      view3D.setView('axo', frame3D);
      rebuild3D();
    }
  }

  function setFrame(name) {
    frame = [...frames[name]];
    frame3D = name;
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
    $('instruction').textContent = mode === 'drawing'
      ? addingNote ? 'Click to anchor the callout.' : 'Drawing view · zoom or drag to compose the sheet.'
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
    mode = button.dataset.mode;
    addingNote = false;
    $('add-note').setAttribute('aria-pressed', 'false');
    for (const item of document.querySelectorAll('[data-mode]')) item.setAttribute('aria-pressed', item === button);
    $('dev-tools').hidden = mode === 'drawing';
    $('draw-tools').hidden = mode !== 'drawing';
    $('model-view').hidden = mode === 'drawing';
    $('mode-caption').textContent = mode === 'drawing' ? 'Compose and export a presentation plan' : 'Edit parcels and test pedestrian routes';
    setView('plan');
    setTracing(false);
  });
  $('plan-view').addEventListener('click', () => setView('plan'));
  $('model-view').addEventListener('click', () => setView('3d'));
  for (const [id, group] of [['show-terrain', 'terrain'], ['show-guide', 'network']]) {
    $(id).addEventListener('click', () => {
      state.context3D[group] = !state.context3D[group];
      refresh(true);
    });
  }
  $('frame-cell').addEventListener('click', () => {
    const record = view3D?.meshes.get(selected);
    if (!record) return;
    const box = new THREE.Box3().setFromObject(record.mesh);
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
      }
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

  $('sheet-title').addEventListener('change', event => {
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
    if (state.drawing.layers.routes) {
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
      state = readStudy(JSON.parse(await file.text()), cells);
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
        if (panel === 'drawing') document.querySelector('[data-mode="drawing"]').click();
        else {
          if (mode !== 'development') document.querySelector('[data-mode="development"]').click();
          document.querySelector('[data-tool="' + panel + '"]').click();
        }
        results.hidden = true;
        let target = $(id);
        if (panel === 'parcels' && !selected) target = $('cell');
        else if (id.startsWith('placement-fields') && !state.placed[selected]) target = $('place');
        else if (target.closest('[hidden]') && id.startsWith('rule-fields')) target = $('rule-fields-shape');
        else if (target.closest('[hidden]') && id.startsWith('fill-fields')) target = $('fill-fields-shape');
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

  updateFrame();
  updateDrawing();
  updateRules();
  updateGround();
  selectCell('');
  restoreWalkControls();
  instruction();
  $('status').textContent = database ? 'Masterplan ready' : 'Masterplan ready · download studies to save';
}

try {
  const [model, arena] = await Promise.all([
    fetch(new URL('./data/west-village.json', import.meta.url)),
    fetch(new URL('./data/arena.obj', import.meta.url)),
  ]);
  if (!model.ok || !arena.ok) throw new Error('The parcel or arena data could not load.');
  await run(await model.json(), await arena.text());
} catch (error) {
  $('status').textContent = error.message;
  console.error(error);
}
