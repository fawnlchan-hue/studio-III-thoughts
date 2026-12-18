import * as THREE from 'three';
import { buildingMaterialColors, parseBuildingObj, parsePlacedBuildingObj, readMaterialColors } from './building-obj.mjs';
import { casinoAsset, designCasinoFinishes } from './landmark-designs.mjs';
import { cameraFocalLength, createViewport, focalLengthRange, groups, terrainColor } from './model-view.mjs';
import { smoothMassingGeometry } from './massing-smooth.mjs';
import { addSkyAtriums, amenityProgramFor, blockFaces, buildCells, buildingPodium, footprintComponents, generateMassing, layeredPodium, projectedFootprint, pathOracle,
  mergeAcrossPath, mergeDefaults, parcelSlabs, splashParkParcel, consolidateParcels, civicPlazaParcel, preservesPodiumMassing } from './cell-massing.mjs';
import { amenityFinishes, amenityMassColors } from './amenities.mjs';
import { createSplashActivity, journeyFigure } from './people.mjs';
import { makeAppearance, networkMaterials, pathRoles, pavingFinish, terrainPaint, textures, patternDefinitions, planPaint, textureFor } from './appearance.mjs';
import { addParkObjects, generatePark, landscapeGroups, parkDefaults, parkFeatureRing, parkLabels, parkPalette } from './parks.mjs';
import { landscapeSurface, walkwayMesh } from './park-landscape.mjs';
import { combinedGrade, cutGradingZone, deckEdges, gradeChoices, gradeColors, gradeParcel, gradingDefaults, nearbyDeckEdges, parcelTerrain } from './site-grading.mjs';
import { atriumSurfaces, commercialFacadeSurfaces, commercialPodiumSurfaces, podiumGlazingSurface, podiumKinds, podiumPostSurface, printPodiumPostSurface, selectPrintPosts,
  slabPlateMesh, storeySlabMesh } from './tectonics.mjs';
import { groundBelowDecks, networkPlan, podiumWalkClipper, printableNetworkOutline, thickenDeck } from './network-decks.mjs';
import { inJourneyArea, journeyAreaRing, journeyEvents, journeyPathLabels, journeyPeople, journeyPointAtDistance, journeyPose, journeySettings, journeySketchLimit, journeySketchPoints, journeysInArea, mapJourneys, residentJourneyArea, siteRoamingRoutes } from './journeys.mjs';
import { areaCirculation, focusPlanBounds, journeyBoard, journeyLegend, perspectiveMoment, riverViewpoint, routeColors } from './journey-presentation.mjs';
import { studioSky } from './journey-render.mjs';
import { buildCasinoStudy, casinoColors } from './casino-study.mjs';
import { migrateParcelStudy, parcelTargets, previousParcelCells } from './parcel-migration.mjs';
import { parcelPlacementSvg, physicalDimensions, physicalSettings, physicalStl, prepareMassingLayer, preparePhysicalModel,
  printDetailLevels, printMassingCrop, printTerrainSampler, resolvedPrintDetail, terrainCutSvg } from './physical-model.mjs';
import { buildPrintKit } from './print-kit.mjs';
import { calgaryInstant, calgaryLabel, openSolarWorker, solarPosition, solarSettings } from './solar-study.mjs';
import {
  tiers, profiles, destinationUses, parcelUses, landmarks, fillDefaults, landmarkDefaults, generateParcelRules, meters, atriumPrograms,
  massingSplits, massingSplitKind, minMassingGap, maxMassingGap, minMassingWidth, minMassingHeight, maxRowHousingHeight,
  minPodiumHeadroom, minPodiumPassageWidth, minPodiumGroundHeight, maxPodiumGroundHeight,
  podiumKind, podiumGroundStoreyHeight, podiumTotalHeight, podiumWalkLift, podiumLiftRange, hasPodiumShell,
  residentialTypes, residentialPreset, residentialSlabPatterns, slabPatternFor,
  commercialTypes, commercialPreset, commercialSlabStyles, commercialSlabPatterns, minSlabStorey, maxSlabStorey,
  amenityTypes, amenityPreset, openAmenity,
  programSlabs, storeySlabSpec, slabProjectionRange, slabDepthRange, slabSides, terraceSides, terraceUses, defaultSlabBias,
  tierGround, groundConditions, connectorKinds, groundLevel, buildLayeredNetwork,
  trianglesOf, terrainSampler, fitContextHeights, riverProximity, footprint, fits, groundBase, route,
} from './plan-core.mjs';

const $ = id => document.getElementById(id);
const map = $('map');
const entry = new URLSearchParams(location.search);
const publishedStudy = entry.get('study') === 'where-paths-wander'
  ? { id: 'where-paths-wander', title: 'Where Paths Wander' } : null;
const key = 'west-village-masterplan-1' + (publishedStudy ? ':' + publishedStudy.id : '');
const removedParcels = new Set(['|PARCELS_GRP|Parcel_020|Parcel_Shape20', '|PARCELS_GRP|Parcel_140|Parcel_Shape140']);
const defaultPathStyles = makeAppearance().paths;
function yieldToBrowser() {
  if (globalThis.scheduler?.yield) return globalThis.scheduler.yield();
  return new Promise(resolve => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => { port1.close(); port2.close(); resolve(); };
    port2.postMessage(null);
  });
}

async function renderInBatches(steps, isCurrent = () => true) {
  let start = performance.now();
  for (const _ of steps) {
    if (performance.now() - start < 16) continue;
    await yieldToBrowser();
    if (!isCurrent()) return false;
    start = performance.now();
  }
  return true;
}
const podiumFields = {
  podiumGroundHeight: ['Ground-level slab height', minPodiumGroundHeight, maxPodiumGroundHeight, .05, ' m'],
  podiumStorey: ['Podium floor-to-floor height', 3, 3.5, .05, ' m'],
  podiumTiers: ['Podium storeys', 1, 5, 1, ''],
  podiumSpread: ['Terrace depth', 0, 10, .25, ' m'],
  podiumTerraceSide: ['Deeper terrace side', { approach: 'Toward the approach', north: 'North', south: 'South', east: 'East', west: 'West' }],
};
const podiumLandscapeFields = {
  podiumLandscape: ['Terrace surface', { planted: 'Planting and walks', paved: 'Paved terraces' }],
  podiumGround: ['Ground landscape', { planted: 'Planted approaches', arcade: 'Garden arcade', off: 'Existing ground' }],
  podiumGlazing: ['Podium glazing', { none: 'No glazing', blue: 'Soft-blue glazing' }],
  podiumAccess: ['Passage alignment', { network: 'Connect nearby paths', manual: 'Manual bearing' }],
  podiumClearance: ['Passage headroom', minPodiumHeadroom, 8, .25, ' m'],
};
const openingControls = {
  openingWidth: ['Passage width', minPodiumPassageWidth, 20, .5, ' m'],
  openingTurn: ['Passage direction', -90, 90, 1, '°'],
  openingShift: ['Passage offset', -30, 30, .5, ' m'],
};
const courtyardKind = value => ['modules', 'both'].includes(value) ? 'cell' : value;
const courtyardFields = {
  courtSize: ['Courtyard size', 30, 260, 5, '%'],
  courtStretch: ['Courtyard stretch', 115, 475, 5, '%'],
  courtTurn: ['Courtyard rotation', -90, 90, 1, '°'],
  courtDepth: ['Base building depth around courtyard', minMassingWidth, 26, .5, ' m'],
};
const slabSizeFields = program => ({
  [program + 'SlabProjection']: ['Slab projection', ...slabProjectionRange, .01, ' m'],
  [program + 'SlabDepth']: ['Slab thickness', ...slabDepthRange, .01, ' m'],
  [program + 'SlabSide']: ['Deeper slab side', slabSides],
  [program + 'SlabBias']: ['Projection asymmetry', 0, 100, 5, '%'],
});
const roofTerraceField = name => name === 'residentialTerraceSide' || name === 'residentialTerraceUse';
const residentialSlabField = name => name === 'residentialStorey' || name.startsWith('residentialSlab');
const commercialSlabField = name => name === 'commercialStorey' || name.startsWith('commercialSlab') && name !== 'commercialSlabs';
const fillFields = {
  amenityType: ['Amenity program', amenityTypes],
  occupancy: ['Upper-floor coverage', 45, 100, 1, '%'],
  courtyards: ['Courtyard', { auto: 'Automatic for layered podiums', none: 'None', cell: 'Parcel courtyard opening' }],
  ...courtyardFields,
  split: ['Split pattern', massingSplits],
  density: ['Split count', 1, 12, 1, ''],
  minModuleWidth: ['Minimum module width', minMassingWidth, 14, .5, ' m'],
  turn: ['Split rotation', -90, 90, 1, '°'],
  seam: ['Seam width', minMassingGap, maxMassingGap, .25, ' m'],
  height: ['Typical height', minMassingHeight, 70, 1, ' m'],
  depthProfile: ['Cell height profile', { flat: 'Even', crest: 'Raised centre', terrace: 'Rising terrace' }],
  roofStyle: ['Roof shape', { flowing: 'Flowing crest', canopy: 'Raised canopy', saddle: 'Twisted saddle', level: 'Level roof' }],
  roofPeak: ['Roof peak position', -100, 100, 5, '%'],
  roofFlow: ['Roof relief', 0, 100, 5, '%'],
  roofTwist: ['Roof twist', -100, 100, 5, '%'],
  heightVariation: ['Height variation', 0, 100, 5, '%'],
  atrium: ['Atrium program', atriumPrograms],
  residentialTerraceSide: ['Terrace direction', terraceSides],
  residentialTerraceUse: ['Roof terrace use', terraceUses],
  residentialType: ['Residential type', residentialTypes],
  residentialStorey: ['Residential floor-to-floor height', minSlabStorey, maxSlabStorey, .1, ' m'],
  residentialSlabPattern: ['Slab connection pattern', residentialSlabPatterns],
  ...slabSizeFields('residential'),
  commercialType: ['Commercial program', commercialTypes],
  commercialSlabs: ['Commercial slab edges', commercialSlabStyles],
  commercialSlabPattern: ['Slab connection pattern', commercialSlabPatterns],
  commercialStorey: ['Commercial floor-to-floor height', minSlabStorey, maxSlabStorey, .1, ' m'],
  ...slabSizeFields('commercial'),
  podium: ['Ground condition', podiumKinds],
  podiumLiftHeight: ['Podium lift', ...podiumLiftRange, .05, ' m'],
  ...podiumFields,
  ...podiumLandscapeFields,
  podiumBridges: ['Massing extensions', { selected: 'Bridge selected gaps', open: 'Keep gaps open' }],
  ...openingControls,
};
const subdivisionSettings = new Set(['density', 'minModuleWidth', 'turn', 'seam']);
const massingSections = {
  amenityType: ['Public amenity design', 'Automatic uses a transit stop or station when the parcel cannot fit two civic building modules. Choose a program to set it directly.'],
  occupancy: ['Boundary & fill', 'Fit buildings to the parcel edge. Resize, stretch, or turn the courtyard opening within the parcel.'],
  split: ['Subdivision', 'Set the number, spacing, and angle of the cuts. Each connected piece follows the shared parcel roof.'],
  height: ['Height', 'Shape one roof of connected low-poly planes across the parcel. Move the peak and lower the opposite end, adjust the rise and fall with relief, or roll the roof with twist.'],
  atrium: ['Atriums', 'Add a supported amenity floor inside buildings with room above and below it.'],
  residentialType: ['Residential storeys', 'Add repeated floor slabs to residential massing.'],
  commercialType: ['Commercial storeys', 'Choose a frontage and starting dimensions for commercial massing.'],
  podium: ['Ground & openings', 'Choose a plain base, a lifted podium, or a layered podium with terraces and ground passages.'],
};
const splitDescriptions = {
  balanced: 'Divide the parcel into pieces of comparable area, as space allows.',
  continuous: 'Keep the parcel as one continuous mass around any openings.',
  paired: 'Arrange pieces in two side-by-side rows where the parcel is wide enough.',
  fan: 'Fan the pieces out around an open junction with paths to the parcel edge.',
};
const massingFieldHints = {
  occupancy: 'Resize the upper footprint to change how much of the podium it covers.',
  courtyards: 'Cut an opening through the massing and expose the existing ground.',
  courtSize: 'Scale the entire oval. The parcel limits the largest opening that can fit.',
  courtStretch: 'Set the oval’s length relative to its width. At 200%, it is twice as long as it is wide.',
  courtTurn: 'Rotate the oval and its approaches from the parcel’s long axis.',
  courtDepth: 'Set the starting depth of massing around the opening before resizing it.',
  density: 'Set the target number of pieces. Tight parcels can fit fewer.',
  minModuleWidth: 'Keep a usable width in each piece before making more cuts.',
  turn: 'Turn the subdivision cuts within the parcel and keep the roof aligned.',
  seam: 'Set the gap between neighboring pieces of massing.',
  height: 'Set the starting building height before roof shaping and grading.',
  depthProfile: 'Set the overall height trend along the parcel.',
  roofStyle: 'Choose the pattern of slopes and folds across the shared roof.',
  roofPeak: 'Move the peak south (−) or toward the river (+). The opposite end lowers as the peak moves, up to the 5 m minimum building height. At 0% the roof keeps its original profile.',
  roofFlow: 'Increase the difference between the high and low parts of the roof.',
  roofTwist: 'Roll the roof side to side along the length of the parcel.',
  heightVariation: 'Vary roof height gradually along the parcel.',
  residentialType: 'Choose a starting height and slab profile. Stacked row housing uses low-rise glazed bays, and apartments make room for balconies.',
  residentialStorey: 'Set the vertical distance between successive slabs above the base or podium.',
  residentialSlabPattern: 'Stars repeat evenly on long façades. Selected bays have perforated shade, and terrace setbacks stay open.',
  residentialTerraceSide: 'Choose the side the upper floors step back from. North opens the terraces to the north.',
  residentialTerraceUse: 'Add planting and a paved walk on wider roof terraces, or keep the full deck paved.',
  residentialSlabBias: 'Increase this for a deeper overhang on the chosen side and a shallower one opposite.',
  commercialType: 'Set the storefront, dining, bar, hotel, or office frontage. Parcel settings override the starting dimensions.',
  commercialSlabs: 'Choose shallow floor bands or deeper projections for canopies and terraces.',
  commercialSlabPattern: 'Choose clean bands or evenly spaced stars with perforated shade in selected bays.',
  commercialStorey: 'Set the vertical distance between successive slabs above the base or podium.',
  commercialSlabBias: 'Increase this to project farther on the chosen side and less on the opposite side.',
  podium: 'Choose how the building meets the ground and where people can pass through.',
  podiumLiftHeight: 'Raise the existing massing by this amount on a podium that follows its footprint.',
  podiumGroundHeight: 'Set the height from the base datum to the first podium slab. Ground-level pillars and recessed rooms extend up to it.',
  podiumStorey: 'Set the floor-to-floor height of the upper podium levels.',
  podiumTiers: 'Choose one storey for a shallow base beneath lower-rise buildings, or stack up to five storeys.',
  podiumSpread: 'Adjust the depth of the stepped terraces and projecting slab edges.',
  podiumTerraceSide: 'Choose which side gets the deeper terraces.',
  podiumLandscape: 'Choose planted ledges with paved walks or fully paved terraces.',
  podiumGround: 'Garden arcade adds shopfronts and planted areas beneath the podium, with paths at ground level.',
  podiumGlazing: 'Recess window bays between solid walls. Commercial bays follow the selected program.',
  podiumBridges: 'Bridge selected gaps where both ends reach a podium body or a building. Ground passages keep their headroom.',
  podiumAccess: 'Find nearby paths and underpasses automatically or set the passage bearing yourself.',
  podiumClearance: 'Set the free height under a tier that bridges the passage.',
  openingWidth: 'Set the passage width. An automatically placed garden arcade can widen it where there is space.',
  openingTurn: 'Turn the passage within the building site.',
  openingShift: 'Move the passage sideways across the building footprint.',
};
const placementFields = {
  rotation: ['Rotation', -180, 180, 1, '°'],
  scale: ['Scale', 5, 250, 1, '%'],
  widthScale: ['Form width', 35, 200, 1, '%'],
  depthScale: ['Form depth', 35, 200, 1, '%'],
  heightScale: ['Form height', 35, 220, 1, '%'],
  x: ['Offset X', -120, 120, 1, ' m'],
  z: ['Offset Z', -120, 120, 1, ' m'],
  ground: ['Ground condition', {terrain:'At highest grade', center:'At center grade', layered:podiumKinds.layered, recessed:'Recessed base'}],
  baseShift: ['Base adjustment', -12, 15, .25, ' m'],
  ...podiumFields,
  ...podiumLandscapeFields,
  ...openingControls,
  entrance: ['Entrance bearing', -180, 180, 1, '°'],
  forecourt: ['Forecourt depth', 0, 45, 1, ' m'],
  frontage: ['Forecourt width', 2, 60, 1, ' m'],
  access: ['Adjacent mapped path', {auto:'Nearest / traced junction',high:'High tier',moderate:'Moderate tier',low:'Low tier',none:'Traced junction only'}],
};
const groundFields = {
  condition: ['Ground condition', groundConditions],
  elevation: ['Elevation / datum', -45, 55, .5, ' m'],
  width: ['Path ground width', 1, 25, .5, ' m'],
  shiftX: ['Plan shift X', -100, 100, 1, ' m'],
  shiftZ: ['Plan shift Z', -100, 100, 1, ' m'],
};
const mergeFields = {
  surface: ['Clearance measured from', {mapped:'Mapped Maya paths',high:'High study paths',moderate:'Moderate study paths',low:'Low study paths'}],
  width: ['Span width', 3, 30, .5, ' m'],
  clearance: ['Passage clearance', 2.5, 12, .25, ' m'],
  roofDepth: ['Connecting mass depth', 1.5, 10, .5, ' m'],
  landing: ['Overlap into each cell', 1, 8, .5, ' m'],
};
const drawingLayers = { river: 'River', guide: 'Main network', cells: 'Site and parcels', massing: 'Proposed massing', merges: 'Overhead merges', envelopes: 'Parent form outlines', routes: 'Traced routes', test: 'Tested walk', notes: 'Callouts' };
const networkMaterialTiers = new Map(Object.entries(networkMaterials).map(([tier, rgb]) => [rgb.join(','), tier]));
const planNetworkColors = Object.fromEntries(Object.entries(networkMaterials).map(([tier, rgb]) => {
  const color = new THREE.Color(...rgb);
  const edge = color.clone().lerp(new THREE.Color('#35486e'), .18);
  return [tier, ['#' + color.getHexString(), '#' + edge.getHexString()]];
}));
const planParcelColors = { parcel: '#f5f3f0', landscape: '#eef1e8' };
const planPrograms = {
  residential: { label: 'Residential', fill: '#b0b8e9', highlight: '#9ca8f6' },
  commercial: { label: 'Commercial', fill: '#afa7cd', highlight: '#aa98f5' },
  public: { label: 'Green Space', fill: '#a5b7ae', highlight: '#8aaf9c' },
  amenities: { label: 'Public Amenities', fill: '#99bdbc', highlight: '#84adac' },
};
const planMassColor = '#e6e2e3', planMassEdge = '#ae9fa7';
const planParkColors = { grass: planParcelColors.landscape, planting: '#dce6d6', tree: '#9caf93', relief: '#9aab8e',
  frame: '#e8e5db', paving: '#f8f6f0', court: '#f2ece1', planterWall: '#d6d0c3', bench: '#a69078', table: '#a69078' };
const planUnderpass = { fill: 'none', stroke: '#726578', 'stroke-width': .8, 'stroke-opacity': .34,
  'stroke-dasharray': '1 3', 'stroke-linecap': 'round', 'vector-effect': 'non-scaling-stroke' };
const profileLabels = { resident: 'Resident', visitor: 'Visitor', event: 'Event crowd' };
const walkPriorities = { direct: 'Direct', elevated: 'Elevated walk', public: 'Via public stops' };
const publicStopTypes = new Set(['public', 'amenities', 'culture']);
const sceneLayers = [
  ['show-activity', 'activity', 'People & animals'],
  ['show-terrain', 'terrain', 'Terrain'], ['show-river', 'river', 'River'],
  ['show-context', 'context', 'Existing buildings'], ['show-cells', 'parcels', 'Colored cells'],
  ['show-guide', 'network', 'Network decks'],
  ['show-generated', 'generated', 'Study massing & landmarks'], ['show-routes', 'routes', 'Study routes'],
  ['show-fauna', 'fauna', 'Fauna'], ['show-people', 'people', 'People & bikes'],
];
const activityLayers = new Set(['people', 'fauna']);
const objLayers = new Set(['terrain', 'river', 'context', 'network', 'generated', 'routes']);
const readSceneLayers = source => Object.fromEntries(sceneLayers.map(([, key]) => [key, source?.[key] !== false]));

function blankStudy(parcelRevision) {
  return { version: 3, parcelRevision, fills: {}, placed: {}, merges: [], nodes: [], edges: [], grounds: {}, links: [], separate: {}, notes: [], assets: {}, walk: null,
    context3D: readSceneLayers(), appearance: makeAppearance(), grading: { ...gradingDefaults, parcels: {} }, solar: solarSettings(), journeys: journeySettings(),
    casinoConcept: true, viewpoints: [], smoothMassing: false,
    site: { enabled: false, rules: {}, riverGradient: 0 }, programRules: {}, classifications: {}, excluded: {}, drawing: {
    title: 'West Village · Ground connections',
    physical: physicalSettings(),
    layers: Object.fromEntries(Object.keys(drawingLayers).map(name => [name, name !== 'envelopes'])),
  } };
}

function readViewpoints(values) {
  if (!Array.isArray(values)) return [];
  const vector = point => Array.isArray(point) && point.length === 3
    && [point[0], point[1], point[2]].every(Number.isFinite);
  return values.flatMap(record => {
    const name = typeof record?.name === 'string' ? record.name.trim().slice(0, 80) : '';
    const camera = record?.camera;
    if (!name || !vector(camera?.position) || !vector(camera.target)
      || !Number.isFinite(camera.size) || camera.size <= 0 || !Number.isFinite(camera.zoom) || camera.zoom <= 0) return [];
    const { position, target, size, zoom, view, frame, aspect } = camera;
    return [{ name, camera: { position, target, size, zoom,
      view: ['axo', 'plan', 'elevation'].includes(view) ? view : 'axo',
      frame: ['project', 'site'].includes(frame) ? frame : 'project',
      projection: camera.projection === 'perspective' ? 'perspective' : 'orthographic',
      focalLength: cameraFocalLength(camera.focalLength),
      aspect: Number.isFinite(aspect) && aspect > 0 ? aspect : undefined } }];
  });
}

function savedViewFrame(camera) {
  const [x, y, z] = camera.position.map((value, index) => value - camera.target[index]);
  const distance = Math.hypot(x, y, z);
  if (!(distance > 0) || !Number.isFinite(distance)) return null;
  const aspect = camera.aspect ?? 1.6;
  const perspectiveDistance = camera.projection === 'perspective' ? distance : undefined;
  // Match the Masterplan's 35 mm film gauge at the aspect ratio used when saving the camera.
  const span = perspectiveDistance ? distance * 35 / (camera.focalLength * Math.max(1, aspect)) : camera.size;
  const halfHeight = span / (2 * camera.zoom);
  return { target: camera.target, az: Math.atan2(z, x), el: Math.atan2(y, Math.hypot(x, z)),
    halfHeight, halfWidth: halfHeight * aspect, perspectiveDistance };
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
    let blocked = false;
    request.onupgradeneeded = () => request.result.createObjectStore('studies');
    request.onblocked = () => {
      blocked = true;
      reject(new Error('The study database is open in another tab.'));
    };
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => database.close();
      if (blocked) database.close();
      else resolve(database);
    };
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
  let residentialSection, commercialSection, amenitySection;
  const buildingSections = [];
  const sections = fields === fillFields ? massingSections
    : fields === placementFields ? { rotation: ['Position & form'], ground: ['Ground'], entrance: ['Pedestrian approach'] } : {};
  for (const [name, [label, values, max, step, suffix]] of Object.entries(fields)) {
    if (sections[name]) {
      const [title, description] = sections[name];
      section = document.createElement('details');
      section.open = ['amenityType', 'occupancy', 'split', 'rotation', 'podium', 'ground'].includes(name);
      const heading = document.createElement('summary');
      heading.textContent = title;
      section.append(heading);
      if (name === 'residentialType') residentialSection = section;
      if (name === 'commercialType') commercialSection = section;
      if (name === 'amenityType') amenitySection = section;
      if (['occupancy', 'split', 'height', 'atrium', 'podium'].includes(name)) buildingSections.push(section);
      if (description) {
        const hint = document.createElement('p');
        hint.className = 'hint';
        hint.textContent = description;
        section.append(hint);
      }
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
        output.textContent = control.value + suffix;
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
    if ((fields === fillFields || fields === placementFields) && (name === 'split' || massingFieldHints[name])) {
      const hint = document.createElement('p');
      hint.id = control.id + '-description';
      hint.className = 'hint field-hint';
      control.setAttribute('aria-describedby', hint.id);
      if (name === 'split') {
        const setValue = controls[name];
        controls[name] = value => {
          setValue(value);
          hint.textContent = splitDescriptions[control.value] ?? '';
        };
      } else hint.textContent = massingFieldHints[name];
      row.append(hint);
    }
    section.append(row);
    if (['roofFlow', 'roofTwist', 'roofPeak', 'occupancy', 'podiumBridges', 'podiumLiftHeight'].includes(name) || roofTerraceField(name) || residentialSlabField(name) || commercialSlabField(name) || Object.hasOwn(podiumFields, name)
      || Object.hasOwn(podiumLandscapeFields, name) || Object.hasOwn(openingControls, name)
      || Object.hasOwn(courtyardFields, name) || subdivisionSettings.has(name)) show[name] = row;
  }
  return values => {
    const ground = values.podium ?? values.ground;
    const layered = ground === 'layered';
    const rowHousing = values.use === 'residential' && values.residentialType === 'row';
    const courtyard = values.courtyards === 'cell' || values.courtyards === 'auto' && layered && !values.preservePodiumMassing;
    if (residentialSection) residentialSection.hidden = values.use !== 'residential';
    if (commercialSection) commercialSection.hidden = values.use !== 'commercial';
    if (amenitySection) amenitySection.hidden = values.use !== 'amenities';
    const civicSite = values.use === 'amenities' && openAmenity(values.amenityProgram ?? values.amenityType);
    for (const group of buildingSections) group.hidden = civicSite;
    const spec = storeySlabSpec(programSlabs(values));
    const commercialFrontage = values.use === 'commercial' && values.commercialType && values.commercialType !== 'general';
    const glazingOption = show.podiumGlazing?.querySelector('option[value="blue"]');
    if (glazingOption) glazingOption.textContent = commercialFrontage ? 'Program-specific glazing' : podiumLandscapeFields.podiumGlazing[1].blue;
    if (sections === massingSections) {
      const height = $(container.id + '-height');
      height.max = rowHousing ? maxRowHousingHeight : fillFields.height[2];
    }
    for (const [name, update] of Object.entries(controls)) {
      if (name === 'residentialSlabPattern') {
        const select = show[name].querySelector('select');
        const diagonal = select.querySelector('option[value="diagonal"]');
        diagonal.hidden = diagonal.disabled = values.residentialType !== 'midrise';
        const pattern = slabPatternFor(values.residentialType, values[name]);
        const hint = pattern === 'diagonal'
          ? 'Diagonal columns continue through each bay. Perforated screens follow the lean in selected bays.'
          : massingFieldHints[name];
        show[name].querySelector('.field-hint').textContent = hint;
        update(pattern);
      } else if (name.endsWith('SlabProjection')) update(values[name] ?? spec?.projection);
      else if (name.endsWith('SlabDepth')) update(values[name] ?? spec?.depth);
      else if (name.endsWith('SlabSide') || name === 'residentialTerraceSide') update(values[name] ?? 'auto');
      else if (name === 'residentialTerraceUse') update(values[name] ?? 'garden');
      else if (name.endsWith('SlabBias')) update(values[name] ?? defaultSlabBias);
      else update(name === 'podiumGroundHeight' ? podiumGroundStoreyHeight(values) : values[name]);
    }
    for (const [name, row] of Object.entries(show)) {
      if (name === 'roofPeak') row.querySelector('input').disabled = !values.roofFlow;
      row.hidden = Object.hasOwn(courtyardFields, name) ? !courtyard
        : ['roofFlow', 'roofTwist', 'roofPeak'].includes(name) ? values.roofStyle === 'level'
          : roofTerraceField(name) ? civicSite
          : residentialSlabField(name) ? values.residentialType === 'general'
          : commercialSlabField(name) ? values.commercialSlabs === 'none'
          : name === 'podiumLiftHeight' ? ground !== 'lifted'
          : name === 'podiumGroundHeight' ? !layered || !hasPodiumShell(values.use)
          : name === 'podiumGlazing' ? !layered && !(ground === 'lifted' && commercialFrontage)
          : name === 'podiumBridges' ? !layered
          : name === 'occupancy' || Object.hasOwn(podiumLandscapeFields, name) || Object.hasOwn(podiumFields, name) ? !layered
          : Object.hasOwn(openingControls, name) ? !layered || name !== 'openingWidth' && values.podiumAccess !== 'manual'
          : values.split === 'continuous';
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
const podiumTone = (color, tier) => '#' + new THREE.Color(color).lerp(new THREE.Color('#eee0ce'), .16 + .065 * tier).getHexString();
const storeySlabTone = color => '#' + new THREE.Color(color).lerp(new THREE.Color('#eee0ce'), .70).getHexString();
const podiumPaving = '#f7f7f2', courtyardStone = '#b9c3c5', podiumPlants = '#718b55', podiumGarden = '#6f905a',
  podiumWalk = '#d9c3a3', arcadePaving = '#bbc2bd', arcadePlanting = '#799964', arcadeShopStone = '#b29c83', podiumGlass = '#a9cce3';

const validBuildingAsset = id => Object.hasOwn(landmarks, id) || /^obj-[a-f0-9-]{36}$/.test(id);
const buildingFileName = name => name.replace(/\.obj$/i, '').replace(/[_-]+/g, ' ').trim().slice(0, 70) || 'Building';

function buildingOutline(asset) {
  if (asset.outline) return asset.outline;
  const model = asset.source.children[0];
  function* triangles() {
    for (const mesh of model.children) {
      if (!mesh.isMesh) continue;
      const { position } = mesh.geometry.attributes;
      const indices = mesh.geometry.index?.array;
      for (let i = 0; i + 2 < (indices?.length ?? position.count); i += 3) {
        yield [0, 1, 2].map(j => {
          const index = indices ? indices[i + j] : i + j;
          return [position.getX(index) + model.position.x, position.getZ(index) + model.position.z];
        });
      }
    }
  }
  asset.outline = projectedFootprint(triangles());
  return asset.outline;
}

function ovalFootprint(w, d) {
  return Array.from({ length: 44 }, (_, index) => {
    const angle = index / 44 * Math.PI * 2;
    return { x: Math.cos(angle) * w / 2, z: Math.sin(angle) * d / 2 };
  });
}

function organicGeometry({ polygon, holes, x, z, roofPatches, basePatches, wallRings, block }) {
  const loops = wallRings ?? [polygon, ...holes];
  const points = loops.flat();
  const count = points.length;
  const positions = points.flatMap(point => [point.x - x, point.base ?? 0, point.z - z]);
  const triangles = [];
  for (const point of points) positions.push(point.x - x, point.roof, point.z - z);
  function cap(outlines) {
    const rings = outlines.map(loop => loop.map(point => new THREE.Vector2(point.x - x, point.z - z)));
    return THREE.ShapeUtils.triangulateShape(rings[0], rings.slice(1));
  }
  if (block && !roofPatches) {
    const faces = blockFaces(count);
    for (const face of faces) {
      for (let i = 1; i < face.length - 1; i++) triangles.push(face[0], face[i], face[i + 1]);
    }
  } else {
    const caps = cap(loops);
    if (!caps.length) return null;
    if (basePatches) {
      for (const patch of basePatches) {
        const offset = positions.length / 3;
        for (const point of patch.flat()) positions.push(point.x - x, point.roof, point.z - z);
        for (const [a, b, c] of cap(patch)) triangles.push(a + offset, b + offset, c + offset);
      }
    } else for (const [a, b, c] of caps) triangles.push(a, b, c);
    if (roofPatches) {
      for (const patch of roofPatches) {
        const offset = positions.length / 3;
        for (const point of patch.flat()) positions.push(point.x - x, point.roof, point.z - z);
        for (const [a, b, c] of cap(patch)) triangles.push(c + offset, b + offset, a + offset);
      }
    } else for (const [a, b, c] of caps) triangles.push(c + count, b + count, a + count);
  }
  if (!block || roofPatches) {
    let start = 0;
    for (const ring of loops) {
      for (let index = 0; index < ring.length; index++) {
        const i = start + index, j = start + (index + 1) % ring.length;
        triangles.push(i, j + count, j, i, i + count, j + count);
      }
      start += ring.length;
    }
  }
  const uv = [];
  for (let i = 0; i < positions.length; i += 3) uv.push((positions[i] + x + positions[i + 1] * .46) / 6, (positions[i + 2] + z + positions[i + 1] * .31) / 6);
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  return geometry;
}

const XY = point => point.x.toFixed(2) + ',' + point.z.toFixed(2);
const outline = points => points.map(XY).join(' ');
const pointValid = point => Number.isFinite(point?.x) && Number.isFinite(point?.z);
const bound = (value, min, max, fallback) => Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
const nameOf = node => node.name || 'Junction ' + (node.node ?? node.id);

function readStudy(value, cells, legacyCenters, partition) {
  if (![1, 2, 3].includes(value?.version) || !Array.isArray(value.nodes) || !Array.isArray(value.edges)) throw new Error('Choose a West Village masterplan study.');
  const relocated = previousParcelCells(partition, value.parcelRevision);
  if (relocated) value = migrateParcelStudy(value, cells, relocated, legacyCenters);
  const result = blankStudy(partition.parcelRevision);
  const used = new Set();
  result.nodes = value.nodes.filter(node => pointValid(node) && Number.isSafeInteger(node.id) && node.id > 0 && !used.has(node.id) && used.add(node.id)).map(node => ({
    x: node.x, z: node.z, id: node.id, name: String(node.name ?? '').slice(0, 60),
    use: Object.hasOwn(destinationUses, node.use) ? node.use : '',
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
          next[name] = bound(name === 'podiumTiers' ? Math.round(input) : input, allowed, max, fillDefaults[name]);
        }
      } else {
        const value = fill?.[name];
        const input = name === 'podium' ? podiumKind(value) : name === 'courtyards' ? courtyardKind(value)
          : name === 'split' ? massingSplitKind(value) : value;
        if (Object.hasOwn(allowed, input)) next[name] = input;
      }
    }
    if (fill?.podium === 'passage' && next.podiumClearance === undefined && Number.isFinite(fill.podiumHeight)) {
      next.podiumClearance = bound(fill.podiumHeight, minPodiumHeadroom, podiumLandscapeFields.podiumClearance[2], fillDefaults.podiumClearance);
    }
    if (fill?.envelope === 'courtyard' && !next.courtyards) next.courtyards = 'cell';
    if (typeof fill?.preservePodiumMassing === 'boolean') next.preservePodiumMassing = fill.preservePodiumMassing;
    if (['massing', 'park'].includes(fill?.layout)) next.layout = fill.layout;
    if (Number.isFinite(fill?.parkDensity)) next.parkDensity = bound(fill.parkDensity, 20, 100, parkDefaults.parkDensity);
    if (Number.isSafeInteger(fill?.parkSeed)) next.parkSeed = bound(fill.parkSeed, 0, 2147483647, 0);
    return next;
  }
  result.site.enabled = value.site?.enabled === true;
  result.site.riverGradient = bound(value.site?.riverGradient, 0, 90, 0);
  result.context3D = readSceneLayers(value.context3D);
  result.journeys = journeySettings(value.journeys);
  result.viewpoints = readViewpoints(value.viewpoints);
  result.smoothMassing = value.smoothMassing === true;
  result.casinoConcept = value.casinoConcept !== false;
  result.solar = solarSettings(value.solar);
  result.appearance = makeAppearance(value.appearance);
  result.grading = { enabled: false, rise: bound(value.grading?.rise, 2, 18, gradingDefaults.rise),
    reach: bound(value.grading?.reach, 15, 95, gradingDefaults.reach), parcels: {} };
  for (const [id, mode] of Object.entries(value.grading?.parcels ?? {})) {
    if (cells.has(id) && Object.hasOwn(gradeChoices, mode)) result.grading.parcels[id] = mode;
  }
  // Earlier studies saved automatic grading as enabled even if it had never been used.
  const customGrading = result.grading.rise !== gradingDefaults.rise || result.grading.reach !== gradingDefaults.reach
    || Object.values(result.grading.parcels).some(mode => mode !== 'existing');
  result.grading.enabled = value.grading?.enabled === true && (value.version >= 3 || customGrading);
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
  for (const [id, asset] of Object.entries(value.assets ?? {})) {
    if (validBuildingAsset(id) && typeof asset?.text === 'string' && asset.text.length <= 12_000_000 && typeof asset.name === 'string') {
      const colors = buildingMaterialColors(asset.colors);
      parseBuildingObj(asset.text, colors);
      result.assets[id] = { text: asset.text, name: asset.name.slice(0, 180), colors };
    }
  }
  const moved = new Map();
  for (const [id, placed] of Object.entries(value.placed ?? {})) {
    if (!placed || (!Object.hasOwn(landmarks, placed.kind) && !Object.hasOwn(result.assets, placed.kind))) continue;
    const next = { ...landmarkDefaults, kind: placed.kind };
    if (typeof placed.poi === 'string') next.poi = placed.poi.trim().slice(0,70);
    if (Array.isArray(placed.siteCells)) next.siteCells = [...new Set(placed.siteCells.filter(cell => cells.has(cell) && cell !== id))];
    next.keepMassing = placed.keepMassing === true;
    for (const [name, [, min, max]] of Object.entries(placementFields)) {
      const input = name === 'ground' ? podiumKind(placed.ground) : name === 'podiumTiers' ? Math.round(placed[name]) : placed[name];
      if (typeof min === 'number') next[name] = bound(input, min, max, next[name]);
      else if (Object.hasOwn(min, input)) next[name] = input;
    }
    if (placed.ground === 'plinth') next.podiumTiers = 2;
    next.connection = used.has(Number(placed.connection)) || portKeys.has(placed.connection) ? String(placed.connection) : '';
    let target = cells.get(id);
    if (value.version === 1 && !relocated && legacyCenters.has(id)) {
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
  const assignedCells = new Set(Object.keys(result.placed));
  for (const placement of Object.values(result.placed)) {
    placement.siteCells = (placement.siteCells ?? []).filter(id => {
      if (assignedCells.has(id)) return false;
      assignedCells.add(id);
      return true;
    });
  }
  if (Array.isArray(value.merges)) {
    const pairs = new Set();
    for (const item of value.merges) {
      if (!item || !cells.has(item.a) || !cells.has(item.b) || item.a === item.b) continue;
      const key = JSON.stringify([item.a, item.b].sort());
      if (pairs.has(key)) continue;
      pairs.add(key);
      const merge = { a: item.a, b: item.b };
      for (const [name, [, min, max]] of Object.entries(mergeFields)) {
        merge[name] = typeof min === 'number' ? bound(item[name], min, max, mergeDefaults[name])
          : Object.hasOwn(min, item[name]) ? item[name] : mergeDefaults[name];
      }
      result.merges.push(merge);
    }
  }
  if (typeof value.drawing?.title === 'string') result.drawing.title = value.drawing.title.slice(0, 90);
  result.drawing.physical = physicalSettings(value.drawing?.physical);
  for (const name of Object.keys(drawingLayers)) {
    if (typeof value.drawing?.layers?.[name] === 'boolean') result.drawing.layers[name] = value.drawing.layers[name];
  }
  if (value.walk && (used.has(Number(value.walk.from)) || portKeys.has(value.walk.from)) && Object.hasOwn(profiles, value.walk.profile) && typeof value.walk.to === 'string') {
    const raw = value.walk.to;
    const target = raw.startsWith('landmark:') && moved.has(raw.slice(9)) ? 'landmark:' + moved.get(raw.slice(9)) : raw;
    if (used.has(Number(target)) || portKeys.has(target) || (target.startsWith('landmark:') && Object.hasOwn(result.placed, target.slice(9)))) {
      result.walk = { from: String(value.walk.from), to: target, profile: value.walk.profile,
        priority: Object.hasOwn(walkPriorities, value.walk.priority) ? value.walk.priority : 'profile' };
    }
  }
  return result;
}


async function run(model, partition, arenaText, decks, highDeckOutline, gradingAreas) {
  partition = consolidateParcels({ ...partition, cells: partition.cells.filter(cell => !removedParcels.has(cell.source ?? cell.id)) });
  model = { ...model, objects: model.objects.filter(object => !removedParcels.has(object.path)) };
  const cells = buildCells(partition);
  const parcelNumber = number => [...cells.values()].find(cell => cell.label === 'Parcel ' + number)?.id;
  const residentStops = { newspaper: parcelNumber('063'), 'duck-pond': parcelNumber('058'), 'community-visit': parcelNumber('057') };
  const communityGrounds = parcelNumber('056');
  const residentCells = [...Object.values(residentStops), communityGrounds].map(id => cells.get(id)).filter(Boolean);
  const residentCommunity = id => id === communityGrounds || id === residentStops['community-visit'];
  const residentLandscape = id => id === residentStops.newspaper ? 'reading' : id === residentStops['duck-pond'] ? 'pond' : undefined;
  let journeyPlaygrounds = new Set();
  function addResidentJourney() {
    if (residentCells.length !== 4 || state.journeys.areas.some(area => area.id === residentJourneyArea)) return;
    const west = Math.min(...residentCells.map(cell => cell.box[0])) - 25, east = Math.max(...residentCells.map(cell => cell.box[2])) + 22;
    const north = Math.min(...residentCells.map(cell => cell.box[1])) - 24, south = Math.max(...residentCells.map(cell => cell.box[3])) + 27;
    state.journeys.areas.push({ id: residentJourneyArea, name: 'Older resident · Community walk', stops: { elder: { ...residentStops } },
      ring: [{ x: west, z: north }, { x: east, z: north }, { x: east, z: south }, { x: west, z: south }] });
    const parcel057 = residentStops['community-visit'];
    const additions = {
      [communityGrounds]: { height: 15, podiumTiers: 3, podiumGround: 'planted' },
      [parcel057]: { height: 6, split: 'balanced', density: 3, podiumTiers: 2, podiumGround: 'off' },
    };
    for (const [id, defaults] of Object.entries(additions)) {
      const community = { podium: 'layered', podiumStorey: 3, podiumAccess: 'auto', courtyards: 'none',
        roofStyle: 'level', depthProfile: 'flat', heightVariation: 0, ...defaults, ...state.fills[id] };
      community.occupancy = Math.min(community.occupancy ?? 100, id === parcel057 ? 77 : 85);
      community.podiumSpread = Math.min(community.podiumSpread ?? 3.5, 3.5);
      state.fills[id] = community;
    }
  }
  const centralCells = [...cells.values()].filter(cell => cell.siteGroup === 'central-blocks');
  const selectionCells = id => cells.get(id)?.siteGroup === 'central-blocks' ? centralCells : [cells.get(id)];
  const sample = terrainSampler(model);
  const measureParcelTerrain = parcelTerrain(model);
  for (const cell of cells.values()) cell.y = sample(cell.center.x, cell.center.z, cell.y);
  const gradeZones = new Map([...cells].map(([id, cell]) => [id,
    cell.joined ? [cell] : gradingAreas?.[id]?.map(area => buildCells({ cells: [{ ...area, id, y: cell.y }] }).get(id)) ?? [cell]]));
  const nearRiver = riverProximity(model, cells);
  const legacyCenters = new Map();
  for (const object of model.objects.filter(item => item.group === 'parcels')) {
    const largest = trianglesOf(object).reduce((best, triangle) => !best || Math.abs(triangle.det) > Math.abs(best.det) ? triangle : best, null);
    if (largest) {
      const { p } = largest;
      legacyCenters.set(object.path, { x: (p[0] + p[3] + p[6]) / 3, z: (p[2] + p[5] + p[8]) / 3 });
    }
  }
  const piecesBySource = Map.groupBy(cells.values(), cell => cell.source);
  const groundCells = new Map();
  const groundCellSize = 24;
  for (const [id, cell] of cells) {
    const [x0, z0, x1, z1] = cell.box;
    for (let i = Math.floor(x0 / groundCellSize); i <= Math.floor(x1 / groundCellSize); i++) {
      for (let j = Math.floor(z0 / groundCellSize); j <= Math.floor(z1 / groundCellSize); j++) {
        const key = i + ':' + j;
        if (!groundCells.has(key)) groundCells.set(key, []);
        groundCells.get(key).push([id, cell]);
      }
    }
  }
  const localCells = (x, z) => groundCells.get(Math.floor(x / groundCellSize) + ':' + Math.floor(z / groundCellSize)) ?? [];
  const importedDeckEdges = deckEdges(decks);
  let parcelGrades = new Map(), gradingKey = '', gradingRevision = 0;
  const parcelGround = (id, x, z, fallback) => parcelGrades.get(id)?.sample(x, z) ?? sample(x, z, fallback);
  function designGround(x, z, fallback) {
    let elevation;
    for (const [id, cell] of localCells(x, z)) {
      if (!parcelGrades.has(id) || !cell.inCell(x, z)) continue;
      const grade = parcelGrades.get(id).sample(x, z);
      if (grade !== undefined) elevation = elevation === undefined ? grade : Math.max(elevation, grade);
    }
    return elevation ?? sample(x, z, fallback);
  }
  const corridorObjects = model.objects.filter(object => object.group === 'network');
  const terrainObjects = model.objects.filter(object => object.group === 'terrain');
  const deckSurfaces = decks.map(({ tier, positions, triangles }) => ({
    group: 'network', path: '|Network_decks|' + tier + '|Surface', positions, parts: [{ triangles }],
  }));
  const viewModel = decks.length ? { ...model, objects: [...model.objects.filter(object => object.group !== 'network'), ...deckSurfaces] } : model;
  const legacyPathGrade = terrainSampler({ objects: [
    ...terrainObjects,
    ...corridorObjects.map(object => ({ ...object, group: 'terrain' })),
  ] });
  const deckGrade = terrainSampler({ objects: deckSurfaces.map(object => ({ ...object, group: 'terrain' })) });
  const tierGrades = new Map(deckSurfaces.map((object, i) => [decks[i].tier, terrainSampler({ objects: [{ ...object, group: 'terrain' }] })]));
  const groundBacking = groundUnderSite();
  function groundUnderSite() {
    let west = Infinity, east = -Infinity, north = Infinity, south = -Infinity, datum = Infinity;
    for (const { positions } of terrainObjects) for (let i = 0; i < positions.length; i += 3) {
      west = Math.min(west, positions[i]);
      east = Math.max(east, positions[i]);
      north = Math.min(north, positions[i + 2]);
      south = Math.max(south, positions[i + 2]);
      datum = Math.min(datum, positions[i + 1]);
    }
    for (const { positions } of deckSurfaces) for (let i = 1; i < positions.length; i += 3) datum = Math.min(datum, positions[i]);
    // Back the terrain below the lowest imported surface, including beneath overlapping path cuts.
    return west < east && north < south
      ? landscapeSurface([[[west,north], [east,north], [east,south], [west,south]]], () => datum - .5, 'site ground backing')
      : null;
  }
  const samplePath = (x, z, fallback) => deckGrade(x, z) ?? legacyPathGrade(x, z, fallback);
  const casino = buildCasinoStudy(cells, partition, sample, decks.length ? deckGrade : samplePath);
  const casinoConflict = () => casino.cells.some(id => buildingOwner(id))
    || Object.values(state.placed).some(placement => placement.kind === 'casino');
  const casinoVisible = () => casino && state.casinoConcept && !casinoConflict();
  const onPath = pathOracle(partition);
  const mappedPathCuts = new Map();
  const bankEdges = [];
  for (const [role, tier] of Object.entries(pathRoles)) for (const patch of partition.paths[role]) {
    for (const ring of patch) for (const [i,a] of ring.entries()) bankEdges.push({a,b:ring[(i+1)%ring.length],tier});
  }
  const database = await loadDatabase().catch(() => null);
  let state = blankStudy(partition.parcelRevision);
  const backupKey = 'before-parcels:' + partition.parcelRevision;
  let sessionBackup, hasLocalStudy = false;
  if (database) {
    try {
      const saved = await withStudy(database, 'readonly', store => store.get('active'));
      if (saved) {
        state = readStudy(saved, cells, legacyCenters, partition);
        hasLocalStudy = true;
      }
      let backedUp = partition.previousCells && await withStudy(database, 'readonly', store => store.getKey(backupKey)).catch(() => null);
      const hasParcelEdits = saved && (['fills', 'excluded', 'classifications', 'placed'].some(key => Object.keys(saved[key] ?? {}).length)
        || Object.keys(saved.grading?.parcels ?? {}).length || saved.merges?.length);
      if (partition.previousCells && !backedUp && hasParcelEdits && saved.parcelRevision !== partition.parcelRevision) {
        try {
          await withStudy(database, 'readwrite', store => store.add(saved, backupKey));
          backedUp = true;
        } catch {
          sessionBackup = saved;
        }
      }
      $('save-previous-parcels').hidden = !backedUp && !sessionBackup;
    } catch {
      $('status').textContent = 'Saved study could not be read.';
    }
  }
  if (publishedStudy) {
    if (!hasLocalStudy) state = readStudy(await loadStudioData('studies/' + publishedStudy.id + '.json'), cells, legacyCenters, partition);
    $('study-title').textContent = publishedStudy.title;
    $('open-working-study').hidden = false;
    document.title = publishedStudy.title + ' | Mega Fawna’s Studio III';
  }

  addResidentJourney();
  let mode = 'development';
  let tool = 'parcels';
  let view = 'plan';
  let solarWorker, solarTimer, solarBusy = false, solarModelSent = false;
  let solarKey = '', solarRequest = 0, solarResults = null, solarError = '';
  let selected = '';
  let buildingPicker = null;
  let modelRead = 0;
  let tracing = false;
  let tail = null;
  let edgeSelection = null;
  let addingNote = false;
  let walk = state.walk;
  let cachedWalkOptions;
  let view3D, frame3D = 'project', viewRequest = 0;
  let savedCamera;
  const presentation = $('model-presentation');
  let presentationCamera, presentationIndex;
  let sheets;
  let sheetsLoading;
  let drawingTab = 'studio';
  let diagramSheetArea, diagramAreaDraft, selectingDiagramArea = false, exportingAreaObj = false;
  let physicalCache, physicalMeasureTimer, physicalDraft;
  let sketchingCrop = false;
  let studioFrame, studioReady = false, designRevision = 0, lastStudioSync = null, studioViewToOpen = '';
  let studioSyncInFlight = false, studioSyncQueued = false;
  let restoring = true;
  let restored = {};
  try { restored = JSON.parse(localStorage.getItem(key + '.workspace')) ?? {}; } catch {}
  let displayed = new Map();
  let displayedParks = new Map();
  let groundNetworkKey = '';
  let graph = buildLayeredNetwork(state, sample);
  const massingCache = new Map();
  const parkCache = new Map();
  const spanCache = new Map();
  const nativeGroundRanges = new Map();
  const retiredGeometry = new Set();
  const deckGeometry = new Map();
  const deckContacts = new Map();
  function groundMeshForDecks(object, key, trim) {
    const cacheKey = object.path + '/' + key;
    if (!deckContacts.has(cacheKey)) {
      if (deckContacts.size > 64) deckContacts.clear();
      const cut = trim(object.positions, object.parts.flatMap(part => part.triangles));
      cut.uv = cut.positions.flatMap((value, index) => index % 3 === 1 ? [] : [value]);
      deckContacts.set(cacheKey, cut);
    }
    return deckContacts.get(cacheKey);
  }

  function parkStairCuts(parks) {
    const stepped = parks.filter(park => park.steps.length);
    return {
      layers: stepped.flatMap(park => park.steps.map(step => ({ ...step, triangles: step.indices }))),
      key: stepped.length ? '/stairs/' + stepped.map(park => park.id + ':' + park.key).join('|') : '',
    };
  }
  let podiumJunctions;
  let mergeDraft = { ...mergeDefaults };
  let activeMerge = null;
  let mergeRun = 0;
  let pickingMerge = false;
  let checkingNeighbors = false;
  const mergeTargets = new Map();
  let mergeOverlay;
  let spans = [];
  const arena = arenaText ? parsePlacedBuildingObj(arenaText) : null;
  $('use-arena').disabled = !arena;
  const assets = new Map();
  const cellGraphics = new Map();
  const blueOutline = decks.some(layer => layer.tier === 'high') && highDeckOutline ? ringPath(highDeckOutline) : null;
  const networkBase = Object.entries(pathRoles).map(([name, tier]) => [tier === 'high' && blueOutline ? blueOutline : ringPath(partition.paths[name].flat()), tier]);
  const riverObjects = model.objects.filter(object => object.group === 'river');
  const riverBase = meshDrawing(riverObjects);
  let riverTriangles, riverElevation;
  const named = [...cells].map(([id, cell]) => [id, cell.label]);
  options($('cell'), named, 'Choose a cell');
  options($('sun-parcel'), named, 'Choose a parcel');
  const tierItems = Object.entries(tiers).map(([id, item]) => [id, item.label]);
  options($('tier'), tierItems);
  options($('ground-tier'), tierItems);
  options($('transfer-kind'), Object.entries(connectorKinds));
  options($('destination-use'), Object.entries(destinationUses).map(([id, item]) => [id, item[0]]), 'Junction');
  const programItems = Object.entries(parcelUses).map(([id, item]) => [id, item[0]]);
  options($('cell-grade'), Object.entries(gradeChoices), 'Follow site grading');
  options($('appearance-texture'), Object.entries(textures));
  options($('cell-use'), programItems);
  options($('rule-scope'), [['site', 'Entire site'], ...programItems]);
  let highlightedPlanProgram = '';
  const programButtons = [];
  for (const legend of [$('plan-legend'), $('diagram-program-legend')]) {
    for (const [id, { label, fill, highlight }] of Object.entries(planPrograms)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.planProgram = id;
      button.setAttribute('aria-pressed', 'false');
      button.style.setProperty('--program-fill', fill);
      button.style.setProperty('--program-highlight', highlight);
      const swatch = document.createElement('span');
      swatch.className = 'program-highlight-swatch';
      swatch.setAttribute('aria-hidden', 'true');
      button.append(label, swatch);
      button.addEventListener('click', () => {
        highlightedPlanProgram = highlightedPlanProgram === id ? '' : id;
        for (const control of programButtons) control.setAttribute('aria-pressed', String(control.dataset.planProgram === highlightedPlanProgram));
        for (const parcel of map.querySelectorAll('[data-plan-parcel-program]')) paintPlanParcel(parcel);
      });
      const item = document.createElement('li');
      item.append(button);
      legend.append(item);
      programButtons.push(button);
    }
  }
  for (const [id, label] of Object.entries(parkLabels)) {
    const swatch = document.createElement('span');
    swatch.className = 'swatch';
    swatch.style.setProperty('--swatch', parkPalette[id]);
    const item = document.createElement('li');
    item.append(swatch, label);
    $('park-legend-items').append(item);
  }

  const boundary = [...cells.values()].reduce(([a, b, c, d], { box }) => [Math.min(a, box[0]), Math.min(b, box[1]), Math.max(c, box[2]), Math.max(d, box[3])], [Infinity, Infinity, -Infinity, -Infinity]);
  let groundPaint, groundPaintKey;
  const frames = { site: [boundary[0] - 80, boundary[1] - 95, boundary[2] - boundary[0] + 160, boundary[3] - boundary[1] + 185], project: [-465, -65, 365, 300] };
  const [xProject, zProject, projectWidth, projectDepth] = frames.project;
  const projectGrades = [...cells.values()]
    .filter(({ center: { x, z } }) => x >= xProject && x <= xProject + projectWidth && z >= zProject && z <= zProject + projectDepth)
    .map(cell => cell.y);
  projectGrades.push(sample(xProject + projectWidth / 2, zProject + projectDepth / 2, 0));
  const projectBounds = new THREE.Box3(
    new THREE.Vector3(xProject, Math.min(...projectGrades), zProject),
    new THREE.Vector3(xProject + projectWidth, Math.max(...projectGrades) + fillDefaults.height, zProject + projectDepth),
  );
  let frame = [...frames.project];
  const workspaceInputs = ['rule-scope', 'ground-tier', 'tier', 'profile', 'junction', 'from', 'to',
    'transfer-from', 'transfer-to', 'transfer-kind', 'note', 'destination', 'destination-use',
    'appearance-family', 'appearance-group'];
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
        mode, tool, view, selected, frame, frame3D, camera: savedCamera, inputs, details, drawingTab, diagramSheetArea, parcelRevision: partition.parcelRevision,
        fillDraft, mergeDraft, mergeNeighbor: activeMerge && (activeMerge.a === selected ? activeMerge.b : activeMerge.a),
      }));
    } catch {}
  }

  for (const [id, cell] of cells) cellGraphics.set(id, ringPath(cell.rings));

  async function stash({ geometry = true } = {}) {
    if (geometry) designRevision++;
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
    if (assets.get(kind)?.entry !== entry) {
      const parsed = parsePlacedBuildingObj(entry.text, entry.colors);
      if (kind === casinoAsset) designCasinoFinishes(parsed);
      assets.set(kind, { entry, parsed });
    }
    return assets.get(kind).parsed;
  }

  function buildingName(config) {
    return config.poi || landmarks[config.kind]?.[0] || buildingFileName(state.assets[config.kind]?.name ?? 'Building');
  }

  function placementFor(id, config, asset = getAsset(config.kind)) {
    const cell = cells.get(id);
    const info = landmarks[config.kind] ?? ['Building', '#ab5b82', 35, 25, 12];
    const x = cell.center.x + config.x, z = cell.center.z + config.z;
    const scale = config.scale / 100;
    const scaleVector = [config.widthScale, config.heightScale, config.depthScale].map(value => scale*value/100);
    const [sx,sy,sz] = scaleVector;
    const w = (asset?.width ?? info[2]) * sx;
    const d = (asset?.depth ?? info[3]) * sz;
    const height = (asset?.height ?? info[4]) * sy;
    const rotation = THREE.MathUtils.degToRad(config.rotation);
    const polygon = footprint(x, z, w, d, rotation);
    const grade = designGround(x, z, cell.y);
    const c = Math.cos(rotation), s = Math.sin(rotation);
    function silhouette() {
      const contours = asset ? buildingOutline(asset) : [ovalFootprint(info[2], info[3])];
      return contours.length ? contours.map(ring => ring.map(point => ({
        x: x + c * sx * point.x + s * sz * point.z, z: z - s * sx * point.x + c * sz * point.z,
      }))) : [polygon];
    }
    const modelOutline = silhouette();
    const podiumOutline = config.ground === 'layered' ? modelOutline : [];
    const bearing = THREE.MathUtils.degToRad(config.entrance);
    const sideX = Math.sin(bearing), sideZ = Math.cos(bearing);
    const distance = Math.min(w / (2 * Math.abs(sideX)), d / (2 * Math.abs(sideZ)));
    const outwardX = Math.cos(rotation) * sideX + Math.sin(rotation) * sideZ;
    const outwardZ = -Math.sin(rotation) * sideX + Math.cos(rotation) * sideZ;
    const entrance = { x: x + distance * outwardX, z: z + distance * outwardZ };
    const depth = config.forecourt;
    const plaza = depth > 0 ? footprint(entrance.x + outwardX * depth / 2, entrance.z + outwardZ * depth / 2,
      config.frontage, depth, rotation + bearing) : [];
    const foundation = groundBase(designGround, cell, x, z, modelOutline.flat());
    const use = placementUse(id, config);
    const datum = (config.ground === 'center' || config.ground === 'recessed' ? grade : foundation)
      + config.baseShift + (config.ground === 'layered' ? podiumTotalHeight({ ...config, use }) : config.ground === 'recessed' ? -1.2 : 0);
    const placementCells = new Set([id, ...(config.siteCells ?? [])]);
    const platform = podiumOutline.length ? buildingPodium(cell, podiumOutline, datum, { ...config, use, x, z, grade, color: info[1],
      highestTerrain: parcelGrades.size ? undefined : measureParcelTerrain.highest,
      groundBoundary: [...placementCells].flatMap(site => cells.get(site)?.paths ?? []), forecourtOutline: plaza }, designGround,
      (edge, direction, site) => podiumConnection(edge, direction, site, placementCells)) : null;
    const y = platform?.top ?? datum;
    const podiums = platform?.slabs ?? [];
    const footings = config.ground === 'terrain' && modelOutline.some(ring => ring.some(point => y - designGround(point.x, point.z, grade) > .85))
      ? layeredPodium(modelOutline, y, { x, z, grade, color: info[1], podiumHeight: .15, podiumTiers: 1, podiumSpread: 0 }, designGround) : [];
    const nearest = nodes => nodes.reduce((best, item) => !best || meters(item, entrance) < meters(best, entrance) ? item : best, null);
    const node = config.access === 'none' || config.access === 'auto'
      ? graph.ports.get(config.connection) ?? nearest(graph.byNode.get(Number(config.connection)) ?? graph.nodes)
      : null;
    let pathEntry = null;
    if (!node && config.access !== 'none') {
      let best = 85;
      for (const {a,b,tier} of bankEdges) {
        if (config.access !== 'auto' && config.access !== tier) continue;
        if (entrance.x < Math.min(a[0],b[0])-best || entrance.x > Math.max(a[0],b[0])+best
          || entrance.z < Math.min(a[1],b[1])-best || entrance.z > Math.max(a[1],b[1])+best) continue;
        const dx=b[0]-a[0], dz=b[1]-a[1];
        const t=Math.max(0,Math.min(1,((entrance.x-a[0])*dx+(entrance.z-a[1])*dz)/(dx*dx+dz*dz||1)));
        const point={x:a[0]+dx*t,z:a[1]+dz*t};
        const distance=meters(point,entrance);
        if(distance<best){best=distance;pathEntry={...point,y:samplePath(point.x,point.z,grade),tier};}
      }
    }
    const entranceGrade = designGround(entrance.x, entrance.z, cell.y);
    const site = buildingSite(id, config.siteCells);
    return { id, x, z, y, grade, podiums, footings, podiumOutline, modelOutline, terraces: platform?.terraces ?? [], groundBeds: platform?.groundBeds ?? [], passage: platform?.passage,
      groundPaving: platform?.groundPaving, groundShadeBeds: platform?.groundShadeBeds,
      groundPlants: platform?.groundPlants, groundSeating: platform?.groundSeating,
      posts: platform?.posts ?? [], glazing: platform?.glazing ?? [],
      entranceGrade, w, d, height, polygon, rotation, scaleVector, asset, entrance, node, plaza, pathEntry,
      fit: modelOutline.every(ring => fits(site, ring)), podiumFits: podiums.every(tier => tier.tier !== 0 || fits(site, tier.polygon)),
      plazaFits: !plaza.length || fits(site, plaza), label: buildingName(config), color: info[1] };
  }

  function buildingOwner(id) {
    if (state.placed[id]) return id;
    return Object.entries(state.placed).find(([,placement]) => placement.siteCells?.includes(id))?.[0];
  }

  function buildingSite(anchor, extras = []) {
    const pieces = [anchor, ...extras].map(id => cells.get(id)).filter(Boolean);
    if (pieces.length === 1) return pieces[0];
    const box = pieces.reduce(([x0, z0, x1, z1], { box: [a, b, c, d] }) =>
      [Math.min(x0, a), Math.min(z0, b), Math.max(x1, c), Math.max(z1, d)], [Infinity, Infinity, -Infinity, -Infinity]);
    const [x0, z0, x1, z1] = box;
    return {
      box,
      inCell(x, z) {
        return pieces.some(cell => cell.inCell(x, z)) || (x >= x0 && x <= x1 && z >= z0 && z <= z1 && onPath(x, z));
      },
    };
  }

  function siteCellAvailable(id) {
    const owner = buildingOwner(id);
    return cells.has(id) && (!owner || owner === buildingPicker?.anchor);
  }

  function updateBuildingPicker() {
    $('building-picker').hidden = !buildingPicker;
    $('building-start').hidden = Boolean(buildingPicker);
    $('building-edit').hidden = Boolean(buildingPicker);
    $('model-view').disabled = Boolean(buildingPicker);
    if (!buildingPicker) return;
    const { anchor, picked } = buildingPicker;
    const id = $('site-cell-choice').value;
    $('building-site-count').textContent = picked.size ? picked.size + (picked.size === 1 ? ' cell selected' : ' cells selected') : 'Click cells on the plan to select them.';
    $('place').disabled = !picked.size;
    $('building-site-clear').disabled = picked.size <= (anchor ? 1 : 0);
    $('site-cell-toggle').disabled = !id;
    $('site-cell-toggle').textContent = picked.has(id) ? 'Remove cell' : 'Add cell';
  }

  function pickBuildingSite(draft) {
    buildingPicker = draft;
    $('building-picker-title').textContent = draft.anchor ? 'Edit building site cells' : 'Choose the building site';
    $('place').textContent = draft.anchor ? 'Save site cells' : 'Place building';
    $('building-source').textContent = draft.name + (draft.parsed?.needsMaterialColors ? ' · Use the matching MTL file to restore material colours.' : '');
    $('building-name-row').hidden = Boolean(draft.anchor);
    $('building-name').value = draft.title;
    options($('site-cell-choice'), named.filter(([id]) => id !== draft.anchor && siteCellAvailable(id)), 'Choose a cell');
    showBuildingMessage('');
    setView('plan');
    updateBuildingPicker();
    instruction();
    draw();
  }

  function toggleSiteCell(id) {
    if (!siteCellAvailable(id) || id === buildingPicker.anchor) return;
    const picked = buildingPicker.picked;
    if (picked.has(id)) picked.delete(id);
    else picked.add(id);
    $('site-cell-choice').value = id;
    updateBuildingPicker();
    draw();
  }

  function closeBuildingPicker() {
    modelRead++;
    if (!buildingPicker) return;
    buildingPicker = null;
    updateBuildingPicker();
    instruction();
    draw();
  }

  function showBuildingMessage(message) {
    $('building-import-message').textContent = message;
    $('building-import-message').hidden = !message;
  }

  function fitPlacement(config) {
    const cell = buildingSite(selected, config.siteCells);
    const { w, d, rotation, x, z } = placementFor(selected, { ...config, scale: 100 });
    for (let size = 250; size >= 5; size--) {
      if (fits(cell, footprint(x, z, w * size / 100, d * size / 100, rotation))) {
        config.scale = size;
        return;
      }
    }
    config.scale = 5;
  }

  function newBuildingPlacement(anchor, siteCells, kind, title) {
    const config = { ...landmarkDefaults, kind, siteCells, poi: title };
    if (siteCells.length) {
      const { center } = cells.get(anchor);
      const [x0, z0, x1, z1] = buildingSite(anchor, siteCells).box;
      config.x = bound(Math.round((x0 + x1) / 2 - center.x), -120, 120, 0);
      config.z = bound(Math.round((z0 + z1) / 2 - center.z), -120, 120, 0);
    }
    return config;
  }

  function cellUse(id) {
    return state.classifications[id] ?? cells.get(id).use;
  }

  function playgroundParcel(id) {
    return cells.has(id) && !state.excluded[id] && !buildingOwner(id) && !residentLandscape(id) && !residentCommunity(id)
      && (cellUse(id) === 'public' || state.fills[id]?.layout === 'park');
  }

  function placementUse(id, config) {
    return config.kind === 'tower' ? 'residential' : cellUse(id);
  }

  function programEnabled(use) {
    return state.programRules[use]?.enabled ?? true;
  }

  function effectiveRules(id, extra = state.fills[id]) {
    const use = cellUse(id);
    const seed = [...id].reduce((hash, char) => (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0, 1) % 2147483647 || 1;
    const riverReduction = (nearRiver.get(id) ?? 0) * state.site.riverGradient / 100;
    const site = state.site.rules, program = state.programRules[use];
    const cell = cells.get(id);
    const amenityRules = { ...fillDefaults, seed, ...site, ...program, ...(residentCommunity(id) && { amenityType: 'general' }), ...extra };
    if (splashParkParcel(cell)) amenityRules.amenityType = extra?.amenityType ?? 'splash';
    if (civicPlazaParcel(cell)) amenityRules.amenityType = extra?.amenityType ?? 'plaza';
    const amenityProgram = use === 'amenities' ? amenityProgramFor(cell, amenityRules) : null;
    const preset = use === 'residential' ? residentialPreset(extra?.residentialType ?? program?.residentialType ?? site.residentialType)
      : use === 'commercial' ? commercialPreset(extra?.commercialType ?? program?.commercialType ?? site.commercialType)
        : amenityPreset(amenityProgram);
    const podiumRules = [extra, program, site, preset]
      .find(rules => rules?.podium || typeof rules?.preservePodiumMassing === 'boolean');
    const config = { ...fillDefaults, ...parkDefaults, layout: 'massing', parkSeed: 0,
      seed, ...preset, ...site, ...program, ...(residentCommunity(id) && { podium: 'layered', podiumAccess: 'auto' }),
      ...(residentLandscape(id) && { layout: 'park', journeyLandscape: residentLandscape(id) }), ...extra, use, riverReduction, amenityProgram,
      ...(journeyPlaygrounds.has(id) && { layout: 'park', journeyLandscape: 'playground' }),
      preservePodiumMassing: podiumRules?.preservePodiumMassing,
      ...(splashParkParcel(cell) && amenityProgram === 'splash' && { amenityType: 'splash' }) };
    config.preservePodiumMassing = preservesPodiumMassing(cell, config);
    return config;
  }

  function parcelMassing(id, config) {
    const highestTerrain = parcelGrades.has(id) ? undefined : measureParcelTerrain.highest;
    const cell = cells.get(id);
    const guides = graph.guides.filter(({ tier }) => graph.grounds[tier].walkable)
      .map(({ a, b, tier }) => ({ a, b, width: graph.grounds[tier].width }));
    if (!mappedPathCuts.has(id)) mappedPathCuts.set(id, onPath.cutsFor(cell));
    const pathCuts = guides.length ? onPath.cutsFor(cell, guides) : mappedPathCuts.get(id);
    const massing = generateMassing(cell, { ...config, followGround: true, highestTerrain, pathCuts },
      (x, z, fallback) => parcelGround(id, x, z, fallback), parcelUses, podiumConnection);
    return addSkyAtriums(massing, config, cell);
  }

  const hasParcelDesign = result => result && Boolean(result.masses.length || result.amenity?.solids.length);

  function amenityGroundSurface(id, part) {
    const rings = [part.polygon, ...part.holes].map(ring => ring.map(({ x, z }) => [x, z]));
    return landscapeSurface(rings, (x, z) => parcelGround(id, x, z, cells.get(id).y) + (part.surfaceLift ?? .17), part.kind, part.surfaceOnly ? 1.5 : 4);
  }

  function importedParcelGround(cell) {
    if (!nativeGroundRanges.has(cell.id)) nativeGroundRanges.set(cell.id, measureParcelTerrain(cell));
    return nativeGroundRanges.get(cell.id);
  }

  function podiumPassageSummary(passage) {
    if (!passage) return ' · Passage needs more room';
    const ends = [passage.points[0], passage.points.at(-1), passage.branch?.points.at(-1)];
    const underpasses = ends.filter(point => point?.underpass).length;
    const connections = passage.links - underpasses;
    return ' · ' + passage.headroom.toFixed(1) + ' m passage clearance · ' + connections + ' path '
      + (connections === 1 ? 'connection' : 'connections') + (underpasses ? ' · ' + underpasses + (underpasses === 1 ? ' underpass' : ' underpasses') : '');
  }

  function hasMassing(id) {
    const owner = buildingOwner(id);
    return !(casinoVisible() && casino.cells.includes(id)) && !state.excluded[id] && (!owner || state.placed[owner].keepMassing)
      && (Object.hasOwn(state.fills, id) || (state.site.enabled && programEnabled(cellUse(id)))
        || residentLandscape(id) || residentCommunity(id) || journeyPlaygrounds.has(id)
        || ((splashParkParcel(cells.get(id)) || civicPlazaParcel(cells.get(id))) && cellUse(id) === 'amenities' && programEnabled('amenities')));
  }

  function updateCell() {
    $('cell').value = selected;
    $('cell-controls').hidden = !selected;
    $('placement').hidden = !state.placed[selected];
    $('placed-building').value = state.placed[selected] ? selected : '';
    if (!selected) {
      $('cell-summary').textContent = 'Select a parcel on the plan or in the list.';
      return;
    }
    const cell = cells.get(selected);
    $('cell-use').value = cellUse(selected);
    const generated = massingCache.get(selected);
    const count = displayed.get(selected)?.length ?? 0;
    const atria = [...new Set(displayed.get(selected)?.flatMap(form => form.atrium ? [atriumPrograms[form.atrium.program]] : []))];
    const coverage = generated?.availableArea ? Math.round(generated.builtArea / generated.availableArea * 100) : 0;
    const placed = state.placed[selected];
    const park = displayedParks.get(selected);
    const draft = effectiveRules(selected, fillDraft);
    const designingPark = draft.layout === 'park';
    $('cell-grading').hidden = designingPark;
    $('cell-grade').value = state.grading.parcels[selected] ?? '';
    $('cell-layout').value = fillDraft.layout ?? '';
    $('cell-park-fields').hidden = !designingPark;
    $('fill-fields').hidden = designingPark;
    $('cell-park-density').value = draft.parkDensity;
    $('populate-cell-title').textContent = designingPark ? 'Landscaping' : 'Populate with massing';
    $('populate').textContent = designingPark ? 'Generate landscaping' : 'Populate cell';
    $('shuffle').textContent = designingPark ? 'New planting variation' : 'New roof variation';
    $('shuffle').disabled = !designingPark && (openAmenity(draft.amenityProgram) || draft.roofStyle === 'level' || !draft.roofFlow || !draft.heightVariation);
    $('clear-fill').textContent = designingPark ? 'Clear landscaping' : 'Clear massing';
    const owner = buildingOwner(selected);
    const concept = casinoVisible() && casino.cells.includes(selected);
    $('generate-massing').disabled = Boolean(concept || owner && !state.placed[owner].keepMassing);
    $('populate').disabled = $('clear-fill').disabled = Boolean(concept);
    if (concept) $('shuffle').disabled = true;
    const origin = concept ? 'Temporary casino and cultural centre' : owner && !state.placed[owner].keepMassing ? 'Building site' : state.excluded[selected] ? 'Kept open'
      : state.fills[selected] && hasMassing(selected) ? 'Cell override' : hasMassing(selected) ? 'Inherited massing' : 'Unpopulated';
    const amenity = cellUse(selected) === 'amenities' ? generated?.amenity : null;
    const civicProgram = amenity?.program ?? draft.amenityProgram;
    const civicLabel = residentCommunity(selected) && civicProgram === 'general' ? 'Community centre for older residents'
      : civicProgram === 'transit' && amenity?.variant
      ? amenity.variant === 'station' ? 'Transit station' : 'Transit stop'
      : civicProgram && civicProgram !== 'general' ? amenityTypes[civicProgram][0] : '';
    const gap = hasMassing(selected) && !hasParcelDesign(generated) && !park
      ? civicProgram === 'pool' ? ' · Pool needs a wider, flatter footprint' : ' · No usable footprint fits this parcel' : '';
    const off = state.site.enabled && !programEnabled(cellUse(selected)) && !state.fills[selected] && !state.excluded[selected]
      ? ' · This program is turned off in Site rules' : '';
    const court = generated?.courtyard;
    const courtSummary = court ? ' · Courtyard opening ' + court.roomSize.map(Math.round).join(' × ') + ' m'
      + (court.limited ? ' · Size limited by parcel' : '') : ' · Courtyard needs more room';
    const shaped = parcelGrades.get(selected);
    const imported = shaped ? null : importedParcelGround(cell);
    $('cell-summary').textContent = cell.label + ' · ' + origin + ' · ' + Math.round(cell.area) + ' m²' + off + gap
      + (cell.siteGroup === 'central-blocks' ? ' · Joined site: 127, 128, 132, 133, 134' : '')
      + (civicLabel && !designingPark && !concept ? ` · ${civicLabel}` + (amenity?.length ? ` · ${amenity.length.toFixed(1)} m basin` : '') : '')
      + (park ? (park.joined ? ' · Connected greenspace' : ' · Landscaped greenspace')
        : count ? ' · ' + count + ' blocks · ' + coverage + '% ground coverage' : '')
      + (atria.length ? ' · Atriums — ' + atria.join(', ')
        : count && !['auto', 'none'].includes(draft.atrium) ? ' · Atrium needs more floor area or height' : '')
      + (count && (draft.courtyards === 'cell' || draft.courtyards === 'auto' && draft.podium === 'layered' && !draft.preservePodiumMassing) ? courtSummary : '')
      + (shaped ? ' · ' + (shaped.high - shaped.low).toFixed(1) + ' m ground variation · ' + shaped.entries.length + ' walkway landings' : '')
      + (imported ? ' · ' + (imported.high - imported.low).toFixed(1) + ' m imported ground variation' : '')
      + (count && draft.podium === 'layered' ? podiumPassageSummary(generated.passage) : '');
    $('edit-building').textContent = owner ? 'Edit building on this cell' : 'Open Building Design';
    if (placed) {
      if (document.activeElement !== $('poi-name')) $('poi-name').value = buildingName(placed);
      $('asset-info').textContent = (state.assets[placed.kind]?.name ?? (placed.kind === 'arena' ? 'Supplied Arena.obj' : 'Concept massing'))
        + ' · ' + ((placed.siteCells?.length ?? 0) + 1) + ' site ' + (placed.siteCells?.length ? 'cells' : 'cell');
      $('import-materials').hidden = !state.assets[placed.kind];
      $('keep-massing').checked = placed.keepMassing === true;
      const result = placementFor(selected, placed);
      const approach = result.node ? Math.round(meters(result.entrance, result.node)) + ' m to ' + nameOf(result.node)
        : result.pathEntry ? Math.round(meters(result.entrance,result.pathEntry)) + ' m to ' + tiers[result.pathEntry.tier].label.toLowerCase() + ' tier path'
          : 'No nearby path or traced junction';
      const fit = result.fit ? 'Model bounds fit the site' : 'Model bounds extend beyond the selected site';
      $('placement-info').textContent = fit + ' · ' + approach + ' · ' + Math.abs(result.y - (result.node?.y ?? result.pathEntry?.y ?? result.entranceGrade)).toFixed(1) + ' m level change along the approach.'
        + (placed.ground === 'layered' ? podiumPassageSummary(result.passage) : '')
        + (result.podiumFits ? '' : ' Podium terraces cross the site boundary.') + (result.plazaFits ? '' : ' Forecourt crosses the site boundary.');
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
    const buildings = Object.entries(state.placed).map(([id, data]) => [id, buildingName(data) + ' · ' + cells.get(id).label]);
    options($('placed-building'), buildings, buildings.length ? 'Choose a building' : 'No buildings placed');
    const placed = buildings.map(([id, label]) => ['landmark:' + id, label]);
    options($('to'), [...nodes, ...ports, ...placed], 'Select destination');
    $('building-points-panel').hidden = !placed.length;
    $('building-points').replaceChildren(...placed.map(([id, label]) => {
      const row = document.createElement('li');
      const button = Object.assign(document.createElement('button'), {type:'button',textContent:label});
      button.addEventListener('click', () => {
        $('to').value = id;
        $('test-walk').closest('details').open = true;
        if ($('from').value) $('test-walk').click();
        else $('from').focus();
        saveWorkspace();
      });
      row.append(button);
      return row;
    }));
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
    if (name === 'podium' && value === 'layered') {
      fillDraft.preservePodiumMassing = hasMassing(selected);
    }
    if (name === 'occupancy') fillDraft.preservePodiumMassing = false;
    fillDraft[name] = value;
    saveWorkspace();
    if (['amenityType', 'minModuleWidth', 'occupancy', 'seam', 'split', 'courtyards', 'roofStyle', 'roofFlow', 'podium', 'podiumTiers', 'podiumAccess', 'residentialType', 'commercialType', 'commercialSlabs'].includes(name)) showFill(effectiveRules(selected, fillDraft));
    if (hasMassing(selected)) {
      state.fills[selected] = { ...fillDraft };
      refresh(true);
    }
  }, false);
  const showPlacementFields = bindFields($('placement-fields'), placementFields, (name, value) => {
    const item = state.placed[selected];
    if (!item) return;
    item[name] = value;
    showPlacement(item);
    refresh(true);
  });
  const showPlacement = item => showPlacementFields({ ...item, use: placementUse(selected, item) });
  $('placement-fields').lastElementChild.append($('building-connection'));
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
    if (name === 'podium' && value === 'layered') rules.preservePodiumMassing = state.site.enabled;
    if (name === 'occupancy') rules.preservePodiumMassing = false;
    rules[name] = value;
    if (['amenityType', 'occupancy', 'split', 'courtyards', 'roofStyle', 'roofFlow', 'podium', 'podiumTiers', 'podiumAccess', 'residentialType', 'commercialType', 'commercialSlabs'].includes(name)) updateRules();
    refresh(true);
  }, false);
  const riverField = document.createElement('div');
  riverField.className = 'range-field';
  const riverLabel = document.createElement('label');
  riverLabel.htmlFor = 'river-gradient';
  riverLabel.textContent = 'River height gradient';
  const riverOutput = document.createElement('output');
  const riverGradient = Object.assign(document.createElement('input'), { type:'range', id:'river-gradient', min:0, max:90, step:5 });
  riverField.append(riverLabel, riverOutput, riverGradient);
  $('rule-fields-height').closest('details').append(riverField);
  riverGradient.addEventListener('input', () => { riverOutput.textContent = riverGradient.value + '%'; });
  riverGradient.addEventListener('change', () => {
    state.site.riverGradient = riverGradient.valueAsNumber;
    refresh(true);
  });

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
    const missingGuide = pickingMerge && mergeDraft.surface !== 'mapped' && !graph.guides.some(guide => guide.tier === mergeDraft.surface);
    $('merge-info').textContent = missingGuide ? 'Trace a path on the chosen layer to set the passage level.' : pickingMerge
      ? mergeTargets.size ? 'Click a highlighted cell to join it.' : checkingNeighbors ? 'Finding nearby cells…' : 'No nearby cells fit these span settings.'
      : span?.error ?? (span
        ? Math.round(span.distance) + ' m crossing · ' + Number(span.clearance.toFixed(2)) + ' m clear above the path.'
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
    const forms = id => displayed.get(id) ?? parcelMassing(id, effectiveRules(id)).masses;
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
    const tier = pair.surface ?? 'mapped';
    if (tier === 'mapped') return mergeAcrossPath(formsA, formsB, pair, onPath, (x, z) => samplePath(x, z, 0));
    if (!graph.guides.some(guide => guide.tier === tier)) return { error: 'Trace a path on the chosen layer to set the passage level.' };
    return mergeAcrossPath(formsA, formsB, pair, (x, z) => onStudyPath(x, z, tier),
      (x, z) => groundLevel(graph.grounds[tier], x, z, sample));
  }

  function onStudyPath(x, z, tier, margin = 0) {
    for (const guide of graph.guides) {
      if (tier && guide.tier !== tier) continue;
      const width = graph.grounds[guide.tier].width / 2 + margin;
      const { a, b } = guide;
      const dx = b.x - a.x, dz = b.z - a.z;
      const fraction = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(x - a.x - dx * fraction, z - a.z - dz * fraction) <= width) return true;
    }
    return false;
  }

  function pathDeckY(guide, x, z) {
    const { a, b, tier } = guide;
    const { width } = graph.grounds[tier];
    const dx = b.x - a.x, dz = b.z - a.z;
    const t = ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1);
    if (t < 0 || t > 1 || Math.hypot(x - a.x - dx * t, z - a.z - dz * t) > width / 2) return undefined;
    return groundLevel(graph.grounds[tier], x, z, sample) + .35;
  }

  const groundContext = {
    sample,
    decksAt(x, z) {
      const found = [];
      for (const [tier, grade] of tierGrades) {
        const y = grade(x, z);
        if (y !== undefined) found.push({ tier, y, bottom: y - state.appearance.paths[tier].thickness });
      }
      for (const guide of graph.guides) {
        const y = pathDeckY(guide, x, z);
        if (y !== undefined) found.push({ tier: guide.tier, y, bottom: y - .18, walkable: graph.grounds[guide.tier].walkable });
      }
      return found;
    },
    blocked(x, z, source) {
      return localCells(x, z).some(([id, cell]) => id !== source && cell.inCell(x, z));
    },
  };

  function podiumConnection(edge, direction, site, allowed = null) {
    const distances = allowed ? [.45,.85,1.5,2.5,4,6,8,10,12] : [.45,.85,1.5,2.5,4,6,7.5];
    const crossesParcel = (x,z) => localCells(x,z).some(([id,cell]) => id!==site.id && !allowed?.has(id) && cell.inCell(x,z));
    for (const distance of distances) for (const lateral of distance < 2.5 ? [0] : [0,-.85,.85]) {
      const x = edge.x+direction.x*distance-direction.z*lateral, z = edge.z+direction.z*distance+direction.x*lateral;
      if (site.inCell(x,z) || crossesParcel(x,z)) continue;
      const ground = designGround(x,z,site.y)+podiumWalkLift;
      const decks = groundContext.decksAt(x,z);
      const flush = decks.find(deck => deck.walkable!==false && Math.abs(deck.y+.07-ground) < .16+distance*.095
        && Math.abs(deck.y+.07-edge.y) < .19+distance*.14);
      const legacy = !decks.length && onPath(x,z) && Math.abs(ground-edge.y) < .17+distance*.13;
      if (!flush && !legacy) continue;
      const y = flush ? flush.y+.07 : ground;
      let covered = false;
      const steps = Math.ceil(distance/.45);
      let clear = true;
      for (let i=1; i<=steps; i++) {
        const t=i/steps, px=edge.x+(x-edge.x)*t, pz=edge.z+(z-edge.z)*t, py=edge.y+(y-edge.y)*t;
        if (crossesParcel(px,pz) || Math.abs(designGround(px,pz,site.y)+podiumWalkLift-py) > .64) { clear=false; break; }
        const layers = groundContext.decksAt(px,pz);
        if (layers.some(deck=>deck.y > py+.22 && deck.bottom < py+minPodiumHeadroom-.12)) { clear=false; break; }
        covered ||= layers.some(deck=>deck.bottom >= py+minPodiumHeadroom-.12);
      }
      if (clear) return { x,z,y,crossSlope:false,tier:flush?.tier,connected:true,underpass:covered };
    }
    return null;
  }

  function updateGrading() {
    const { enabled, rise, reach } = state.grading;
    $('grading-enabled').checked = enabled;
    $('grading-rise').value = rise;
    $('grading-reach').value = reach;
    $('grading-rise').disabled = $('grading-reach').disabled = !enabled;
    $('grading-rise-value').textContent = rise + ' m';
    $('grading-reach-value').textContent = reach + '%';
  }

  function* gradeSite() {
    const { enabled, rise, reach, parcels } = state.grading;
    const eligible = enabled ? [...cells.keys()].filter(id => !(hasMassing(id) && effectiveRules(id).layout === 'park')) : [];
    const next = JSON.stringify([enabled, rise, reach, parcels, eligible, groundNetworkKey]);
    if (next === gradingKey) return;
    gradingKey = next;
    gradingRevision++;
    parcelGrades = new Map();
    if (enabled) {
      const edges = [...importedDeckEdges];
      const masks = [];
      for (const guide of graph.guides) {
        const { a, b, tier } = guide, ground = graph.grounds[tier];
        if (!ground.walkable) continue;
        const length = meters(a, b);
        if (length < .5) continue;
        const steps = Math.ceil(length / 6);
        const nX = (b.z - a.z) * (ground.width / 2 + .075) / length;
        const nZ = (a.x - b.x) * (ground.width / 2 + .075) / length;
        const ring = [[a.x + nX, a.z + nZ], [b.x + nX, b.z + nZ], [b.x - nX, b.z - nZ], [a.x - nX, a.z - nZ]];
        const xs = ring.map(p => p[0]), zs = ring.map(p => p[1]);
        masks.push({ ring, box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] });
        for (const side of [-1, 1]) {
          const nx = (b.z - a.z) * ground.width * side / (2 * length);
          const nz = (a.x - b.x) * ground.width * side / (2 * length);
          let previous;
          for (let i = 0; i <= steps; i++) {
            const t = i / steps, x = a.x + (b.x - a.x) * t + nx, z = a.z + (b.z - a.z) * t + nz;
            const point = { x, z, y: groundLevel(ground, x, z, sample) + .35 };
            if (previous) edges.push({ a: previous, b: point, tier });
            previous = point;
          }
        }
      }
      const context = { ...groundContext, edgesAt: nearbyDeckEdges(edges) };
      for (const id of eligible) {
        const parts = gradeZones.get(id).flatMap(zone => cutGradingZone(zone, masks));
        const grade = combinedGrade(parts.map(zone => gradeParcel(zone, { rise, reach, mode: parcels[id] }, context)).filter(Boolean));
        if (grade) parcelGrades.set(id, grade);
        yield;
      }
    }
    const landings = [...parcelGrades.values()].reduce((count, grade) => count + grade.entries.length, 0);
    $('grading-info').textContent = enabled ? parcelGrades.size + ' graded parcels · ' + landings + ' walkway landings' : 'Showing the imported terrain.';
  }

  function updateRules() {
    $('context-enabled').checked = state.site.enabled;
    const scope = $('rule-scope').value;
    $('site-grading').hidden = scope !== 'site';
    riverField.hidden = scope !== 'site';
    riverGradient.value = state.site.riverGradient;
    riverOutput.textContent = riverGradient.value + '%';
    $('rule-fill-row').hidden = $('reset-program').hidden = scope === 'site';
    $('rule-fill').checked = programEnabled(scope);
    const program = state.programRules[scope];
    const park = scope === 'public' && program?.layout === 'park';
    $('park-program').hidden = scope !== 'public';
    $('program-layout').value = park ? 'park' : 'massing';
    $('program-park-fields').hidden = !park;
    $('program-park-density').value = program?.parkDensity ?? parkDefaults.parkDensity;
    $('rule-fields').hidden = park;
    const preset = scope === 'residential' ? residentialPreset(program?.residentialType ?? state.site.rules.residentialType)
      : scope === 'commercial' ? commercialPreset(program?.commercialType ?? state.site.rules.commercialType)
        : scope === 'amenities' ? amenityPreset(program?.amenityType ?? state.site.rules.amenityType) : null;
    showRule({ ...fillDefaults, ...preset, ...state.site.rules, ...program, use: scope });
  }

  function updateAppearance() {
    const family = $('appearance-family').value;
    $('appearance-label').textContent = family === 'programs' ? 'Program' : 'Hierarchy tier';
    options($('appearance-group'), family === 'programs' ? programItems : tierItems);
    const style = state.appearance[family][$('appearance-group').value];
    $('appearance-color').value = style.color;
    $('appearance-texture').value = style.texture;
    $('appearance-scale').value = style.scale;
    $('appearance-scale').disabled = style.texture === 'solid';
    $('appearance-scale-value').textContent = style.scale + ' m';
    $('appearance-deck').hidden = family !== 'paths' || !decks.length;
    if (!$('appearance-deck').hidden) {
      $('appearance-thickness').value = style.thickness;
      $('appearance-thickness-value').textContent = style.thickness + ' m';
      $('appearance-deck-visible').checked = style.deckVisible;
    }
  }

  function selectCell(id) {
    cancelMergePick();
    if (mode === 'building' && buildingOwner(id)) id = buildingOwner(id);
    selected = cells.has(id) ? id : '';
    loadMerge(state.merges.find(pair => pair.a === selected || pair.b === selected));
    if (selected) {
      fillDraft = { ...state.fills[selected] };
      showFill(effectiveRules(selected, fillDraft));
      if (state.placed[selected]) {
        showPlacement(state.placed[selected]);
      }
    }
    updateNodes();
    if (!restoring) renderSelection();
    saveWorkspace();
  }

  function walkEndpoints(test) {
    const target = test.to.startsWith('landmark:') ? test.to.slice(9) : '';
    const landmark = target && state.placed[target] ? placementFor(target, state.placed[target]) : null;
    const resolve = key => graph.ports.has(key) ? [graph.ports.get(key)] : graph.byNode.get(Number(key)) ?? [];
    const starts = resolve(test.from), ends = target ? (landmark?.node ? [landmark.node] : []) : resolve(test.to);
    return { starts, ends, landmark };
  }

  function shortestWalk(starts, ends, profile, priority) {
    let result = null;
    for (const start of starts) {
      for (const end of ends) {
        const candidate = route(graph, start.id, end.id, profile, priority);
        if (candidate && (!result || candidate.cost < result.cost)) result = candidate;
      }
    }
    return result;
  }

  function publicStops(points) {
    const endpoints = new Set([points[0].node, points.at(-1).node]);
    const stops = new Map();
    for (const point of points) {
      if (point.name && publicStopTypes.has(point.use) && !endpoints.has(point.node)) stops.set(point.node, point);
    }
    return [...stops.values()];
  }

  function walkOptions(test) {
    const key = [test.from, test.to, test.profile].join('/');
    if (cachedWalkOptions?.key === key && cachedWalkOptions.graph === graph) return cachedWalkOptions.options;
    const { starts, ends, landmark } = walkEndpoints(test);
    const direct = shortestWalk(starts, ends, test.profile, 'direct');
    const elevated = shortestWalk(starts, ends, test.profile, 'elevated');
    const endpoints = new Set([...starts, ...ends].map(point => point.node));
    let via = direct && publicStops(direct.points).length ? direct : null;
    let count = via ? publicStops(via.points).length : 0;
    if (direct) for (const stop of graph.nodes) {
      if (!stop.name || !publicStopTypes.has(stop.use) || endpoints.has(stop.node)) continue;
      const first = shortestWalk(starts, [stop], test.profile, 'direct');
      const last = shortestWalk([stop], ends, test.profile, 'direct');
      if (!first || !last) continue;
      const points = [...first.points, ...last.points.slice(1)];
      if (new Set(points.map(point => point.id)).size !== points.length) continue;
      const stops = publicStops(points).length;
      const length = first.length + last.length;
      if (stops < count || (stops === count && via && length >= via.length)) continue;
      count = stops;
      via = { points, length, raised: first.raised + last.raised, transfers: [...first.transfers, ...last.transfers],
        paths: Object.fromEntries(Object.keys(tiers).map(tier => [tier, first.paths[tier] + last.paths[tier]])) };
    }
    const options = { direct: formatWalk(direct, landmark), elevated: formatWalk(elevated, landmark), public: formatWalk(via, landmark) };
    if (direct && !via) options.public.message = 'No through route visits a named public or cultural stop.';
    cachedWalkOptions = { key, graph, options };
    return options;
  }

  function computeWalk(test = walk) {
    if (!test) return null;
    if (Object.hasOwn(walkPriorities, test.priority)) return walkOptions(test)[test.priority];
    const { starts, ends, landmark } = walkEndpoints(test);
    return formatWalk(shortestWalk(starts, ends, test.profile, 'profile'), landmark);
  }

  function formatWalk(result, landmark) {
    if (!result) return { message: 'No connected walk. Join the paths or attach the entrance to a connected junction.' };
    const points = [...result.points];
    const approach = landmark ? Math.hypot(meters(landmark.entrance, landmark.node), landmark.y - landmark.node.y) : 0;
    if (landmark) points.push({ ...landmark.entrance, y: landmark.y });
    const distance = result.length + approach;
    const direct = meters(points[0], points.at(-1));
    const detail = Object.entries(result.paths).filter(([, length]) => length > 0.01).map(([tier, length]) => tiers[tier].label + ' ' + Math.round(length) + ' m').join(' · ');
    const transitions = [...new Set(result.transfers)].map(kind => connectorKinds[kind]).join(', ');
    const detour = direct > 1 ? distance / direct : null;
    const stops = publicStops(result.points);
    return { points, stops, distance, detour, raised: result.raised, high: result.paths.high,
      message: Math.round(distance) + ' m walk' + (detour ? ' · ' + detour.toFixed(2) + '× straight-line distance' : '')
        + (detail ? ' · ' + detail : '') + (transitions ? ' · ' + transitions : '') + (landmark ? ' · ' + Math.round(approach) + ' m approach' : '')
        + (stops.length ? ' · Via ' + stops.map(stop => stop.name).join(', ') : '') };
  }

  function compareRouteOptions() {
    const options = walkOptions(walk);
    const directPath = options.direct.points?.map(point => point.id).join('/');
    const rows = Object.entries(walkPriorities).map(([id, label]) => {
      const result = options[id];
      const row = document.createElement('tr');
      const title = document.createElement('th');
      title.scope = 'row';
      const button = Object.assign(document.createElement('button'), { type: 'button', textContent: label });
      button.disabled = !result.points;
      button.setAttribute('aria-pressed', id === walk.priority);
      button.addEventListener('click', () => {
        walk = state.walk = { ...walk, priority: id };
        refresh(true);
      });
      title.append(button);
      row.append(title);
      const same = id !== 'direct' && result.points && result.points.map(point => point.id).join('/') === directPath;
      const values = result.points ? [same ? 'Same as direct' : Math.round(result.distance) + ' m', Math.round(result.raised) + ' m', result.stops.length]
        : ['—', '—', '—'];
      for (const value of values) {
        const item = document.createElement('td');
        item.textContent = value;
        row.append(item);
      }
      return row;
    });
    $('route-options-rows').replaceChildren(...rows);
    $('route-options-note').textContent = !directPath ? 'Join the paths or attach the building entrance to the network.' : !options.public.points
      ? 'Name a culture, public amenity, or green space junction on a through route to test a walk via it.' : 'Above grade counts path sections at least 2 m over the terrain.';
  }

  function compareWalks() {
    const comparison = $('walk-comparison');
    comparison.hidden = !walk;
    $('route-options').hidden = !walk;
    if (!walk) return;
    compareRouteOptions();
    const rows = [];
    for (const [profile, label] of Object.entries(profileLabels)) {
      const result = computeWalk({ ...walk, profile, priority: 'profile' });
      const row = document.createElement('tr');
      const title = document.createElement('th');
      title.scope = 'row';
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.setAttribute('aria-pressed', profile === walk.profile && (!walk.priority || walk.priority === 'profile'));
      button.addEventListener('click', () => {
        walk = state.walk = { ...walk, profile, priority: 'profile' };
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

  const solarActive = () => mode === 'development' && tool === 'sun';
  const solarUnits = () => state.solar.metric === 'daily' ? 'kWh/m²' : 'W/m²';
  const solarScale = () => state.solar.metric === 'daily' ? 8 : 1000;

  function updateSolarReadout() {
    $('sun-parcel').value = selected;
    const data = solarResults?.get(selected);
    $('sun-result').textContent = solarError || (!solarResults ? 'Calculating parcel exposure…' : !data ? 'Select a parcel to read its exposure.'
      : cells.get(selected).label + ' · ' + (state.solar.metric === 'daily'
        ? data.power.toFixed(2) + ' ' + solarUnits() + ' · ' + data.sunlit.toFixed(1) + ' h average direct sun'
        : Math.round(data.power) + ' ' + solarUnits() + ' · ' + Math.round(data.sunlit * 100) + '% sunlit'));
  }

  function drawSolarOverlay() {
    const layer = map.querySelector('[data-layer="solar"]');
    if (!layer) return;
    layer.replaceChildren();
    if (!state.solar.overlay || !solarResults) return;
    const shades = ['#454374', '#ce804b', '#ffde80'].map(color => new THREE.Color(color));
    const maximum = solarScale();
    for (const [id, { power }] of solarResults) {
      const t = Math.min(1, power / maximum) * 2;
      const band = Math.min(1, Math.floor(t));
      const color = shades[band].clone().lerp(shades[band + 1], t - band);
      layer.append(svg('path', { d: cellGraphics.get(id), fill: '#' + color.getHexString(), 'fill-rule': 'evenodd',
        'fill-opacity': .74, stroke: id === selected ? '#fff4dd' : 'none', 'stroke-width': 1.25, 'data-solar-cell': id,
        'data-solar-value': power.toFixed(4) }));
    }
  }

  function solarSamples() {
    return [...cells].map(([id, cell]) => {
      const [x0, z0, x1, z1] = cell.box;
      const width = x1 - x0, depth = z1 - z0;
      const columns = Math.min(22, Math.max(3, Math.round(Math.sqrt(72 * width / Math.max(.1, depth)))));
      const rows = Math.min(22, Math.max(3, Math.ceil(72 / columns)));
      const ground = displayedParks.get(id)?.elevation ?? ((x, z) => parcelGround(id, x, z, cell.y));
      const points = [];
      function add(x, z) {
        const dx = (ground(x - .2, z) - ground(x + .2, z)) / .4;
        const dz = (ground(x, z - .2) - ground(x, z + .2)) / .4;
        const length = Math.hypot(dx, 1, dz);
        points.push([x, ground(x, z), z, [dx / length, 1 / length, dz / length]]);
      }
      for (let i = 0; i < columns; i++) for (let j = 0; j < rows; j++) {
        const x = x0 + (i + .5) / columns * width, z = z0 + (j + .5) / rows * depth;
        if (cell.inCell(x, z)) add(x, z);
      }
      if (!points.length) add(cell.center.x, cell.center.z);
      return { id, points };
    });
  }

  let solarSent;
  function sendSolarRequest() {
    if (!solarActive() || solarBusy || solarSent === solarRequest) return;
    solarSent = solarRequest;
    const failure = () => {
      solarWorker?.terminate();
      solarWorker = undefined;
      solarModelSent = solarBusy = false;
      solarError = 'Parcel exposure could not be calculated. Change the time or date to retry.';
      updateSolarReadout();
    };
    try {
      if (!solarWorker) {
        solarWorker = openSolarWorker();
        solarWorker.onerror = failure;
        solarWorker.onmessage = ({ data }) => {
          solarBusy = false;
          if (data.error) { failure(); return; }
          if (data.request === solarRequest) {
            solarResults = new Map(data.results.map(item => [item.id, item]));
            updateSolarReadout();
            drawSolarOverlay();
          } else sendSolarRequest();
        };
      }
      const request = { request: solarRequest, settings: state.solar };
      if (!solarModelSent) {
        const visible = state.context3D;
        request.meshes = drawingSnapshot({ scope: 'site', layers: { terrain: true, network: visible.network, context: visible.context,
          massing: visible.massing, detail: visible.detail, study: visible.generated, landmarks: visible.generated } }).filter(mesh => mesh.indices?.length);
        request.parcels = solarSamples();
        solarModelSent = true;
      }
      solarBusy = true;
      solarWorker.postMessage(request);
    } catch {
      failure();
    }
  }

  function updateSolar() {
    if (!solarActive()) { view3D?.setSolar(null, false); return; }
    const settings = state.solar;
    const instant = calgaryInstant(settings.date, settings.minutes);
    const position = solarPosition(instant);
    const label = calgaryLabel(instant);
    $('sun-date').value = settings.date;
    $('sun-clock').value = label.slice(0, 5);
    $('sun-time').value = settings.minutes;
    $('sun-time').setAttribute('aria-valuetext', label);
    $('sun-local-time').textContent = label;
    $('sun-position').textContent = position.altitude.toFixed(1) + '° elevation · ' + position.azimuth.toFixed(1) + '° azimuth from north'
      + (position.altitude <= 0 ? ' · Below the horizon' : '');
    $('sun-metric').value = settings.metric;
    $('sun-surface').value = settings.surface;
    $('sun-shadows').checked = settings.shadows;
    $('sun-overlay').checked = settings.overlay;
    $('sun-legend').hidden = !settings.overlay;
    $('sun-legend-high').textContent = solarScale() + ' ' + solarUnits();
    view3D?.setSolar(position, settings.shadows);
    const key = [settings.date, settings.metric, settings.surface, settings.metric === 'instant' ? settings.minutes : ''].join('/');
    if (key !== solarKey) {
      solarKey = key;
      solarRequest++;
      solarResults = null;
      solarError = '';
    }
    if (solarSent !== solarRequest) {
      clearTimeout(solarTimer);
      solarTimer = setTimeout(sendSolarRequest, 100);
    }
    updateSolarReadout();
    drawSolarOverlay();
  }

  function draw() {
    if (journeysActive()) { drawJourneys(); return; }
    if (mode === 'drawing' && drawingTab === 'diagram') { drawPresentationPlan(); return; }
    const masterplan = mode !== 'drawing';
    clearPlan(masterplan ? 'masterplan' : null);
    const svgGroup = (name, attrs) => {
      if (!drawingLayer(name)) return null;
      const node = svg('g', { 'data-layer': name, ...attrs });
      map.append(node);
      return node;
    };
    patternDefinitions(map, svg, state.appearance);
    const showMapped = drawingLayer('guide');
    let network;
    if (masterplan) {
      if (drawingLayer('river')) appendPlanRiver(map);
      if (drawingLayer('cells')) appendPlanParcels(map, { editable: true });
      network = appendPlanNetwork(map, showMapped, drawingLayer('routes'), true);
    } else {
      svgGroup('river')?.append(svg('path', { d: riverBase, fill: '#c6d7d9' }));
      const guide = svgGroup('guide');
      if (guide) for (const [d, tier] of networkBase) guide.append(svg('path', { d, fill: planPaint(state.appearance, 'paths', tier), 'fill-rule': 'evenodd' }));
      const parcels = svgGroup('cells', { 'stroke-linejoin': 'round' });
      if (parcels) for (const [id, d] of cellGraphics) {
        parcels.append(svg('path', { d, fill: state.appearance.programs[cellUse(id)].color, 'fill-rule': 'evenodd',
          'fill-opacity': '.65', 'data-cell': id, 'data-program': cellUse(id) }));
      }
    }
    const parkColor = kind => masterplan ? planParkColors[kind] ?? parkPalette[kind] : parkPalette[kind];
    const fillProgram = (id, fallback = planMassColor) => masterplan ? planProgramFill(id, fallback) : planPaint(state.appearance, 'programs', cellUse(id));
    const massing = svgGroup('massing', { stroke: masterplan ? planMassEdge : '#483847', 'stroke-width': '.55' });
    if (massing) {
      const passageDrawings = svg('g', { 'pointer-events': 'none' });
      for (const [id, park] of displayedParks) {
        const parkBase = svg('path', { d: cellGraphics.get(id), fill: parkColor('grass'), 'fill-rule': 'evenodd',
          stroke: park.joined ? 'none' : masterplan ? '#cad5c5' : '#789360', 'stroke-width': .55,
          'data-cell': id, 'data-park': id });
        if (masterplan && drawingLayer('cells')) {
          parkBase.dataset.planParcelProgram = cellUse(id);
          paintPlanParcel(parkBase);
        }
        massing.append(parkBase);
        if (park.contours.length) massing.append(svg('path', { d: park.contours.map(line => 'M' + line.map(point =>
          point.map(value => value.toFixed(2)).join(',')).join('L')).join(''), fill: 'none', stroke: parkColor('relief'),
          'stroke-width': .46, 'stroke-linecap': 'round', 'pointer-events': 'none', 'data-park-relief': id }));
        for (const { kind, rings } of park.finishes) massing.append(svg('path', { d: ringPath(rings),
          fill: parkColor(kind), 'fill-rule': 'evenodd', stroke: kind === 'step' ? '#aaa698' : 'none', 'stroke-width': .12,
          'data-cell': id, 'data-park-surface': kind }));
        for (const item of park.features) {
          if (!parkLabels[item.kind]) continue;
          const feature = svg('path', { d: ringPath([parkFeatureRing(item)]), fill: parkColor(item.kind), stroke: masterplan ? '#809279' : '#69734f',
            'stroke-width': '.35', 'data-cell': id, 'data-park-feature': item.kind });
          feature.append(svg('title', {}, parkLabels[item.kind]));
          massing.append(feature);
        }
      }
      function drawTerrace(id, terrace) {
        const surface = svg('path', { d: massPath(terrace.rings), 'fill-rule': 'evenodd', fill: podiumPaving,
          ...(terrace.podiumRoof && { 'data-podium-roof-terrace': id }),
          stroke: '#b3a38e', 'stroke-width': .25, 'data-cell': id, [terrace.roof ? 'data-rooftop-terrace' : 'data-podium-terrace']: terrace.roof ? id : '' });
        if (terrace.roof) surface.append(svg('title', {}, terrace.beds.length ? 'Roof garden and paved walk' : 'Paved roof terrace'));
        massing.append(surface);
        for (const bed of terrace.beds) massing.append(svg('path', { d: massPath(bed), 'fill-rule': 'evenodd', fill: podiumPlants,
          stroke: terrace.roof ? '#aaa18e' : 'none', 'stroke-width': .25, 'data-cell': id,
          [terrace.roof ? 'data-rooftop-planting' : 'data-podium-planting']: terrace.roof ? id : '' }));
        for (const feature of terrace.features ?? []) {
          const table = feature.kind === 'patioTable';
          const seat = svg('path', { d: ringPath([parkFeatureRing(feature)]), fill: table ? parkPalette.table : parkPalette.bench,
            'data-cell': id, 'data-rooftop-seating': id, 'data-terrace-furniture': feature.kind });
          seat.append(svg('title', {}, table ? feature.shade ? 'Shaded patio table' : 'Patio table' : 'Terrace bench'));
          massing.append(seat);
        }
      }
      function drawPodium(id, { podiums, terraces, groundBeds, groundPaving = [], groundShadeBeds = [], posts, glazing, courtyard, bridges = [] }) {
        for (const bed of groundBeds) massing.append(svg('path', { d: massPath(bed), 'fill-rule': 'evenodd', fill: podiumGarden,
          stroke: '#56804e', 'stroke-width': .32, 'data-cell': id, 'data-podium-ground': id }));
        for (const paving of groundPaving) massing.append(svg('path', { d: massPath(paving), 'fill-rule': 'evenodd', fill: podiumPaving,
          stroke: arcadePaving, 'stroke-width': .32, 'data-cell': id, 'data-podium-apron': id }));
        for (const bed of groundShadeBeds) massing.append(svg('path', { d: massPath(bed), 'fill-rule': 'evenodd', fill: arcadePlanting,
          stroke: '#56804e', 'stroke-width': .32, 'data-cell': id, 'data-podium-shade-planting': id }));
        drawCourtyard(massing, id, courtyard);
        for (const slab of podiums) if (!slab.band || slab.openDeck) massing.append(svg('path', { d: massPath([slab.polygon, ...slab.holes]), 'fill-rule': 'evenodd',
          fill: slab.openDeck ? podiumPaving : podiumTone(masterplan ? planMassColor : state.appearance.programs[cellUse(id)].color, slab.tier), 'stroke-linejoin': 'round', 'stroke-width': '.45',
          'data-cell': id, 'data-podium-tier': slab.tier, ...(slab.bearingBridge && { 'data-podium-bearing-bridge': id }),
          ...(slab.podiumLink && { 'data-podium-link': id }), ...(slab.podiumInfill && { 'data-podium-infill': id }) }));
        for (const terrace of terraces) if (!terrace.roof) drawTerrace(id, terrace);
        for (const { a, b, tier, program, shopfront } of glazing) massing.append(svg('line', { x1: a.x, y1: a.z, x2: b.x, y2: b.z,
          stroke: '#64879e', 'stroke-width': .55, 'data-podium-glazing': id, 'data-podium-glazing-tier': tier,
          ...(shopfront && { 'data-podium-shopfront': id }),
          ...(program && { 'data-commercial-frontage': program }) }));
        for (const post of posts) if (post.tier === 0) massing.append(svg('polygon', { points: outline(post.polygon),
          fill: podiumPaving, stroke: '#78614d', 'stroke-width': .25, 'data-podium-post': id, 'data-column-storeys': post.levels }));
        for (const bridge of bridges) {
          const span = svg('path', { d: massPath([bridge.polygon, ...bridge.holes]), 'fill-rule': 'evenodd',
            fill: fillProgram(id), 'stroke-linejoin': 'round',
            'data-cell': id, 'data-podium-bridge': id, 'data-bridge-floor': bridge.floor, 'data-bridge-top-floor': bridge.topFloor });
          span.append(svg('title', {}, `${bridge.width.toFixed(1)} m wide × ${bridge.height.toFixed(2)} m high · Floors ${bridge.floor}–${bridge.topFloor} above podium`));
          massing.append(span);
        }
      }
      function drawPodiumPassage(id, passage) {
        if (!passage || masterplan && tool !== 'network') return;
        for (const walk of [passage, passage.branch].filter(Boolean)) {
          const line = svg('polyline', { points: outline(walk.points), fill: 'none', stroke: masterplan ? '#8e7d91' : '#ffe8b9', 'stroke-width': walk === passage ? 1.2 : .85,
            'stroke-dasharray': '2.5 1.4', 'stroke-linecap': 'round', 'pointer-events': 'none',
            [walk === passage ? 'data-podium-passage' : 'data-podium-branch']: id });
          line.append(svg('title', {}, passage.headroom.toFixed(1) + ' m clear beneath the podium'));
          passageDrawings.append(line);
        }
        for (const point of [passage.points[0], passage.points.at(-1), passage.branch?.points.at(-1)].filter(Boolean)) {
          if (!point.tier && !point.underpass && !point.connected) continue;
          passageDrawings.append(svg('circle', { cx: point.x, cy: point.z, r: 1.25, fill: '#ffe8b9', stroke: '#76583d',
            'stroke-width': .55, 'pointer-events': 'none', 'data-podium-landing': id }));
        }
      }
      for (const [id, forms] of displayed) {
        const platform = massingCache.get(id);
        const civic = platform.amenity;
        const style = state.appearance.programs[cellUse(id)];
        const civicPaint = style.color === parcelUses.amenities[1] && style.texture === 'solid' ? amenityMassColors[civic?.program] : null;
        drawPodium(id, platform);
        for (const form of forms) {
          const base = form.terraceBands?.[0]?.shape ?? form;
          const graphic = svg('path', { d: massPath([base.polygon, ...base.holes]), 'fill-rule': 'evenodd',
            fill: masterplan ? fillProgram(id) : civicPaint ?? fillProgram(id), 'stroke-linejoin': 'round', 'data-cell': id, 'data-mass': id,
            ...(form.block ? { 'data-block-faces': form.polygon.length + 2 } : {}),
            ...(form.podiumExtension && { 'data-podium-extension': id }),
            ...(civic && { 'data-amenity-type': civic.program }) });
          if (civic) graphic.append(svg('title', {}, amenityTypes[civic.program][0]));
          massing.append(graphic);
          for (const { shape } of form.terraceBands?.slice(1) ?? []) {
            massing.append(svg('path', { d: massPath([shape.polygon, ...shape.holes]), fill: 'none',
              stroke: masterplan ? planMassEdge : storeySlabTone(style.color), 'stroke-width': .35,
              'stroke-linejoin': 'round', 'pointer-events': 'none', 'data-massing-terrace': id }));
          }
        }
        for (const part of civic?.solids ?? []) {
          const graphic = svg('path', { d: massPath([part.polygon, ...part.holes]), fill: amenityFinishes[part.kind][0], 'fill-rule': 'evenodd',
            'stroke-linejoin': 'round', 'data-cell': id, 'data-amenity-part': part.kind, 'data-amenity-type': civic.program,
            ...(civic.variant && { 'data-transit-variant': civic.variant }) });
          graphic.append(svg('title', {}, civic.variant === 'station' ? 'Transit station' : civic.variant === 'stop' ? 'Transit stop' : amenityTypes[civic.program][0]));
          massing.append(graphic);
        }
        for (const terrace of platform.terraces) if (terrace.roof) drawTerrace(id, terrace);
        drawPodiumPassage(id, platform.passage);
      }
      for (const [id, config] of Object.entries(state.placed)) {
        const item = placementFor(id, config);
        drawPodium(id, item);
        massing.append(svg('path', { d: massPath(item.modelOutline), 'fill-rule': 'evenodd', fill: fillProgram(id),
          stroke: item.fit ? (masterplan ? planMassEdge : '#531f4b') : '#a2292d', 'stroke-width': 1.3, 'data-cell': id, 'data-placed-outline': id }));
        for (const terrace of item.terraces) if (terrace.roof) drawTerrace(id, terrace);
        if (item.plaza.length) massing.append(svg('polygon', { points: outline(item.plaza), fill: '#e4be7c', stroke: item.plazaFits ? '#8c683c' : '#a2292d', 'data-cell': id }));
        const target = item.node ?? item.pathEntry;
        if (target && drawingLayer('routes') && (!masterplan || tool === 'network')) {
          massing.append(svg('line', { x1: item.entrance.x, y1: item.entrance.z, x2: target.x, y2: target.z, stroke: '#625047', 'stroke-width': 1.2, 'stroke-dasharray': '2 2' }));
        }
        drawPodiumPassage(id, item.passage);
        massing.append(svg('circle', { cx: item.entrance.x, cy: item.entrance.z, r: 2.5, fill: '#fff9e8', stroke: '#6d3b4b' }));
        massing.append(svg('text', { x: item.x, y: item.z, 'text-anchor': 'middle', 'font-family': 'sans-serif', 'font-size': 5.5,
          fill: masterplan ? '#53475a' : 'white', stroke: masterplan ? 'white' : 'none', 'paint-order': 'stroke', 'pointer-events': 'none' }, item.label));
      }
      if (passageDrawings.childElementCount) {
        if (showMapped) {
          const [x, y, width, height] = frames.site;
          const mask = svg('mask', { id: 'podium-network-junctions', maskUnits: 'userSpaceOnUse', x, y, width, height });
          mask.append(svg('rect', { x, y, width, height, fill: '#fff', stroke: 'none' }));
          for (const [d] of networkBase) mask.append(svg('path', { d, fill: '#000', stroke: 'none', 'fill-rule': 'evenodd' }));
          map.querySelector('defs').append(mask);
          passageDrawings.setAttribute('mask', 'url(#podium-network-junctions)');
        }
        massing.append(passageDrawings);
      }
      if (casinoVisible()) {
        const study = svg('g', { 'pointer-events': 'none', 'aria-label': 'Temporary casino and cultural centre' });
        for (const [i, wing] of casino.wings.entries()) {
          study.append(svg('path', { d: ringPath(wing.plan), fill: masterplan ? planMassColor : casinoColors.shell, 'fill-rule': 'evenodd',
            stroke: masterplan ? planMassEdge : '#735063', 'stroke-width': '.8', 'data-casino-wing': i === 0 ? 'casino' : 'cultural-centre' }));
          for (const { kind, rings } of wing.details) study.append(svg('path', { d: ringPath(rings),
            fill: masterplan ? (kind === 'garden' ? parkColor('planting') : '#f3eff0') : casinoColors[kind], 'fill-rule': 'evenodd',
            stroke: masterplan ? planMassEdge : casinoColors.edge, 'stroke-width': '.34', 'data-casino-roof': kind }));
          if (!masterplan || tool === 'network') for (const { role, rings } of wing.portals) study.append(svg('path', { d: ringPath(rings),
            fill: planPaint(state.appearance, 'paths', pathRoles[role]), 'fill-opacity': '.48', 'fill-rule': 'evenodd',
            stroke: '#66465c', 'stroke-dasharray': '1.6 1.2', 'stroke-width': '.65' }));
        }
        study.append(svg('path', { d: ringPath(casino.bridgePlan), fill: masterplan ? planMassColor : casinoColors.shell, stroke: masterplan ? planMassEdge : '#735063',
          'stroke-width': '.75', 'data-casino-upper': '' }));
        if (!masterplan || tool === 'network') study.append(svg('polyline', { points: outline(casino.lower), fill: 'none', stroke: '#66465c',
          'stroke-width': '.88', 'stroke-dasharray': '2.4 1.4', 'data-casino-lower': '' }));
        massing.append(study);
      }
    }
    const overhead = svgGroup('merges', { 'stroke-linejoin': 'round' });
    if (overhead) for (const span of spans) {
      if (span.error) continue;
      overhead.append(svg('path', {
        d: massPath([span.polygon]), fill: fillProgram(span.config.a), 'fill-opacity': masterplan ? '.65' : '.42',
        stroke: '#4b2c4a', 'stroke-width': 1.15, 'stroke-dasharray': '3 2', 'data-overpath': span.config.a,
      }));
    }
    if (mode === 'development' && selected && tool === 'parcels' && parcelGrades.has(selected)) {
      const connections = svgGroup('grading', { 'pointer-events': 'none' });
      for (const entry of parcelGrades.get(selected).entries) {
        const dot = svg('circle', { cx: entry.x, cy: entry.z, r: 1.6, fill: '#f4d9a5', stroke: '#785336',
          'stroke-width': .5, 'data-grade-landing': entry.tier });
        dot.append(svg('title', {}, entry.lift.toFixed(1) + ' m above existing ground'));
        connections.append(dot);
      }
    }
    if (mode === 'development' ? selected && (tool === 'parcels' || tool === 'rules') : drawingLayer('envelopes')) {
      const envelopes = svgGroup('envelopes', { fill: 'none', stroke: '#44253f', 'stroke-width': 1.1,
        'stroke-dasharray': '3 2', 'pointer-events': 'none' });
      for (const id of mode === 'development' ? [selected] : displayed.keys()) {
        const envelope = displayed.has(id) ? massingCache.get(id)?.envelope : null;
        if (envelope?.length) envelopes?.append(svg('path', { d: massPath(envelope) }));
      }
    }
    if (solarActive()) {
      svgGroup('solar', { 'pointer-events': 'none', 'aria-hidden': 'true' });
      drawSolarOverlay();
    }
    const routes = svgGroup('routes', { fill: 'none', 'stroke-linecap': 'round' });
    if (routes) {
      for (const { a, b, tier, index } of graph.guides) {
        if (!graph.grounds[tier].visible) continue;
        const style = tiers[tier];
        if (masterplan) {
          const active = tool === 'network' && edgeSelection === index;
          if (active) {
            const ground = graph.grounds[tier];
            const height = (x, z) => groundLevel(ground, x, z, sample) + .35;
            const points = [[a.x,height(a.x,a.z),a.z],[b.x,height(b.x,b.z),b.z]];
            const { visible, hidden } = network.trace(points, 'route-' + index);
            if (visible) routes.append(planPath(visible, 'none', '#605273', 1.4));
            if (hidden) routes.append(svg('path', { d: hidden, ...planUnderpass, stroke: '#605273' }));
          }
          if (tool === 'network') routes.append(svg('line', { x1: a.x, y1: a.z, x2: b.x, y2: b.z, stroke: 'transparent',
            'stroke-width': Math.max(7, graph.grounds[tier].width), 'pointer-events': 'stroke', 'data-edge': index }));
          continue;
        }
        routes.append(svg('line', { x1: a.x, y1: a.z, x2: b.x, y2: b.z, stroke: planPaint(state.appearance, 'paths', tier),
          'stroke-width': graph.grounds[tier].width, 'stroke-opacity': '.22', 'pointer-events': 'none' }));
        routes.append(svg('line', { x1: a.x, y1: a.z, x2: b.x, y2: b.z, stroke: edgeSelection === index && mode === 'development' ? '#291524' : style.color,
          'stroke-width': edgeSelection === index && mode === 'development' ? style.width + 1.5 : style.width,
          'stroke-dasharray': style.dash ?? 'none', 'data-edge': index }));
      }
      if (!masterplan || tool === 'network') for (const connection of graph.connections.filter(link => !link.automatic)) {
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
    if (result?.points) {
      const test = svgGroup('test');
      if (network) {
        const path = network.trace(result.points.map(({ x, y, z }) => [x, y, z]));
        if (path.visible) test?.append(planPath(path.visible, 'none', '#a4702e', 1.7));
        if (path.hidden) test?.append(svg('path', { d: path.hidden, ...planUnderpass, stroke: '#a4702e' }));
      } else test?.append(svg('polyline', { points: outline(result.points), fill: 'none', stroke: '#dc951c', 'stroke-width': 3.4, 'stroke-linejoin': 'round', 'stroke-dasharray': '4 2' }));
      for (const stop of result.stops) test?.append(svg('circle', { cx: stop.x, cy: stop.z, r: 4.6, fill: 'none', stroke: '#944320',
        'stroke-width': 1.4, 'data-walk-stop': stop.node, 'pointer-events': 'none' }));
    }
    if (routes) {
      const drawn = new Set();
      for (const node of graph.nodes) {
        if (!graph.grounds[node.tier].visible) continue;
        const signature = node.node + '/' + XY(node);
        if (drawn.has(signature)) continue;
        drawn.add(signature);
        routes.append(svg('circle', { cx: node.x, cy: node.z, r: tail === node.node ? 4.4 : 2.8, fill: destinationUses[node.use]?.[1] ?? '#fffdfa', stroke: '#403243', 'stroke-width': '.8', 'data-node': node.node }));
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
    if (notes) appendPlanNotes(notes);
    if (masterplan && selected && cellGraphics.has(selected)) for (const cell of selectionCells(selected)) {
        const mark = planPath(cellGraphics.get(cell.id), 'none', '#69547e', cell.id === selected ? 1.8 : 1.15);
        mark.setAttribute('pointer-events', 'none');
        mark.setAttribute('data-parcel-selection', cell.id);
        map.append(mark);
      }
    if (mode === 'building') drawBuildingSite();
    if (physicalActive()) drawPhysicalCrop();
  }

  let journeyNetwork, studyArea, journeyRoutes = {}, journeyParcels = [], journeyDesignRevision;
  const walkingNetwork = () => journeyNetwork ??= mapJourneys(decks, (partition.roamingTracks ?? [])
    .map(track => track.map(([x, z]) => [x, samplePath(x, z, 0), z])), sample);
  let circlingJourney = false, journeyDraft = null, activeJourneyPause = null;
  let journeyRouteDraft = null, journeyRouteUndo = [], journeySketchMessage = '', addingJourney = false;
  let journeyFrames = new WeakMap(), unavailableJourneyRenders = new WeakSet(), journeyRenderRequest = 0, backgroundSceneJob;
  let playback, playbackFrame = 0;
  let projectJourneyHost;
  const journeysActive = () => Boolean(projectJourneyHost) || mode === 'development' && tool === 'journeys';
  const activeJourneyArea = () => state.journeys.areas.find(area => area.id === state.journeys.focus);
  const drawingJourneyArea = () => circlingJourney || Boolean(journeyDraft);
  const drawingJourneyRoute = () => journeyRouteDraft !== null;
  const journeyMapLocked = () => journeysActive() && !drawingJourneyArea() && !drawingJourneyRoute();
  const shownJourneys = () => Object.entries(journeyRoutes).filter(([person, route]) => route && (state.journeys.compare || person === state.journeys.person));

  function parcelJourneyStops(area, updateEditor = true) {
    const minX = Math.min(...area.ring.map(p => p.x)), maxX = Math.max(...area.ring.map(p => p.x));
    const minZ = Math.min(...area.ring.map(p => p.z)), maxZ = Math.max(...area.ring.map(p => p.z));
    const inArea = p => inJourneyArea(p, area.ring);
    const blockedCells = new Set(casinoVisible() ? casino.cells : []);
    const obstacles = new Map();
    for (const [id, cell] of cells) {
      if (cell.box[2] < minX || cell.box[0] > maxX || cell.box[3] < minZ || cell.box[1] > maxZ) continue;
      const owner = buildingOwner(id);
      const placed = owner && placementFor(owner, state.placed[owner]);
      const generated = displayed.has(id) && massingCache.get(id);
      const water = displayedParks.get(id)?.finishes.filter(finish => finish.kind === 'pond') ?? [];
      obstacles.set(id, [...(generated?.masses ?? []), ...(generated?.groundOccupied ?? []).map(shape => ({ ...shape, holes: shape.holes ?? [] })),
        ...(placed?.modelOutline.map(polygon => ({ ...placed, polygon, holes: [] })) ?? []),
        ...water.map(({ rings }) => ({ polygon: rings[0].map(([x, z]) => ({ x, z })), holes: [], grounded: true, top: Infinity }))]);
    }
    function clear(x, y, z) {
      const deckClear = groundContext.decksAt(x, z).every(deck => deck.y <= y + .13 || deck.bottom >= y + 2.1);
      return deckClear && localCells(x, z).every(([id, cell]) => !cell.inCell(x, z) || !blockedCells.has(id)
        && !(obstacles.get(id) ?? []).some(shape => (shape.grounded || shape.y < y + 1.9)
          && (shape.top ?? shape.y + shape.height) > y + .12 && insideFootprint(x, z, shape)));
    }
    const parcels = [];
    for (const [id] of obstacles) {
      const cell = cells.get(id), park = displayedParks.get(id);
      const passage = residentCommunity(id) && displayed.has(id) && massingCache.get(id)?.passage;
      const passagePoints = (passage?.points ?? []).filter(point => cell.inCell(point.x, point.z));
      const probes = [...(park?.walk ?? []), ...passagePoints, cell.center];
      for (const ring of cell.rings) for (const [i, [x, z]] of ring.entries()) {
        const [bx, bz] = ring[(i + 1) % ring.length];
        const dx = bx - x, dz = bz - z, length = Math.hypot(dx, dz);
        if (length < .1) continue;
        const steps = Math.ceil(length / 5);
        for (let j = 0; j < steps; j++) {
          const t = (j + .5) / steps;
          for (const inset of [1.75, -1.75, 3.6, -3.6]) {
            probes.push({ x: x + dx * t - dz / length * inset, z: z + dz * t + dx / length * inset });
          }
        }
      }
      if (!probes.some(inArea) && !area.ring.some(p => cell.inCell(p.x, p.z))) continue;
      const parcel = { id, label: cell.label, green: Boolean(park) || cellUse(id) === 'public',
        commercial: cellUse(id) === 'commercial', river: nearRiver.get(id) ?? 0, points: [],
        feature: park?.journeyEvent, walkway: park?.walk ?? [] };
      for (const point of probes) {
        const { x, z } = point;
        if (!inArea(point) || !cell.inCell(x, z)) continue;
        const y = point.y ?? designGround(x, z, cell.y) + .06;
        const probes = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];
        if (probes.every(([dx, dz]) => cell.inCell(x + dx, z + dz) && clear(x + dx, y, z + dz))) {
          parcel.points.push({ x, y, z, tier: 'access', groundOffset: 0,
            ...(passagePoints.includes(point) && { setting: 'community-passage' }) });
        }
      }
      parcels.push(parcel);
    }
    function approach(entry, target, parcel) {
      const length = meters(entry, target), count = Math.max(2, Math.ceil(length / .65));
      const points = [];
      let prev = entry;
      for (let i = 1; i <= count; i++) {
        const t = i / count, x = entry.x + (target.x - entry.x) * t, z = entry.z + (target.z - entry.z) * t;
        if (!inArea({ x, z })) return null;
        const y = i === count ? target.y : designGround(x, z, undefined) + .06;
        if (!Number.isFinite(y) || Math.abs(y - prev.y) > .15 + length / count * .30 || !clear(x, y, z)) return null;
        const point = i === count ? { ...target, tier: 'access', groundOffset: 0 } : { x, y, z, tier: 'access', groundOffset: 0 };
        points.push(point);
        prev = point;
      }
      return points;
    }
    function communityDoor(target, parcel) {
      let nearest, distance = 4;
      for (const form of obstacles.get(parcel.id) ?? []) {
        const top = form.top ?? form.y + form.height;
        if (!form.grounded || !Number.isFinite(top) || top < target.y + 2.5) continue;
        for (const [i, a] of form.polygon.entries()) {
          const b = form.polygon[(i + 1) % form.polygon.length], length = meters(a, b);
          if (length < 2.2) continue;
          const dx = (b.x - a.x) / length, dz = (b.z - a.z) / length;
          const along = (target.x - a.x) * dx + (target.z - a.z) * dz;
          if (along < 1.1 || along > length - 1.1) continue;
          const x = a.x + dx * along, z = a.z + dz * along, gap = meters(target, { x, z });
          if (gap < .65 || gap >= distance) continue;
          const y = designGround(x, z, target.y);
          if (Math.abs(y - target.y) > .65) continue;
          const heading = Math.atan2(z - target.z, x - target.x);
          const outside = { x: x - Math.cos(heading) * .055, z: z - Math.sin(heading) * .055 };
          if (!clear(outside.x, y + .07, outside.z)) continue;
          nearest = { ...outside, y, angle: Math.atan2(dz, dx), heading };
          distance = gap;
        }
      }
      return nearest;
    }
    function locate(staging, assigned, ideal, nodes, reach = 40) {
      const needGreen = ['newspaper', 'duck-pond', 'playground'].includes(staging);
      const options = [];
      for (const parcel of parcels) {
        if (assigned ? parcel.id !== assigned : meters(cells.get(parcel.id).center, ideal) > 85) continue;
        const preference = (needGreen && !parcel.green ? 22 : 0) + (staging === 'podium-shops' && !parcel.commercial ? 18 : 0)
          + (staging === 'river-selfie' ? 25 * (1 - parcel.river) : 0);
        const feature = (staging === 'newspaper' && parcel.feature?.setting === 'reading-bench'
          || staging === 'duck-pond' && parcel.feature?.setting === 'park-pond'
          || staging === 'playground' && parcel.feature?.setting === 'park-playground') && parcel.feature;
        if (staging === 'playground' && !feature) continue;
        const isCommunity = assigned && residentCommunity(parcel.id) && staging === 'community-visit';
        for (const raw of feature ? [feature] : parcel.points) {
          const door = isCommunity && communityDoor(raw, parcel);
          const target = door ? { ...raw, door, heading: door.heading } : raw;
          const fromIdeal = meters(target, ideal);
          if (!assigned && fromIdeal > 42) continue;
          for (const [entry, node] of nodes.entries()) {
            const length = meters(node, target);
            if (length < .03 || length > Math.min(reach, feature ? 40 : 25) || Math.abs(node.y - target.y) > .50 + length * .30) continue;
            const frontage = isCommunity && target.setting !== 'community-passage'
              ? 20 + meters(target, cells.get(parcel.id).center) * .6 : 0;
            options.push({ entry, target, parcel, score: length + (assigned ? .03 : .72) * fromIdeal + preference + frontage - (door ? 12 : 0) });
          }
        }
      }
      options.sort((a, b) => a.score - b.score);
      for (const { entry, target, parcel } of options) {
        const path = approach(nodes[entry], target, parcel);
        if (!path) continue;
        return { parcel: parcel.id, entry, approach: path };
      }
      if (assigned) {
        const parcel = parcels.find(item => item.id === assigned);
        if (parcel?.feature && options.some(option => option.target === parcel.feature) && parcel.walkway.length) {
          const end = parcel.walkway.reduce((best, point, index) => meters(point, parcel.feature) < meters(parcel.walkway[best], parcel.feature) ? index : best, 0);
          const landing = approach(parcel.walkway[end], parcel.feature, parcel);
          if (!landing) return null;
          for (const [i, point] of parcel.walkway.entries()) {
            const entry = nodes.reduce((best, node, index) => meters(node, point) < meters(nodes[best], point) ? index : best, 0);
            if (meters(nodes[entry], point) > 14) continue;
            const access = approach(nodes[entry], point, parcel);
            if (!access) continue;
            const walk = parcel.walkway.slice(Math.min(i, end), Math.max(i, end) + 1);
            if (i > end) walk.reverse();
            if (walk.every(point => inArea(point) && clear(point.x, point.y, point.z))
              && [nodes[entry], ...access, ...walk.slice(1), ...landing].reduce((length, point, j, all) =>
                length + (j ? meters(point, all[j - 1]) : 0), 0) <= reach * 1.6) {
              return { parcel: parcel.id, entry, approach: [...access, ...walk.slice(1).map(point => ({ ...point, tier: 'access', groundOffset: 0 })), ...landing] };
            }
          }
        }
      }
      return null;
    }
    if (updateEditor) journeyParcels = parcels.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
    return locate;
  }

  function journeyAreaRoutes(area, paths = area.paths) {
    return journeysInArea(walkingNetwork(), area.ring, { stops: area.stops, locate: parcelJourneyStops(area), areaId: area.id, paths });
  }

  function endJourneyPlayback() {
    cancelAnimationFrame(playbackFrame);
    playbackFrame = 0;
    playback?.marker.remove();
    playback?.viewport?.endJourney();
    playback = null;
    $('journey-playback').hidden = true;
    $('journey-moments').hidden = false;
    $('journey-moments-heading').textContent = 'Perspective moments';
    $('journey-follow').textContent = 'Follow in 3D';
  }

  async function startJourneyPlayback(playing = true) {
    const person = state.journeys.person, route = journeyRoutes[person];
    if (!route || drawingJourneyArea() || drawingJourneyRoute()) return;
    endJourneyPlayback();
    ++journeyRenderRequest;
    const marker = svg('g', { 'data-journey-playhead': person, 'pointer-events': 'none', 'aria-hidden': 'true' });
    marker.append(svg('circle', { r: 10, fill: '#fff', stroke: '#fff', 'stroke-width': 3 }),
      svg('circle', { r: 8.5, fill: 'currentColor', stroke: 'currentColor', 'stroke-width': 2 }),
      svg('path', { d: 'M5 0L-3-4V4Z', fill: '#fff' }));
    const session = playback = { route, person, marker, time: 0, playing: false };
    $('journey-moments-heading').textContent = 'Follow the journey';
    $('journey-follow').textContent = 'Back to moments';
    $('journey-moments').hidden = true;
    $('journey-render-status').textContent = 'Preparing the 3D site…';
    try {
      const viewport = await prepareRenderViewport();
      if (session !== playback) return;
      if (!viewport) throw new Error('3D site unavailable');
      session.viewport = viewport;
      $('journey-playback').hidden = false;
      $('journey-render-status').textContent = '';
      $('journey-time').max = route.duration;
      options($('journey-event-seek'), route.moments.map(moment => [String(moment.start),
        moment.activity + (moment.parcel ? ' · ' + cells.get(moment.parcel).label : '')]), 'Choose an event');
      $('journey-event-seek').value = '';
      $('journey-event-seek').disabled = !route.moments.length;
      map.append(marker);
      viewport.followJourney($('journey-3d-stage'), person, route.moments);
      setJourneyPlaying(playing);
    } catch (error) {
      if (session !== playback) return;
      console.error(error);
      endJourneyPlayback();
      updateJourneyPresentation();
      $('journey-render-status').textContent = 'The 3D journey could not start. Try Follow in 3D again.';
    }
  }

  function updateJourneyMarker(pose, overhead) {
    const { marker } = playback;
    const scale = map.viewBox.baseVal.width / Math.max(100, map.clientWidth);
    marker.setAttribute('transform', `translate(${pose.x} ${pose.z}) scale(${scale}) rotate(${pose.angle * 180 / Math.PI})`);
    marker.setAttribute('color', routeColors[pose.tier]);
    if (pose.parcel) marker.dataset.parcel = pose.parcel;
    else delete marker.dataset.parcel;
    updateJourneyParcelOutline(pose.parcel);
    marker.querySelector('circle:nth-child(2)').setAttribute('stroke-dasharray', overhead ? '4 3' : 'none');
    marker.querySelector('circle:nth-child(2)').setAttribute('fill', overhead ? '#fff' : 'currentColor');
    marker.lastElementChild.setAttribute('fill', overhead ? 'currentColor' : '#fff');
  }

  const journeyClock = seconds => Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');

  function showJourneyPose(delta = 0, snapCamera = false) {
    if (!playback?.viewport) return;
    const { route, time, viewport, playing } = playback;
    const pose = journeyPose(route, time);
    if (pose.walking && pose.parcel && !cells.get(pose.parcel)?.inCell(pose.x, pose.z)) {
      pose.parcel = undefined;
      pose.moment = undefined;
    }
    const plan = presentationNetwork(true, false);
    const overhead = plan.decksAbove(pose.x, pose.y, pose.z).sort((a, b) => a.y - b.y)[0];
    const ceiling = (x, y, z) => Math.min(...plan.decksAbove(x, y, z).map(deck => deck.y - state.appearance.paths[deck.tier].thickness));
    // Look across several metres of the route so short segments do not steer the camera.
    const behind = journeyPointAtDistance(route, pose.distance - 3), ahead = journeyPointAtDistance(route, pose.distance + 3.5);
    const bearing = Math.hypot(ahead.x - behind.x, ahead.z - behind.z) > .5
      ? Math.atan2(ahead.z - behind.z, ahead.x - behind.x) : pose.angle;
    const trail = 3.35;
    const anchor = { x: 0, y: 0, z: 0 };
    for (const [offset, weight] of [[-1.5, .25], [0, .5], [1.5, .25]]) {
      const distance = pose.distance - trail + offset;
      const point = journeyPointAtDistance(route, distance);
      const approach = Math.max(0, -distance);
      anchor.x += (point.x - Math.cos(bearing) * approach) * weight;
      anchor.y += point.y * weight;
      anchor.z += (point.z - Math.sin(bearing) * approach) * weight;
    }
    viewport.moveJourney({ ...pose, walking: playing && pose.walking }, anchor, bearing, ceiling, { delta, ahead, snapCamera });
    updateJourneyMarker(pose, overhead);
    const label = $('journey-location');
    label.toggleAttribute('data-underpass', Boolean(overhead));
    const location = [pose.moment && cells.get(pose.parcel)?.label, pose.moment, journeyPathLabels[pose.tier],
      overhead && 'Under ' + journeyPathLabels[overhead.tier].toLowerCase() + ' deck'].filter(Boolean).join(' · ');
    if (label.textContent !== location) label.textContent = location;
    label.style.setProperty('--journey-tier', routeColors[pose.tier]);
    $('journey-time').value = time;
    const clock = journeyClock(time) + ' / ' + journeyClock(route.duration);
    $('journey-time').setAttribute('aria-valuetext', clock);
    $('journey-clock').textContent = clock;
  }

  function setJourneyPlaying(playing, snapCamera = false) {
    if (!playback?.viewport) return;
    cancelAnimationFrame(playbackFrame);
    playback.playing = playing;
    playback.latest = 0;
    if (playing && playback.time >= playback.route.duration) {
      playback.time = 0;
      snapCamera = true;
    }
    $('journey-play').textContent = playing ? 'Pause' : playback.time >= playback.route.duration ? 'Replay' : 'Play';
    showJourneyPose(0, snapCamera);
    playbackFrame = playing ? requestAnimationFrame(stepJourneyPlayback) : 0;
  }

  function stepJourneyPlayback(now) {
    if (!playback?.playing) return;
    const delta = playback.latest ? Math.min(.14, (now - playback.latest) / 1000) : 0;
    playback.latest = now;
    playback.time = Math.min(playback.route.duration, playback.time + delta * Number($('journey-speed').value));
    showJourneyPose(delta);
    if (playback.time >= playback.route.duration) setJourneyPlaying(false);
    else playbackFrame = requestAnimationFrame(stepJourneyPlayback);
  }

  function updateJourneys() {
    if (!journeysActive()) return;
    const focus = activeJourneyArea();
    if (focus !== studyArea || journeyDesignRevision !== modelRevision) {
      studyArea = focus;
      journeyDesignRevision = modelRevision;
      activeJourneyPause = null;
      if (focus) {
        journeyRoutes = journeyAreaRoutes(focus);
      } else {
        journeyRoutes = {};
        journeyParcels = [];
      }
    }

    const person = state.journeys.person, profile = journeyPeople[person], route = journeyRoutes[person];
    for (const item of $('journey-people').children) item.setAttribute('aria-pressed', item.dataset.person === person);
    $('journey-compare').checked = state.journeys.compare;
    $('journey-title').textContent = profile.label;
    $('journey-convergence').textContent = profile.convergence ?? '';
    $('journey-description').textContent = profile.description;
    $('journey-preference').textContent = profile.preference;
    $('journey-summary').textContent = route
      ? [focus.paths?.[person] && 'Drawn path', Math.round(route.distance) + ' m of walking', (route.walkSeconds / 60).toFixed(1) + ' min walking',
        route.dwell + ' s pausing', route.unreached?.length && route.unreached.length + (route.unreached.length === 1 ? ' event off route' : ' events off route')]
        .filter(Boolean).join(' · ')
      : focus?.paths?.[person] ? 'The drawn path needs a continuous network connection. Edit the path to connect it.'
        : focus ? 'No walkable network crosses this focus area.' : '';
    const mapped = Object.values(route?.pathDistances ?? {}).reduce((sum, length) => sum + length, 0);
    $('journey-path-use').hidden = !mapped;
    if (mapped) {
      const shares = Object.entries(route.pathDistances).map(([tier, length]) => journeyPathLabels[tier] + ' ' + Math.round(length / mapped * 100) + '%');
      if (route.surveyed && profile.groundCost) shares.push(Math.round(route.nearGround / route.surveyed * 100) + '% within 1 m of terrain where surveyed');
      $('journey-path-use').textContent = ['Mapped path mix', ...shares].join(' · ');
    }
    options($('journey-focus'), state.journeys.areas.map(area => [area.id, area.name]), 'Choose a focus area');
    $('journey-focus').value = focus?.id ?? '';
    $('journey-area-actions').hidden = !focus;
    $('journey-remove-area').hidden = focus?.id === residentJourneyArea;
    $('journey-resident-route').hidden = person !== 'elder' || focus?.id === residentJourneyArea
      || !state.journeys.areas.some(area => area.id === residentJourneyArea);
    $('journey-area-routes').replaceChildren(...Object.entries(journeyPeople).map(([id, style]) => {
      const item = document.createElement('li'), line = document.createElement('i');
      line.style.setProperty('--route-color', style.color);
      line.setAttribute('aria-hidden', 'true');
      const name = Object.assign(document.createElement('span'), { textContent: style.label });
      const length = Object.assign(document.createElement('span'), { textContent: Math.round(journeyRoutes[id]?.distance ?? 0) + ' m' });
      item.append(line, name, length);
      return item;
    }));
    updateJourneyFocusControls();
    updateJourneyStops();
    updateJourneyPresentation();
  }

  function updateJourneyFocusControls() {
    const focus = activeJourneyArea();
    $('journey-frame-area').disabled = !focus;
    $('journey-focus-status').textContent = circlingJourney ? 'Drag a loop around the mapped paths.' : journeyDraft ? 'Name the outlined area to save it.'
      : !focus ? 'Circle part of the network to study.' : '';
    const selecting = drawingJourneyArea() || drawingJourneyRoute() || !focus;
    const route = journeyRoutes[state.journeys.person];
    $('journey-sheet').toggleAttribute('data-selecting', selecting);
    $('journey-fullscreen').disabled = selecting;
    $('journey-board').disabled = selecting || !(journeyFrames.has(route) || unavailableJourneyRenders.has(route));
    updateJourneySketchControls();
  }

  function updateJourneyStops() {
    const area = activeJourneyArea();
    if (!area) return;
    const person = state.journeys.person, route = journeyRoutes[person], event = $('journey-event');
    options(event, journeyEvents(person, area.id).map(moment => [moment.staging, moment.activity]));
    const staging = event.value, assigned = area.stops?.[person]?.[staging];
    const stop = route?.moments.find(moment => moment.staging === staging);
    const label = id => cells.get(id)?.label ?? 'Previously selected parcel';
    const choosingPlayground = staging === 'playground';
    const choices = journeyParcels.filter(({ id }) => !choosingPlayground || playgroundParcel(id)).map(({ id, label }) => [id, label]);
    if (assigned && !choices.some(([id]) => id === assigned)) choices.push([assigned, label(assigned)]);
    options($('journey-event-parcel'), choices, 'Automatic parcel');
    $('journey-event-parcel').value = assigned ?? '';
    $('journey-event-status').textContent = choosingPlayground && !assigned && !stop ? 'Choose a greenspace parcel to build the playground.'
      : choosingPlayground && assigned && displayedParks.get(assigned)?.journeyEvent?.setting !== 'park-playground'
        ? label(assigned) + ' has no clear space for playground equipment. Choose another greenspace.'
      : assigned && !stop
      ? area.paths?.[person] ? 'The drawn path has no nearby walking approach to ' + label(assigned) + '. Edit the path to visit this event.'
        : label(assigned) + ' has no clear walking approach in this focus area. Choose a different parcel or expand the area.'
      : stop?.parcel ? 'Scheduled at ' + label(stop.parcel) + (choosingPlayground ? ' · Playground' : '') + '.'
        : stop ? area.paths?.[person] ? 'This event is scheduled on the drawn path.'
          : 'No nearby parcel has a clear approach. This event is on the network.' : 'A connected walking route is needed to place this event.';
  }

  function layoutJourneys() {
    const active = journeysActive(), stage = $('plan-stage');
    $('journey-page').hidden = !active;
    $('plan-workspace').hidden = active;
    document.body.classList.toggle('journey-layout', active);
    if (active && stage.parentNode !== $('journey-map-slot')) $('journey-map-slot').append(stage);
    if (!active && stage.parentNode === $('journey-map-slot')) $('view-notice').after(stage);
  }

  function mountProjectJourneys(host) {
    const page = $('journey-page'), home = page.parentNode, nextSection = page.nextSibling;
    const previousFrame = frame, planWasHidden = $('plan-stage').hidden;
    const focusControls = $('journeys-panel'), focusWasHidden = focusControls.hidden;
    projectJourneyHost = host;
    host.append(page);
    focusControls.hidden = false;
    if (!activeJourneyArea() && state.journeys.areas.some(area => area.id === residentJourneyArea)) {
      state.journeys.focus = residentJourneyArea;
    }
    layoutJourneys();
    $('plan-stage').hidden = false;
    updateJourneys();
    if (activeJourneyArea()) frameJourneyArea();
    else draw();
    return () => {
      if (playback) endJourneyPlayback();
      projectJourneyHost = null;
      home.insertBefore(page, nextSection);
      focusControls.hidden = focusWasHidden;
      layoutJourneys();
      updateJourneyPresentation();
      if (!journeysActive()) {
        frame = previousFrame;
        updateFrame();
        $('plan-stage').hidden = planWasHidden;
      }
      draw();
    };
  }

  function updateJourneyPresentation() {
    const request = ++journeyRenderRequest;
    const active = journeysActive();
    $('journey-diagram-bar').hidden = !active;
    $('readout').hidden = active;
    $('model-view').hidden = active || mode === 'drawing';
    const focus = activeJourneyArea();
    $('journey-presentation').hidden = !active || !focus;
    if (!active || !focus) {
      if (playback) endJourneyPlayback();
      $('journey-focus-name').textContent = '';
      $('journey-diagram-legend').replaceChildren();
      $('journey-moments').replaceChildren();
      $('journey-board').disabled = true;
      return;
    }
    const person = state.journeys.person, profile = journeyPeople[person], route = journeyRoutes[person];
    const routes = shownJourneys();
    if (drawingJourneyRoute()) return;
    const legendItem = ({ label, color, type }) => {
      const item = document.createElement('li'), swatch = document.createElement('i');
      swatch.style.setProperty('--route-color', color);
      swatch.dataset.symbol = type;
      item.append(swatch, label);
      return item;
    };
    $('journey-focus-name').textContent = focus.name;
    $('journey-diagram-legend').replaceChildren(...journeyLegend(routes, person).map(legendItem));
    $('journey-follow').disabled = !route;
    if (playback && route) {
      if (playback.route !== route || playback.person !== person) void startJourneyPlayback(playback.playing);
      return;
    }
    if (playback) endJourneyPlayback();
    const frames = journeyFrames.get(route);
    $('journey-moments').style.setProperty('--journey-moment-count', route?.moments.length || 1);
    const containers = (route?.moments ?? []).map((moment, i) => {
      const button = document.createElement('button'), image = document.createElement('span'), caption = document.createElement('span');
      const badge = document.createElement('b'), title = document.createElement('strong'), duration = document.createElement('small');
      button.type = 'button';
      button.setAttribute('aria-pressed', String(i === activeJourneyPause));
      button.style.setProperty('--route-color', profile.color);
      image.className = 'journey-moment-image';
      if (frames) image.append(frames[i].image);
      caption.className = 'journey-moment-caption';
      badge.textContent = String(moment.order ?? i + 1);
      title.textContent = moment.activity;
      duration.textContent = moment.description ?? (moment.seconds ? moment.seconds + ' s pause' : 'Walking moment');
      const location = Object.assign(document.createElement('small'), {
        textContent: cells.get(moment.parcel)?.label ?? 'On the network', className: 'journey-moment-parcel',
      });
      caption.append(badge, title, location, duration);
      button.append(image, caption);
      button.addEventListener('click', () => {
        activeJourneyPause = activeJourneyPause === i ? null : i;
        for (const [index, card] of [...$('journey-moments').children].entries()) card.setAttribute('aria-pressed', String(index === activeJourneyPause));
        map.querySelector('[data-layer="journeys"]')?.replaceWith(areaCirculation(focus, shownJourneys(), person, activeJourneyPause,
          presentationNetwork(true, false).trace, parcel => cells.get(parcel)?.label));
        updateJourneyParcelOutline(activeJourneyPause === null ? null : moment.parcel);
      });
      return { button, image };
    });
    $('journey-moments').replaceChildren(...containers.map(({ button }) => button));
    const status = $('journey-render-status');
    status.textContent = frames ? '' : route ? 'Preparing perspectives…' : 'Circle an area that crosses the mapped paths to see perspectives.';
    if (!frames && route) void renderMoments();

    async function renderMoments() {
      const result = [];
      await yieldToBrowser();
      if (request !== journeyRenderRequest) return;
      try {
        const setting = route.moments.some(moment => moment.staging) ? {
          ring: focus.ring,
          ground(x, z, y) {
            const grade = designGround(x, z, y), deck = deckGrade(x, z);
            return deck !== undefined && Math.abs(deck - y) < Math.abs(grade - y) ? deck : grade;
          },
          riverView(point) {
            riverTriangles ??= riverObjects.flatMap(trianglesOf);
            riverElevation ??= terrainSampler({ objects: riverObjects.map(object => ({ ...object, group: 'terrain' })) });
            return riverViewpoint(point, focus.ring, riverTriangles, riverElevation, designGround);
          },
          openGround(x, z, staging) {
            if (onPath(x, z)) return null;
            const hit = localCells(x, z).find(([id, cell]) => cell.inCell(x, z) && !buildingOwner(id)
              && !(casinoVisible() && casino.cells.includes(id)) && !displayed.get(id)?.length
              && !['pool', 'transit'].includes(displayed.has(id) && massingCache.get(id)?.amenity?.program));
            if (!hit) return null;
            const [id, cell] = hit;
            const y = designGround(x, z, cell.y);
            if ((person === 'elder' || staging === 'directions') && (deckGrade(x, z) ?? -Infinity) >= y - .20) return null;
            return { y, green: displayedParks.has(id) || cellUse(id) === 'public' };
          },
        } : undefined;
        for (const [i, moment] of route.moments.entries()) {
          await yieldToBrowser();
          if (request !== journeyRenderRequest) return;
          const image = await perspectiveMoment(prepareRenderViewport, moment, person, setting);
          if (request !== journeyRenderRequest) return;
          image.setAttribute('role', 'img');
          image.setAttribute('data-style', 'architectural-render');
          const parcelLabel = cells.get(moment.parcel)?.label;
          image.setAttribute('aria-label', moment.activity + ' at ' + (parcelLabel ?? focus.name));
          result.push({ image, moment: { ...moment, parcelLabel } });
          containers[i].image.append(image);
        }
        journeyFrames.set(route, result);
        updateJourneyFocusControls();
        status.textContent = '';
      } catch (error) {
        console.error(error);
        if (request !== journeyRenderRequest) return;
        status.textContent = 'The perspectives could not be rendered. You can still download the plan.';
        unavailableJourneyRenders.add(route);
        updateJourneyFocusControls();
      }
    }
  }

  const planPath = (d, fill, stroke = 'none', width = .65) => svg('path', { d, fill, stroke, 'stroke-width': width,
    'vector-effect': 'non-scaling-stroke', 'stroke-linejoin': 'round', 'fill-rule': 'evenodd' });
  let planContext, mappedPlan, tracedPlan;
  const emptyPlan = networkPlan([]);

  function planProgramFill(id, fallback) {
    const use = cellUse(id), style = state.appearance.programs[use];
    return style.color.toLowerCase() === parcelUses[use][1] && style.texture === 'solid'
      ? fallback : planPaint(state.appearance, 'programs', use);
  }

  function appendPlanRiver(base) {
    base.append(svg('path', { d: riverBase, fill: '#e5eff0', 'data-layer': 'river' }));
  }

  function paintPlanParcel(parcel) {
    const use = parcel.dataset.planParcelProgram;
    const active = highlightedPlanProgram ? use === highlightedPlanProgram : parcel.dataset.cell === selected;
    const colors = planPrograms[use];
    const fill = (active ? colors?.highlight : colors?.fill) ?? planParcelColors.parcel;
    parcel.setAttribute('fill', fill);
  }

  function appendPlanParcels(base, { editable = false, programColors = editable } = {}) {
    planContext ??= meshDrawing(model.objects.filter(object => object.group === 'context'));
    const parcels = svg('g', { 'data-layer': 'cells' });
    parcels.append(svg('path', { d: planContext, fill: '#edebed', 'data-plan-context': '' }));
    for (const [id, d] of cellGraphics) {
      const use = cellUse(id);
      const tone = displayedParks.has(id) || use === 'public' ? planParcelColors.landscape : planParcelColors.parcel;
      const parcel = planPath(d, tone, '#dfdad7');
      if (editable) {
        parcel.setAttribute('data-cell', id);
        parcel.setAttribute('data-program', use);
      }
      if (programColors) {
        parcel.dataset.planParcelProgram = use;
        paintPlanParcel(parcel);
      }
      parcels.append(parcel);
    }
    base.append(parcels);
  }

  function appendPlanNotes(notes) {
    for (const item of state.notes) {
      notes.append(svg('path', { d: 'M' + XY(item) + 'l7 -8h4', stroke: '#5b3b51', fill: 'none', 'stroke-width': 1 }));
      notes.append(svg('text', { x: item.x + 13, y: item.z - 7, fill: '#49243c', 'font-size': 6, 'stroke-width': 1.6 }, item.text));
    }
  }

  function presentationNetwork(showMapped, showTraced) {
    const visibleGuides = showTraced ? graph.guides.filter(({ tier }) => graph.grounds[tier].visible) : [];
    const cacheKey = showMapped + '/' + groundNetworkKey;
    if (visibleGuides.length && tracedPlan?.key === cacheKey) return tracedPlan.plan;
    if (!visibleGuides.length && (!showMapped || mappedPlan)) return showMapped ? mappedPlan : emptyPlan;
    const mapped = showMapped ? decks.map(deck => ({ ...deck, key: deck.tier,
      outline: networkBase.find(([, tier]) => tier === deck.tier)?.[0] ?? '' })) : [];
    const traced = visibleGuides.flatMap(guide => {
      const strip = studyPathStrip(guide, graph.grounds[guide.tier]);
      if (!strip) return [];
      const left = [], right = [], centerline = [];
      for (let i = 0; i < strip.positions.length; i += 6) {
        const [ax, ay, az, bx, by, bz] = strip.positions.slice(i, i + 6);
        left.push([ax, az]);
        right.push([bx, bz]);
        centerline.push([(ax + bx) / 2, (ay + by) / 2, (az + bz) / 2]);
      }
      return [{ key: 'route-' + guide.index, tier: guide.tier, authored: true, positions: strip.positions, triangles: strip.indices,
        centerline, outline: ringPath([[...left, ...right.reverse()]]) }];
    });
    const plan = networkPlan([...mapped, ...traced]);
    if (showMapped) for (const [outline, tier] of networkBase) {
      if (!mapped.some(layer => layer.tier === tier)) plan.layers.push({ key: tier, tier, outline });
    }
    const priority = ['low', 'moderate', 'high'];
    plan.layers.sort((a, b) => priority.indexOf(a.tier) - priority.indexOf(b.tier));
    if (visibleGuides.length) tracedPlan = { key: cacheKey, plan };
    else mappedPlan = plan;
    return plan;
  }

  function appendPlanNetwork(base, showMapped, showTraced, editable = false, printable = false) {
    const plan = presentationNetwork(showMapped, showTraced);
    const network = svg('g', { 'data-layer': 'guide' });
    const hidden = svg('g', { 'data-layer': 'underpasses' });
    const defs = svg('defs');
    const [x, y, width, height] = frames.site;
    for (const { key, tier, outline, mask, underpasses, authored } of plan.layers) {
      const [tone, edge] = planNetworkColors[tier];
      const style = state.appearance.paths[tier];
      const custom = editable && (style.color.toLowerCase() !== defaultPathStyles[tier].color || style.texture !== 'solid');
      const path = printable && mask ? printableNetworkOutline(outline, mask) : outline;
      const deck = planPath(path, custom ? planPaint(state.appearance, 'paths', tier) : tone, edge);
      deck.setAttribute(authored ? 'data-presentation-route' : 'data-plan-network', tier);
      if (mask && !printable) {
        const id = 'plan-deck-' + key;
        const clip = svg('mask', { id, maskUnits: 'userSpaceOnUse', x, y, width, height });
        clip.append(svg('rect', { x, y, width, height, fill: 'white' }), svg('path', { d: mask, fill: 'black', 'fill-rule': 'evenodd' }));
        defs.append(clip);
        deck.setAttribute('mask', 'url(#' + id + ')');
      }
      network.append(deck);
      if (underpasses) hidden.append(svg('path', { d: underpasses, ...planUnderpass, 'data-plan-underpass': tier }));
    }
    if (defs.hasChildNodes()) base.append(defs);
    base.append(network, hidden);
    return plan;
  }

  function appendPlanBase(base, presentation = false, printable = false) {
    const show = name => !presentation || drawingLayer(name);
    if (show('river')) appendPlanRiver(base);
    if (show('cells')) appendPlanParcels(base, { programColors: presentation });
    const plan = appendPlanNetwork(base, show('guide'), presentation && show('routes'), false, printable);
    if (!show('massing')) return plan;
    const massing = svg('g', { 'data-layer': 'massing' });
    for (const [id, forms] of displayed) {
      drawCourtyard(massing, id, massingCache.get(id).courtyard);
      for (const form of forms) {
        const piece = form.terraceBands?.[0]?.shape ?? form;
        massing.append(planPath(massPath([piece.polygon, ...piece.holes]), planMassColor, planMassEdge, .85));
      }
      for (const part of massingCache.get(id).amenity?.solids ?? []) {
        if (part.kind.startsWith('splash')) {
          massing.append(planPath(massPath([part.polygon, ...part.holes]), amenityFinishes[part.kind][0]));
        } else if (['paving', 'canopy', 'water'].includes(part.kind)) {
          massing.append(planPath(massPath([part.polygon, ...part.holes]), part.kind === 'water' ? '#dcebec' : '#e9e5df', '#bdb6b3'));
        }
      }
    }
    for (const park of displayedParks.values()) for (const { kind, rings } of park.finishes) {
      if (kind === 'pond' || kind === 'pondBank' || kind === 'playground') massing.append(svg('path', { d: ringPath(rings), fill: parkPalette[kind],
        'fill-rule': 'evenodd', 'data-park-surface': kind, 'data-cell': park.id }));
    }
    for (const [id, config] of Object.entries(state.placed)) {
      const item = placementFor(id, config);
      massing.append(planPath(massPath(item.modelOutline), '#e5e2e4', '#a89ca8', .85));
    }
    if (casinoVisible()) {
      for (const wing of casino.wings) massing.append(planPath(ringPath(wing.plan), '#e9e3e6', '#ad9eaa', .85));
      massing.append(planPath(ringPath(casino.bridgePlan), '#e9e3e6', '#ad9eaa', .85));
    }
    base.append(massing);
    return plan;
  }

  function drawCourtyard(group, id, courtyard) {
    if (!courtyard) return;
    for (const [kind, color] of [['paving', courtyardStone], ['border', podiumPaving]]) for (const rings of courtyard[kind]) {
      group.append(svg('path', { d: massPath(rings), 'fill-rule':'evenodd', fill:color, 'data-cell':id, 'data-courtyard':kind }));
    }
  }

  function clearPlan(drawing) {
    if (drawing) map.setAttribute('data-drawing', drawing);
    else map.removeAttribute('data-drawing');
    map.replaceChildren(svg('rect', { x: -10000, y: -10000, width: 20000, height: 20000, fill: '#fff' }));
  }

  function presentationPlan(printable = false) {
    const base = svg('g', { 'data-layer': 'presentation-base', 'pointer-events': 'none' });
    const network = appendPlanBase(base, true, printable);
    if (drawingLayer('merges')) for (const span of spans) {
      if (!span.error) base.append(planPath(massPath([span.polygon]), '#ebe5e9', '#a998a5'));
    }
    if (drawingLayer('envelopes')) for (const id of displayed.keys()) {
      const envelope = massingCache.get(id)?.envelope;
      if (envelope?.length) base.append(planPath(massPath(envelope), 'none', '#b8aeb6', .45));
    }
    if (drawingLayer('routes')) {
      const named = new Set();
      for (const node of graph.nodes) {
        if (!node.name || named.has(node.node) || !graph.grounds[node.tier].visible) continue;
        named.add(node.node);
        base.append(svg('circle', { cx: node.x, cy: node.z, r: 1.1, fill: '#736377' }));
        base.append(svg('text', { x: node.x + 2.5, y: node.z - 2, 'font-size': 4.5, 'font-family': 'sans-serif',
          fill: '#594c60', stroke: '#fff', 'stroke-width': .85, 'paint-order': 'stroke' }, node.name));
      }
    }
    const walkResult = drawingLayer('test') ? computeWalk() : null;
    if (walkResult?.points) {
      const { visible, hidden } = network.trace(walkResult.points.map(({ x, y, z }) => [x, y, z]));
      base.append(svg('path', { d: visible, fill: 'none', stroke: '#a4702e', 'stroke-opacity': .75, 'stroke-width': 1.6,
        'vector-effect': 'non-scaling-stroke', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'data-layer': 'test' }));
      if (hidden) base.append(svg('path', { d: hidden, ...planUnderpass, stroke: '#a4702e', 'data-plan-underpass': 'walk' }));
    }
    if (drawingLayer('notes')) {
      const notes = svg('g', { 'data-layer': 'notes', 'font-family': 'sans-serif', stroke: '#fff', 'paint-order': 'stroke' });
      appendPlanNotes(notes);
      base.append(notes);
    }
    return base;
  }

  function drawPresentationPlan() {
    clearPlan('presentation');
    map.append(presentationPlan());
    drawDiagramSheetArea();
  }

  function projectPresentationStudy() {
    const bounds = (lots, margin) => {
      const x = Math.min(...lots.map(cell => cell.box[0])) - margin;
      const z = Math.min(...lots.map(cell => cell.box[1])) - margin;
      const width = Math.max(...lots.map(cell => cell.box[2])) + margin - x;
      const height = Math.max(...lots.map(cell => cell.box[3])) + margin - z;
      return [x, z, width, height];
    };
    const site = bounds([...cells.values()], 22);
    const coverWidth = site[3] * 1.13;
    const coverCrop = [site[0] + (site[2] - coverWidth) * .55, site[1], coverWidth, site[3]];
    const local = residentCells.length ? bounds(residentCells, 14) : site;
    const residentArea = state.journeys.areas.find(area => area.id === residentJourneyArea);
    const resident = residentArea && journeysInArea(walkingNetwork(), residentArea.ring,
      { stops: residentArea.stops, paths: residentArea.paths, locate: parcelJourneyStops(residentArea, false), areaId: residentArea.id }).elder;
    const routeArea = resident && residentArea;
    const journeyBounds = routeArea ? bounds([...residentCells, ...resident.points.map(({ x, z }) => ({ box: [x, z, x, z] }))], 10) : local;
    const programs = Object.values(planPrograms);
    const network = Object.entries(planNetworkColors).map(([tier, [color]]) => ({
      label: journeyPathLabels[tier], color: state.appearance.paths[tier].color === defaultPathStyles[tier].color ? color : state.appearance.paths[tier].color,
    }));
    function figure(kind, box, description) {
      const drawing = svg('svg', { viewBox: box.join(' '), role: 'img', 'aria-label': description });
      drawing.append(svg('rect', { x: box[0], y: box[1], width: box[2], height: box[3], fill: '#fff' }));
      appendPlanRiver(drawing);
      appendPlanParcels(drawing, { programColors: kind !== 'journey' });
      for (const lot of drawing.querySelectorAll('[data-plan-parcel-program]')) {
        lot.setAttribute('fill', planPrograms[lot.dataset.planParcelProgram].fill);
      }
      patternDefinitions(drawing, svg, state.appearance);
      const plan = appendPlanNetwork(drawing, true, true, true);
      if (kind === 'journey') {
        drawing.querySelector('[data-layer="guide"]').setAttribute('opacity', '.5');
        for (const cell of residentCells) drawing.append(planPath(cellGraphics.get(cell.id), '#b0d1bc', '#448172', .75));
        if (routeArea) drawing.append(areaCirculation(routeArea, [['elder', resident]], 'elder', null, plan.trace, id => cells.get(id)?.label));
        for (const cell of residentCells) {
          drawing.append(svg('text', { x: cell.center.x, y: cell.center.z, 'text-anchor': 'middle',
            'font-family': 'Arial, sans-serif', 'font-size': box[2] * .036, 'font-weight': 700,
            fill: '#244954', stroke: '#fff', 'stroke-width': box[2] * .007, 'paint-order': 'stroke' }, cell.label.replace('Parcel ', '')));
        }
      }
      const img = new Image();
      img.alt = description;
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(drawing));
      return img;
    }
    return {
      cover: figure('cover', coverCrop, 'Detail of the West Village parcel plan and network decks near the river'),
      networks: figure('network', site, 'Three blue network tiers over the West Village parcel plan'),
      journey: figure('journey', journeyBounds, routeArea ? 'Older resident’s modeled route and the four community parcels' : 'Location of the four parcels in the older resident’s community walk'),
      journeyCaption: routeArea ? 'Current study route and parcel locations' : 'Parcel locations for the community walk',
      programs, network, title: publishedStudy?.title,
    };
  }

  function drawDiagramSheetArea() {
    map.querySelector('[data-diagram-sheet-area]')?.remove();
    const area = diagramAreaDraft ?? diagramSheetArea;
    if (area) {
      const [x, y, width, height] = area;
      map.append(svg('rect', { x, y, width, height, fill: '#5484d5', 'fill-opacity': '.12', stroke: '#174f99',
        'stroke-width': 2, 'stroke-dasharray': '6 4', 'vector-effect': 'non-scaling-stroke',
        'pointer-events': 'none', 'data-diagram-sheet-area': '' }));
    }
  }

  function setDiagramAreaSelection(active) {
    selectingDiagramArea = active;
    diagramAreaDraft = undefined;
    $('select-diagram-area').setAttribute('aria-pressed', active);
    $('clear-diagram-area').disabled = !diagramSheetArea;
    $('download-area-obj').disabled = active || !diagramSheetArea || exportingAreaObj;
    $('diagram-area-info').textContent = active ? 'Drag a rectangle on the plan.' : diagramSheetArea
      ? `${diagramSheetArea[2].toFixed(1)} × ${diagramSheetArea[3].toFixed(1)} m selected` : 'The current view is used until you select an area.';
    if (mode === 'drawing' && drawingTab === 'diagram') {
      drawDiagramSheetArea();
      instruction();
    }
  }

  function drawJourneys() {
    const focus = drawingJourneyArea() || addingJourney ? null : activeJourneyArea();
    clearPlan('journeys');
    const base = svg('g', { 'data-layer': 'journey-base', 'pointer-events': 'none' });
    if (focus) {
      const defs = svg('defs'), clip = svg('clipPath', { id: 'journey-paper-clip' });
      const [x, y, width, height] = focusPlanBounds(focus.ring);
      clip.append(svg('circle', { cx: x + width / 2, cy: y + height / 2, r: width / 2 }));
      defs.append(clip);
      map.append(defs);
      base.setAttribute('clip-path', 'url(#journey-paper-clip)');
    }
    const plan = appendPlanBase(base);
    base.querySelector('[data-layer="guide"]').setAttribute('opacity', '.55');
    base.querySelector('[data-layer="underpasses"]').setAttribute('opacity', '.42');
    const routes = shownJourneys();
    const displayedRoutes = drawingJourneyRoute() ? routes.filter(([person]) => person === state.journeys.person) : routes;
    map.append(base, svg('path', { 'data-journey-parcel-outline': '', fill: '#fff', 'fill-opacity': '.38',
      stroke: journeyPeople[state.journeys.person].color, 'stroke-width': '2', 'vector-effect': 'non-scaling-stroke',
      'fill-rule': 'evenodd', 'pointer-events': 'none' }),
    areaCirculation(focus, displayedRoutes, state.journeys.person, activeJourneyPause, plan.trace, parcel => cells.get(parcel)?.label));
    if (drawingJourneyRoute()) map.querySelector('[data-layer="journeys"]')?.setAttribute('opacity', '.3');
    if (focus && playback?.viewport) {
      map.append(playback.marker);
      const pose = journeyPose(playback.route, playback.time);
      updateJourneyMarker(pose, plan.decksAbove(pose.x, pose.y, pose.z).length);
    } else updateJourneyParcelOutline(focus && journeyRoutes[state.journeys.person]?.moments[activeJourneyPause]?.parcel);
    drawJourneyDraft(journeyDraft);
    drawJourneySketch(journeyRouteDraft);
  }

  function updateJourneyParcelOutline(parcel) {
    const edge = map.querySelector('[data-journey-parcel-outline]');
    const path = cellGraphics.get(parcel) ?? '';
    if (edge && edge.getAttribute('d') !== path) edge.setAttribute('d', path);
  }

  function drawJourneyDraft(points) {
    map.querySelector('[data-journey-area-draft]')?.remove();
    if (!points?.length) return;
    map.append(svg(points.length > 2 ? 'polygon' : 'polyline', { points: outline(points), fill: '#e1d0e6', 'fill-opacity': .32,
      stroke: '#683761', 'stroke-width': 2.5, 'stroke-dasharray': '5 3', 'vector-effect': 'non-scaling-stroke',
      'pointer-events': 'none', 'data-journey-area-draft': '' }));
  }

  function setJourneyCircle(enabled, draft = null) {
    if (enabled && drawingJourneyRoute()) setJourneySketch(null);
    circlingJourney = enabled;
    journeyDraft = draft;
    $('journey-circle').setAttribute('aria-pressed', String(enabled));
    $('journey-label-area').hidden = !draft;
    map.toggleAttribute('data-journey-circle', enabled);
    if (enabled && playback) {
      endJourneyPlayback();
      updateJourneyPresentation();
    }
    updateJourneyFocusControls();
    if (journeysActive()) drawJourneys();
    instruction();
  }

  function drawJourneySketch(points) {
    map.querySelector('[data-journey-sketch-draft]')?.remove();
    if (!points?.length) return;
    const sketch = svg('g', { 'data-journey-sketch-draft': '', 'pointer-events': 'none' });
    const color = journeyPeople[state.journeys.person].color;
    if (points.length > 1) {
      for (const [stroke, width] of [['#fff', 6], [color, 3.3]]) {
        sketch.append(svg('polyline', { points: outline(points), stroke, fill: 'none', 'stroke-width': width,
          'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'vector-effect': 'non-scaling-stroke' }));
      }
    }
    const units = 1 / (map.getScreenCTM()?.a || 1);
    for (const [i, point] of points.entries()) {
      const endpoint = i === 0 || i === points.length - 1;
      sketch.append(svg('circle', { cx: point.x, cy: point.z, r: units * (endpoint ? 5 : 2),
        fill: routeColors[point.tier] ?? (endpoint ? color : '#fff'), stroke: '#fff',
        'stroke-width': endpoint ? 2 : 1, 'vector-effect': 'non-scaling-stroke' }));
    }
    map.append(sketch);
  }

  function updateJourneySketchControls() {
    const editing = drawingJourneyRoute();
    const saved = !addingJourney && activeJourneyArea()?.paths?.[state.journeys.person];
    $('journey-add').disabled = drawingJourneyArea() || editing;
    $('journey-sketch').disabled = drawingJourneyArea();
    $('journey-sketch').textContent = saved ? 'Edit drawn path' : 'Draw path';
    $('journey-sketch').setAttribute('aria-pressed', String(editing));
    $('journey-sketch-controls').hidden = !editing;
    $('journey-new-name').hidden = !addingJourney;
    $('journey-sketch-reset').hidden = !saved;
    $('journey-sketch-undo').disabled = !journeyRouteUndo.length && !journeyRouteDraft?.length;
    $('journey-sketch-clear').disabled = !journeyRouteDraft?.length;
    $('journey-sketch-save').textContent = addingJourney ? 'Save journey' : 'Save path';
    $('journey-sketch-save').disabled = (journeyRouteDraft?.length ?? 0) < 2;
    $('journey-sketch-status').textContent = editing ? journeySketchMessage ||
      'Click waypoints or drag along the network. The route follows the walkable surfaces.' : '';
  }

  function setJourneySketch(points, newJourney = false) {
    journeyRouteDraft = points;
    addingJourney = points !== null && newJourney;
    journeyRouteUndo = [];
    journeySketchMessage = '';
    map.toggleAttribute('data-journey-sketch', drawingJourneyRoute());
    if (drawingJourneyRoute()) {
      journeyRenderRequest++;
      $('journey-sketch-tier').value = '';
      if (playback) endJourneyPlayback();
    }
    updateJourneyFocusControls();
    if (journeysActive()) drawJourneys();
    instruction();
  }

  function saveJourneySketch() {
    const person = state.journeys.person, points = journeySketchPoints(journeyRouteDraft);
    if (points.length < 2) return;
    let area = addingJourney ? undefined : activeJourneyArea();
    const newArea = !area;
    if (newArea) {
      const margin = 22;
      const left = Math.min(...points.map(p => p.x)) - margin, right = Math.max(...points.map(p => p.x)) + margin;
      const top = Math.min(...points.map(p => p.z)) - margin, bottom = Math.max(...points.map(p => p.z)) + margin;
      const prefix = journeyPeople[person].label + ' route';
      let number = 1;
      let fallback = prefix;
      while (state.journeys.areas.some(area => area.name === fallback)) fallback = prefix + ' ' + ++number;
      const name = addingJourney ? $('journey-name').value.trim().slice(0, 64) : '';
      area = { id: 'focus:' + crypto.randomUUID(), name: name || fallback, ...(addingJourney && { profile: person }),
        ring: [{ x: left, z: top }, { x: right, z: top }, { x: right, z: bottom }, { x: left, z: bottom }] };
    }
    const paths = { ...area.paths, [person]: points };
    const previousParcels = journeyParcels;
    const routes = journeyAreaRoutes(area, paths);
    if (!routes[person]) {
      journeyParcels = previousParcels;
      journeySketchMessage = 'This sketch could not connect along the walkable network. Add points at a connected crossing or move them closer to a path.';
      updateJourneySketchControls();
      return;
    }
    area.paths = paths;
    if (newArea) state.journeys.areas.push(area);
    state.journeys.focus = area.id;
    studyArea = area;
    journeyDesignRevision = modelRevision;
    journeyRoutes = routes;
    activeJourneyPause = null;
    setJourneySketch(null);
    updateJourneys();
    frameJourneyArea();
    stash();
  }

  function frameJourneyArea() {
    const area = activeJourneyArea();
    if (!area) return;
    frame = focusPlanBounds(area.ring);
    updateFrame();
    draw();
  }

  for (const [person, style] of Object.entries(journeyPeople)) {
    const button = Object.assign(document.createElement('button'), { textContent: style.label });
    button.dataset.person = person;
    button.style.borderBottomColor = style.color;
    button.addEventListener('click', () => {
      if (drawingJourneyRoute()) setJourneySketch(null);
      state.journeys.person = person;
      const defaultRoute = person === 'elder' && !activeJourneyArea() && state.journeys.areas.some(area => area.id === residentJourneyArea)
        && !drawingJourneyArea();
      if (defaultRoute) state.journeys.focus = residentJourneyArea;
      activeJourneyPause = null;
      updateJourneys();
      if (defaultRoute) frameJourneyArea();
      else draw();
      stash();
    });
    $('journey-people').append(button);
  }
  $('journey-compare').addEventListener('change', event => {
    state.journeys.compare = event.target.checked;
    updateJourneyPresentation();
    draw();
    stash();
  });
  $('journey-resident-route').addEventListener('click', () => {
    if (drawingJourneyRoute()) setJourneySketch(null);
    state.journeys.focus = residentJourneyArea;
    setJourneyCircle(false);
    updateJourneys();
    frameJourneyArea();
    stash();
  });
  $('journey-follow').addEventListener('click', () => {
    if (playback) {
      endJourneyPlayback();
      updateJourneyPresentation();
    } else void startJourneyPlayback();
  });
  $('journey-play').addEventListener('click', () => setJourneyPlaying(!playback?.playing));
  $('journey-restart').addEventListener('click', () => {
    if (playback?.viewport) {
      playback.time = 0;
      setJourneyPlaying(playback.playing, true);
    }
  });
  $('journey-event-seek').addEventListener('change', event => {
    if (!playback?.viewport || !event.target.value) return;
    playback.time = Number(event.target.value);
    setJourneyPlaying(false, true);
    event.target.value = '';
  });
  $('journey-event').addEventListener('change', updateJourneyStops);
  $('journey-event-parcel').addEventListener('change', event => {
    const area = activeJourneyArea(), person = state.journeys.person;
    if (!area) return;
    const stops = (area.stops ??= {})[person] ??= {};
    const staging = $('journey-event').value;
    if (event.target.value) stops[staging] = event.target.value;
    else delete stops[staging];
    if (playback) endJourneyPlayback();
    if (staging === 'playground') {
      refresh(true);
      return;
    }
    studyArea = null;
    updateJourneys();
    draw();
    stash();
  });
  function cancelJourneySketch() {
    const wasAdding = addingJourney;
    setJourneySketch(null);
    updateJourneyPresentation();
    if (wasAdding && activeJourneyArea()) frameJourneyArea();
  }
  $('journey-add').addEventListener('click', () => {
    $('journeys-panel').open = false;
    $('journey-name').value = '';
    setFrame('project');
    setJourneySketch([], true);
    $('journey-name').focus();
  });
  $('journey-sketch').addEventListener('click', () => {
    if (drawingJourneyRoute()) cancelJourneySketch();
    else {
      $('journeys-panel').open = false;
      setJourneySketch([...(activeJourneyArea()?.paths?.[state.journeys.person] ?? [])]);
      if (activeJourneyArea()) frameJourneyArea();
    }
  });
  $('journey-sketch-save').addEventListener('click', saveJourneySketch);
  $('journey-sketch-cancel').addEventListener('click', cancelJourneySketch);
  $('journey-sketch-undo').addEventListener('click', () => {
    journeyRouteDraft.splice(journeyRouteUndo.pop() ?? journeyRouteDraft.length - 1);
    journeySketchMessage = '';
    drawJourneySketch(journeyRouteDraft);
    updateJourneySketchControls();
  });
  $('journey-sketch-clear').addEventListener('click', () => setJourneySketch([], addingJourney));
  $('journey-sketch-reset').addEventListener('click', () => {
    const area = activeJourneyArea();
    if (!area?.paths) return;
    delete area.paths[state.journeys.person];
    studyArea = null;
    setJourneySketch(null);
    updateJourneys();
    drawJourneys();
    stash();
  });
  $('journey-time').addEventListener('input', event => {
    if (playback?.viewport) {
      playback.time = Number(event.target.value);
      if (playback.route.duration - playback.time < 1e-6) playback.time = playback.route.duration;
      setJourneyPlaying(false, true);
    }
  });
  document.addEventListener('visibilitychange', () => { if (playback) playback.latest = 0; });
  $('journey-board').addEventListener('click', async () => {
    const person = state.journeys.person, area = activeJourneyArea(), routes = shownJourneys();
    if (!area || !routes.length || drawingJourneyArea()) return;
    const button = $('journey-board');
    const frames = journeyFrames.get(journeyRoutes[person]) ?? [];
    const request = journeyRenderRequest;
    button.disabled = true;
    try {
      const canvas = await journeyBoard(map, area, person, routes, frames);
      const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      if (!png) throw new Error('Presentation image unavailable');
      const filename = area.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'focus-area';
      download(png, 'image/png', 'west-village-' + filename + '-' + person + '.png');
    } catch (error) {
      console.error(error);
      if (request === journeyRenderRequest) $('journey-render-status').textContent = 'The presentation image could not be saved. Try again.';
    } finally { if (request === journeyRenderRequest) updateJourneyFocusControls(); }
  });
  $('journey-back').addEventListener('click', () => document.querySelector('[data-tool="parcels"]').click());
  $('journey-fullscreen').hidden = !document.fullscreenEnabled;
  $('journey-fullscreen').addEventListener('click', () => {
    void $('journey-sheet').requestFullscreen().catch(error => {
      console.error(error);
      $('journey-render-status').textContent = 'Fullscreen is unavailable in this window.';
    });
  });
  $('journey-circle').addEventListener('click', () => {
    if (circlingJourney) { setJourneyCircle(false); frameJourneyArea(); }
    else { setFrame('project'); setJourneyCircle(true); }
  });
  $('journey-cancel-area').addEventListener('click', () => { setJourneyCircle(false); frameJourneyArea(); });
  $('journey-label-area').addEventListener('submit', event => {
    event.preventDefault();
    const name = $('journey-area-name').value.trim().slice(0, 64);
    if (!name || !journeyDraft) return;
    const id = 'focus:' + crypto.randomUUID();
    state.journeys.areas.push({ id, name, ring: journeyDraft });
    state.journeys.focus = id;
    $('journeys-panel').open = false;
    setJourneyCircle(false);
    updateJourneys();
    frameJourneyArea();
    stash();
  });
  $('journey-focus').addEventListener('change', event => {
    if (drawingJourneyRoute()) setJourneySketch(null);
    state.journeys.focus = event.target.value;
    const profile = activeJourneyArea()?.profile;
    if (profile) state.journeys.person = profile;
    if (state.journeys.focus) $('journeys-panel').open = false;
    setJourneyCircle(false);
    updateJourneys();
    if (state.journeys.focus) frameJourneyArea();
    else { setFrame('project'); draw(); }
    stash();
  });
  $('journey-frame-area').addEventListener('click', () => { setJourneyCircle(false); frameJourneyArea(); });
  $('journey-remove-area').addEventListener('click', () => {
    if (drawingJourneyRoute()) setJourneySketch(null);
    state.journeys.areas = state.journeys.areas.filter(area => area.id !== state.journeys.focus);
    state.journeys.focus = '';
    setJourneyCircle(false);
    setFrame('project');
    refresh(true);
  });

  function drawBuildingSite() {
    const site = svg('g', { 'data-layer': 'building-site' });
    map.append(site);
    if (!buildingPicker) {
      for (const id of state.placed[selected]?.siteCells ?? []) {
        site.append(svg('path', { d: cellGraphics.get(id), fill: 'none', stroke: '#ffe27b', 'stroke-width': 2.5, 'pointer-events': 'none' }));
      }
      return;
    }
    const { picked, anchor } = buildingPicker;
    for (const [id, d] of cellGraphics) {
      const available = siteCellAvailable(id);
      const active = picked.has(id);
      const attributes = available && id !== anchor ? {
        tabindex: 0, role: 'button', 'aria-label': cells.get(id).label, 'aria-pressed': active, 'data-site-target': id,
      } : {};
      site.append(svg('path', { d, fill: active ? '#ffcb55' : available ? '#fff3cd' : '#43243f', 'fill-rule': 'evenodd',
        'fill-opacity': active ? .72 : available ? .12 : .55, stroke: active ? '#5c341b' : 'none', 'stroke-width': 1.8, ...attributes }));
    }
    if (!anchor && picked.size) {
      const [first, ...extras] = picked;
      const config = newBuildingPlacement(first, extras, buildingPicker.kind, buildingPicker.title);
      const { modelOutline, fit } = placementFor(first, config, buildingPicker.parsed);
      site.append(svg('path', { d: massPath(modelOutline), 'fill-rule': 'evenodd', fill: '#82588e', 'fill-opacity': .2, stroke: fit ? '#4a2658' : '#a92a43',
        'stroke-width': 1.9, 'stroke-dasharray': '4 2', 'pointer-events': 'none' }));
    }
  }


  let currentGroup, pendingScene, modelRevision = 0, sceneRevision = -1;
  let peopleLayout, roaming;
  function geometryForDeck(layer) {
    const thickness = state.appearance.paths[layer.tier].thickness;
    const entry = deckGeometry.get(layer.tier);
    if (entry?.thickness === thickness) return entry;
    if (entry) retiredGeometry.add(entry.geometry);
    const { positions, indices, topSize } = thickenDeck(layer, thickness);
    const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const uv = [];
    for (let i = 0; i < positions.length; i += 3) uv.push(positions[i] / 6, positions[i + 2] / 6);
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(indices);
    geometry.addGroup(0, topSize, 0);
    if (indices.length > topSize) geometry.addGroup(topSize, indices.length - topSize, 1);
    geometry.computeVertexNormals();
    const deck = { geometry, positions, indices, thickness };
    deckGeometry.set(layer.tier, deck);
    return deck;
  }
  function podiumAccessPaths() {
    const placed = Object.entries(state.placed).filter(([, config]) => config.ground === 'layered').map(([id, config]) => placementFor(id, config).passage);
    const passages = [...placed, ...[...displayed.keys()].map(id => massingCache.get(id).passage)].filter(Boolean);
    return passages.flatMap(passage => passage.branch ? [passage, passage.branch] : [passage]);
  }

  function landmarkApproach(building) {
    const entry = building.node ?? building.pathEntry;
    if (!entry || !Number.isFinite(entry.y)) return undefined;
    return [{ x: entry.x, z: entry.z, y: entry.y }, { ...building.entrance, y: building.y }];
  }

  function activityDestinations() {
    const destinations = { worker: [], fan: [], visitor: [] };
    const add = (kind, points) => {
      if (points?.length > 1) destinations[kind].push(points.map(({ x, y, z }) => [x, z, y]));
    };
    if (casinoVisible()) add('visitor', casino.approach);
    for (const [id, config] of Object.entries(state.placed)) {
      const building = placementFor(id, config);
      if (config.kind === 'arena' || /\barena\b|\bstadium\b/i.test(building.label)) add('fan', landmarkApproach(building));
      else if (config.kind === 'casino' || /\bcasino\b/i.test(building.label)) add('visitor', landmarkApproach(building));
      else if (cellUse(id) === 'commercial') add('worker', landmarkApproach(building));
    }
    return destinations;
  }

  function walkingPathsInCells() {
    const paths = podiumAccessPaths()
      .map(walk => ({ points: walk.points.map(p => [p.x, p.z, p.y]), closed: false }));
    for (const park of displayedParks.values()) if (park.walk.length > 2) paths.push({
      points: park.walk.map(({ x, y, z }) => [x, z, y]), closed: false,
    });
    for (const id of displayed.keys()) {
      const { amenity } = massingCache.get(id);
      if (amenity?.walk?.length > 2) paths.push({ points: amenity.walk.map(({ x, y, z }) => [x, z, y]), closed: false });
    }
    const limit = 52;
    for (const [id, forms] of displayed) {
      if (paths.length >= limit) break;
      const cell = cells.get(id);
      const { podiums, groundOccupied } = massingCache.get(id);
      const occupied = podiums.length ? groundOccupied : forms;
      const passable = point => cell.inCell(point.x, point.z) && occupied.every(form => !insideFootprint(point.x, point.z, form));
      for (const form of occupied) for (const loop of form.holes) {
        const center=loop.reduce((p,v)=>({x:p.x+v.x/loop.length,z:p.z+v.z/loop.length}),{x:0,z:0});
        const inner=loop.map(p=>({x:p.x*.84+center.x*.16,z:p.z*.84+center.z*.16}));
        if(inner.length<4||!inner.every(passable))continue;
        const continuous=inner.every((a,index)=>{
          const b=inner[(index+1)%inner.length];
          return passable({x:(a.x+b.x)/2,z:(a.z+b.z)/2});
        });
        if(continuous) paths.push({points:[...inner,inner[0]].map(p=>[p.x,p.z,parcelGround(id,p.x,p.z,cell.y) + .035]),closed:true});
      }
      if(occupied.length<2||paths.length>=limit)continue;
      for(const form of occupied.slice(0,2)){
        const points=form.polygon;
        let found=false;
        for(let i=0;i<points.length&&!found;i++){
          const a=points[i],b=points[(i+1)%points.length],length=meters(a,b);
          if(length<3.3)continue;
          for(const side of [-1,1]){
            const x=-(b.z-a.z)/length*.65*side,z=(b.x-a.x)/length*.65*side;
            const walk=[.14,.32,.5,.68,.86].map(t=>({x:a.x+(b.x-a.x)*t+x,z:a.z+(b.z-a.z)*t+z}));
            if(!walk.every(passable))continue;
            paths.push({points:walk.map(p=>[p.x,p.z,parcelGround(id,p.x,p.z,cell.y) + .035]),closed:false});
            found=true; break;
          }
        }
      }
    }
    return paths.slice(0, limit);
  }

  function roamingApproaches(includeSites) {
    roaming ??= siteRoamingRoutes(walkingNetwork());
    if (!includeSites) return [[], {}, roaming.routes];
    const placed = new Map(Object.entries(state.placed).map(([id, config]) => [id, placementFor(id, config)]));
    function joins([x0,z0,y0], [x1,z1,y1]) {
      const length = Math.hypot(x1-x0,z1-z0), count = Math.max(2, Math.ceil(length / .70));
      for (let i=0; i<=count; i++) {
        const t = i/count, x = x0 + (x1-x0)*t, z = z0 + (z1-z0)*t, y = y0 + (y1-y0)*t;
        const ground = designGround(x,z,y);
        if (Math.abs(ground-y) > .85 && ![...tierGrades.values()].some(sample => Math.abs((sample(x,z) ?? Infinity)-y) <= .55)) return false;
        for (const [id, cell] of localCells(x,z)) {
          if (!cell.inCell(x,z)) continue;
          const platform = displayed.has(id) ? massingCache.get(id) : null;
          const placedItem = placed.get(buildingOwner(id));
          const obstacles = [...(platform?.masses ?? []), ...(platform?.groundOccupied ?? []), ...(placedItem ? [{ ...placedItem, holes: [] }] : [])];
          if (obstacles.some(piece => (piece.grounded || piece.y < y + 1.4) && (piece.top ?? piece.y + piece.height) > y + .12
            && insideFootprint(x,z,piece))) return false;
        }
      }
      return true;
    }
    const walks = walkingPathsInCells().flatMap(({ points }, i) => {
      const path = roaming.visit(points, i, joins);
      return path ? [{ points: path, closed: false }] : [];
    });
    const destinations = Object.fromEntries(Object.entries(activityDestinations())
      .map(([kind, paths]) => [kind, paths.map((path, i) => roaming.visit(path, i, joins)).filter(Boolean)]));
    return [walks, destinations, roaming.routes];
  }

  function insideFootprint(x, z, shape) {
    const inside = ring => ring.reduce((hit, a, index) => {
      const b = ring[(index+1)%ring.length];
      return (a.z>z) !== (b.z>z) && x < (b.x-a.x)*(z-a.z)/(b.z-a.z)+a.x ? !hit : hit;
    }, false);
    return inside(shape.polygon) && !shape.holes.some(inside);
  }

  function trimPodiumWalks(mapped, useLegacy = false, traced = []) {
    const key = useLegacy ? 'mapped' : mapped.map(deck => deck.tier).join('/');
    if (podiumJunctions?.key !== key) {
      const geometry = useLegacy ? corridorObjects.map(({ positions, parts }) => ({ positions, indices: parts.flatMap(part => part.triangles) }))
        : mapped.map(({ positions, triangles }) => ({ positions, indices: triangles }));
      podiumJunctions = { key, clip: podiumWalkClipper(geometry) };
    }
    return podiumJunctions.clip(traced);
  }

  function studyPathStrip({ a, b }, ground) {
    const run = meters(a, b);
    if (run < .1) return null;
    const xShift = (b.z - a.z) / run * ground.width / 2;
    const zShift = -(b.x - a.x) / run * ground.width / 2;
    const positions = [], indices = [];
    const count = Math.max(1, Math.ceil(run / 6));
    for (let i = 0; i <= count; i++) {
      const fraction = i / count;
      for (const side of [-1, 1]) {
        const x = THREE.MathUtils.lerp(a.x, b.x, fraction) + xShift * side;
        const z = THREE.MathUtils.lerp(a.z, b.z, fraction) + zShift * side;
        positions.push(x, groundLevel(ground, x, z, sample) + .35, z);
      }
      const left = i * 2;
      if (i < count) indices.push(left, left + 1, left + 2, left + 1, left + 3, left + 2);
    }
    return { positions, indices };
  }

  function* podiumSurfaces({ podiums, terraces, groundBeds, groundPaving = [], groundShadeBeds = [], posts, glazing, passage, courtyard, grade }, trimWalk) {
    const surfaceAt = (rings, height, kind, spacing) => landscapeSurface(rings.map(ring => ring.map(({ x, z }) => [x, z])), height, kind, spacing);
    for (const paving of groundPaving) {
      const surface = surfaceAt(paving, (x, z) => designGround(x, z, grade ?? 0) + .22, 'garden arcade paving', 1.4);
      yield [arcadePaving, { ...trimWalk(surface), renderRole: 'paving', keepStudyColor: true }];
    }
    for (const bed of groundShadeBeds) {
      const surface = surfaceAt(bed, (x, z) => designGround(x, z, grade ?? 0) + .23, 'understory planting', 1.4);
      yield [arcadePlanting, { ...surface, renderRole: 'planting', keepStudyColor: true }];
    }
    for (const bed of groundBeds) {
      yield [podiumGarden, surfaceAt(bed, (x, z) => designGround(x, z, grade ?? 0) + .22, 'podium ground planting', 5)];
    }
    if (courtyard) for (const [kind, color] of [['paving', courtyardStone], ['border', podiumPaving]]) for (const rings of courtyard[kind]) {
      yield [color, { ...surfaceAt(rings, (x, z) => designGround(x, z, grade ?? 0) + .25, 'courtyard ' + kind, 1.25), noShadow:true }];
    }
    for (const terrace of terraces) {
      yield [podiumPaving, { ...surfaceAt(terrace.rings, () => terrace.y + .025, 'podium terrace'), noShadow: true }];
      for (const bed of terrace.beds) {
        const top = terrace.y + (terrace.roof ? .32 : .085);
        yield [podiumPlants, surfaceAt(bed, () => top, 'podium planting')];
        if (!terrace.roof) continue;
        const walls = { positions: [], indices: [] };
        for (const ring of bed) {
          const first = walls.positions.length / 3;
          for (const { x, z } of ring) walls.positions.push(x, terrace.y + .025, z, x, top, z);
          for (let i = 0; i < ring.length; i++) {
            const a = first + i * 2, b = first + ((i + 1) % ring.length) * 2;
            walls.indices.push(a, b, a + 1, a + 1, b, b + 1);
          }
        }
        yield ['#b6ad9d', walls];
      }
    }
    if (posts.length) yield [podiumPaving, podiumPostSurface(posts)];
    const standardGlass = glazing.filter(pane => !pane.program);
    if (standardGlass.length) yield [podiumGlass, podiumGlazingSurface(standardGlass, designGround)];
    yield* commercialPodiumSurfaces(glazing.filter(pane => pane.program), designGround);
    for (const slab of podiums) if (slab.liftedFrontage) yield* commercialFacadeSurfaces(slab, designGround);
    for (const walk of [passage, passage?.branch].filter(Boolean)) {
      const drape = (x, z) => designGround(x, z, walk.points[0].y) + podiumWalkLift - .075;
      const surface = trimWalk(walkwayMesh({ ...walk, drape, flare: 0 }, 'podium passage'));
      yield groundPaving.length ? [arcadePaving, { ...surface, renderRole: 'paving', keepStudyColor: true }] : [podiumWalk, surface];
    }
  }

  function plantingPoints({ positions, indices }, tree, limit = tree ? 4 : 1) {
    const available = [];
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = indices.slice(i, i + 3).map(index => positions.slice(index * 3, index * 3 + 3));
      const weights = [Math.hypot(b[0] - c[0], b[2] - c[2]), Math.hypot(c[0] - a[0], c[2] - a[2]), Math.hypot(a[0] - b[0], a[2] - b[2])];
      const perimeter = weights.reduce((sum, length) => sum + length, 0);
      const radius = Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0])) / perimeter;
      if (!Number.isFinite(radius) || radius < (tree ? .40 : .25)) continue;
      const [x, y, z] = a.map((coord, axis) => (coord * weights[0] + b[axis] * weights[1] + c[axis] * weights[2]) / perimeter);
      available.push({ x, y, z, radius, size: Math.min(tree ? 1.25 : .85, radius * .85), tree });
    }
    available.sort((a, b) => b.radius - a.radius);
    const placed = [];
    for (const plant of available) {
      if (placed.some(other => Math.hypot(plant.x - other.x, plant.z - other.z) < 5.5)) continue;
      placed.push(plant);
      if (placed.length >= limit) break;
    }
    return placed;
  }
  function disposeStudyScene(group) {
    group?.traverse(node => {
      if (node.userData.studyGeometry) node.geometry?.dispose();
      if (node.userData.studyMaterial) for (const material of [].concat(node.material ?? [])) material.dispose();
    });
  }

  async function rebuild3D(background = false) {
    if (!view3D || view !== '3d' && !background) return;
    setViewportToolsReady(false);
    const revision = modelRevision;
    const group = new THREE.Group();
    pendingScene = group;
    const isCurrent = () => pendingScene === group && revision === modelRevision &&
      (view === '3d' || background && (journeysActive() || $('render-preview').open));
    try {
      await yieldToBrowser();
      if (!isCurrent() || !await renderInBatches(buildStudyScene(group), isCurrent) || !isCurrent()) return;
      view3D.setStudyObjects(group);
      disposeStudyScene(currentGroup);
      for (const geometry of retiredGeometry) geometry.dispose();
      retiredGeometry.clear();
      currentGroup = group;
      sceneRevision = revision;
      if (view === '3d' && !journeysActive()) {
        $('stage').hidden = false;
        setViewportToolsReady(true);
        $('plan-stage').hidden = true;
        update3DSelection();
        $('view-notice').hidden = true;
      }
    } catch (error) {
      if (background) throw error;
      if (isCurrent()) show3DUnavailable(error);
    } finally {
      if (currentGroup !== group) disposeStudyScene(group);
      if (pendingScene === group) pendingScene = null;
    }
  }

  function* buildStudyScene(scene, exportModel = false) {
    const splashActivities = scene.userData.splashActivities = [];
    const activity = state.context3D.activity;
    const smoothMassing = state.smoothMassing;
    const visible = key => exportModel ? objLayers.has(key) : state.context3D[key] && (activity || !activityLayers.has(key));
    const customProgramColor = program => Object.hasOwn(parcelUses, program)
      && state.appearance.programs[program].color.toLowerCase() !== parcelUses[program][1];
    if (!exportModel) for (const [id, key] of sceneLayers) {
      $(id).setAttribute('aria-pressed', visible(key));
      $(id).disabled = !activity && activityLayers.has(key);
    }
    if (!exportModel) {
      view3D.showFauna(visible('fauna'));
      view3D.showPeople(visible('people'));
    }
    if (visible('people')) {
      const key = visible('generated') ? [...displayed.keys()].map(id => id + ':' + massingCache.get(id)?.key).join('|')
        + [...displayedParks.values()].map(park => park.id + ':' + park.key).join('|')
        + JSON.stringify(state.placed) + Boolean(casinoVisible()) : 'network only';
      if (key !== peopleLayout) {
        peopleLayout = key;
        const [visits, destinations, routes] = roamingApproaches(visible('generated'));
        view3D.setStudyPaths(visits, [], destinations, routes);
      }
    }
    const materials = {};
    for (const object of exportModel || decks.length ? [] : corridorObjects) {
      materials[object.path] = object.parts.map(part => {
        const tier = networkMaterialTiers.get(part.color?.join(','));
        const item = state.appearance.paths[tier];
        return item ? { color: item.color, map: textureFor(item), keepStudyColor: true } : null;
      });
    }
    const showTerrain = visible('terrain'), showCells = visible('parcels');
    const parks = visible('generated') ? [...displayedParks.values()] : [];
    const shownDecks = visible('network') ? decks.filter(layer => exportModel || state.appearance.paths[layer.tier].deckVisible) : [];
    const studyPaths = visible('routes') ? graph.guides.filter(guide => graph.grounds[guide.tier].visible).map(guide => ({
      ...guide, strip: studyPathStrip(guide, graph.grounds[guide.tier]),
    })) : [];
    if (!exportModel && (showCells || parks.length || showTerrain && (parcelGrades.size || shownDecks.length))) {
      const parcels = showCells ? [...cells.values()].map(cell => ({
        rings: cell.rings, color: state.appearance.programs[cellUse(cell.id)].color,
      })) : [];
      const key = JSON.stringify([showTerrain, parcels.map(parcel => parcel.color), parks.map(park => [park.id, park.key]), gradingRevision,
        shownDecks.map(layer => layer.tier)]);
      const { min, max } = view3D.bounds;
      groundPaint ??= terrainPaint([min.x, min.z, max.x, max.z], terrainColor);
      if (key !== groundPaintKey) {
        const planting = parks.flatMap(park => [
          { rings: park.cell.rings, color: parkPalette.grass },
          ...park.finishes.filter(item => item.kind !== 'step').map(({ rings, kind }) => ({ rings, color: parkPalette[kind] })),
        ]);
        groundPaint.paint(showTerrain, parcels, planting, [...parcelGrades.values()].map(grade => grade.surface));
        groundPaintKey = key;
      }
      for (const object of terrainObjects) materials[object.path] = object.parts.map(() => ({
        color: '#ffffff', map: groundPaint.map, alphaTest: .5,
      }));
    }
    const stairs = parkStairCuts(parks);
    const paving = shownDecks.concat(studyPaths.flatMap(({ strip }) => strip ? [{ ...strip, triangles: strip.indices }] : []), stairs.layers);
    const replaceTerrain = paving.length && (showTerrain || showCells || parks.length);
    const trimGround = replaceTerrain ? groundBelowDecks(paving) : null;
    const layers = { ...Object.fromEntries(Object.keys(groups).map(group => [group, visible(group)])),
      terrain: !replaceTerrain && (showTerrain || showCells || parks.length > 0), parcels: false, network: !decks.length && visible('network') };
    if (exportModel) scene.userData.sourceLayers = layers;
    else view3D.apply({ layers, cut: { axis: 'off', level: 0 }, edits: {}, materials });
    yield;
    function addSurface({ positions, indices, uv, glazing, opacity = .62, renderRole, keepStudyColor, noShadow }, color, flatShading = false, map = null) {
      if (!indices.length) return;
      const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      if (renderRole === 'paving' && !map) {
        map = pavingFinish();
        uv = [];
        for (let i = 0; i < positions.length; i += 3) uv.push(positions[i] / 4.2, positions[i + 2] / 4.2);
      }
      if (uv) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geometry.setIndex(indices);
      geometry.computeVertexNormals();
      const options = { color, map, side: THREE.DoubleSide, flatShading };
      const material = glazing
        ? new THREE.MeshStandardMaterial({ ...options, roughness: .31, metalness: .14, envMap: studioSky(),
          envMapIntensity: .55, transparent: true, opacity, depthWrite: false })
        : renderRole === 'water'
          ? new THREE.MeshStandardMaterial({ ...options, roughness: .29, metalness: .1, envMap: studioSky(), envMapIntensity: .65 })
          : renderRole === 'stone' || renderRole === 'paving'
            ? new THREE.MeshStandardMaterial({ ...options, roughness: .89 })
            : new THREE.MeshLambertMaterial(options);
      if (keepStudyColor) material.userData.keepStudyColor = true;
      const mesh = new THREE.Mesh(geometry, material);
      mesh.userData = { studyGeometry: true, studyMaterial: true, glazing, renderRole, noShadow };
      scene.add(mesh);
      return mesh;
    }
    if (replaceTerrain) for (const object of terrainObjects) {
      const key = shownDecks.map(layer => layer.tier).join('/') + (studyPaths.length ? '/' + groundNetworkKey : '') + stairs.key;
      const { walls, ...surface } = groundMeshForDecks(object,key,trimGround);
      const map = exportModel ? null : groundPaint.map;
      const mesh = addSurface({ ...surface, renderRole: 'terrain' }, map ? '#ffffff' : terrainColor, true, map);
      if (mesh) {
        mesh.name = object.path;
        if (map) mesh.material.alphaTest = .5;
        mesh.userData.studyGround = true;
      }
      if (showTerrain) {
        const edge = addSurface({ ...walls, renderRole:'terrain' }, gradeColors.retaining);
        if (edge) edge.name = 'Terrain retaining walls at path cuts';
      }
      yield;
    }
    if (showTerrain && groundBacking) {
      const infill = (studyPaths.length || stairs.layers.length) && trimGround ? trimGround(groundBacking.positions, groundBacking.indices, false) : groundBacking;
      const mesh = addSurface({ ...infill, renderRole:'terrain' },terrainColor,true);
      if (mesh) {
        mesh.name = 'Ground below the site terrain';
        mesh.userData.studyGround = true;
      }
    }
    for (const layer of shownDecks) {
      const style = state.appearance.paths[layer.tier];
      const { geometry } = geometryForDeck(layer);
      const cap = new THREE.MeshStandardMaterial({ color: style.color, map: textureFor(style) ?? pavingFinish(), side: THREE.DoubleSide,
        roughness: .93,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
      const edge = new THREE.MeshLambertMaterial({ color: new THREE.Color(style.color).lerp(new THREE.Color('#3d4355'), .28), side: THREE.DoubleSide });
      cap.userData.keepStudyColor = edge.userData.keepStudyColor = true;
      const mesh = new THREE.Mesh(geometry, [cap, edge]);
      mesh.userData.studyMaterial = true;
      mesh.userData.renderRole = 'network';
      mesh.userData.networkTier = layer.tier;
      scene.add(mesh);
      yield;
    }
    if (showTerrain || showCells) {
      const land = new Map();
      for (const [id, grade] of parcelGrades) {
        const color = state.appearance.programs[cellUse(id)].color;
        const tint = showTerrain ? new THREE.Color(gradeColors.grade).lerp(new THREE.Color(color), .57) : color;
        const parts = showTerrain ? [grade.surface, grade.walls, ...grade.entries.flatMap(entry => entry.mesh ?? [])] : [grade.surface];
        for (const part of parts) {
          const top = part.kind === 'grade';
          const tone = showCells && top ? tint : gradeColors[part.kind];
          const key = part.kind + new THREE.Color(tone).getHexString();
          if (!land.has(key)) land.set(key, { tone, top, positions: [], indices: [] });
          const face = top && trimGround ? trimGround(part.positions, part.indices, showTerrain) : part;
          if (face.walls?.indices.length) addSurface({ ...face.walls, renderRole:'terrain' }, gradeColors.retaining);
          const piece = land.get(key), offset = piece.positions.length / 3;
          for (const point of face.positions) piece.positions.push(point);
          for (const index of face.indices) piece.indices.push(index + offset);
        }
      }
      for (const part of land.values()) {
        const surface = addSurface(part, part.tone, true);
        if (surface) surface.userData.renderRole = 'terrain';
        if (surface && part.top) surface.userData.studyGround = true;
      }
    }
    const addSoftMass = (form, parent = scene, style, renderRole = 'unassigned', keepStudyColor = customProgramColor(renderRole), smooth = false) => {
      const { x, y, z, color, faceted = false } = form;
      const subdivided = smooth && smoothMassingGeometry(form);
      const geometry = subdivided || organicGeometry(form);
      if (!geometry) return;
      const material = new THREE.MeshLambertMaterial({ color: style?.color ?? color, map: style ? textureFor(style) : null,
        side: THREE.DoubleSide, flatShading: faceted && !subdivided });
      if (keepStudyColor) material.userData.keepStudyColor = true;
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.userData = { studyGeometry: true, studyMaterial: true, renderRole };
      parent.add(mesh);
    };
    const plants = [];
    const surfaceMeshes = new Map();
    function batchSurface(color, { positions, indices, uv, glazing = false, opacity, renderRole = 'detail', flatShading = true, keepStudyColor = false, noShadow = false }, map = null, x = 0, y = 0, z = 0) {
      if (!indices.length) return;
      const key = [color, map?.uuid, renderRole, flatShading, keepStudyColor, noShadow, glazing, opacity].join('/');
      if (!surfaceMeshes.has(key)) surfaceMeshes.set(key, { color, map, glazing, opacity, renderRole, flatShading, keepStudyColor, noShadow, positions: [], indices: [], uv: map ? [] : undefined });
      const buffer = surfaceMeshes.get(key);
      const offset = buffer.positions.length / 3;
      for (let i = 0; i < positions.length; i += 3) buffer.positions.push(positions[i] + x, positions[i + 1] + y, positions[i + 2] + z);
      for (const index of indices) buffer.indices.push(index + offset);
      if (buffer.uv && uv) for (const coord of uv) buffer.uv.push(coord);
    }
    const addPodiumSlabs = (slabs, style, program) => {
      for (const slab of slabs) {
        const geometry = organicGeometry(slab);
        if (!geometry) continue;
        const mesh = { positions: geometry.getAttribute('position').array, indices: geometry.index.array,
          uv: geometry.getAttribute('uv').array, renderRole: slab.arcadeShop ? 'stone' : slab.band ? 'detail' : program ?? 'detail',
          keepStudyColor: slab.arcadeShop || customProgramColor(program) };
        const color = slab.podiumFoundation ? '#b8b9b3' : slab.arcadeShop ? arcadeShopStone : program ? slab.band ? storeySlabTone(style.color) : style.color
          : slab.band ? podiumPaving : podiumTone(style.color, slab.tier);
        batchSurface(color, mesh,
          slab.band || slab.arcadeShop ? null : textureFor(style), slab.x, slab.y, slab.z);
        geometry.dispose();
      }
    };
    let trimWalk;
    const addPodium = (platform, style, program) => {
      const { podiums, plates } = parcelSlabs(platform);
      addPodiumSlabs(podiums, style);
      if (platform.bridges?.length) addPodiumSlabs(platform.bridges, style, program);
      for (const [podium, levelPlates] of Map.groupBy(plates, plate => Boolean(plate.podium))) {
        batchSurface(podium ? podiumPaving : storeySlabTone(style.color), slabPlateMesh(levelPlates));
      }
      if (platform.passage || platform.groundPaving?.length) trimWalk ??= trimPodiumWalks(shownDecks, visible('network') && !decks.length,
        studyPaths.map(({ strip }) => strip).filter(Boolean));
      for (const [color, surface] of podiumSurfaces(platform, trimWalk)) {
        const planting = color === podiumPlants || color === podiumGarden || color === arcadePlanting;
        batchSurface(color, { ...surface, renderRole: surface.renderRole ?? (surface.glazing ? 'glazing' : planting ? 'planting' : 'detail') });
        if (planting) plants.push(...plantingPoints(surface, color === podiumGarden));
      }
      if (platform.groundPlants?.length || platform.groundSeating?.length) {
        terraceFurniture.push({ features: [...(platform.groundPlants ?? []), ...(platform.groundSeating ?? [])],
          elevation: (x, z) => designGround(x, z, platform.grade ?? 0) + .22 });
      }
    };
    const terraceFurniture = [];
    if (visible('generated')) {
      if (casinoVisible()) for (const part of casino.parts) {
        const role = part.style === 'garden' ? 'planting' : ['glass', 'lobby'].includes(part.style) ? 'glazing' : 'commercial';
        batchSurface(casinoColors[part.style], { ...part, renderRole: role });
        if (part.roofPlanting) plants.push(...plantingPoints(part, true, 6));
      }
      for (const [id, forms] of displayed) {
        const program = cellUse(id), style = state.appearance.programs[program];
        const platform = massingCache.get(id);
        const civic = platform.amenity;
        const civicColor = style.color === parcelUses.amenities[1] ? amenityMassColors[civic?.program] : null;
        const civicStyle = civicColor ? { ...style, color: civicColor } : style;
        const renderRole = civic?.program === 'library' ? 'amenityLibrary' : civic?.program === 'museum' ? 'amenityMuseum' : program;
        addPodium(platform, style, program);
        for (const terrace of platform.terraces) {
          if (terrace.features?.length) terraceFurniture.push({ features: terrace.features, elevation: () => terrace.y + .025 });
        }
        for (const form of forms) {
          for (const { shape } of form.terraceBands ?? [{ shape: form }]) {
            addSoftMass(shape, scene, civicStyle, renderRole, customProgramColor(program), smoothMassing);
          }
          if (form.atrium) {
            addSoftMass({ ...form.atrium.core, color: '#d2dadb' }, scene, null, 'detail');
            for (const [color, surface] of atriumSurfaces(form.atrium)) batchSurface(color, surface);
          }
          if (form.storeySlabs) {
            const color = storeySlabTone(style.color);
            const slabs = storeySlabMesh(form, false);
            if (form.roofSlab) {
              const geometry = organicGeometry(form.roofSlab);
              if (geometry) {
                const { x, y, z } = form.roofSlab;
                batchSurface(color, { positions: geometry.attributes.position.array, indices: geometry.index.array }, null, x, y, z);
                geometry.dispose();
              }
            }
            if (slabs.joins) batchSurface(podiumPaving, { ...slabs.joins, renderRole: 'stone' });
            if (slabs.shades) batchSurface(color, slabs.shades);
            if (slabs.panes) batchSurface('#96b4ca', slabs.panes);
          }
          for (const [color, surface] of commercialFacadeSurfaces(form, designGround)) {
            batchSurface(color, { ...surface, renderRole: surface.glazing ? 'glazing' : 'detail' });
          }
        }
        for (const part of civic?.solids ?? []) {
          const [color, role] = amenityFinishes[part.kind];
          if (part.groundFollowing) {
            const surface = amenityGroundSurface(id, part);
            const ground = trimGround ? trimGround(surface.positions,surface.indices,false) : surface;
            batchSurface(color, { ...ground, renderRole: role, noShadow: part.surfaceOnly, flatShading: !part.surfaceOnly, keepStudyColor: civic.program === 'plaza' });
          } else addSoftMass({ ...part, color }, scene, null, role, civic.program === 'plaza');
        }
        for (const panel of civic?.panels ?? []) {
          const [color, role] = amenityFinishes[panel.kind];
          batchSurface(color, { ...panel, renderRole: role });
        }
        if (civic?.program === 'splash') {
          const elevation = (x, z) => parcelGround(id, x, z, cells.get(id).y);
          if (!exportModel) {
            const effect = createSplashActivity(civic, elevation, visible('people'));
            scene.add(effect.droplets, effect.visitors);
            splashActivities.push(effect);
          }
          terraceFurniture.push({ features: civic.furniture, elevation: (x, z) => elevation(x, z) + .18 });
        }
        yield;
      }
      for (const span of spans) if (!span.error) {
        const program = cellUse(span.config.a);
        addSoftMass(span, scene, state.appearance.programs[program], program);
      }
      for (const park of parks) for (const surface of [...park.structures, ...park.steps]) {
        const ground = surface.kind === 'parkGround' && trimGround ? trimGround(surface.positions,surface.indices,false) : surface;
        const renderRole = ['paving', 'court', 'step'].includes(surface.kind) ? 'paving'
          : surface.kind === 'pond' ? 'water' : surface.kind === 'frame' ? 'stone' : 'detail';
        batchSurface(parkPalette[surface.kind], { ...surface, ...ground, renderRole });
      }
      yield;
    }
    for (const [id, config] of visible('generated') ? Object.entries(state.placed) : []) {
      const item = placementFor(id, config);
      const program = cellUse(id), style = state.appearance.programs[program];
      const pivot = new THREE.Group();
      pivot.rotation.y = item.rotation;
      pivot.position.set(item.x, item.y, item.z);
      if (item.asset) {
        const geometry = item.asset.source.clone(true);
        const material = new THREE.MeshLambertMaterial({ color: style.color, map: textureFor(style), side: THREE.DoubleSide });
        if (customProgramColor(program)) material.userData.keepStudyColor = true;
        const placedMaterial = source => {
          if (source.userData.architecturalGlazing && !source.envMap) source.envMap = studioSky();
          return source.userData.keepStudyColor ? source : material;
        };
        geometry.traverse(node => {
          if (!node.isMesh) return;
          node.material = Array.isArray(node.material) ? node.material.map(placedMaterial) : placedMaterial(node.material);
          node.userData.renderRole = program;
        });
        geometry.userData.studyMaterial = true;
        geometry.material = material;
        geometry.scale.set(...item.scaleVector);
        pivot.add(geometry);
        if (item.asset.terracePeople && visible('people') && !exportModel) {
          const visitors = new THREE.Group();
          visitors.userData.terraceVisitors = true;
          visitors.name = 'Tower V1 · Visitors on the garden terrace';
          const [sx, sy, sz] = item.scaleVector;
          for (const [x, y, z, angle] of item.asset.terracePeople) {
            const person = journeyFigure('visitor');
            person.position.set(x * sx, y * sy, z * sz);
            person.rotation.y = angle;
            visitors.add(person);
          }
          pivot.add(visitors);
        }
      } else {
        const polygon = ovalFootprint(item.w, item.d).map(point => ({ ...point, roof: item.height }));
        addSoftMass({ x: 0, y: 0, z: 0, color: item.color, polygon, holes: [] }, pivot, style, program);
      }
      scene.add(pivot);
      addPodium(item, style, program);
      for (const terrace of item.terraces) {
        if (terrace.features?.length) terraceFurniture.push({ features: terrace.features, elevation: () => terrace.y + .025 });
      }
      addPodiumSlabs(item.footings, style);
      if (item.plaza.length) {
        const vertices = item.plaza.flatMap(point => [point.x, designGround(point.x, point.z, item.grade) + .18, point.z]);
        const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
        geometry.setIndex([0, 1, 3, 1, 2, 3, 3, 4, 5, 3, 5, 7, 5, 6, 7]);
        geometry.computeVertexNormals();
        const plaza = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color: '#d5a962', side: THREE.DoubleSide }));
        plaza.userData = { studyGeometry: true, studyMaterial: true };
        scene.add(plaza);
      }
      if (!exportModel) {
        const marker = new THREE.Mesh(new THREE.SphereGeometry(1.6, 10, 8), new THREE.MeshLambertMaterial({ color: '#f4d369' }));
        marker.position.set(item.entrance.x, item.y + 1.5, item.entrance.z);
        marker.userData = { studyGeometry: true, studyMaterial: true };
        scene.add(marker);
      }
      const target=item.node??item.pathEntry;
      if (target && visible('routes') && !exportModel) addPath({ ...item.entrance, y: item.y }, target, '#f1c77a');
      yield;
    }
    if (visible('generated')) addParkObjects(scene, [...displayedParks.values(), ...terraceFurniture]);
    if (plants.length) {
      const shrubs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0),
        new THREE.MeshLambertMaterial({ color: '#506942', flatShading: true }), plants.length);
      const matrix = new THREE.Matrix4();
      for (const [i, { x, y, z, size, tree }] of plants.entries()) {
        matrix.makeScale(size, size * (tree ? 1.1 : .82), size);
        matrix.setPosition(x, y + size * (tree ? 2.2 : .67), z);
        shrubs.setMatrixAt(i, matrix);
      }
      shrubs.userData = { studyGeometry: true, studyMaterial: true, renderRole: 'planting' };
      scene.add(shrubs);
      const treePositions = plants.filter(plant => plant.tree);
      if (treePositions.length) {
        const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(.09, .14, 1, 6),
          new THREE.MeshLambertMaterial({ color: '#795d48', flatShading: true }), treePositions.length);
        for (const [i, { x, y, z, size }] of treePositions.entries()) {
          matrix.makeScale(1, size * 1.8, 1);
          matrix.setPosition(x, y + size * .88, z);
          trunks.setMatrixAt(i, matrix);
        }
        trunks.userData = { studyGeometry: true, studyMaterial: true };
        scene.add(trunks);
      }
    }
    for (const buffer of surfaceMeshes.values()) addSurface(buffer, buffer.color, buffer.flatShading, buffer.map);
    for (const { a, b, tier, strip } of studyPaths) {
      const ground = graph.grounds[tier];
      const style = state.appearance.paths[tier];
      if (strip) addGroundStrip(strip, style);
      if (!exportModel) addPath(a, b, style.color, ground);
    }
    if (!exportModel && visible('routes')) {
      for (const connection of graph.connections.filter(item => !item.automatic && item.valid)) {
        if (graph.grounds[connection.a.tier].visible && graph.grounds[connection.b.tier].visible) addPath(connection.a, connection.b, '#362238');
      }
      const tested = computeWalk();
      if (tested?.points) for (let i = 1; i < tested.points.length; i++) addPath(tested.points[i - 1], tested.points[i], '#f4ca5a');
    }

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
      scene.add(line);
    }
    function addGroundStrip({ positions, indices }, style) {
      const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      const uv = [];
      for (let i = 0; i < positions.length; i += 3) uv.push(positions[i] / 6, positions[i + 2] / 6);
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geometry.setIndex(indices);
      geometry.computeVertexNormals();
      const strip = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color: style.color, map: textureFor(style), side: THREE.DoubleSide, transparent: true, opacity: .66 }));
      strip.material.userData.keepStudyColor = true;
      strip.userData = { studyGeometry: true, studyMaterial: true, renderRole: 'network' };
      scene.add(strip);
    }
  }

  function update3DSelection() {
    if (!view3D || view !== '3d') return;
    $('selection-marker').hidden = !selected || presentation.open;
    const placed = mode === 'building' && state.placed[selected];
    let outline;
    if (selected && !presentation.open) {
      const ids = placed ? [selected, ...placed.siteCells] : selectionCells(selected).map(cell => cell.id);
      const points = ids.flatMap(id => {
        const cell = cells.get(id);
        return cell.rings.flatMap(ring => ring.flatMap((point, index) =>
          [point, ring[(index + 1) % ring.length]].map(([x, z]) => new THREE.Vector3(x, parcelGround(id, x, z, cell.y) + .6, z))));
      });
      const geometry = new THREE.BufferGeometry().setFromPoints(points);
      outline = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: '#ffed70', depthTest: false, depthWrite: false }));
      outline.renderOrder = 20;
      const civic = displayed.has(selected) && massingCache.get(selected)?.amenity?.program;
      const label = displayedParks.get(selected)?.journeyEvent?.setting === 'park-playground' ? 'Playground'
        : residentCommunity(selected) && cellUse(selected) === 'amenities' ? 'Community centre for older residents'
        : civic === 'splash' ? amenityTypes.splash[0] : parcelUses[cellUse(selected)][0];
      $('selection-name').textContent = placed ? buildingName(placed) : cells.get(selected).label + ' · ' + label;
      $('frame-cell').textContent = placed ? 'Frame building' : 'Frame parcel';
    }
    view3D.setStudyOutline(outline);
  }

  function* prepareDesign() {
    journeyPlaygrounds = new Set(state.journeys.areas.map(area => area.stops?.family?.playground).filter(playgroundParcel));
    graph = buildLayeredNetwork(state, sample);
    groundNetworkKey = JSON.stringify([graph.guides, graph.grounds, Object.values(state.appearance.paths).map(path => path.thickness)]);
    yield* gradeSite();
    displayed = new Map();
    displayedParks = new Map();
    const landscapes = landscapeGroups([...cells.values()].filter(cell => hasMassing(cell.id) && effectiveRules(cell.id).layout === 'park'));
    for (const [id, cell] of cells) {
      if (!hasMassing(id)) continue;
      const config = effectiveRules(id);
      if (config.layout === 'park') {
        const seed = config.seed ^ config.parkSeed;
        const landscape = landscapes.get(id);
        const key = [config.parkDensity, config.journeyLandscape, seed, landscape.key, groundNetworkKey].join('/');
        if (parkCache.get(id)?.key !== key) parkCache.set(id, { key, ...generatePark(cell, config, seed, importedParcelGround(cell), groundContext, landscape) });
        displayedParks.set(id, parkCache.get(id));
      } else {
        const key = JSON.stringify(config) + (parcelGrades.has(id) ? '/grade/' + gradingRevision : '')
          + (graph.guides.length || config.podium === 'layered' || config.amenityProgram === 'transit' ? '/access/' + groundNetworkKey : '');
        if (massingCache.get(id)?.key !== key) massingCache.set(id, { key, ...parcelMassing(id, config) });
        const result = massingCache.get(id);
        if (hasParcelDesign(result)) displayed.set(id, result.masses);
      }
      yield;
    }
    spans = state.merges.map(config => {
      const a = displayed.has(config.a) ? massingCache.get(config.a).key : '';
      const b = displayed.has(config.b) ? massingCache.get(config.b).key : '';
      const layer = config.surface && config.surface !== 'mapped' ? config.surface : null;
      const key = JSON.stringify([config, a, b, layer && [graph.grounds[layer], graph.guides.filter(guide => guide.tier === layer)]]);
      if (!spanCache.has(key)) {
        if (spanCache.size > 70) spanCache.clear();
        spanCache.set(key, computeSpan(config));
      }
      return { ...spanCache.get(key), config };
    });
  }

  function refresh(persist = false) {
    if (restoring) return;
    for (const _ of prepareDesign()) { /* Apply interactive edits as one update. */ }
    renderDesign();
    if (persist) stash();
  }

  function renderSelection() {
    updateCell();
    if (selected) { updateMergeStatus(); renderMerges(); }
    draw();
    if (tool === 'network') compareWalks();
    if (tool === 'network') updateTransfers();
    if (solarActive()) updateSolarReadout();
    update3DSelection();
  }

  function renderDesign() {
    modelRevision++;
    journeyFrames = new WeakMap();
    unavailableJourneyRenders = new WeakSet();
    physicalCache = null;
    solarModelSent = false;
    solarKey = '';
    solarResults = null;
    solarRequest++;
    $('casino-study').hidden = !casino;
    $('show-casino-study').checked = Boolean(casinoVisible());
    $('show-casino-study').disabled = !casino || casinoConflict();
    $('frame-casino').disabled = !casinoVisible();
    $('casino-status').textContent = casino && casinoConflict() ? 'A placed building takes precedence over this study.'
      : 'The taller casino wing and the low cultural centre share a curved shell. The upper crossing leads to the rooftop garden, and the lower public route leads into the cultural centre.';
    if (journeysActive()) updateJourneys();
    renderSelection();
    rebuild3D();
    if (solarActive()) updateSolar();
    if (mode === 'drawing' && drawingTab === 'sheets') sheets?.project();
    if (physicalActive()) updatePhysicalControls();
    $('apply-tier').disabled = $('delete-edge').disabled = edgeSelection === null || !state.edges[edgeSelection];
    const tight = [...cells.keys()].filter(id => hasMassing(id) && !displayed.has(id) && !displayedParks.has(id)).length;
    $('park-legend').hidden = !displayedParks.size;
    $('readout').textContent = state.edges.length + ' segments · ' + displayed.size + ' populated cells'
      + (displayedParks.size ? ' · ' + displayedParks.size + ' landscaped cells' : '')
      + (tight ? ' · ' + tight + ' with no fit' : '') + ' · ' + Object.keys(state.placed).length + ' landmarks';
  }

  const viewChoice = $('saved-view-choice');
  const viewStatus = $('saved-view-status');
  const cameraEditor = $('view-camera-controls');
  const cameraProjection = $('view-camera-projection');
  const focalRange = $('view-camera-focal-range');
  const focalLength = $('view-camera-focal-length');
  const cameraPositionForm = $('view-camera-position');
  const cameraFields = Object.fromEntries(['position', 'target'].map(key =>
    [key, [...cameraPositionForm.querySelectorAll('[data-coordinate="' + key + '"]')]]));
  let cameraPositionDirty = false;
  for (const input of [focalRange, focalLength]) [input.min, input.max] = focalLengthRange;

  function syncCameraEditor(camera, resetPosition = false) {
    if (resetPosition) {
      cameraPositionDirty = false;
      $('view-camera-status').textContent = '';
    }
    cameraProjection.value = camera.projection;
    $('view-camera-lens').hidden = camera.projection !== 'perspective';
    focalRange.value = focalLength.value = camera.focalLength;
    if (!cameraPositionDirty) {
      for (const [key, inputs] of Object.entries(cameraFields)) {
        inputs.forEach((input, i) => { input.value = camera[key][i].toFixed(2); });
      }
    }
  }

  function openCameraEditor() {
    if ($('saved-views').open && cameraEditor.open && view3D?.available()) syncCameraEditor(view3D.cameraState(), true);
  }
  $('saved-views').addEventListener('toggle', openCameraEditor);
  cameraEditor.addEventListener('toggle', openCameraEditor);

  function applyCameraLens(input) {
    if (view === '3d' && view3D?.available()) view3D.setCameraLens(cameraProjection.value, input.valueAsNumber);
  }
  cameraProjection.addEventListener('change', () => applyCameraLens(focalLength));
  focalRange.addEventListener('input', () => applyCameraLens(focalRange));
  focalLength.addEventListener('change', () => applyCameraLens(focalLength));
  cameraPositionForm.addEventListener('input', () => { cameraPositionDirty = true; });

  function applyCameraPosition() {
    if (!cameraPositionDirty) return true;
    cameraEditor.open = true;
    if (!cameraPositionForm.reportValidity()) return false;
    const coordinates = Object.fromEntries(Object.entries(cameraFields).map(([key, inputs]) =>
      [key, inputs.map(input => input.valueAsNumber)]));
    if (!view3D.restoreCamera({ ...view3D.cameraState(), ...coordinates })) {
      $('view-camera-status').textContent = 'Choose a separate camera and aim point within range of the site.';
      return false;
    }
    syncCameraEditor(view3D.cameraState(), true);
    return true;
  }
  cameraPositionForm.addEventListener('submit', event => {
    event.preventDefault();
    if (view === '3d' && view3D?.available()) applyCameraPosition();
  });

  function updateSavedViews(index = viewChoice.selectedIndex) {
    options(viewChoice, state.viewpoints.map(({ name }, i) => [String(i), name]));
    if (state.viewpoints[index]) viewChoice.selectedIndex = index;
    $('saved-view-library').hidden = !state.viewpoints.length;
    syncStudioViews();
  }

  function setViewportToolsReady(ready) {
    $('quick-render').disabled = $('saved-view-menu').disabled = $('smooth-massing').disabled = !ready;
    $('smooth-massing').setAttribute('aria-pressed', state.smoothMassing);
    if (ready) openCameraEditor();
  }

  function recallView(index) {
    const entry = state.viewpoints[index];
    if (!entry || !view3D?.available() || !view3D.restoreCamera(entry.camera)) return false;
    if (!presentation.open) {
      savedCamera = view3D.cameraState();
      frame3D = savedCamera.frame;
      syncCameraEditor(savedCamera, true);
      saveWorkspace();
    }
    return true;
  }

  $('save-view-form').addEventListener('submit', event => {
    event.preventDefault();
    if (view !== '3d' || !view3D?.available()) return;
    const input = $('saved-view-name');
    const name = input.value.trim();
    if (!name || state.viewpoints.some(entry => entry.name.toLowerCase() === name.toLowerCase())) {
      viewStatus.textContent = name ? 'A saved view already uses that name.' : 'Enter a name for the view.';
      input.focus();
      return;
    }
    if (!applyCameraPosition()) return;
    state.viewpoints.push({ name, camera: view3D.cameraState() });
    updateSavedViews(state.viewpoints.length - 1);
    viewStatus.textContent = 'View saved.';
    input.value = '';
    void stash({ geometry: false });
  });
  $('recall-view').addEventListener('click', () => {
    viewStatus.textContent = recallView(viewChoice.selectedIndex) ? '' : 'This viewpoint can no longer be framed.';
  });
  $('update-view').addEventListener('click', () => {
    const entry = state.viewpoints[viewChoice.selectedIndex];
    if (!entry || !view3D?.available() || !applyCameraPosition()) return;
    entry.camera = view3D.cameraState();
    syncStudioViews();
    viewStatus.textContent = 'Camera updated.';
    void stash({ geometry: false });
  });
  $('remove-view').addEventListener('click', () => {
    const index = viewChoice.selectedIndex;
    if (!state.viewpoints[index]) return;
    state.viewpoints.splice(index, 1);
    updateSavedViews(Math.min(index, state.viewpoints.length - 1));
    viewStatus.textContent = 'View removed.';
    if (!state.viewpoints.length) $('saved-view-name').focus();
    void stash({ geometry: false });
  });
  $('draw-saved-view').addEventListener('click', () => {
    const entry = state.viewpoints[viewChoice.selectedIndex];
    if (!entry) return;
    studioViewToOpen = entry.name;
    drawingTab = 'studio';
    document.querySelector('[data-mode="drawing"]').click();
  });

  function showPresentationView(index) {
    const entry = state.viewpoints[index];
    if (!entry) return;
    presentationIndex = index;
    $('presentation-view-name').textContent = entry.name;
    $('presentation-view-count').textContent = (index + 1) + ' / ' + state.viewpoints.length;
    $('previous-view').disabled = index === 0;
    $('next-view').disabled = index === state.viewpoints.length - 1;
    $('presentation-view-status').textContent = recallView(index) ? '' : 'This viewpoint can no longer be framed.';
  }

  $('present-views').addEventListener('click', () => {
    const index = viewChoice.selectedIndex;
    if (presentation.open || !state.viewpoints[index] || !view3D?.available()) return;
    presentationCamera = view3D.cameraState();
    presentation.prepend($('stage'));
    presentation.showModal();
    update3DSelection();
    showPresentationView(index);
    if (document.fullscreenEnabled) void presentation.requestFullscreen().catch(() => {});
  });
  $('previous-view').addEventListener('click', () => showPresentationView(presentationIndex - 1));
  $('next-view').addEventListener('click', () => showPresentationView(presentationIndex + 1));
  $('reframe-view').addEventListener('click', () => showPresentationView(presentationIndex));
  presentation.addEventListener('keydown', event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    showPresentationView(presentationIndex + (event.key === 'ArrowLeft' ? -1 : 1));
  });
  presentation.addEventListener('close', () => {
    if (document.fullscreenElement === presentation) void document.exitFullscreen().catch(() => {});
    presentation.before($('stage'));
    if (view3D?.available()) view3D.restoreCamera(presentationCamera);
    update3DSelection();
  });
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && presentation.open) presentation.close();
  });
  updateSavedViews();

  function show3DUnavailable(error) {
    setViewportToolsReady(false);
    setView('plan');
    $('view-notice').textContent = '3D is unavailable. You can keep working in Plan or choose 3D to retry.';
    $('view-notice').hidden = false;
    if (error) console.error(error);
  }

  function setView(next) {
    if (journeysActive()) next = 'plan';
    const request = ++viewRequest;
    const previous = view;
    if (next === '3d') {
      cancelMergePick();
      if (circlingJourney || journeyDraft) setJourneyCircle(false);
    }
    $('view-notice').hidden = true;
    view = next;
    if (view !== '3d' && presentation.open) presentation.close();
    $('plan-stage').hidden = view === '3d' ? Boolean(currentGroup) : mode === 'drawing' && !['diagram', 'physical'].includes(drawingTab);
    $('stage').hidden = view !== '3d' || !currentGroup;
    $('model-layers').hidden = view !== '3d';
    $('saved-views').hidden = $('quick-render').hidden = $('smooth-massing').hidden = view !== '3d';
    setViewportToolsReady(Boolean(currentGroup) && view === '3d');
    $('plan-view').setAttribute('aria-pressed', view === 'plan');
    $('model-view').setAttribute('aria-pressed', view === '3d');
    $('zoom-in').disabled = $('zoom-out').disabled = view === '3d';
    if (view === '3d') {
      $('view-notice').textContent = 'Preparing 3D…';
      $('view-notice').hidden = Boolean(currentGroup);
      void open3D(request);
    } else if (previous === '3d') {
      pendingScene = null;
    }
    saveWorkspace();
  }

  function ensureViewport() {
    if (!view3D) {
      view3D = createViewport($('stage'), viewModel, (id, { x, z }) => {
        if (presentation.open || tool !== 'parcels' && tool !== 'sun') return;
        if (cells.has(id) && cells.get(id).inCell(x, z)) { selectCell(id); return; }
        const pieces = piecesBySource.get(id) ?? [];
        const match = pieces.find(cell => cell.inCell(x, z)) ?? [...cells.values()].find(cell => cell.inCell(x, z));
        selectCell(match?.id ?? '');
      }, {
        pickGroups: ['terrain', 'parcels', 'network'], roamingTracks: partition.roamingTracks ?? [], projectBounds,
        preserveDrawingBuffer: false, pixelRatioLimit: 1.5,
        onCameraChange(camera) {
          if (presentation.open) return;
          savedCamera = camera;
          if ($('saved-views').open && cameraEditor.open) syncCameraEditor(camera);
          saveWorkspace();
        },
        onContextLost() {
          if (playback) {
            endJourneyPlayback();
            updateJourneyPresentation();
          } else if (view === '3d') show3DUnavailable();
        },
        onMiss() { if (!presentation.open && (tool === 'parcels' || tool === 'sun') && selected) selectCell(''); },
      });
    }
    return view3D;
  }

  async function prepareRenderViewport() {
    const revision = modelRevision;
    if (revision === sceneRevision && view3D?.available()) return view3D;
    if (backgroundSceneJob?.revision !== revision) {
      const task = (async () => {
        await yieldToBrowser();
        try {
          const viewport = ensureViewport();
          if (!viewport.available()) return null;
          await rebuild3D(true);
          return sceneRevision === revision ? viewport : null;
        } finally {
          if (backgroundSceneJob?.revision === revision) backgroundSceneJob = null;
          if (!view3D) $('stage').querySelector('canvas')?.remove();
        }
      })();
      backgroundSceneJob = { revision, task };
    }
    return backgroundSceneJob.task;
  }

  async function open3D(request) {
    await yieldToBrowser();
    if (request !== viewRequest) return;
    try {
      ensureViewport();
      if (!view3D.available()) { show3DUnavailable(); return; }
      if (!view3D.restoreCamera(savedCamera)) view3D.setView('axo', frame3D);
      if (solarActive()) updateSolar();
      update3DSelection();
      rebuild3D();
    } catch (error) {
      if (!view3D) $('stage').querySelector('canvas')?.remove();
      show3DUnavailable(error);
    }
  }

  let renderUrl, renderBlob, renderJob, renderRequest = 0;
  const preview = $('render-preview');
  const renderFinish = $('render-finish');
  const renderImage = $('render-image');
  const renderDownload = $('render-download');
  const renderStatus = $('render-status');

  function clearRenderImage() {
    if (renderUrl) URL.revokeObjectURL(renderUrl);
    renderImage.removeAttribute('src');
    renderImage.hidden = renderDownload.hidden = true;
    renderUrl = renderBlob = undefined;
  }

  function showRender(title, name, draw, { presentation = false } = {}) {
    if (preview.open) return;
    renderJob = { name, draw };
    $('render-preview-title').textContent = title;
    renderImage.alt = title + ' of West Village';
    $('render-finish-control').hidden = !presentation;
    renderFinish.value = 'model-colours';
    preview.showModal();
    void renderPreview();
  }

  async function renderPreview() {
    if (!preview.open || !renderJob) return;
    const request = ++renderRequest;
    const current = () => preview.open && request === renderRequest;
    const { draw } = renderJob;
    const finish = renderFinish.value;
    clearRenderImage();
    renderFinish.disabled = true;
    renderStatus.textContent = 'Rendering the current view…';
    try {
      await yieldToBrowser();
      if (!current()) return;
      const canvas = await draw(finish);
      if (!current()) return;
      const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      if (!current()) return;
      if (!png) throw new Error('Image unavailable');
      renderBlob = png;
      renderUrl = URL.createObjectURL(png);
      renderImage.src = renderUrl;
      renderImage.hidden = renderDownload.hidden = false;
      renderStatus.textContent = '';
    } catch (error) {
      console.error(error);
      if (current()) renderStatus.textContent = 'The view could not be rendered. Close this preview and try again.';
    } finally {
      if (current()) renderFinish.disabled = false;
    }
  }
  $('quick-render').addEventListener('click', () => {
    if (view !== '3d' || !currentGroup || !view3D?.available()) return;
    showRender('Quick Render', 'west-village-quick-render.png', () => view3D.illustration());
  });
  renderFinish.addEventListener('change', () => void renderPreview());
  renderDownload.addEventListener('click', () => {
    if (!renderBlob) return;
    const name = renderFinish.value === 'white-model' ? renderJob.name.replace(/\.png$/, '-white-model.png') : renderJob.name;
    download(renderBlob, 'image/png', name);
  });
  preview.addEventListener('close', () => {
    renderRequest++;
    clearRenderImage();
    renderJob = undefined;
  });

  function renderCapturedView(camera, name = '') {
    if (!camera || !Array.isArray(camera.target) || camera.target.length !== 3 || !camera.target.every(Number.isFinite) ||
        ![camera.az, camera.el, camera.halfWidth, camera.halfHeight].every(Number.isFinite) ||
        (camera.perspectiveDistance !== undefined && (!Number.isFinite(camera.perspectiveDistance) || camera.perspectiveDistance <= 0)) ||
        camera.halfWidth <= 0 || camera.halfHeight <= 0) return;
    const suffix = name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
    const title = name ? 'Presentation render · ' + name : 'Presentation render';
    const file = 'west-village-presentation-render' + (suffix ? '-' + suffix : '') + '.png';
    showRender(title, file, async finish => {
      const [{ presentationFrame }, viewport] = await Promise.all([import('./presentation-render.mjs'), prepareRenderViewport()]);
      if (!viewport) throw new Error('The current 3D scene is unavailable.');
      return viewport.illustration(presentationFrame(camera, viewport.bounds, finish));
    }, { presentation: true });
  }

  function drawingSnapshot(spec) {
    const result = [];
    let trimWalk;
    function drawSlabs(platform, group) {
      const { podiums, plates } = parcelSlabs(platform);
      for (const slab of podiums) solid(slab, group);
      for (const bridge of platform.bridges ?? []) solid(bridge, group);
      if (plates.length) {
        const { positions, indices } = slabPlateMesh(plates);
        addMesh(positions, indices, group);
      }
    }
    function drawPodiumSurfaces(platform, group) {
      if (spec.physical) {
        if (platform.posts.length) {
          const { positions, indices } = printPodiumPostSurface(selectPrintPosts(platform.posts, spec.printScale), spec.printScale);
          addMesh(positions, indices, group);
        }
        return;
      }
      if (platform.passage || platform.groundPaving?.length) trimWalk ??= trimPodiumWalks(spec.layers.network ? decks : [], spec.layers.network && !decks.length);
      for (const [, surface] of podiumSurfaces(platform, trimWalk)) addMesh(surface.positions, surface.indices, group);
    }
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
      const geometry = organicGeometry(item);
      if (!geometry) return;
      const points = geometry.attributes.position.array;
      const positions = points.map((value, index) => value + [item.x, item.y, item.z][index % 3]);
      addMesh(positions, geometry.index.array, group);
      geometry.dispose();
    }
    const parks = spec.layers.study && !spec.physical ? [...displayedParks.values()] : [];
    const stairs = parkStairCuts(parks), paths = spec.layers.network ? decks : [];
    const paving = paths.concat(stairs.layers);
    const trimGround = paving.length ? groundBelowDecks(paving) : null;
    for (const object of model.objects) {
      const group = ({river:'terrain',terrain:'terrain',context:'context'})[object.group];
      if (!group || !spec.layers[group]) continue;
      if (trimGround && object.group === 'terrain') {
        const { positions, indices, walls } = groundMeshForDecks(object, paths.map(layer => layer.tier).join('/') + stairs.key, trimGround);
        addMesh(positions,indices,group);
        addMesh(walls.positions, walls.indices, group);
      } else addMesh(object.positions, object.parts.flatMap(part => part.triangles), group);
    }
    if (groundBacking && spec.layers.terrain) addMesh(groundBacking.positions,groundBacking.indices,'terrain');
    if (spec.layers.parcels) for (const cell of cells.values()) {
      for (const ring of cell.rings) trace(ring, 'parcels', (x,z) => parcelGround(cell.id, x,z,cell.y));
    }
    if (spec.layers.terrain) for (const grade of parcelGrades.values()) {
      for (const part of [grade.surface, grade.walls, ...grade.entries.flatMap(entry => entry.mesh ?? [])]) {
        const mesh = trimGround && part === grade.surface ? trimGround(part.positions,part.indices) : part;
        addMesh(mesh.positions, mesh.indices, 'terrain');
        if (mesh.walls?.indices.length) addMesh(mesh.walls.positions, mesh.walls.indices, 'terrain');
      }
    }
    if (spec.layers.network) {
      for (const layer of decks) {
        const { positions, indices } = geometryForDeck(layer);
        addMesh(positions, indices, 'network');
      }
      if (!decks.length) for (const pieces of Object.values(partition.paths)) for (const rings of pieces) {
        for (const ring of rings) trace(ring, 'network', (x,z) => samplePath(x,z,0));
      }
    }
    if (spec.layers.routes) for (const {a,b,tier} of graph.guides) {
      trace([[a.x,a.z],[b.x,b.z]], 'routes', (x,z) => groundLevel(graph.grounds[tier],x,z,sample), false);
    }
    if (spec.layers.landmarks && casinoVisible()) for (const part of casino.parts) {
      addMesh(part.positions, part.indices, 'landmarks');
    }
    if (spec.layers.study) {
      for (const [id, forms] of displayed) {
        const platform = massingCache.get(id);
        drawSlabs(platform, 'study');
        drawPodiumSurfaces(platform, 'study');
        for (const part of platform.amenity?.solids ?? []) {
          if (part.groundFollowing && !spec.physical) {
            const { positions, indices } = amenityGroundSurface(id, part);
            addMesh(positions, indices, 'study');
          } else if (!spec.physical || !part.surfaceOnly && !['water', 'lanes', 'glass'].includes(part.kind)) solid(part, 'study');
        }
        if (!spec.physical) for (const { positions, indices } of platform.amenity?.panels ?? []) addMesh(positions, indices, 'study');
        for (const item of forms) {
          for (const { shape } of item.terraceBands ?? [{ shape: item }]) solid(shape, 'study');
          if (item.roofSlab) solid(item.roofSlab, 'study');
          if (item.atrium) {
            solid(item.atrium.core, 'study');
            if (!spec.physical) for (const [, surface] of atriumSurfaces(item.atrium)) {
              if (!surface.glazing) addMesh(surface.positions, surface.indices, 'study');
            }
            if (spec.physical) {
              const columns = printPodiumPostSurface(selectPrintPosts(item.atrium.posts, spec.printScale), spec.printScale);
              addMesh(columns.positions, columns.indices, 'study');
            }
          }
          if (!spec.physical) {
            const { joins, shades, panes } = storeySlabMesh(item, false);
            for (const surface of [joins, shades, panes]) {
              if (surface?.indices.length) addMesh(surface.positions, surface.indices, 'study');
            }
            for (const [, surface] of commercialFacadeSurfaces(item, designGround)) addMesh(surface.positions, surface.indices, 'study');
          }
        }
      }
      for (const item of spans) if (!item.error) solid(item, 'study');
      for (const park of parks) {
        const land = spec.layers.terrain ? [] : [park.surface];
        for (const part of [...land, ...park.structures, ...park.steps]) {
          const cut = trimGround && (part === park.surface || part.kind === 'parkGround')
            ? trimGround(part.positions, part.indices, part === park.surface) : part;
          addMesh(cut.positions, cut.indices, 'study');
          if (cut.walls?.indices.length) addMesh(cut.walls.positions, cut.walls.indices, 'study');
        }
        for (const finish of park.finishes) if (finish.kind === 'paving' || finish.kind === 'court' || finish.kind === 'planting') {
          for (const ring of finish.rings) trace(ring, 'study', (x, z) => park.elevation(x, z) + .04);
        }
      }
    }
    if (spec.layers.landmarks) for (const [id, config] of Object.entries(state.placed)) {
      const item = placementFor(id, config);
      drawSlabs(item, 'landmarks');
      drawPodiumSurfaces(item, 'landmarks');
      for (const slab of item.footings) solid(slab, 'landmarks');
      if (!item.asset) {
        const polygon = item.polygon.map(point => ({...point,roof:item.height}));
        solid({...item,polygon,holes:[]},'landmarks');
        continue;
      }
      const root = new THREE.Group();
      const instance = item.asset.source.clone(true);
      instance.scale.set(...item.scaleVector);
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

  function syncStudioViews(open = '') {
    if (!studioFrame || !studioReady) return;
    const views = state.viewpoints.flatMap(({ name, camera }) => {
      const frame = savedViewFrame(camera);
      return frame ? [{ name, frame }] : [];
    });
    studioFrame.contentWindow.postMessage({ type: 'mega-fawna:saved-views', views, open }, location.origin);
  }

  function syncStudio(force = false) {
    if (!studioFrame || !studioReady) return;
    const diagramOnly = drawingTab === 'diagram-sheet';
    const graphic = new XMLSerializer().serializeToString(presentationPlan(true));
    studioFrame.contentWindow.postMessage({ type: 'mega-fawna:plan-diagram', graphic,
      frame: diagramSheetArea ?? frame, open: diagramOnly }, location.origin);
    if (diagramOnly) return;
    syncStudioViews(studioViewToOpen);
    studioViewToOpen = '';
    const revision = designRevision;
    if (!force && revision === lastStudioSync) return;
    if (studioSyncInFlight) {
      studioSyncQueued = true;
      return;
    }
    const scope = 'site';
    const layers = { study:true,landmarks:true,parcels:true,network:true,routes:true,terrain:true,context:true };
    $('studio-status').textContent = 'Preparing the current design…';
    const inks = {study:'#80517d',landmarks:'#ba7d51',parcels:'#ad8192',
      network:'#787db2',routes:'#63559e',terrain:'#b2afa2',context:'#aaa4a0'};
    const transfers = [];
    try {
      const meshes = drawingSnapshot({ scope, layers }).map(mesh => {
        // Transfer a copy so the live model retains its geometry.
        const positions = mesh.positions && Float64Array.from(mesh.positions);
        const indices = mesh.indices && Uint32Array.from(mesh.indices);
        if (positions) transfers.push(positions.buffer, indices.buffer);
        return { ...mesh, positions, indices, label: ({study:'Study massing',landmarks:'Landmark models',
          parcels:'Colored cells',network:'Network decks',routes:'Study routes',terrain:'Terrain and river',context:'Existing buildings'})[mesh.group],
          color: inks[mesh.group] };
      });
      studioFrame.contentWindow.postMessage({type:'mega-fawna:design',scope,meshes,study:publishedStudy?.id}, location.origin, transfers);
      studioSyncInFlight = true;
      lastStudioSync = revision;
    } catch (error) {
      console.error(error);
      $('studio-status').textContent = 'Could not prepare the design. Use Sync design to retry.';
      lastStudioSync = null;
    }
  }

  function finishStudioSync() {
    studioSyncInFlight = false;
    const queued = studioSyncQueued;
    studioSyncQueued = false;
    if (queued && mode === 'drawing' && drawingTab === 'studio') syncStudio(true);
  }

  window.addEventListener('message', event => {
    if (event.origin !== location.origin || event.source !== studioFrame?.contentWindow) return;
    if (event.data?.type === 'mega-fawna:drawing-online') {
      studioReady = true;
      studioSyncInFlight = studioSyncQueued = false;
      lastStudioSync = null;
      if (mode === 'drawing' && isStudioTab(drawingTab)) syncStudio();
    } else if (event.data?.type === 'mega-fawna:request-design' && drawingTab === 'diagram-sheet') {
      showDrawingTab('studio');
    } else if (event.data?.type === 'mega-fawna:diagram-ready' && drawingTab === 'diagram-sheet') {
      $('studio-status').textContent = '';
    } else if (event.data?.type === 'mega-fawna:presentation-render' && mode === 'drawing' && drawingTab === 'studio') {
      const { camera, name, masterplanView } = event.data;
      if (typeof masterplanView === 'string') {
        const entry = state.viewpoints.find(view => view.name === masterplanView);
        if (entry) renderCapturedView(savedViewFrame(entry.camera), entry.name);
      } else renderCapturedView(camera, typeof name === 'string' ? name.slice(0, 80) : '');
    } else if (event.data?.type === 'mega-fawna:drawing-ready') {
      $('studio-status').textContent = '';
      finishStudioSync();
    } else if (event.data?.type === 'mega-fawna:custom-drawing-model') {
      lastStudioSync = null;
    } else if (event.data?.type === 'mega-fawna:drawing-error') {
      $('studio-status').textContent = 'Could not sync the design. Open a model in Drawing Studio or retry.';
      lastStudioSync = null;
      finishStudioSync();
    }
  });

  const isStudioTab = tab => tab === 'studio' || tab === 'diagram-sheet';

  function showDrawingTab(tab) {
    drawingTab = tab;
    const sheet = mode === 'drawing' && tab === 'sheets';
    const studio = mode === 'drawing' && isStudioTab(tab);
    const physical = physicalActive();
    setDiagramAreaSelection(false);
    if (!physical) setPhysicalSketch(false);
    $('sheet-stage').hidden = $('sheet-controls').hidden = !sheet;
    $('physical-tools').hidden = !physical;
    $('studio-stage').hidden = !studio;
    $('draw-tools').hidden = mode !== 'drawing' || studio;
    $('diagram-controls').hidden = sheet || studio || physical;
    $('map-framing').hidden = sheet || studio;
    $('sync-studio').hidden = !studio;
    $('map-footer').hidden = studio;
    document.querySelector('.plan-workspace').classList.toggle('studio-open', studio);
    $('plan-stage').hidden = sheet || studio || (view === '3d' && Boolean(currentGroup));
    $('plan-view').setAttribute('aria-pressed', !sheet && !studio && !physical && view === 'plan');
    $('open-sheets').setAttribute('aria-pressed', sheet);
    $('open-studio').setAttribute('aria-pressed', studio);
    $('open-physical').setAttribute('aria-pressed', physical);
    if (physical) updatePhysicalControls();
    if (studio) {
      if (!studioFrame) {
        studioFrame = document.createElement('iframe');
        studioFrame.title = 'Mega Fawna Drawing Studio';
        studioFrame.src = './drawing-studio/index.html?embedded=1&theme=white-blue&v=compact-site-drawings';
        $('studio-stage').append(studioFrame);
        $('studio-status').textContent = 'Opening Drawing Studio…';
      } else syncStudio();
    }
    if (sheet) {
      sheetsLoading ??= import('./drawing-sheets.mjs').then(module => {
        sheets = module.mountSheets($('sheet-stage'), $('sheet-controls'), drawingSnapshot);
      });
      sheetsLoading.then(() => { if (mode === 'drawing' && drawingTab === 'sheets') sheets.project(); })
        .catch(error => { $('sheet-controls').textContent = error.message; sheetsLoading = null; });
    }
    instruction();
    draw();
    saveWorkspace();
  }

  function physicalActive() {
    return mode === 'drawing' && drawingTab === 'physical';
  }

  function physicalCrop() {
    return state.drawing.physical.crop ?? frames.project;
  }

  function drawPhysicalCrop() {
    map.querySelector('[data-physical-overlay]')?.remove();
    const layer = svg('g', { 'data-physical-overlay': '', 'pointer-events': 'none' });
    const settings = state.drawing.physical;
    if (settings.layer === 'parcels') {
      const selected = new Set(printableMassingEntries(settings).map(([id]) => id));
      for (const [id, d] of cellGraphics) if (selected.has(physicalOwner(id))) {
        layer.append(svg('path', { d, fill: '#fde0a0', 'fill-rule': 'evenodd', 'fill-opacity': '.36', stroke: '#b06a1c',
          'stroke-width': 2, 'vector-effect': 'non-scaling-stroke', 'data-print-selected': id }));
      }
      map.append(layer);
      return;
    }
    const crop = physicalDraft ?? physicalCrop();
    const [x, z, width, depth] = crop;
    layer.append(svg('path', { d: `M-30000,-30000H30000V30000H-30000ZM${x},${z}h${width}v${depth}h${-width}Z`,
      'fill-rule': 'evenodd', fill: '#292138', 'fill-opacity': .35 }));
    layer.append(svg('rect', { x, y: z, width, height: depth, fill: 'none', stroke: '#ffce74',
      'stroke-width': 2.5, 'vector-effect': 'non-scaling-stroke', 'data-physical-crop': '' }));
    map.append(layer);
  }

  const physicalCropFields = ['x', 'z', 'width', 'depth'];
  const physicalLayerOptions = { combined: 'Download scaled STL', terrain: 'Download terrain STL', massing: 'Download massing STL',
    parcels: 'Download selected parcels STL' };
  const physicalTerrain = printTerrainSampler(model, sample);
  const detailOptions = Object.entries(printDetailLevels);
  options($('physical-detail'), detailOptions);
  options($('physical-parcel-detail'), [...detailOptions.slice(1), ['omit', 'Omit parcel']], 'Use layer resolution');

  function physicalOwner(id) {
    if (casinoVisible() && casino.cells.includes(id)) return casino.cells[2 * Math.floor(casino.cells.indexOf(id) / 2)];
    return buildingOwner(id) ?? id;
  }

  function physicalMassingEntries() {
    return [...new Set([...displayed.keys(), ...Object.keys(state.placed), ...(casinoVisible() ? [casino.cells[0], casino.cells[2]] : [])])]
      .map(id => [id, cells.get(id).label]).sort((a, b) => a[1].localeCompare(b[1]));
  }

  function printableMassingEntries(settings, entries = physicalMassingEntries()) {
    return entries.filter(([id]) => resolvedPrintDetail(settings, id) !== 'omit'
      && (settings.layer !== 'parcels' || settings.selectedParcels.includes(id)));
  }

  function syncPhysicalParcelSelection(settings, entries) {
    const list = $('physical-parcel-list');
    if (list.children.length !== entries.length || entries.some(([id], index) => list.children[index].firstElementChild.value !== id)) {
      list.replaceChildren(...entries.map(([id, label]) => {
        const choice = Object.assign(document.createElement('input'), { type: 'checkbox', value: id });
        const row = document.createElement('label');
        row.append(choice, label);
        return row;
      }));
    }
    for (const { firstElementChild: choice } of list.children) {
      choice.disabled = resolvedPrintDetail(settings, choice.value) === 'omit';
      choice.checked = !choice.disabled && settings.selectedParcels.includes(choice.value);
    }
    const count = printableMassingEntries(settings, entries).length;
    $('physical-selection-count').textContent = count === 1 ? '1 parcel selected' : count + ' parcels selected';
    $('physical-clear-selection').disabled = !settings.selectedParcels.length;
    $('physical-export').disabled = $('physical-kit').disabled = !count;
  }

  function syncPhysicalExportControls(settings) {
    const { layer, parcel, detail, stock, overrides } = settings;
    const isolate = layer === 'parcels';
    $('physical-layer').value = layer;
    $('physical-detail').value = detail;
    $('physical-stock').value = stock;
    $('physical-assembly-options').hidden = layer !== 'combined';
    $('physical-base-field').hidden = $('physical-crop-options').hidden = isolate;
    $('physical-parcel-selection').hidden = !isolate;
    $('physical-terrain-options').hidden = $('physical-laser').hidden = $('physical-placement').hidden = layer !== 'terrain';
    $('physical-massing-options').hidden = layer === 'terrain';
    $('physical-parcel-export').hidden = layer !== 'massing';
    $('physical-export').textContent = physicalLayerOptions[layer];
    $('physical-export-hint').textContent = isolate ? 'Includes the complete massings for the selected parcels at the chosen scale.' : layer === 'massing'
      ? 'Massing pieces print with flat undersides. Podium columns print as 2 mm cylinders, with fewer columns at 1:1000 and smaller scales.'
      : layer === 'terrain' ? 'Site elevations at the chosen scale, with a flat underside. The laser SVG uses red for cuts and blue for engraved layer numbers.'
        : 'Model height includes the base. The STL uses millimetres.';
    $('physical-kit-hint').textContent = {
      combined: 'Numbered terrain tiles and proposed parcel STLs with an assembly plan. The combined STL above includes the selected context layers.',
      terrain: 'Numbered terrain tiles with matching heights along shared edges and a parcel placement plan.',
      massing: 'Numbered parcel STLs with a placement plan. Each piece follows the selected resolution and parcel overrides.',
      parcels: 'Separate STL files for the selected parcels with a placement plan.',
    }[layer];
    $('physical-export').disabled = $('physical-kit').disabled = false;
    if (layer !== 'terrain') {
      const entries = physicalMassingEntries();
      options($('physical-parcel'), entries, 'Choose a parcel');
      $('physical-parcel').value = parcel;
      const selectedParcel = $('physical-parcel').value;
      $('physical-parcel-detail').disabled = !selectedParcel;
      $('physical-parcel-detail').value = overrides[selectedParcel] ?? '';
      $('physical-parcel-export').disabled = !selectedParcel || overrides[selectedParcel] === 'omit';
      const effective = printDetailLevels[resolvedPrintDetail(settings)];
      $('physical-detail-readout').textContent = detail === 'auto' ? 'At 1:' + settings.scale + ', Automatic uses ' + effective.toLowerCase() + '.' : '';
      if (isolate) syncPhysicalParcelSelection(settings, entries);
    }
  }

  function updatePhysicalControls() {
    const settings = state.drawing.physical;
    const crop = physicalCrop();
    for (const field of ['scale', 'base', 'printArea']) $('physical-' + field).value = settings[field];
    for (const field of ['context', 'network']) $('physical-' + field).checked = settings[field];
    syncPhysicalExportControls(settings);
    for (const [i, field] of physicalCropFields.entries()) $('physical-' + field).value = crop[i].toFixed(2);
    drawPhysicalCrop();
    showPhysicalDimensions(physicalCache?.model);
    clearTimeout(physicalMeasureTimer);
    physicalMeasureTimer = setTimeout(async () => {
      if (!physicalActive() || physicalDraft) return;
      try {
        const measured = await measurePhysicalModel();
        if (physicalActive() && !physicalDraft && settings === state.drawing.physical) showPhysicalDimensions(measured);
      }
      catch (error) {
        if (error.name === 'AbortError') return;
        if (settings === state.drawing.physical) $('physical-status').textContent = 'The print dimensions could not be measured.';
        console.error(error);
      }
    }, 80);
  }

  function massingForPrint(id, settings, outlineOnly = false) {
    const platform = displayed.has(id) ? massingCache.get(id) : undefined;
    const detail = resolvedPrintDetail(settings, id);
    const withSlabs = !outlineOnly && detail !== 'block';
    const forms = (displayed.get(id) ?? []).map(form => {
      if (!withSlabs || !form.atrium || !form.roofSlab) return form;
      // The roof finish is part of the upper printable body so it cannot extrude through the atrium.
      const bands = form.terraceBands.slice();
      const band = bands.at(-1), roof = form.roofSlab;
      const lift = roof.y - band.shape.y;
      const adjust = point => ({ ...point, roof: point.roof + lift });
      bands[bands.length - 1] = { ...band, shape: {
        ...band.shape, height: roof.height + lift,
        roofPatches: roof.roofPatches.map(patch => patch.map(ring => ring.map(adjust))),
      } };
      return { ...form, terraceBands: bands, roofSlab: undefined };
    });
    let podiums = [...(platform?.podiums ?? [])];
    const posts = !outlineOnly && detail !== 'block' ? [...(platform?.posts ?? [])] : [];
    if (platform?.amenity?.solids) forms.push(...platform.amenity.solids.filter(part => !part.surfaceOnly && !['water', 'lanes', 'glass'].includes(part.kind)));
    const slabGeometry = withSlabs && platform ? parcelSlabs(platform) : null;
    if (slabGeometry) podiums = [...slabGeometry.podiums];
    if (withSlabs) {
      for (const form of forms.slice()) {
        if (form.roofSlab) forms.push(form.roofSlab);
        if (form.atrium) {
          forms.push(form.atrium.core);
          posts.push(...form.atrium.posts);
        }
      }
      forms.push(...(platform?.bridges ?? []));
    }
    if (state.placed[id]) {
      const item = placementFor(id, state.placed[id]);
      // Print placed assets as solid envelopes from their registered footprints.
      for (const [polygon, ...holes] of footprintComponents(item.modelOutline)) forms.push({ y: item.y, height: item.height, polygon, holes });
      podiums.push(...item.podiums, ...item.footings);
      if (!outlineOnly && detail !== 'block') posts.push(...item.posts);
    }
    if (casinoVisible() && casino.cells.includes(id)) {
      const wing = casino.wings[id === casino.cells[0] ? 0 : 1];
      const [outer, ...holes] = wing.plan.map(ring => ring.map(([x, z]) => ({ x, z })));
      const y = Math.min(...outer.map(point => designGround(point.x, point.z, cells.get(id).y)));
      forms.push({ polygon: outer, holes, y, height: wing.roof - y });
    }
    const site = state.placed[id]?.siteCells ?? (casinoVisible() && casino.cells.includes(id)
      ? casino.cells.filter(cell => cell !== id && physicalOwner(cell) === id) : []);
    const placementRings = footprintComponents([id, ...site].flatMap(key => cells.get(key).rings)
      .map(ring => ring.map(([x,z]) => ({x,z})))).flatMap(part => part.map(ring => ring.map(({x,z}) => [x,z])));
    return { id, forms, podiums, placementRings, slabs: slabGeometry?.plates, posts };
  }

  function printParcels(settings, outlineOnly = false) {
    return printableMassingEntries(settings)
      .map(([id, label]) => ({ label, parcel: massingForPrint(id, settings, outlineOnly) }));
  }

  async function measurePhysicalModel(parcel) {
    const settings = state.drawing.physical;
    const { context, network, layer, detail, scale, base, overrides, selectedParcels } = settings;
    const crop = physicalCrop();
    const key = JSON.stringify([crop, layer, context, network, scale, base, detail, overrides, selectedParcels, parcel]);
    if (physicalCache?.key === key && (physicalCache.model || physicalCache.settings === settings)) return physicalCache.task;
    const revision = modelRevision;
    let frameStart = performance.now();
    async function beforeParcel() {
      if (performance.now() - frameStart >= 16) {
        await yieldToBrowser();
        frameStart = performance.now();
      }
      if (revision !== modelRevision || settings !== state.drawing.physical) throw new DOMException('Print settings changed', 'AbortError');
    }
    async function measure() {
      if (layer === 'terrain') return preparePhysicalModel([], crop, physicalTerrain);
      const entries = printableMassingEntries(settings).filter(([id]) => !parcel || id === parcel);
      const massings = [];
      for (const [id] of entries) {
        await beforeParcel();
        massings.push(massingForPrint(id, settings));
      }
      const printCrop = layer === 'parcels' ? printMassingCrop(massings, scale) ?? crop : crop;
      let measured = await prepareMassingLayer(massings, printCrop, settings, beforeParcel);
      await beforeParcel();
      if (layer === 'parcels' && measured.triangles.length) measured.crop = [...measured.origin, ...measured.footprintSize];
      if (layer === 'combined') {
        const geometry = drawingSnapshot({ scope: 'site', physical: true, layers: { context, network } });
        const flattened = geometry.map(mesh => {
          let datum = Infinity;
          for (let i = 1; i < mesh.positions.length; i += 3) datum = Math.min(datum, mesh.positions[i]);
          return { ...mesh, positions: mesh.positions.map((value, index) => index % 3 === 1 ? value - datum : value) };
        });
        const contextModel = preparePhysicalModel(flattened, crop, null);
        measured = { ...contextModel, low: 0, high: Math.max(contextModel.high, measured.high),
          triangles: [...contextModel.triangles, ...measured.triangles], repairedParcels: measured.repairedParcels };
      }
      return measured;
    }
    if (parcel) return measure();
    const cache = physicalCache = { key, settings, task: measure() };
    try {
      return cache.model = await cache.task;
    } catch (error) {
      if (physicalCache === cache) physicalCache = null;
      throw error;
    }
  }

  function showPhysicalDimensions(model) {
    const settings = state.drawing.physical;
    const crop = physicalDraft ?? physicalCrop();
    const dims = physicalDimensions(model ?? { crop, low: 0, high: NaN,
      footprintSize: settings.layer === 'parcels' ? [NaN, NaN] : undefined }, settings);
    $('physical-print-heading').textContent = '1:' + settings.scale + ' (mm)';
    for (const [i, meters] of dims.site.entries()) {
      $('physical-real-' + i).textContent = Number.isFinite(meters) ? meters.toFixed(2) : '…';
      $('physical-print-' + i).textContent = Number.isFinite(dims.print[i]) ? dims.print[i].toFixed(1) : '…';
    }
  }

  function setPhysicalSketch(enabled) {
    sketchingCrop = enabled;
    physicalDraft = undefined;
    $('physical-sketch').setAttribute('aria-pressed', enabled);
    if (physicalActive()) { drawPhysicalCrop(); instruction(); }
  }

  function changePhysical(change) {
    state.drawing.physical = physicalSettings({ ...state.drawing.physical, ...change });
    if (change.layer === 'parcels' && sketchingCrop) setPhysicalSketch(false);
    if (Object.keys(change).some(name => !['base', 'stock', 'parcel', 'printArea'].includes(name))) physicalCache = null;
    $('physical-status').textContent = '';
    updatePhysicalControls();
    if (change.layer) instruction();
    stash();
  }

  for (const field of ['scale', 'base', 'context', 'network', 'layer', 'stock', 'detail', 'printArea']) $('physical-' + field).addEventListener('change', event => {
    const input = event.target;
    if (input.type === 'number' && !Number.isFinite(input.valueAsNumber)) { updatePhysicalControls(); return; }
    changePhysical({ [field]: input.type === 'checkbox' ? input.checked : input.type === 'number' ? input.valueAsNumber : input.value });
  });
  $('physical-parcel').addEventListener('change', event => {
    const id = event.target.value;
    selectCell(id);
    changePhysical({ parcel: id });
  });
  $('physical-parcel-detail').addEventListener('change', event => {
    const { parcel, overrides } = state.drawing.physical;
    if (parcel) changePhysical({ overrides: { ...overrides, [parcel]: event.target.value } });
  });
  function togglePhysicalParcel(id) {
    const { selectedParcels } = state.drawing.physical;
    changePhysical({ selectedParcels: selectedParcels.includes(id) ? selectedParcels.filter(parcel => parcel !== id) : [...selectedParcels, id] });
  }
  $('physical-parcel-list').addEventListener('change', event => togglePhysicalParcel(event.target.value));
  $('physical-clear-selection').addEventListener('click', () => changePhysical({ selectedParcels: [] }));
  physicalCropFields.forEach((field, i) => $('physical-' + field).addEventListener('change', event => {
    if (!Number.isFinite(event.target.valueAsNumber)) { updatePhysicalControls(); return; }
    const crop = physicalCrop().slice();
    crop[i] = event.target.valueAsNumber;
    changePhysical({ crop });
  }));
  $('physical-sketch').addEventListener('click', () => setPhysicalSketch(!sketchingCrop));
  for (const name of ['project', 'site']) $('physical-' + name).addEventListener('click', () => {
    setPhysicalSketch(false);
    changePhysical({ crop: frames[name] });
    setFrame(name);
  });
  for (const action of ['physical-export', 'physical-laser', 'physical-parcel-export']) {
    $(action).addEventListener('click', async () => {
      const laser = action === 'physical-laser';
      const settings = state.drawing.physical;
      const parcel = action === 'physical-parcel-export' ? settings.parcel : '';
      $(action).disabled = true;
      $('physical-status').textContent = laser ? 'Preparing terrain profiles…' : 'Preparing the STL…';
      try {
        await yieldToBrowser();
        if (settings !== state.drawing.physical) return;
        const model = await measurePhysicalModel(parcel);
        if (settings !== state.drawing.physical) return;
        if (!parcel) showPhysicalDimensions(model);
        const layer = parcel ? '-' + cells.get(parcel).label.toLowerCase().replaceAll(' ', '-') : settings.layer === 'combined' ? '' : '-' + settings.layer;
        const filename = 'west-village' + layer + '-1to' + settings.scale;
        if (laser) {
          const result = terrainCutSvg(model, settings);
          download(result.svg, 'image/svg+xml', filename + '-laser.svg');
          $('physical-status').textContent = result.layers + ' numbered terrain layers downloaded.';
        } else if (model.base === false && !model.triangles.length) {
          $('physical-status').textContent = settings.layer === 'parcels' ? 'The selected parcels have no printable massing.' : 'There are no printable massings in this crop.';
        } else {
          download(physicalStl(model, settings), 'model/stl', filename + '.stl');
          const count = model.repairedParcels;
          $('physical-status').textContent = 'Scaled STL downloaded.' + (count
            ? ' ' + count + (count === 1 ? ' parcel was' : ' parcels were') + ' rebuilt as solid print envelopes.' : '');
        }
      } catch (error) {
        if (error.name === 'AbortError') return;
        console.error(error);
        $('physical-status').textContent = error instanceof RangeError && laser ? error.message : 'The model could not be exported.';
      } finally {
        $(action).disabled = false;
        syncPhysicalExportControls(state.drawing.physical);
      }
    });
  }
  $('physical-placement').addEventListener('click', () => {
    const settings = state.drawing.physical;
    const guide = parcelPlacementSvg(printParcels(settings, true), physicalCrop(), settings);
    download(guide, 'image/svg+xml', 'west-village-parcel-placement-1to' + settings.scale + '.svg');
    $('physical-status').textContent = 'Parcel placement guide downloaded.';
  });
  $('physical-kit').addEventListener('click', async () => {
    const button = $('physical-kit'), status = $('physical-status');
    const settings = state.drawing.physical;
    button.disabled = true;
    status.textContent = 'Preparing the print kit…';
    const onProgress = async message => {
      status.textContent = message;
      await yieldToBrowser();
      if (settings !== state.drawing.physical) throw new DOMException('Print settings changed', 'AbortError');
    };
    try {
      await onProgress(status.textContent);
      const parcels = printParcels(settings, settings.layer === 'terrain');
      const isolate = settings.layer === 'parcels';
      const crop = isolate ? printMassingCrop(parcels.map(item => item.parcel), settings.scale) : physicalCrop();
      if (!crop) { status.textContent = 'The selected parcels have no printable massing.'; return; }
      const kitSettings = isolate ? { ...settings, layer: 'massing' } : settings;
      const ground = kitSettings.layer === 'terrain' ? physicalTerrain : null;
      const result = await buildPrintKit({ crop, ground, parcels, settings: kitSettings, onProgress });
      const layer = settings.layer === 'combined' ? '' : '-' + settings.layer;
      download(result.blob, 'application/zip', 'west-village' + layer + '-print-kit-1to' + settings.scale + '.zip');
      status.textContent = result.count + ' checked STL ' + (result.count === 1 ? 'piece' : 'pieces') + ' and an assembly plan downloaded.'
        + (result.repaired ? ' ' + result.repaired + (result.repaired === 1 ? ' parcel rebuilt' : ' parcels rebuilt') + ' as solid print envelopes.' : '');
    } catch (error) {
      if (error.name === 'AbortError') return;
      console.error(error);
      status.textContent = error instanceof RangeError ? error.message : 'The print kit could not be exported.';
    } finally {
      syncPhysicalExportControls(state.drawing.physical);
    }
  });

  function setFrame(name) {
    frame = [...frames[name]];
    frame3D = name;
    savedCamera = null;
    updateFrame();
    if (view === '3d') view3D?.setView('axo', name);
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
    $('instruction').textContent = buildingPicker ? 'Click cells to add or remove them. Gold cells belong to the site.'
      : pickingMerge ? 'Select a highlighted neighbor. Escape cancels.' : mode === 'drawing'
      ? drawingTab === 'sheets' ? 'Drag to position the drawing on the sheet.'
        : physicalActive() ? state.drawing.physical.layer === 'parcels' ? 'Click a parcel on the plan or check it in the list to include it.'
          : sketchingCrop ? 'Drag across the plan to set the model crop.' : 'Zoom or pan the plan. Use Draw crop to change the model extent.'
        : selectingDiagramArea ? 'Drag around the part of the plan you want to print. Escape cancels.'
          : addingNote ? 'Click to anchor the callout.' : 'Plan diagram · zoom or drag to compose.'
      : mode === 'building' ? 'Place a major building or click an existing building to edit it.' : tool === 'network'
        ? tracing ? 'Trace points or click an existing junction. Escape ends the path.' : 'Trace a path or choose a junction to edit.'
        : journeysActive() ? drawingJourneyRoute() ? 'Click or drag to draw the journey. Escape cancels.'
          : circlingJourney ? 'Drag a loop around the network area. Escape cancels.' : 'Choose a focus area to compare local circulation.'
        : 'Click or select a parcel to start. Drag to pan.';
  }

  $('cell').addEventListener('change', event => selectCell(event.target.value));
  $('cell-grade').addEventListener('change', event => {
    if (!selected) return;
    const mode = event.target.value;
    if (mode) state.grading.parcels[selected] = mode;
    else delete state.grading.parcels[selected];
    refresh(true);
  });
  $('cell-use').addEventListener('change', event => {
    if (!selected) return;
    if (event.target.value === cells.get(selected).use) delete state.classifications[selected];
    else state.classifications[selected] = event.target.value;
    showFill(effectiveRules(selected, fillDraft));
    refresh(true);
  });
  for (const [id, name] of [['cell-layout', 'layout'], ['cell-park-density', 'parkDensity']]) {
    $(id).addEventListener('change', event => {
      if (!selected) return;
      const wasPopulated = hasMassing(selected);
      const value = event.target.type === 'range' ? event.target.valueAsNumber : event.target.value;
      if (value === '') delete fillDraft[name];
      else fillDraft[name] = value;
      if (wasPopulated) state.fills[selected] = { ...fillDraft };
      if (effectiveRules(selected, fillDraft).layout === 'massing') showFill(effectiveRules(selected, fillDraft));
      refresh(wasPopulated);
      saveWorkspace();
    });
  }
  $('placed-building').addEventListener('change', event => selectCell(event.target.value));
  $('poi-name').addEventListener('change', event => {
    if (!state.placed[selected]) return;
    state.placed[selected].poi = event.target.value.trim().slice(0,70);
    updateNodes();
    refresh(true);
  });
  $('populate').addEventListener('click', () => {
    if (!selected) return;
    state.fills[selected] = { ...fillDraft };
    delete state.excluded[selected];
    refresh(true);
  });
  $('generate-massing').addEventListener('click', () => {
    if (!selected || $('generate-massing').disabled) return;
    const cell = cells.get(selected), current = effectiveRules(selected, fillDraft);
    let variant;
    for (let attempt = 0; attempt < 4; attempt++) {
      variant = generateParcelRules(cell, current);
      if (attempt === 3) Object.assign(variant, { podium: 'solid', split: 'continuous', courtyards: 'none' });
      const proposal = current.use === 'amenities' ? effectiveRules(selected, { ...fillDraft, ...variant }) : { ...current, ...variant };
      if (!hasParcelDesign(parcelMassing(selected, proposal))) continue;
      fillDraft = { ...fillDraft, ...variant };
      showFill(effectiveRules(selected, fillDraft));
      $('populate').click();
      return;
    }
    $('status').textContent = current.amenityProgram === 'pool' ? 'A pool needs a wider, flatter footprint on this parcel.'
      : `No massing fits the ${minMassingWidth} m minimum width on this parcel.`;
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
  $('grading-enabled').addEventListener('change', event => {
    state.grading.enabled = event.target.checked;
    updateGrading();
    refresh(true);
  });
  for (const [name, suffix] of [['rise', ' m'], ['reach', '%']]) {
    const field = $('grading-' + name);
    field.addEventListener('input', () => { $('grading-' + name + '-value').textContent = field.value + suffix; });
    field.addEventListener('change', () => {
      state.grading[name] = field.valueAsNumber;
      refresh(true);
    });
  }
  $('appearance-family').addEventListener('change', updateAppearance);
  $('appearance-group').addEventListener('change', updateAppearance);
  $('appearance-scale').addEventListener('input', event => {
    $('appearance-scale-value').textContent = event.target.value + ' m';
  });
  for (const name of ['color', 'texture', 'scale']) {
    $('appearance-' + name).addEventListener('change', event => {
      const style = state.appearance[$('appearance-family').value][$('appearance-group').value];
      style[name] = name === 'scale' ? event.target.valueAsNumber : event.target.value;
      updateAppearance();
      refresh(true);
    });
  }
  $('appearance-thickness').addEventListener('input', event => {
    $('appearance-thickness-value').textContent = event.target.value + ' m';
  });
  for (const [id, property] of [['appearance-thickness', 'thickness'], ['appearance-deck-visible', 'deckVisible']]) {
    $(id).addEventListener('change', event => {
      const style = state.appearance.paths[$('appearance-group').value];
      style[property] = event.target.type === 'range' ? event.target.valueAsNumber : event.target.checked;
      refresh(true);
    });
  }
  $('rule-scope').addEventListener('change', updateRules);
  $('rule-fill').addEventListener('change', event => {
    const scope = $('rule-scope').value;
    if (scope === 'site') return;
    (state.programRules[scope] ??= {}).enabled = event.target.checked;
    refresh(true);
  });
  for (const [id, name] of [['program-layout', 'layout'], ['program-park-density', 'parkDensity']]) {
    $(id).addEventListener('change', event => {
      const program = state.programRules.public ??= {};
      program[name] = event.target.type === 'range' ? event.target.valueAsNumber : event.target.value;
      if (name === 'layout' && program.layout === 'park') program.enabled = true;
      updateRules();
      refresh(true);
    });
  }
  $('shuffle-parks').addEventListener('click', () => {
    const program = state.programRules.public ??= {};
    program.parkSeed = (program.parkSeed ?? 0) % 2147483647 + 1;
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
  const newAssetId = () => 'obj-' + crypto.randomUUID();
  let replacingBuilding = '';
  function chooseBuildingFiles(target = '', colorsOnly = false) {
    replacingBuilding = target;
    showBuildingMessage('');
    $('obj-file').accept = colorsOnly ? '.mtl' : '.obj,.mtl';
    $('obj-file').click();
  }
  $('start-building').addEventListener('click', () => chooseBuildingFiles());
  $('use-arena').addEventListener('click', () => {
    modelRead++;
    const source = state.assets.arena ? { text: arenaText, name: 'Arena.obj' } : null;
    pickBuildingSite({ kind: source ? newAssetId() : 'arena', name: 'Arena.obj · supplied model', title: 'Arena', source, parsed: arena, picked: new Set() });
  });
  $('building-site-pick').addEventListener('click', () => {
    const item = state.placed[selected];
    if (item) pickBuildingSite({ anchor: selected, title: buildingName(item), name: buildingName(item), picked: new Set([selected, ...item.siteCells ?? []]) });
  });
  $('building-site-clear').addEventListener('click', () => {
    buildingPicker.picked = new Set(buildingPicker.anchor ? [buildingPicker.anchor] : []);
    updateBuildingPicker();
    draw();
  });
  $('site-cell-choice').addEventListener('change', updateBuildingPicker);
  $('site-cell-toggle').addEventListener('click', () => toggleSiteCell($('site-cell-choice').value));
  $('cancel-building').addEventListener('click', closeBuildingPicker);
  $('place').addEventListener('click', () => {
    if (!buildingPicker?.picked.size) return;
    const { anchor, kind, parsed, picked, source, title } = buildingPicker;
    const [first, ...extras] = picked;
    if (anchor) {
      state.placed[anchor].siteCells = extras;
    } else {
      if (source) {
        state.assets[kind] = source;
        assets.set(kind, { entry: source, parsed });
      }
      state.placed[first] = newBuildingPlacement(first, extras, kind, $('building-name').value.trim() || title);
    }
    closeBuildingPicker();
    selectCell(first);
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
    const kind = state.placed[selected]?.kind;
    delete state.placed[selected];
    discardUnusedAsset(kind);
    if (walk?.to === 'landmark:' + selected) walk = state.walk = null;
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
  function discardUnusedAsset(kind) {
    if (kind?.startsWith('obj-') && !Object.values(state.placed).some(item => item.kind === kind)) {
      delete state.assets[kind];
      assets.delete(kind);
    }
  }

  $('replace-model').addEventListener('click', () => chooseBuildingFiles(selected));
  $('import-materials').addEventListener('click', () => chooseBuildingFiles(selected, true));
  $('obj-file').addEventListener('change', async event => {
    const files = [...event.target.files];
    const target = replacingBuilding;
    const read = ++modelRead;
    event.target.value = '';
    if (!files.length) return;
    try {
      const objects = files.filter(file => /\.obj$/i.test(file.name));
      const libraries = files.filter(file => /\.mtl$/i.test(file.name));
      const [file] = objects;
      const item = state.placed[target], existing = state.assets[item?.kind];
      if (objects.length > 1 || objects.length + libraries.length !== files.length || (!file && !existing)) {
        throw new Error('Choose one Wavefront OBJ and its optional MTL files.');
      }
      if (file?.size > 12_000_000) throw new Error('Choose an OBJ smaller than 12 MB.');
      showBuildingMessage('Reading ' + (file?.name ?? 'material colours') + '…');
      const [text, mtls] = await Promise.all([file ? file.text() : existing.text, Promise.all(libraries.map(library => library.text()))]);
      if (read !== modelRead || mode !== 'building') return;
      const colors = readMaterialColors(mtls);
      const palette = file ? colors : { ...existing.colors, ...colors };
      const parsed = parsePlacedBuildingObj(text, palette);
      const matched = Object.fromEntries([...parsed.materialNames].filter(name => Object.hasOwn(palette, name)).map(name => [name, palette[name]]));
      if (!file && ![...parsed.materialNames].some(name => Object.hasOwn(colors, name))) {
        throw new Error('Choose an MTL with colour definitions for this OBJ’s material names.');
      }
      if (!file) {
        if (state.placed[target] !== item || state.assets[item.kind] !== existing) return;
        const entry = { ...existing, colors: matched };
        state.assets[item.kind] = entry;
        assets.set(item.kind, { entry, parsed });
        refresh(true);
        showBuildingMessage('Material colours imported.');
        return;
      }
      const kind = newAssetId();
      const source = { name: file.name.slice(0, 180), text, colors: matched };
      const title = buildingFileName(file.name);
      if (!target) {
        pickBuildingSite({ kind, name: source.name, title, source, parsed, picked: new Set() });
      } else if (state.placed[target]) {
        const item = state.placed[target];
        const previous = item.kind;
        item.poi ||= buildingName(item);
        item.kind = kind;
        state.assets[kind] = source;
        assets.set(kind, { entry: source, parsed });
        discardUnusedAsset(previous);
        selectCell(target);
        refresh(true);
        showBuildingMessage('Replaced with ' + source.name + '.' + (parsed.needsMaterialColors ? ' Import the matching MTL for material colours.' : ''));
      }
    } catch (error) {
      if (read === modelRead) showBuildingMessage(error.message);
    }
  });

  for (const button of document.querySelectorAll('[data-tool]')) button.addEventListener('click', () => {
    const wasSolar = solarActive();
    const wasJourney = journeysActive();
    if (button.dataset.tool !== 'parcels') cancelMergePick();
    tool = button.dataset.tool;
    for (const item of document.querySelectorAll('[data-tool]')) item.setAttribute('aria-pressed', item === button);
    $('parcels-panel').hidden = tool !== 'parcels';
    $('rules-panel').hidden = tool !== 'rules';
    $('network-panel').hidden = tool !== 'network';
    $('appearance-panel').hidden = tool !== 'appearance';
    $('sun-panel').hidden = tool !== 'sun';
    $('journeys-panel').hidden = tool !== 'journeys';
    layoutJourneys();
    if (tool === 'appearance') updateAppearance();
    if (tool === 'parcels' && selected) showFill(effectiveRules(selected, fillDraft));
    if (tool === 'rules') updateRules();
    if (tool === 'network') { compareWalks(); updateTransfers(); }
    if (tool === 'network') setView('plan');
    if (wasSolar || solarActive()) { updateSolar(); draw(); }
    if (journeysActive()) {
      if (!wasJourney) setView('plan');
      if (!activeJourneyArea()) $('journeys-panel').open = true;
      updateJourneys();
      if (activeJourneyArea()) frameJourneyArea();
      else draw();
    } else if (wasJourney) { setJourneySketch(null); setJourneyCircle(false); updateJourneyPresentation(); draw(); }
    setTracing(false);
    saveWorkspace();
  });
  for (const button of document.querySelectorAll('[data-mode]')) button.addEventListener('click', () => {
    const wasSolar = solarActive();
    const wasJourney = journeysActive();
    cancelMergePick();
    closeBuildingPicker();
    mode = button.dataset.mode;
    layoutJourneys();
    addingNote = false;
    $('add-note').setAttribute('aria-pressed', 'false');
    for (const item of document.querySelectorAll('[data-mode]')) item.setAttribute('aria-pressed', item === button);
    $('dev-tools').hidden = mode === 'drawing';
    $('draw-tools').hidden = mode !== 'drawing';
    $('model-view').hidden = mode === 'drawing';
    $('open-sheets').hidden = mode !== 'drawing';
    $('open-studio').hidden = mode !== 'drawing';
    $('open-physical').hidden = mode !== 'drawing';
    $('design-tools').hidden = mode !== 'development';
    $('building-panel').hidden = mode !== 'building';
    $('plan-view').textContent = mode === 'drawing' ? 'Plan diagram' : 'Plan';
    $('mode-caption').textContent = mode === 'drawing' ? 'Project drawings and export sheets'
      : mode === 'building' ? 'Place models, develop their form, and connect entrances' : 'Edit parcels and test pedestrian routes';
    if (mode === 'building') {
      document.querySelector('[data-tool="parcels"]').click();
      $('parcels-panel').hidden = true;
      selectCell(buildingOwner(selected) ?? '');
    } else if (mode === 'development') $('parcels-panel').hidden = tool !== 'parcels';
    setView(mode === 'building' ? '3d' : 'plan');
    showDrawingTab(drawingTab);
    if (wasSolar || solarActive()) { updateSolar(); draw(); }
    if (journeysActive()) { updateJourneys(); if (activeJourneyArea()) frameJourneyArea(); else draw(); }
    else if (wasJourney) { setJourneySketch(null); setJourneyCircle(false); updateJourneyPresentation(); draw(); }
    setTracing(false);
  });
  $('open-project-presentation').addEventListener('click', async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const { showProjectPresentation } = await import('./project-presentation.mjs');
      await showProjectPresentation($('project-presentation'), projectPresentationStudy, mountProjectJourneys);
    } catch (error) {
      $('status').textContent = 'The project presentation could not load. Open it again to retry.';
      console.error(error);
    } finally {
      button.disabled = false;
    }
  });
  $('plan-view').addEventListener('click', () => {
    setView('plan');
    if (mode === 'drawing') showDrawingTab('diagram');
  });
  $('open-sheets').addEventListener('click', () => showDrawingTab('sheets'));
  $('open-studio').addEventListener('click', () => showDrawingTab('studio'));
  $('select-diagram-area').addEventListener('click', () => {
    addingNote = false;
    $('add-note').setAttribute('aria-pressed', 'false');
    setDiagramAreaSelection(!selectingDiagramArea);
  });
  $('clear-diagram-area').addEventListener('click', () => {
    diagramSheetArea = undefined;
    setDiagramAreaSelection(false);
    saveWorkspace();
  });
  $('diagram-to-sheet').addEventListener('click', () => showDrawingTab('diagram-sheet'));
  $('download-area-obj').addEventListener('click', async () => {
    if (!diagramSheetArea || selectingDiagramArea || exportingAreaObj) return;
    const crop = [...diagramSheetArea];
    const revision = modelRevision;
    const button = $('download-area-obj'), status = $('area-obj-status');
    const study = new THREE.Group();
    exportingAreaObj = button.disabled = true;
    status.hidden = false;
    status.textContent = 'Preparing the 3D model…';
    try {
      await yieldToBrowser();
      const { regionObj } = await import('./region-obj.mjs');
      if (!await renderInBatches(buildStudyScene(study, true), () => revision === modelRevision) || revision !== modelRevision)
        throw new Error('The design changed during export. Download the area again to use the latest model.');
      status.textContent = 'Cropping the geometry and writing the OBJ…';
      const objects = viewModel.objects.filter(object => study.userData.sourceLayers[object.group]);
      const obj = await regionObj(crop, objects, study, yieldToBrowser);
      if (!obj) throw new Error('No 3D geometry intersects the selected area.');
      download(obj, obj.type, 'west-village-selected-area.obj');
      status.textContent = 'OBJ ready. Model units are metres.';
    } catch (error) {
      status.textContent = error.message || 'The selected model could not be exported.';
    } finally {
      disposeStudyScene(study);
      exportingAreaObj = false;
      button.disabled = selectingDiagramArea || !diagramSheetArea;
    }
  });
  $('open-physical').addEventListener('click', () => showDrawingTab('physical'));
  $('sync-studio').addEventListener('click', () => syncStudio(true));
  $('edit-building').addEventListener('click', () => document.querySelector('[data-mode="building"]').click());
  $('model-view').addEventListener('click', () => setView('3d'));
  $('smooth-massing').addEventListener('click', () => {
    state.smoothMassing = !state.smoothMassing;
    modelRevision++;
    journeyFrames = new WeakMap();
    unavailableJourneyRenders = new WeakSet();
    void rebuild3D();
    void stash();
  });
  $('sun-parcel').addEventListener('change', event => selectCell(event.target.value));
  $('sun-time').addEventListener('input', event => {
    state.solar.minutes = event.target.valueAsNumber;
    updateSolar();
  });
  $('sun-time').addEventListener('change', () => stash());
  $('sun-clock').addEventListener('change', event => {
    if (!event.target.validity.valid) return;
    const [hours, minutes] = event.target.value.split(':').map(Number);
    state.solar.minutes = hours * 60 + minutes;
    updateSolar();
    stash();
  });
  for (const key of ['date', 'metric', 'surface', 'shadows', 'overlay']) $('sun-' + key).addEventListener('change', event => {
    const input = event.target;
    if (!input.validity.valid) return;
    state.solar[key] = input.type === 'checkbox' ? input.checked : input.value;
    updateSolar();
    stash();
  });
  for (const [id, group, label] of sceneLayers) {
    const button = Object.assign(document.createElement('button'), { type: 'button', id, textContent: label });
    if (group === 'activity') button.title = 'Toggle roaming people, bikes, and animals together';
    button.addEventListener('click', () => {
      state.context3D[group] = !state.context3D[group];
      refresh(true);
    });
    $('model-layer-options').append(button);
  }
  $('frame-cell').addEventListener('click', () => {
    const cell = cells.get(selected);
    if (!cell || !view3D) return;
    const placed = mode === 'building' && state.placed[selected];
    const site = placed ? [cell, ...(placed.siteCells ?? []).map(id => cells.get(id))] : selectionCells(cell.id);
    const box = new THREE.Box3();
    for (const piece of site) for (const ring of piece.rings) for (const [x, z] of ring) {
      box.expandByPoint(new THREE.Vector3(x, parcelGround(piece.id, x, z, piece.y), z));
    }
    for (const block of site.flatMap(({ id }) => [...(displayed.get(id) ?? []), ...(massingCache.get(id)?.amenity?.solids ?? [])])) {
      const top = block.y + block.height;
      if (Number.isFinite(top)) box.max.y = Math.max(box.max.y, top);
    }
    if (placed) {
      const position = placementFor(selected, placed);
      for (const point of position.polygon) box.expandByPoint(new THREE.Vector3(point.x, position.y + position.height, point.z));
      for (const slab of position.podiums) if (slab.tier === 0) {
        for (const point of slab.polygon) box.expandByPoint(new THREE.Vector3(point.x, slab.y, point.z));
      }
    }
    box.expandByVector(new THREE.Vector3(10, 4, 10));
    view3D.setView('axo', frame3D, box);
  });
  $('show-casino-study').addEventListener('change', event => {
    state.casinoConcept = event.target.checked;
    refresh(true);
  });
  $('frame-casino').addEventListener('click', () => {
    if (!casinoVisible()) return;
    const [x0, z0, x1, z1] = casino.box;
    if (view === 'plan') {
      frame = [x0 - 12, z0 - 12, x1 - x0 + 24, z1 - z0 + 24];
      updateFrame();
      return;
    }
    if (!view3D) return;
    const box = new THREE.Box3();
    for (const { positions } of casino.parts) for (let i = 0; i < positions.length; i += 3) {
      box.expandByPoint(new THREE.Vector3(positions[i], positions[i + 1], positions[i + 2]));
    }
    if (!state.context3D.generated) {
      state.context3D.generated = true;
      refresh(true);
    }
    view3D.setView('axo', frame3D, box.expandByVector(new THREE.Vector3(9, 3, 9)), new THREE.Vector3(1, .36, -.14));
  });
  $('project').addEventListener('click', () => setFrame('project'));
  $('site').addEventListener('click', () => setFrame('site'));

  function zoom(factor, focus = { x: frame[0] + frame[2] / 2, z: frame[1] + frame[3] / 2 }) {
    if (journeyMapLocked()) return;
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

  function diagramAreaFromDrag(start, end) {
    const [left, top, width, height] = frame;
    const x = Math.max(left, Math.min(start.x, end.x)), z = Math.max(top, Math.min(start.z, end.z));
    return [x, z, Math.max(0, Math.min(left + width, Math.max(start.x, end.x)) - x),
      Math.max(0, Math.min(top + height, Math.max(start.z, end.z)) - z)];
  }

  map.addEventListener('wheel', event => {
    if (journeyMapLocked()) return;
    event.preventDefault();
    if (gesture?.focusPoints || gesture?.diagramStart || gesture?.routePoints) return;
    zoom(Math.exp(Math.max(-400, Math.min(400, event.deltaY)) * .0015), planPoint(event));
  }, { passive: false });

  let gesture;
  map.addEventListener('pointerdown', event => {
    if (journeyMapLocked() || !event.isPrimary || event.button !== 0) return;
    gesture = { x: event.clientX, y: event.clientY, frame: [...frame], scale: map.getScreenCTM().a, target: event.target, moved: false,
      cropStart: sketchingCrop && physicalActive() ? planPoint(event) : null,
      diagramStart: selectingDiagramArea && mode === 'drawing' && drawingTab === 'diagram' ? planPoint(event) : null,
      focusPoints: circlingJourney && journeysActive() ? [planPoint(event)] : null,
      routePoints: drawingJourneyRoute() && journeysActive() ? [planPoint(event)] : null,
      routeTier: $('journey-sketch-tier').value };
    map.setPointerCapture(event.pointerId);
  });
  map.addEventListener('pointermove', event => {
    if (!gesture || journeyMapLocked()) return;
    const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
    if (Math.hypot(dx, dy) < 4 && !gesture.moved) return;
    gesture.moved = true;
    if (gesture.routePoints) {
      if (!drawingJourneyRoute()) return;
      const point = planPoint(event);
      if (journeyRouteDraft.length + gesture.routePoints.length < journeySketchLimit
        && meters(gesture.routePoints.at(-1), point) >= Math.max(1.8, 9 / gesture.scale)) gesture.routePoints.push(point);
      drawJourneySketch([...journeyRouteDraft, ...gesture.routePoints]);
      return;
    }
    if (gesture.diagramStart) {
      if (selectingDiagramArea) {
        diagramAreaDraft = diagramAreaFromDrag(gesture.diagramStart, planPoint(event));
        drawDiagramSheetArea();
      }
      return;
    }
    if (gesture.focusPoints) {
      const point = planPoint(event);
      if (meters(gesture.focusPoints.at(-1), point) >= 3 / gesture.scale) gesture.focusPoints.push(point);
      drawJourneyDraft(gesture.focusPoints);
      return;
    }
    if (gesture.cropStart) {
      const start = gesture.cropStart, end = planPoint(event);
      physicalDraft = [Math.min(start.x, end.x), Math.min(start.z, end.z),
        Math.max(1, Math.abs(end.x - start.x)), Math.max(1, Math.abs(end.z - start.z))];
      drawPhysicalCrop();
      showPhysicalDimensions();
      return;
    }
    frame[0] = gesture.frame[0] - dx / gesture.scale;
    frame[1] = gesture.frame[1] - dy / gesture.scale;
    updateFrame();
  });
  map.addEventListener('pointerup', event => {
    if (!gesture) return;
    const { target, moved, cropStart, focusPoints, diagramStart, routePoints, routeTier } = gesture;
    gesture = null;
    if (routePoints) {
      if (!drawingJourneyRoute()) return;
      const focus = addingJourney ? undefined : activeJourneyArea();
      const addition = moved ? [...routePoints, planPoint(event)] : routePoints;
      const updated = journeySketchPoints([...journeyRouteDraft, ...addition.map(point => ({ ...point, tier: routeTier }))]);
      journeySketchMessage = '';
      if (focus && addition.some(point => !inJourneyArea(point, focus.ring))) {
        journeySketchMessage = 'Keep these points inside the selected focus area. To draw elsewhere, choose a different area.';
      } else if (updated.length > journeyRouteDraft.length) {
        journeyRouteUndo.push(journeyRouteDraft.length);
        journeyRouteDraft = updated;
        if (updated.length === journeySketchLimit) journeySketchMessage = 'Point limit reached. Save the path or undo the last stroke.';
      }
      drawJourneySketch(journeyRouteDraft);
      updateJourneySketchControls();
      return;
    }
    if (diagramStart) {
      if (!selectingDiagramArea || !moved) return;
      const area = diagramAreaFromDrag(diagramStart, planPoint(event));
      if (area[2] > 0 && area[3] > 0) {
        diagramSheetArea = area;
        setDiagramAreaSelection(false);
        saveWorkspace();
      } else setDiagramAreaSelection(true);
      return;
    }
    if (focusPoints) {
      const draft = journeyAreaRing(focusPoints.concat(planPoint(event)));
      setJourneyCircle(!draft, draft);
      if (draft) {
        $('journey-area-name').value = '';
        $('journey-area-name').focus();
      } else $('journey-focus-status').textContent = 'Draw a loop with room around the network paths.';
      return;
    }
    if (cropStart) {
      const crop = physicalDraft?.map(value => Math.round(value * 100) / 100);
      if (crop) { setPhysicalSketch(false); changePhysical({ crop }); }
      return;
    }
    if (moved || journeysActive()) return;
    if (buildingPicker) {
      const id = target.closest('[data-site-target]')?.dataset.siteTarget;
      if (id) toggleSiteCell(id);
      return;
    }
    if (pickingMerge) {
      const candidate = target.closest('[data-merge-target]')?.dataset.mergeTarget;
      if (candidate) mergeWith(candidate);
      else if (!target.closest('[data-cell]')) selectCell('');
      return;
    }
    const point = planPoint(event);
    if (mode === 'drawing') {
      const settings = state.drawing.physical;
      if (physicalActive() && ['massing', 'parcels'].includes(settings.layer)) {
        const id = physicalOwner(target.closest('[data-cell]')?.dataset.cell ?? '');
        if (physicalMassingEntries().some(([candidate]) => candidate === id)) {
          if (settings.layer === 'parcels') {
            if (resolvedPrintDetail(settings, id) !== 'omit') togglePhysicalParcel(id);
          } else {
            selectCell(id);
            changePhysical({ parcel: id });
          }
        }
        return;
      }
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
  map.addEventListener('pointercancel', () => {
    if (gesture?.cropStart) { setPhysicalSketch(false); updatePhysicalControls(); }
    if (gesture?.diagramStart) setDiagramAreaSelection(false);
    if (gesture?.focusPoints) setJourneyCircle(false);
    if (gesture?.routePoints) drawJourneySketch(journeyRouteDraft);
    gesture = null;
  });
  map.addEventListener('keydown', event => {
    if (!['Enter', ' '].includes(event.key)) return;
    const siteId = event.target.closest('[data-site-target]')?.dataset.siteTarget;
    if (siteId && buildingPicker) {
      event.preventDefault();
      toggleSiteCell(siteId);
      [...map.querySelectorAll('[data-site-target]')].find(item => item.dataset.siteTarget === siteId)?.focus();
      return;
    }
    const id = event.target.closest('[data-merge-target]')?.dataset.mergeTarget;
    if (!id) return;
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
    walk = state.walk = { from: $('from').value, to: $('to').value, profile: $('profile').value, priority: 'profile' };
    refresh(true);
  });
  $('clear-walk').addEventListener('click', () => { walk = state.walk = null; refresh(true); });
  window.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || presentation.open) return;
    if (selectingDiagramArea) setDiagramAreaSelection(false);
    if (drawingJourneyArea()) { gesture = null; setJourneyCircle(false); if (journeysActive()) frameJourneyArea(); }
    if (drawingJourneyRoute()) { gesture = null; cancelJourneySketch(); }
    closeBuildingPicker();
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
    if (selectingDiagramArea) setDiagramAreaSelection(false);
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
    sheet.append(svg('rect', { width: '100%', height: '100%', fill: '#fff' }));
    sheet.append(svg('text', { x: pad, y: 31, 'font-size': 23, 'font-family': 'Georgia, serif', fill: '#37283a' }, state.drawing.title || 'West Village'));
    const plan = map.cloneNode(true);
    plan.removeAttribute('id');
    plan.removeAttribute('aria-label');
    for (const [key, value] of Object.entries({ x: pad, y: 48, width: mapWidth, height: mapHeight })) plan.setAttribute(key, value);
    sheet.append(plan);
    const legendY = mapHeight + 82;
    let legendX = pad;
    const visibleTiers = new Set([...plan.querySelectorAll('[data-plan-network], [data-presentation-route]')]
      .map(path => path.dataset.planNetwork ?? path.dataset.presentationRoute));
    for (const tier of visibleTiers) {
      const [fill, stroke] = planNetworkColors[tier];
      sheet.append(svg('rect', { x: legendX, y: legendY - 11, width: 24, height: 9, fill, stroke, 'stroke-width': .85 }));
      sheet.append(svg('text', { x: legendX + 31, y: legendY, 'font-size': 13, 'font-family': 'sans-serif', fill: '#37283a' }, tiers[tier].label));
      legendX += 102;
    }
    if (plan.querySelector('[data-plan-underpass]')) {
      sheet.append(svg('line', { x1: legendX, y1: legendY - 5, x2: legendX + 24, y2: legendY - 5, ...planUnderpass }));
      sheet.append(svg('text', { x: legendX + 31, y: legendY, 'font-size': 13, 'font-family': 'sans-serif', fill: '#37283a' }, 'Underpass'));
    }
    if (plan.querySelector('[data-plan-parcel-program]')) {
      let left = pad;
      for (const [program, { label, fill, highlight }] of Object.entries(planPrograms)) {
        const item = svg('g', { 'data-program-legend': program });
        item.append(svg('rect', { x: left, y: legendY + 12, width: 25, height: 10, rx: 5, fill }),
          svg('circle', { cx: left + 20, cy: legendY + 17, r: 5, fill: highlight }),
          svg('text', { x: left + 31, y: legendY + 22, 'font-size': 12, 'font-family': 'sans-serif', fill: '#37283a',
            'font-weight': highlightedPlanProgram === program ? 700 : 400 }, label));
        sheet.append(item);
        left += label.length * 6.7 + 50;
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

  $('save').addEventListener('click', () => download(JSON.stringify(state), 'application/json', (publishedStudy?.id ?? 'west-village-masterplan') + '.json'));
  $('save-previous-parcels').addEventListener('click', async () => {
    const previous = sessionBackup ?? await withStudy(database, 'readonly', store => store.get(backupKey)).catch(() => null);
    if (previous) download(JSON.stringify(previous), 'application/json', 'west-village-previous-parcel-study.json');
  });
  const studyMenu = $('open-study');
  $('open').addEventListener('click', () => studyMenu.showModal());
  $('open-study-file').addEventListener('click', () => {
    studyMenu.close();
    $('open-file').click();
  });
  $('open-file').addEventListener('change', async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
      state = readStudy(JSON.parse(await file.text()), cells, legacyCenters, partition);
      addResidentJourney();
      if (presentation.open) presentation.close();
      updateSavedViews(0);
      viewStatus.textContent = '';
      setJourneySketch(null);
      setJourneyCircle(false);
      closeBuildingPicker();
      assets.clear();
      edgeSelection = null;
      walk = state.walk;
      setTracing(false);
      updateDrawing();
      updateRules();
      updateAppearance();
      updateGround();
      updateGrading();
      selectCell('');
      restoreWalkControls();
      refresh(true);
    } catch (error) {
      $('status').textContent = error.message;
    }
  });

  const searchItems = [
    ['sun-time', 'Time of day', 'Sun study', 'sun', 'sun solar shade shadow azimuth elevation noon Calgary'],
    ['sun-metric', 'Solar exposure', 'Sun study', 'sun', 'solar gains daily sunlight irradiance energy'],
    ['sun-shadows', 'Cast shadows in 3D', 'Sun study', 'sun', 'solar shadows time sun'],
    ['context-enabled', 'Fill the site', 'Site rules', 'rules', 'context populate all master plan'],
    ['grading-enabled', 'Site grading', 'Site rules', 'rules', 'terrain terraces steep hills slopes network walkway landings parcel grade elevation terrain variation'],
    ['grading-rise', 'Maximum grade rise', 'Site rules', 'rules', 'terrain terraces hills elevation height ground level'],
    ['grading-reach', 'Terrace reach', 'Site rules', 'rules', 'terrain slope grade plateau landform'],
    ['rule-scope', 'Program rules', 'Site rules', 'rules', 'use category scope overrides residential commercial public amenities'],
    ['generate-massing', 'Generate massing', 'Selected parcel', 'parcels', 'randomize reroll explore alternatives roof subdivision courtyard podium'],
    ['cell-grade', 'Parcel ground', 'Selected parcel', 'parcels', 'lower upper walkway terrain levels terrace grade base slope'],
    ['river-gradient', 'River height gradient', 'Site rules', 'rules', 'north south lower river waterfront height'],
    ['cell-use', 'Parcel program', 'Selected parcel', 'parcels', 'land use colour color'],
    ['cell-layout', 'Landscape this parcel', 'Selected parcel', 'parcels', 'greenspace park lawn trees planting terrain contours'],
    ['program-layout', 'Landscape public space', 'Site rules', 'parks', 'greenspace park lawn trees planting terrain contours'],
    ['program-park-density', 'Planting density', 'Site rules', 'parks', 'greenspace trees shrubs landscape'],
    ['start-building', 'Place major building', 'Building Design', 'building', 'arena stadium casino residential tower obj import upload multi cell'],
    ['building-site-pick', 'Edit building site cells', 'Building Design', 'building', 'footprint multiple cells parcels'],
    ['replace-model', 'Import OBJ', 'Building Design', 'building', 'replace upload custom mesh'],
    ['connection', 'Connect the entrance', 'Building Design', 'building', 'landmark threshold approach junction'],
    ['merge-apply', 'Merge cells', 'Selected cell', 'parcels', 'tunnel bridge join adjacent neighboring cell'],
    ['scene-layer-toggle', 'Scene layers', 'Masterplan 3D', 'scene', 'terrain buildings cells routes fauna visibility hide show'],
    ['show-activity', 'People & animals', 'Masterplan 3D', 'scene', 'toggle fauna bikes bicycles wildlife people pedestrians hide show'],
    ['appearance-family', 'Color or texture', 'Appearance', 'appearance', 'hierarchy program style hatch massing path'],
    ['appearance-thickness', 'Network deck thickness', 'Appearance', 'decks', 'path layer layered simplified depth thickness'],
    ['tier', 'Route hierarchy', 'Network', 'network', 'high moderate low trace tiers'],
    ['ground-tier', 'Network layers', 'Network', 'network', 'stack vertical horizontal elevated recessed underlying'],
    ['ground-visible', 'Show a network layer', 'Network', 'network', 'hide visibility tier isolate'],
    ['ground-walkable', 'Include a layer in route tests', 'Network', 'network', 'exclude isolate single network'],
    ['transfer-kind', 'Network transfer', 'Network', 'network', 'stairs bridge ramp integration connection'],
    ['separate-junction', 'Separate a junction', 'Network', 'network', 'unlinked crossing grade isolate'],
    ['profile', 'Compare pedestrians', 'Network', 'network', 'resident visitor event crowd testing route access'],
    ['test-walk', 'Compare route options', 'Network', 'network', 'direct shortest elevated culture community public stops connect enhance integrate'],
    ['sheet-title', 'Drawing title', 'Drawing', 'drawing', 'sheet presentation'],
    ['note', 'Drawing callout', 'Drawing', 'drawing', 'label annotations'],
    ['export-svg', 'Export SVG', 'Drawing', 'drawing', 'vector plan download'],
  ];
  const massingSearchWords = {
    turn: 'rotation orientation', density: 'number count segmentation', seam: 'gap separation spacing',
    roofStyle: 'flowing form canopy ridge crest saddle organic top', roofFlow: 'roof flow amplitude variation',
    roofPeak: 'height highest point max ridge crest front back south north river peak location lower opposite end slope',
    courtyards: 'whole cell central opening courtyard void', courtSize: 'area widen larger smaller scale resize',
    courtStretch: 'length elongated oval longer', courtTurn: 'angle direction orientation rotate',
    podiumLandscape: 'landscape gardens planted paving terraces', podiumGround: 'planting grade approaches trees',
    podiumLiftHeight: 'raise existing massing preserve shape base elevation plinth platform',
    podiumGlazing: 'blue glass transparent glazing podium facade enclosure',
    podiumBridges: 'bridge building pieces gaps link connector', podiumAccess: 'connect paths underpass network',
    podiumTiers: 'levels floor layer single storey one story low rise podium',
    podiumStorey: 'storey story slab levels floor height elevation', podiumTerraceSide: 'wider deeper direction offset asymmetric terrace',
    residentialType: 'apartment tower row housing low rise glazed bays detached homes housing subtype',
    residentialStorey: 'slabs balcony horizontal floor height floor to floor stories levels residential',
    residentialSlabPattern: 'star stars sparkle diagonal staggered terrace two storey housing slabs',
    residentialTerraceSide: 'mid rise terraced building setback orientation north east south west stepped massing',
    residentialTerraceUse: 'roof terrace rooftop landscaping planted garden paved seating deck',
    atrium: 'sky garden swimming pool spa gym mid building podium elevated amenity floor',
    commercialType: 'commercial program shop retail storefront restaurants cafe bars hospitality hotels lobby office',
    amenityType: 'civic public amenity transit station shelter stops library museum gallery plaza pool swimming splash sprays water play',
    commercialSlabs: 'office retail shops slab projection projecting horizontal floors edge commercial',
    commercialSlabPattern: 'commercial star stars single staggered clean floor bands slab connection',
    commercialStorey: 'slabs horizontal floor height floor to floor stories levels commercial',
    minModuleWidth: 'human scale minimum building size small fragments subdivision',
  };
  for (const [name, [label]] of Object.entries(fillFields)) {
    const groundField = ['podium', 'podiumBridges', 'podiumLiftHeight'].includes(name) || Object.hasOwn(podiumFields, name)
      || Object.hasOwn(podiumLandscapeFields, name) || Object.hasOwn(openingControls, name);
    const keywords = massingSearchWords[name] ?? (groundField ? 'ground podium slabs stepped layered terrace floors podium height ground clearance opening underpass' : '');
    searchItems.push(['rule-fields-' + name, label, 'Site or program', 'rules', keywords]);
    searchItems.push(['fill-fields-' + name, label, 'Selected parcel', 'parcels', keywords]);
  }
  for (const [name, [label]] of Object.entries(placementFields)) {
    const keywords = name === 'ground' || Object.hasOwn(podiumFields, name) ? 'podium slabs stepped layered terrace floors ground'
      : massingSearchWords[name] ?? 'arena casino tower entrance';
    searchItems.push(['placement-fields-' + name, label, 'Building Design', 'building', keywords]);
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
        else if (panel === 'building') document.querySelector('[data-mode="building"]').click();
        else if (panel === 'scene') {
          if (mode !== 'development') document.querySelector('[data-mode="development"]').click();
          setView('3d');
          if (view === '3d') $('model-layers').open = true;
        }
        else {
          if (mode !== 'development') document.querySelector('[data-mode="development"]').click();
          document.querySelector('[data-tool="' + (panel === 'parks' ? 'rules' : panel === 'decks' ? 'appearance' : panel) + '"]').click();
          if (panel === 'parks') {
            $('rule-scope').value = 'public';
            updateRules();
          }
          if (panel === 'decks') {
            $('appearance-family').value = 'paths';
            updateAppearance();
          }
        }
        results.hidden = true;
        const field = id.replace(/^(rule|fill)-fields-/, '');
        const slabProgram = field === 'residentialType' || residentialSlabField(field) ? 'residential'
          : ['commercialType', 'commercialSlabs'].includes(field) || commercialSlabField(field) ? 'commercial'
            : field === 'amenityType' ? 'amenities' : null;
        const courtyardSetting = field === 'courtyards' || Object.hasOwn(courtyardFields, field);
        const podiumSetting = ['podium', 'podiumBridges', 'podiumLiftHeight'].includes(field) || Object.hasOwn(podiumFields, field)
          || Object.hasOwn(podiumLandscapeFields, field) || Object.hasOwn(openingControls, field);
        if (panel === 'rules' && slabProgram) {
          $('rule-scope').value = slabProgram;
          updateRules();
        } else if (panel === 'rules' && (id.startsWith('grading-') || (field.startsWith('roof') || courtyardSetting || podiumSetting) && $('rule-fields').hidden)) {
          $('rule-scope').value = 'site';
          updateRules();
        }
        let target = $(id);
        if (panel === 'parcels' && !selected) target = $('cell');
        else if (panel === 'parcels' && slabProgram && cellUse(selected) !== slabProgram) target = $('cell-use');
        else if (id === 'cell-grade' && $('cell-grading').hidden) target = $('cell-layout');
        else if (panel === 'parcels' && (field.startsWith('roof') || courtyardSetting || podiumSetting || slabProgram) && $('fill-fields').hidden) target = $('cell-layout');
        else if (panel === 'building' && target.closest('[hidden]')) target = $('start-building');
        else if (panel === 'parks' && target.closest('[hidden]')) target = $('program-layout');
        else if (target.closest('[hidden]') && /-roof(?:Flow|Twist|Peak)$/.test(id)) target = $(id.replace(/roof(?:Flow|Twist|Peak)$/, 'roofStyle'));
        else if (target.closest('[hidden]') && residentialSlabField(field)) target = $(id.replace(field, 'residentialType'));
        else if (target.closest('[hidden]') && commercialSlabField(field)) target = $(id.replace(field, 'commercialSlabs'));
        else if (target.closest('[hidden]') && /^(rule|fill)-fields-/.test(id)) {
          const prefix = id.slice(0, id.lastIndexOf('-') + 1);
          const modeField = $(prefix + 'podium');
          const alignment = modeField.value === 'layered' && Object.hasOwn(openingControls, field);
          target = $(prefix + (courtyardSetting ? 'courtyards' : podiumSetting ? (alignment ? 'podiumAccess' : 'podium') : 'split'));
        }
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
  if (Array.isArray(restored.diagramSheetArea) && restored.diagramSheetArea.length === 4 && restored.diagramSheetArea.every(Number.isFinite)
    && restored.diagramSheetArea[2] > 0 && restored.diagramSheetArea[3] > 0) diagramSheetArea = restored.diagramSheetArea;
  if (['site', 'project'].includes(restored.frame3D)) frame3D = restored.frame3D;
  savedCamera = restored.camera;
  updateFrame();
  updateDrawing();
  updateRules();
  updateGround();
  updateGrading();
  updateAppearance();
  const previousWorkspace = previousParcelCells(partition, restored.parcelRevision);
  selectCell(parcelTargets(restored.selected, cells, previousWorkspace)[0]?.[0]);
  restoreWalkControls();
  for (const id of workspaceInputs) {
    const value = restored.inputs?.[id];
    const input = $(id);
    if (typeof value === 'string' && (!input.options || [...input.options].some(option => option.value === value))) input.value = value;
  }
  updateRules();
  updateGround();
  updateAppearance();
  if (selected && restored.fillDraft) {
    const draftFields = { ...fillFields, layout: true, parkDensity: true, parkSeed: true, seed: true, preservePodiumMassing: true };
    for (const [name, value] of Object.entries(restored.fillDraft)) if (Object.hasOwn(draftFields, name)) fillDraft[name] = value;
    for (const obsolete of ['setback', 'envelope', 'detail', 'roundness', 'moduleCourtDepth', 'bend', 'pieceRoundness', 'diversity', 'frontageHeight']) delete fillDraft[obsolete];
    if (fillDraft.courtyards !== undefined) fillDraft.courtyards = courtyardKind(fillDraft.courtyards);
    if (fillDraft.split !== undefined) fillDraft.split = massingSplitKind(fillDraft.split);
    if (fillDraft.podium !== undefined) fillDraft.podium = podiumKind(fillDraft.podium);
    if (restored.fillDraft.podium === 'passage' && fillDraft.podiumClearance === undefined && Number.isFinite(restored.fillDraft.podiumHeight)) {
      fillDraft.podiumClearance = restored.fillDraft.podiumHeight;
    }
    for (const [name, fields] of [['openingWidth', openingControls], ['podiumClearance', podiumLandscapeFields]]) {
      if (fillDraft[name] !== undefined) fillDraft[name] = bound(fillDraft[name], fields[name][1], fields[name][2], fillDefaults[name]);
    }
    if (fillDraft.seam !== undefined) fillDraft.seam = bound(fillDraft.seam, minMassingGap, maxMassingGap, minMassingGap);
    showFill(effectiveRules(selected, fillDraft));
  }
  const restoredNeighbor = parcelTargets(restored.mergeNeighbor, cells, previousWorkspace)[0]?.[0];
  const restoredMerge = state.merges.find(pair =>
    (pair.a === selected && pair.b === restoredNeighbor) || (pair.b === selected && pair.a === restoredNeighbor));
  if (restoredMerge) loadMerge(restoredMerge);
  if (selected) renderMerges();
  if (selected && restored.mergeDraft) {
    mergeDraft = { ...mergeDraft, ...restored.mergeDraft };
    showMerge(mergeDraft);
  }
  $('studio-opening').textContent = 'Preparing the model…';
  await renderInBatches(prepareDesign());
  renderDesign();
  document.querySelector('[data-tool="' + (['parcels', 'rules', 'network', 'journeys', 'appearance', 'sun'].includes(restored.tool) ? restored.tool : 'parcels') + '"]').click();
  const drawingTabs = ['diagram', 'sheets', 'studio', 'diagram-sheet', 'physical'];
  drawingTab = drawingTabs.includes(entry.get('tab')) ? entry.get('tab')
    : drawingTabs.includes(restored.drawingTab) ? restored.drawingTab : 'studio';
  if (entry.get('view') !== 'plan') {
    if (entry.get('mode') === 'drawing' || (entry.get('view') !== '3d' && restored.mode === 'drawing')) document.querySelector('[data-mode="drawing"]').click();
    else if (entry.get('mode') === 'building' || restored.mode === 'building') document.querySelector('[data-mode="building"]').click();
    else if (entry.get('view') === '3d' || restored.view === '3d' || publishedStudy && !restored.view) setView('3d');
  }
  for (const item of document.querySelectorAll('.plan-tools summary')) {
    const id = item.closest('.plan-tools').id + '/' + (item.closest('[id]')?.id ?? '') + '/' + item.textContent;
    if (typeof restored.details?.[id] === 'boolean') item.parentElement.open = restored.details[id];
  }
  restoring = false;
  instruction();
  $('status').textContent = database ? 'Masterplan ready' : 'Masterplan ready · download studies to save';
}

async function loadStudioData(file, format = 'json') {
  const url = new URL('./data/' + file, import.meta.url);
  const response = await fetch(url, { cache: 'no-cache', signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error('Studio could not load ' + file + ' (' + response.status + ').');
  return response[format]();
}

const [model, partition, arena, decks, highDeckOutline, grades] = await Promise.all([
  loadStudioData('west-village.json'),
  loadStudioData('path-cells.json'),
  loadStudioData('arena.obj', 'text').catch(() => ''),
  loadStudioData('networks-layered.json').catch(() => []),
  loadStudioData('high-deck-outline.json').catch(() => null),
  loadStudioData('grading-areas.json').catch(() => null),
]);
await run(fitContextHeights(model), partition, arena, decks, highDeckOutline, grades);
