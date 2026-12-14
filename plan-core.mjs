export const tiers = {
  high: { label: 'High', color: '#ab465b', width: 4, corridor: 8 },
  moderate: { label: 'Moderate', color: '#63559e', width: 2.8, corridor: 5 },
  low: { label: 'Low', color: '#3c7f75', width: 1.8, corridor: 2.5, dash: '5 3' },
};
export const profiles = {
  visitor: { high: 0.9, moderate: 1.15, low: 1.65 },
  resident: { high: 1.2, moderate: 1, low: 0.85 },
  event: { high: 0.8, moderate: 1.35, low: 2 },
};
export const groundDefaults = { condition: 'terrain', elevation: 0, shiftX: 0, shiftZ: 0, visible: true, walkable: true };
export const tierGround = tier => ({ ...groundDefaults, width: tiers[tier].corridor });
export const groundConditions = { terrain: 'Follow terrain', raised: 'Raised above terrain', recessed: 'Recessed below terrain', datum: 'Level datum' };
export const connectorKinds = { direct: 'At-grade junction', ramp: 'Ramp', stairs: 'Stairs', bridge: 'Bridge' };

export function groundLevel(ground, x, z, terrain) {
  if (ground.condition === 'datum') return ground.elevation;
  const offset = ground.condition === 'raised' ? Math.abs(ground.elevation)
    : ground.condition === 'recessed' ? -Math.abs(ground.elevation) : ground.elevation;
  return terrain(x, z, 0) + offset;
}

export function buildLayeredNetwork(network, terrain) {
  const grounds = Object.fromEntries(Object.keys(tiers).map(tier => [tier, { ...tierGround(tier), ...network.grounds?.[tier] }]));
  const anchors = new Map(network.nodes.map(node => [node.id, node]));
  const ports = new Map();
  const byNode = new Map();
  function portFor(id, tier) {
    const key = id + ':' + tier;
    if (ports.has(key)) return ports.get(key);
    const node = anchors.get(id);
    if (!node) return null;
    const ground = grounds[tier];
    const x = node.x + ground.shiftX, z = node.z + ground.shiftZ;
    const port = { ...node, id: key, node: id, tier, x, z, y: groundLevel(ground, x, z, terrain) };
    ports.set(key, port);
    if (!byNode.has(id)) byNode.set(id, []);
    byNode.get(id).push(port);
    return port;
  }
  const edges = [];
  const guides = [];
  function aboveGrade(a, b) {
    const x = (a.x + b.x) / 2, z = (a.z + b.z) / 2;
    return (a.y + b.y) / 2 - terrain(x, z, 0) >= 2;
  }
  for (const [index, edge] of network.edges.entries()) {
    const a = portFor(edge.a, edge.tier), b = portFor(edge.b, edge.tier);
    if (!a || !b) continue;
    const distance = meters(a, b);
    const steps = Math.max(1, Math.ceil(distance / 8));
    let length = 0, raised = 0, previous = a;
    for (let i = 1; i <= steps; i++) {
      const fraction = i / steps;
      const x = a.x + (b.x - a.x) * fraction, z = a.z + (b.z - a.z) * fraction;
      const y = groundLevel(grounds[edge.tier], x, z, terrain);
      const step = Math.hypot(meters(previous, { x, z }), y - previous.y);
      length += step;
      if (aboveGrade(previous, { x, z, y })) raised += step;
      previous = { x, z, y };
    }
    if (grounds[edge.tier].walkable) edges.push({ a: a.id, b: b.id, tier: edge.tier, length, raised });
    guides.push({ a, b, tier: edge.tier, index });
  }
  for (const node of network.nodes) if (!byNode.has(node.id) && node.tier && Object.hasOwn(tiers, node.tier)) portFor(node.id, node.tier);

  const connections = [];
  function addConnection(a, b, kind, automatic = false) {
    const run = meters(a, b);
    const rise = Math.abs(a.y - b.y);
    const valid = kind !== 'direct' || (run <= 2 && rise <= .6);
    const record = { a, b, kind, run, rise, valid, automatic };
    connections.push(record);
    if (valid && grounds[a.tier].walkable && grounds[b.tier].walkable) {
      const length = Math.hypot(run, rise);
      edges.push({ a: a.id, b: b.id, kind, length, raised: kind === 'bridge' && aboveGrade(a, b) ? length : 0 });
    }
  }
  for (const [id, branches] of byNode) {
    if (network.separate?.[id]) continue;
    for (let i = 0; i < branches.length; i++) {
      for (let j = i + 1; j < branches.length; j++) {
        const a = branches[i], b = branches[j];
        if (meters(a, b) < .05 && Math.abs(a.y - b.y) <= .6) addConnection(a, b, 'direct', true);
      }
    }
  }
  for (const link of network.links ?? []) {
    const a = ports.get(link.a), b = ports.get(link.b);
    if (a && b && a.tier !== b.tier && Object.hasOwn(connectorKinds, link.kind)) addConnection(a, b, link.kind);
  }
  return { nodes: [...ports.values()], edges, ports, byNode, grounds, guides, connections };
}
export const uses = {
  residential: ['Residential', '#8f315c'],
  commercial: ['Commercial', '#6b4986'],
  amenities: ['Public amenities', '#702943'],
  public: ['Green / public space', '#795861'],
};
export const parcelUses = { ...uses, unassigned: ['Unclassified', '#aaa19d'] };
export const destinationUses = { ...uses, culture: ['Culture / community', '#b06032'] };
export const landmarks = {
  arena: ['Arena', '#b87451', 80, 111, 24],
  casino: ['Casino', '#ab5b82', 50, 45, 14],
  tower: ['Residential tower', '#645490', 25, 25, 65],
};

const podiumDefaults = { podiumTiers: 3, podiumSpread: 5, podiumLandscape: 'planted',
  podiumStorey: 3.25, podiumTerraceSide: 'approach', podiumGround: 'planted', podiumGlazing: 'none',
  podiumBridges: 'selected', podiumAccess: 'network', podiumClearance: 3.5,
  openingWidth: 6, openingTurn: 0, openingShift: 0 };
export const minMassingWidth = 3;
export const minMassingHeight = 5;
export const minMassingGap = 1.5;
export const maxMassingGap = 5;
export const podiumWalkLift = .22;
export const minPodiumPassageWidth = 4;
export const minPodiumHeadroom = 3;
export const minPodiumGroundHeight = 3;
export const maxPodiumGroundHeight = 5;
export const podiumLiftRange = [1, 12];
export const maxRowHousingHeight = 11;
export const massingSplits = { balanced: 'Proportional pieces', continuous: 'Single continuous form', paired: 'Paired ribbons', fan: 'Radial fan' };
export const residentialTypes = {
  general: ['Plain residential', {}],
  midrise: ['Mid-rise apartments', { height: 24, residentialSlabPattern: 'diagonal' }],
  apartments: ['High-rise apartments', { height: 46 }],
  row: ['Stacked row housing', { height: 10, roofStyle: 'level', residentialStorey: 3 }],
  detached: ['Single-detached homes', { height: 6 }],
};
export const residentialPreset = type => residentialTypes[type]?.[1];
export const residentialSlabPatterns = {
  single: 'Single-storey stars',
  staggered: 'Alternating two-storey stars',
  diagonal: 'Diagonal terraced stars',
};
export function slabPatternFor(type, pattern) {
  return Object.hasOwn(residentialSlabPatterns, pattern) && (pattern !== 'diagonal' || type === 'midrise')
    ? pattern : type === 'midrise' ? 'diagonal' : type === 'row' ? 'staggered' : 'single';
}
export const commercialSlabStyles = { none: 'Plain commercial', shallow: 'Shallow slab edges', projecting: 'Projecting slab edges' };
export const commercialSlabPatterns = { none: 'Clean slab edges', single: residentialSlabPatterns.single, staggered: residentialSlabPatterns.staggered };
const commercialBase = { podium: 'layered', podiumTiers: 1, podiumGlazing: 'blue', podiumGroundHeight: 4.6,
  commercialSlabs: 'shallow', commercialSlabProjection: .36, roofStyle: 'level', courtyards: 'none' };
export const commercialTypes = {
  general: ['General commercial', {}],
  mixed: ['Mixed-use shops & offices', { ...commercialBase, height: 24, commercialSlabs: 'projecting', commercialSlabProjection: .9, commercialSlabPattern: 'single' }],
  retail: ['Retail storefronts', { ...commercialBase, height: 12, podiumGroundHeight: 4.8 }],
  dining: ['Restaurants', { ...commercialBase, height: 11, commercialSlabs: 'projecting', commercialSlabProjection: .8 }],
  bar: ['Bars', { ...commercialBase, height: 9, podiumGroundHeight: 4.2 }],
  hotel: ['Hotel', { ...commercialBase, height: 34, podiumTiers: 2, podiumGroundHeight: 5.2, commercialSlabs: 'projecting', commercialSlabProjection: .65, commercialSlabPattern: 'single' }],
  office: ['Office', { ...commercialBase, height: 42, podiumTiers: 2, podiumGroundHeight: 5.4, commercialStorey: 3.9 }],
};
export const commercialPreset = type => commercialTypes[type]?.[1];
export const amenityTypes = {
  auto: ['Automatic by parcel fit', {}],
  general: ['General amenity', {}],
  transit: ['Transit stop or station', {}],
  library: ['Library', { height: 14, split: 'continuous', depthProfile: 'flat', roofStyle: 'level', heightVariation: 0, courtyards: 'none' }],
  museum: ['Museum', { height: 16, split: 'continuous', depthProfile: 'flat', roofStyle: 'saddle', roofFlow: 72, heightVariation: 8, courtyards: 'none' }],
  plaza: ['Open-air plaza', {}],
  pool: ['Swimming pool', {}],
  splash: ['Splash park', {}],
};
export const amenityPreset = type => amenityTypes[type]?.[1];
export const openAmenity = type => ['transit', 'plaza', 'pool', 'splash'].includes(type);
export const commercialFrontages = {
  retail: { bay: 5, pier: .36, glass: '#aacbd7', trim: '#494e58', fascia: '#dad3bd', divisions: 2 },
  dining: { bay: 6.3, pier: .38, glass: '#dfb78f', trim: '#78563f', fascia: '#b77855', divisions: 3, awning: .72 },
  bar: { bay: 3.8, pier: .63, glass: '#a27c87', trim: '#463747', fascia: '#645063', divisions: 1, awning: .42 },
  hotel: { bay: 5.5, pier: .42, glass: '#b1c0cf', trim: '#6e6053', fascia: '#bd9e76', divisions: 2, awning: .62 },
  office: { bay: 4.7, pier: .31, glass: '#9abed7', trim: '#536572', fascia: '#9daab1', divisions: 3 },
};
export function commercialFrontage(type, tier, bay) {
  if (type === 'mixed') return tier ? 'office' : ['retail', 'dining', 'bar'][bay % 3];
  return Object.hasOwn(commercialFrontages, type) ? type : undefined;
}
export const minSlabStorey = 3;
export const maxSlabStorey = 4;
export const defaultSlabStorey = 3.5;
export const slabProjectionRange = [.1, 3];
export const slabDepthRange = [.1, .6];
export const slabSides = { auto: 'Longest facade', north: 'North', east: 'East', south: 'South', west: 'West' };
export const terraceSides = { ...slabSides, auto: 'Automatic' };
export const terraceUses = { garden: 'Planted garden', paved: 'Paved terrace' };
export const defaultSlabBias = 35;
const slabProfiles = { midrise: [1.65, .24, true], apartments: [2, .26, true], row: [.85, .23, true],
  detached: [.12, .19, true], shallow: [.10, .22], projecting: [.30, .3] };
export function storeySlabSpec(slabs) {
  if (!Object.hasOwn(slabProfiles, slabs?.profile)) return null;
  const [projection, depth, shell] = slabProfiles[slabs.profile];
  const storey = Math.min(maxSlabStorey, Math.max(minSlabStorey, slabs.height ?? defaultSlabStorey));
  return { projection: slabs.projection ?? projection, depth: slabs.depth ?? depth, shell: Boolean(shell || ['single', 'staggered'].includes(slabs.pattern)), storey };
}

export function programSlabs(values, use = values.use) {
  const profile = use === 'residential' ? values.residentialType : use === 'commercial' ? values.commercialSlabs : null;
  if (!Object.hasOwn(slabProfiles, profile)) return null;
  return {
    profile, height: values[use + 'Storey'], projection: values[use + 'SlabProjection'], depth: values[use + 'SlabDepth'],
    side: values[use + 'SlabSide'] ?? 'auto', bias: values[use + 'SlabBias'] ?? defaultSlabBias,
    pattern: use === 'residential' ? slabPatternFor(profile, values.residentialSlabPattern) : values.commercialSlabPattern,
  };
}

export function facadeOrientation(polygon) {
  return Math.sign(polygon.reduce((area, point, index) => {
    const next = polygon[(index + 1) % polygon.length];
    return area + point.x * next.z - next.x * point.z;
  }, 0));
}

export const massingSplitKind = value => ['bands', 'staggered'].includes(value) ? 'paired' : value;
export const podiumKind = value => ['frontage', 'columns', 'diagrid', 'plinth', 'passage'].includes(value) ? 'layered' : value;
export const podiumStoreyHeight = values => Math.min(3.5, Math.max(3, values.podiumStorey ?? podiumDefaults.podiumStorey));
export const podiumGroundStoreyHeight = values => Number.isFinite(values.podiumGroundHeight)
  ? Math.min(maxPodiumGroundHeight, Math.max(minPodiumGroundHeight, values.podiumGroundHeight))
  : podiumStoreyHeight(values);
export const hasPodiumShell = use => Object.hasOwn(parcelUses, use);
export function podiumTotalHeight(values) {
  const storey = podiumStoreyHeight(values);
  const ground = hasPodiumShell(values.use) ? podiumGroundStoreyHeight(values) : storey;
  return ground + (values.podiumTiers - 1) * storey;
}

export const atriumPrograms = {
  auto: 'Automatic',
  none: 'None',
  garden: 'Open-air garden and recreation',
  pool: 'Indoor swimming pool',
  spa: 'Spa',
  gym: 'Gym',
};

export const fillDefaults = {
  use: 'residential', split: 'balanced', density: 4,
  occupancy: 100, courtyards: 'auto', courtDepth: 9,
  courtSize: 100, courtStretch: 180, courtTurn: 0,
  turn: 0, seam: minMassingGap, minModuleWidth: 6, seed: 1,
  height: 12, heightVariation: 16, depthProfile: 'crest', roofStyle: 'flowing', roofFlow: 60, roofTwist: 25, roofPeak: 0,
  atrium: 'auto',
  residentialType: 'general', residentialStorey: defaultSlabStorey,
  commercialType: 'general', commercialSlabs: 'none', commercialSlabPattern: 'none', commercialStorey: defaultSlabStorey,
  amenityType: 'auto',
  ...podiumDefaults, podium: 'solid', podiumLiftHeight: 3.25,
};

export const landmarkDefaults = {
  kind:'arena', rotation:0, scale:100, widthScale:100, depthScale:100, heightScale:100,
  x:0, z:0, ground:'terrain', baseShift:0, access:'auto', entrance:0, forecourt:7, frontage:14, connection:'',
  ...podiumDefaults,
};

export function generateParcelRules(cell, current, random = Math.random) {
  const pick = values => values[Math.floor(random() * values.length)];
  const number = (min, max) => min + Math.floor(random() * (max - min + 1));
  const residentialType = current.use === 'residential' ? pick(Object.keys(residentialTypes)) : 'general';
  const commercial = current.use === 'commercial';
  const commercialType = commercial ? (current.commercialType !== 'general' && commercialPreset(current.commercialType)
    ? current.commercialType : pick(Object.keys(commercialFrontages).concat('mixed'))) : 'general';
  const commercialRules = commercialPreset(commercialType);
  const civic = current.use === 'amenities';
  const civicRules = civic ? amenityPreset(current.amenityType) : null;
  const typical = residentialPreset(residentialType)?.height ?? commercialRules.height ?? civicRules?.height ?? current.height;
  const roomy = cell.area >= 350;
  const podium = commercial ? (roomy ? pick(['layered', 'layered', 'layered', 'lifted']) : 'layered')
    : roomy ? pick(['solid', 'solid', 'layered', 'lifted']) : 'solid';
  const maxPieces = Math.max(1, Math.min(9, Math.floor(cell.area / 95)));
  const roofStyle = pick(['flowing', 'flowing', 'canopy', 'saddle', 'level']);
  const result = {
    layout: 'massing', seed: number(1, 2147483647),
    split: maxPieces > 1 ? pick(Object.keys(massingSplits)) : 'continuous', density: number(1, maxPieces),
    seam: number(6, roomy ? 20 : 11) / 4, minModuleWidth: number(minMassingWidth, roomy ? 9 : 5), turn: number(-9, 9) * 5,
    occupancy: number(70, 100), courtyards: roomy ? pick(['none', 'auto', 'cell']) : 'none',
    courtSize: number(12, 34) * 5, courtStretch: number(26, 72) * 5, courtTurn: number(-70, 70), courtDepth: number(5, 17),
    height: Math.min(70, Math.max(minMassingHeight, Math.round(typical * (number(65, 140) / 100)))),
    heightVariation: number(0, 13) * 5, depthProfile: pick(['flat', 'crest', 'terrace']),
    roofStyle, roofFlow: number(6, 20) * 5, roofTwist: number(-14, 14) * 5, roofPeak: number(-18, 18) * 5,
    residentialType, residentialStorey: number(30, 40) / 10,
    ...(current.use === 'residential' && residentialType !== 'general' ? {
      residentialSlabPattern: pick(residentialType === 'midrise' ? ['diagonal', 'diagonal', 'single', 'staggered'] : ['single', 'staggered']),
    } : {}),
    commercialType, commercialSlabs: commercial ? pick(['shallow', 'projecting', commercialRules.commercialSlabs]) : 'none',
    commercialStorey: number(30, 40) / 10,
    ...(commercial && { commercialSlabPattern: pick(['none', 'single', 'staggered', commercialRules.commercialSlabPattern ?? 'none']) }),
    podium, podiumTiers: number(1, 4), podiumStorey: number(60, 70) / 20, podiumSpread: number(6, 26) / 4,
    ...(current.use === 'residential' && podium === 'layered' ? { podiumGroundHeight: number(14, 24) / 4 } : {}),
    podiumTerraceSide: pick(['approach', 'north', 'south', 'east', 'west']), podiumBridges: pick(['selected', 'open']),
    podiumLandscape: pick(['planted', 'planted', 'paved']), podiumGround: pick(['planted', 'planted', 'off']),
    podiumGlazing: commercial ? 'blue' : pick(['none', 'blue']), podiumAccess: pick(['network', 'network', 'manual']),
    openingWidth: number(8, 16) / 2, openingTurn: number(-45, 45), openingShift: number(-4, 4) / 2,
    podiumClearance: number(12, 20) / 4,
  };
  if (commercial && podium === 'layered') {
    result.podiumTiers = roomy ? commercialRules.podiumTiers : 1;
    result.podiumGroundHeight = Math.round((commercialRules.podiumGroundHeight + number(-3, 6) / 10) * 10) / 10;
  }
  if (civic && current.amenityType !== 'general') {
    result.podium = 'solid';
    result.courtyards = 'none';
    result.split = 'continuous';
    if (civicRules?.roofStyle) result.roofStyle = civicRules.roofStyle;
  }
  const slabs = storeySlabSpec(programSlabs(result, current.use));
  if (slabs) {
    result[current.use + 'SlabProjection'] = Math.max(slabProjectionRange[0], Math.round(slabs.projection * number(75, 130)) / 100);
    result[current.use + 'SlabDepth'] = Math.round(slabs.depth * number(75, 140)) / 100;
    result[current.use + 'SlabSide'] = pick(Object.keys(slabSides));
    result[current.use + 'SlabBias'] = number(15, 75);
  }
  if (residentialType === 'midrise') {
    result.residentialTerraceSide = pick(Object.keys(terraceSides));
    result.residentialTerraceUse = pick(['garden', 'garden', 'paved']);
  }
  if (residentialType === 'row') {
    result.height = number(8, maxRowHousingHeight);
    result.roofStyle = 'level';
    result.residentialStorey = 3;
  }
  if (result.podium === 'lifted') result.podiumLiftHeight = number(4, 12) / 2;
  return result;
}

export const meters = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function fitContextHeights(model) {
  const lowRiseHeight = 12;
  const towerHeightFactor = .3;

  const objects = model.objects.map(object => {
    if (object.group !== 'context') return object;

    // The context is imported as a single mesh. Find each connected building and its own base elevation.
    const positions = object.positions.slice();
    const parents = Int32Array.from({ length: positions.length / 3 }, (_, index) => index);
    const bases = new Float64Array(parents.length).fill(Infinity);
    const roofs = new Float64Array(parents.length).fill(-Infinity);
    function root(index) {
      while (parents[index] !== index) {
        parents[index] = parents[parents[index]];
        index = parents[index];
      }
      return index;
    }

    for (const { triangles } of object.parts) {
      for (let i = 0; i < triangles.length; i += 3) {
        const building = root(triangles[i]);
        parents[root(triangles[i + 1])] = building;
        parents[root(triangles[i + 2])] = building;
      }
    }
    const coincident = new Map();
    for (let i = 0; i < parents.length; i++) {
      const offset = i * 3;
      const key = `${positions[offset]},${positions[offset + 1]},${positions[offset + 2]}`;
      // Join duplicate vertices left by the import so the scaled faces stay joined at those seams.
      if (coincident.has(key)) parents[root(i)] = root(coincident.get(key));
      else coincident.set(key, i);
    }
    for (let i = 0; i < parents.length; i++) {
      const building = root(i);
      const y = positions[i * 3 + 1];
      bases[building] = Math.min(bases[building], y);
      roofs[building] = Math.max(roofs[building], y);
    }
    for (let i = 0; i < parents.length; i++) {
      const building = root(i);
      const base = bases[building];
      const height = roofs[building] - base;
      if (height <= lowRiseHeight) continue;
      const adjustedHeight = lowRiseHeight + (height - lowRiseHeight) * towerHeightFactor;
      const yIndex = i * 3 + 1;
      positions[yIndex] = base + (positions[yIndex] - base) * (adjustedHeight / height);
    }
    return { ...object, positions };
  });
  return { ...model, objects };
}

export function trianglesOf(object) {
  const triangles = [];
  for (const part of object.parts) {
    for (let i = 0; i < part.triangles.length; i += 3) {
      const p = part.triangles.slice(i, i + 3).flatMap(index => object.positions.slice(index * 3, index * 3 + 3));
      const [ax, , az, bx, , bz, cx, , cz] = p;
      const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(det) > 1e-6) triangles.push({ p, det });
    }
  }
  return triangles;
}

function heightIn({ p, det }, x, z) {
  const [ax, ay, az, bx, by, bz, cx, cy, cz] = p;
  const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det;
  const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
  return u >= -1e-6 && v >= -1e-6 && u + v <= 1.000001 ? u * ay + v * by + (1 - u - v) * cy : undefined;
}

export function terrainSampler(model) {
  const buckets = new Map();
  const side = 32;
  for (const object of model.objects.filter(item => item.group === 'terrain')) {
    for (const triangle of trianglesOf(object)) {
      const [ax, , az, bx, , bz, cx, , cz] = triangle.p;
      for (let i = Math.floor(Math.min(ax, bx, cx) / side); i <= Math.floor(Math.max(ax, bx, cx) / side); i++) {
        for (let j = Math.floor(Math.min(az, bz, cz) / side); j <= Math.floor(Math.max(az, bz, cz) / side); j++) {
          const key = i + ',' + j;
          if (!buckets.has(key)) buckets.set(key, []);
          buckets.get(key).push(triangle);
        }
      }
    }
  }
  return (x, z, fallback) => {
    const bucket = buckets.get(Math.floor(x / side) + ',' + Math.floor(z / side)) ?? [];
    let top = -Infinity;
    for (const triangle of bucket) {
      const height = heightIn(triangle, x, z);
      if (height !== undefined) top = Math.max(top, height);
    }
    return top === -Infinity ? fallback : top;
  };
}

export function riverProximity(model, cells) {
  const triangles = model.objects.filter(object => object.group === 'river').flatMap(trianglesOf);
  if (!triangles.length) return new Map();
  function distanceToEdge(x, z, ax, az, bx, bz) {
    const dx = bx - ax, dz = bz - az;
    const length = dx * dx + dz * dz;
    const t = length ? Math.max(0, Math.min(1, ((x-ax)*dx + (z-az)*dz) / length)) : 0;
    return Math.hypot(x-ax-t*dx, z-az-t*dz);
  }
  const distances = new Map();
  for (const [id, cell] of cells) {
    const { x, z } = cell.center;
    let closest = Infinity;
    for (const triangle of triangles) {
      if (heightIn(triangle, x, z) !== undefined) { closest = 0; break; }
      const [ax,,az,bx,,bz,cx,,cz] = triangle.p;
      closest = Math.min(closest, distanceToEdge(x,z,ax,az,bx,bz), distanceToEdge(x,z,bx,bz,cx,cz), distanceToEdge(x,z,cx,cz,ax,az));
    }
    distances.set(id, closest);
  }
  const values = [...distances.values()];
  const low = Math.min(...values), high = Math.max(...values);
  return new Map([...distances].map(([id, distance]) => [id, 1 - (distance-low) / Math.max(1, high-low)]));
}

export function footprint(x, z, w, d, rotation = 0) {
  const c = Math.cos(rotation), s = Math.sin(rotation);
  return [[-1,-1],[0,-1],[1,-1],[1,0],[1,1],[0,1],[-1,1],[-1,0]].map(([u, v]) => ({
    x: x + c * u * w / 2 + s * v * d / 2,
    z: z - s * u * w / 2 + c * v * d / 2,
  }));
}

export function fits(cell, polygon) {
  return polygon.every((point, index) => {
    const end = polygon[(index + 1) % polygon.length];
    return [0, .25, .5, .75].every(t => cell.inCell(point.x * (1 - t) + end.x * t, point.z * (1 - t) + end.z * t));
  });
}

export function groundBase(sample, cell, x, z, polygon) {
  const points = [{ x, z }, ...polygon];
  for (const point of polygon) {
    points.push({ x: (point.x + x) / 2, z: (point.z + z) / 2 });
  }
  return Math.max(...points.map(point => sample(point.x, point.z, cell.y)));
}

export function route(network, from, to, profile, priority = 'profile') {
  const nodes = new Map(network.nodes.map(node => [node.id, node]));
  if (!nodes.has(from) || !nodes.has(to)) return null;
  const adjacent = new Map(network.nodes.map(node => [node.id, []]));
  for (const edge of network.edges) {
    const length = edge.length ?? meters(nodes.get(edge.a), nodes.get(edge.b));
    const raised = edge.raised ?? 0;
    const factor = edge.kind === 'stairs' ? (profile === 'event' ? 1.45 : 1.2) : profiles[profile][edge.tier] ?? 1;
    const cost = priority === 'profile' ? length * factor : priority === 'elevated' ? length - raised * .66 : length;
    const info = { cost, length, raised, tier: edge.tier, kind: edge.kind };
    adjacent.get(edge.a).push({ id: edge.b, ...info });
    adjacent.get(edge.b).push({ id: edge.a, ...info });
  }
  const best = new Map([[from, 0]]);
  const previous = new Map();
  const pending = new Set([from]);
  while (pending.size) {
    const id = [...pending].reduce((a, b) => best.get(a) <= best.get(b) ? a : b);
    if (id === to) break;
    pending.delete(id);
    for (const edge of adjacent.get(id)) {
      const score = best.get(id) + edge.cost;
      if (score >= (best.get(edge.id) ?? Infinity)) continue;
      best.set(edge.id, score);
      previous.set(edge.id, { ...edge, from: id });
      pending.add(edge.id);
    }
  }
  if (!best.has(to)) return null;
  const paths = { high: 0, moderate: 0, low: 0 };
  const transfers = [];
  const points = [nodes.get(to)];
  let length = 0, raised = 0;
  for (let id = to; id !== from;) {
    const edge = previous.get(id);
    length += edge.length;
    raised += edge.raised;
    if (edge.tier) paths[edge.tier] += edge.length;
    if (edge.kind) transfers.unshift(edge.kind);
    id = edge.from;
    points.unshift(nodes.get(id));
  }
  return { points, paths, length, raised, transfers, cost: best.get(to) };
}
