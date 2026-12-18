import Clipper from './vendor/clipper.mjs';
import { fillDefaults, massingSplitKind, maxMassingGap, minMassingGap, minMassingHeight, minMassingWidth,
  maxRowHousingHeight, minPodiumHeadroom, minPodiumPassageWidth, minPodiumGroundHeight, podiumKind, podiumGroundStoreyHeight, podiumStoreyHeight, podiumTotalHeight, podiumWalkLift, podiumLiftRange,
  facadeOrientation, programSlabs, storeySlabSpec, hasPodiumShell, commercialFrontage, commercialFrontages, amenityTypes, openAmenity } from './plan-core.mjs';
import { amenityBuilding, amenityPlaza, amenitySite, amenitySolid } from './amenities.mjs';

const scale = 1000;
const podiumWindowRecess = .48;
const podiumBorderWidth = .65;
const cardinalBearings = { north: { x: 0, z: -1 }, east: { x: 1, z: 0 }, south: { x: 0, z: 1 }, west: { x: -1, z: 0 } };
const path = ring => ring.map(([x, z]) => ({ X: Math.round(x * scale), Y: Math.round(z * scale) }));
const ringsOf = polygon => [polygon.outer, ...polygon.holes];
const areaOf = paths => Math.abs(paths.reduce((area, ring) => area + Clipper.Clipper.Area(ring), 0)) / scale ** 2;
const xy = p => ({ x: p.X / scale, z: p.Y / scale });
const toPath = ring => path(ring.map(point => [point.x, point.z]));

function boolean(subject, clip, type) {
  const op = new Clipper.Clipper();
  op.StrictlySimple = true;
  op.AddPaths(subject, Clipper.PolyType.ptSubject, true);
  if (clip.length) op.AddPaths(clip, Clipper.PolyType.ptClip, true);
  const result = new Clipper.PolyTree();
  op.Execute(type, result, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
  return Clipper.JS.PolyTreeToExPolygons(result);
}

const intersection = (subject, clip) => boolean(subject, clip, Clipper.ClipType.ctIntersection);
const difference = (subject, clip) => boolean(subject, clip, Clipper.ClipType.ctDifference);
const union = paths => boolean(paths, [], Clipper.ClipType.ctUnion).flatMap(ringsOf);
const solidPath = ring => Clipper.Clipper.Orientation(ring) ? ring : ring.slice().reverse();

export function footprintComponents(rings) {
  return boolean(rings.map(toPath), [], Clipper.ClipType.ctUnion).map(part => ringsOf(part).map(ring => ring.map(xy)));
}

function offset(paths, amount, tolerance = .02) {
  if (Math.abs(amount) < .001) return paths;
  const op = new Clipper.ClipperOffset(2, tolerance * scale);
  op.AddPaths(paths, Clipper.JoinType.jtRound, Clipper.EndType.etClosedPolygon);
  const result = new Clipper.Paths();
  op.Execute(result, amount * scale);
  return result;
}

function roundFootprint(paths, radius) {
  const inset = offset(paths, -radius, .09);
  return inset.length ? offset(inset, radius, .09) : paths;
}

const acuteCornerAngle = 60 * Math.PI / 180;
const massingFilletRadius = 2;

function acuteCorners(outer) {
  const winding = Math.sign(Clipper.Clipper.Area(outer));
  return outer.filter((point, i) => {
    const previous = outer[(i + outer.length - 1) % outer.length];
    const next = outer[(i + 1) % outer.length];
    const ax = previous.X - point.X, az = previous.Y - point.Y;
    const bx = next.X - point.X, bz = next.Y - point.Y;
    const cross = ax * bz - az * bx;
    return cross * winding < 0 && Math.atan2(Math.abs(cross), ax * bx + az * bz) < acuteCornerAngle;
  });
}

function filletMassingCorners(polygon) {
  // A rounded cap can meet another edge at a new sharp corner after clipping.
  for (let pass = 0; pass < 3; pass++) {
    const fitted = trimUnusableTips(polygon, acuteCorners(polygon.outer));
    if (!fitted || fitted === polygon) return fitted;
    polygon = fitted;
  }
  return acuteCorners(polygon.outer).length ? null : polygon;
}

function trimUnusableTips(polygon, tips) {
  const solid = ringsOf(polygon);
  // Find where a 2 m radius can roll inside the footprint, even beyond a short adjoining edge.
  const core = offset(solid, -massingFilletRadius, .004);
  if (!core.length) return tips.length ? null : polygon;
  // Allow for grid snapping so roundoff cannot link one corner cut to a neighboring corner.
  const rounded = offset(core, massingFilletRadius + .004, .004);
  const scraps = difference(solid, rounded);
  if (!scraps.length) return tips.length ? null : polygon;
  // A long tapered end can be left after its individual corners were rounded off.
  const beyondReach = difference(solid, offset(rounded, massingFilletRadius, .025))
    .filter(part => areaOf(ringsOf(part)) > .025).flatMap(ringsOf);
  const bodies = beyondReach.length ? boolean(rounded, [], Clipper.ClipType.ctUnion) : [];
  const retained = scraps.filter(part => {
    if (tips.some(tip => Clipper.Clipper.PointInPolygon(tip, part.outer) !== 0)) return false;
    const paths = ringsOf(part);
    if (!beyondReach.length || !intersection(paths, beyondReach).length) return true;
    // Preserve narrow links between two usable volumes. Trim only the projecting dead ends.
    if (bodies.length < 2) return false;
    const touch = offset(paths, .012, .002);
    return bodies.filter(body => intersection(touch, ringsOf(body)).length).length > 1;
  });
  if (retained.length === scraps.length) return tips.length ? null : polygon;
  const trimmed = largestFootprint(intersection(union([...rounded, ...retained.flatMap(ringsOf)]), solid), 0);
  if (!trimmed) return null;
  const outer = Clipper.Clipper.CleanPolygon(trimmed.outer, .008 * scale);
  return outer.length < 3 ? null : { outer, holes: trimmed.holes };
}

function shiftFootprint(paths, direction, distance) {
  if (!direction || !distance) return paths;
  const x = Math.round(direction.x * distance * scale), z = Math.round(direction.z * distance * scale);
  return paths.map(ring => ring.map(point => ({ X: point.X + x, Y: point.Y + z })));
}

function openSeam(piece, parent, gap) {
  if (gap <= .01) return piece;
  const neighbors = difference(parent, piece).flatMap(ringsOf);
  return neighbors.length ? difference(piece, offset(neighbors, gap / 2, .002)).flatMap(ringsOf) : piece;
}

export function projectedFootprint(triangles) {
  const paths = [];
  for (const triangle of triangles) {
    const ring = path(triangle);
    const area = Clipper.Clipper.Area(ring);
    if (!area) continue;
    if (area < 0) ring.reverse();
    paths.push(ring);
  }
  const outline = boolean(paths, [], Clipper.ClipType.ctUnion).flatMap(ringsOf);
  return Clipper.Clipper.CleanPolygons(outline, .025 * scale).filter(ring => ring.length >= 3)
    .map(ring => ring.map(xy));
}

function podiumSlabs(outline, limits, courtyards, top, config, sample, passage = null, bearingCore = []) {
  const { x, z, grade, color, podiumHeight, podiumTiers, podiumSpread, terraceDirection } = config;
  const slabs = [];
  const terraces = [];
  const glazing = [];
  const bearingRooms = [];
  const supports = Array.from({ length: podiumTiers }, () => []);
  const enclosures = Array.from({ length: podiumTiers }, () => []);
  const shell = hasPodiumShell(config.use);
  const arcade = config.podiumGround === 'arcade';
  const commercialType = config.use === 'commercial' ? config.commercialType : undefined;
  const opening = passage ? [passage.cut, ...(passage.branch ? [passage.branch.cut] : [])] : [];
  // Round the source footprint before a podium spread can turn a sharp tip into a small arc.
  const baseOutline = boolean(outline, [], Clipper.ClipType.ctUnion)
    .map(filletMassingCorners).filter(Boolean).flatMap(ringsOf);
  const contours = Array.from({ length: podiumTiers }, (_, tier) => {
    const step = podiumTiers === 1 ? 0 : tier / (podiumTiers - 1);
    const spread = podiumSpread * (1 - step ** 1.2) + step * Math.min(.55, podiumSpread * .14);
    const expanded = offset(baseOutline, spread, .09);
    const rim = podiumTiers > 1 && spread > .45 ? roundFootprint(expanded, Math.min(2.3, spread * .7)) : expanded;
    const shifted = shiftFootprint(rim, terraceDirection, spread * (.72 + step * .11));
    const rounded = union([...shifted, ...baseOutline]);
    const bounded = limits ? intersection(rounded, limits).flatMap(ringsOf) : rounded;
    return difference(bounded, courtyards).flatMap(ringsOf);
  });
  for (let tier = contours.length - 1; tier >= 0; tier--) {
    const paths = union([...contours[tier], ...(contours[tier + 1] ?? [])]);
    const smooth = offset(offset(paths, 1.25, .025), -1.25, .025);
    const within = limits ? intersection(smooth, limits).flatMap(ringsOf) : smooth;
    contours[tier] = difference(union([...paths, ...within]), courtyards).flatMap(ringsOf);
  }
  const firstHeight = shell ? podiumGroundStoreyHeight(config) : podiumHeight / podiumTiers;
  const laterHeight = shell ? podiumStoreyHeight(config) : firstHeight;
  const base = top - podiumHeight;
  const level = step => step === 0 ? base : step === podiumTiers ? top : base + firstHeight + (step - 1) * laterHeight;
  for (let tier = 0; tier < podiumTiers; tier++) {
    const floor = level(tier);
    const ceiling = level(tier + 1);
    const belowPassage = passage && floor < passage.ceiling;
    const parts = belowPassage ? difference(contours[tier], opening) : boolean(contours[tier], [], Clipper.ClipType.ctUnion);
    for (const part of parts) addSlab(part, floor, ceiling, tier, tier === 0);
    const spans = belowPassage && ceiling > passage.ceiling + .015 ? intersection(contours[tier], opening) : [];
    for (const bridge of spans) addSlab(bridge, passage.ceiling, ceiling, tier, false, true);
    const upper = podiumTiers === 1 ? outline : contours[tier + 1];
    if (!upper) continue;
    const ledge = difference(contours[tier], [...upper, ...(belowPassage && ceiling <= passage.ceiling ? opening : [])]);
    for (const part of ledge) {
      if (areaOf(ringsOf(part)) < 1) continue;
      const rims = ringsOf(part);
      const beds = config.podiumLandscape !== 'paved' ? boolean(offset(rims, -podiumBorderWidth, .12), [], Clipper.ClipType.ctUnion) : [];
      terraces.push({ y: ceiling, rings: rims.map(ring => ring.map(xy)), beds: beds.filter(bed => areaOf(ringsOf(bed)) >= .45)
        .map(bed => ringsOf(bed).map(ring => ring.map(xy))) });
    }
  }
  const posts = shell ? podiumPosts(supports, slabs, enclosures, sample, grade, outline, arcade) : [];
  const prepared = supportedPodium(slabs, posts);
  const supportedEdges = supportPodiumEdges(prepared, level, sample, grade, passage, opening, shell, glazing, arcade);
  const standing = supportedPodium(supportedEdges.slabs, supportedEdges.posts);
  const retained = new Set(standing.slabs);
  const occupiedGlazing = glazing.filter(({ a, b, rooms }) => rooms.some(room => retained.has(room)
    || standing.slabs.some(slab => slab.bearingSource === room && [a,b].every(point =>
      offset(podiumFootprint(slab), .08).some(ring => Clipper.Clipper.PointInPolygon(toPath([point])[0],ring) !== 0)))));
  const arcadeDeck = arcade ? standing.slabs.filter(slab => slab.tier === 0 && slab.band && !slab.spansPassage) : [];
  const bodyBearing = podiumBodyBearing(bearingRooms, retained, podiumTiers, arcadeDeck);
  return { ...standing, terraces: podiumTerraces(terraces, standing.slabs), glazing: occupiedGlazing, bodyBearing };

  function addSlab(raw, floor, ceiling, tier, followsGround, spansPassage = false) {
    const part = filletMassingCorners(raw);
    if (!part) return;
    const area = areaOf(ringsOf(part));
    if (area < .06) return;
    const rawRims = ringsOf(raw);
    const rims = ringsOf(part);
    const glazed = config.podiumGlazing === 'blue' && !spansPassage;
    if (shell && tier === 0) {
      const underside = Math.max(floor, ceiling - .36);
      if (followsGround) {
        supports[tier].push({ rims, floor, top: underside });
        const infill = podiumInfill(rawRims, arcade);
        const cores = bearingCore.length ? intersection(rawRims, bearingCore).flatMap(ringsOf) : [];
        const rooms = cores.length ? boolean([...infill.flatMap(ringsOf), ...cores], [], Clipper.ClipType.ctUnion) : infill;
        for (const room of rooms) addBody(room, underside);
      }
      push(part, underside, ceiling, true, false, true).spansPassage = spansPassage;
      return;
    }
    const thickness = podiumTiers > 1 || glazed ? Math.min(.38, (ceiling - floor) * .28) : 0;
    const overhang = Math.min(1.2, .63 + 1.52 * tier / Math.max(1, podiumTiers - 1),
      shell ? Math.max(.93, podiumSpread * .37) : podiumSpread * .37);
    const waist = thickness && !spansPassage ? offset(rawRims, -overhang, .09) : rims;
    let body = areaOf(waist) > area * .56 ? boolean(waist, [], Clipper.ClipType.ctUnion) : [part];
    if (shell && tier > 0 && !spansPassage && body[0] === part) {
      const rooms = boolean(offset(rawRims, -.79, .06), [], Clipper.ClipType.ctUnion)
        .filter(room => usableFootprint(room, minMassingWidth));
      if (rooms.length) body = rooms;
    }
    if (!spansPassage && bearingCore.length) {
      const core = intersection(rawRims, bearingCore).flatMap(ringsOf);
      body = boolean([...body.flatMap(ringsOf), ...core], [], Clipper.ClipType.ctUnion);
    }
    for (const shape of body) {
      addBody(shape, ceiling - thickness);
    }
    if (shell && tier > 0 && !spansPassage) supports[tier].push({ rims, floor, top: ceiling - thickness });
    if (thickness) push(part, ceiling - thickness, ceiling, true, false).spansPassage = spansPassage;

    function addBody(shape, top) {
      shape = filletMassingCorners(shape);
      if (!shape) return;
      const shop = arcade && followsGround;
      if (followsGround && !shop) push(shape, floor - .18, floor, false, true, false, true);
      if (shell) enclosures[tier].push(...ringsOf(shape));
      const { solids, panes } = (shop || glazed) && top - floor >= 1
        ? podiumWindowBays(shape, shop ? arcadeFrontage(commercialType) : commercialType, tier, shop)
        : { solids: [shape], panes: [] };
      const rooms = solids.map(solid => push(solid, floor, top, false, followsGround));
      for (const room of rooms) {
        room.spansPassage = spansPassage;
        if (shop) groundArcadeRoom(room, sample, grade);
      }
      bearingRooms.push({ top, tier, paths: ringsOf(shape), rooms, spansPassage, recessed: panes.length > 0 });
      for (const pane of panes) glazing.push({ ...pane, floor, top, tier, followsGround, grade, rooms });
    }

    function push(shape, bottom, top, band, grounded, openDeck = false, podiumFoundation = false) {
      const height = top - bottom;
      const [polygon, ...holes] = ringsOf(shape).map(ring => ring.map(point => {
        const { x, z } = xy(point);
        return { x, z, base: podiumFoundation ? Math.min(0, sample(x, z, grade) - bottom - .08) : 0, roof: height };
      }));
      const slab = { x, y: bottom, z, polygon, holes, height, color, faceted: true, tier, band, grounded, openDeck, podiumFoundation };
      slabs.push(slab);
      return slab;
    }
  }
}

const podiumFootprint = ({ polygon, holes }) => [polygon, ...holes].map(toPath);

function groundArcadeRoom(room, sample, grade) {
  room.arcadeShop = true;
  for (const ring of [room.polygon, ...room.holes]) for (const point of ring) {
    point.base = Math.min(0, sample(point.x, point.z, grade) - room.y - .14);
  }
}

function podiumTerraces(terraces, slabs) {
  const decks = Map.groupBy(slabs, slab => Math.round((slab.y + slab.height) * scale));
  const masks = new Map([...decks].map(([y, pieces]) => [y, union(pieces.flatMap(podiumFootprint))]));
  return terraces.flatMap(terrace => {
    const deck = masks.get(Math.round(terrace.y * scale));
    if (!deck) return [];
    return intersection(terrace.rings.map(toPath), deck).map(part => {
      const rims = ringsOf(part);
      const beds = intersection(terrace.beds.flatMap(bed => bed.map(toPath)), offset(rims, -podiumBorderWidth, .04));
      return { y: terrace.y, rings: rims.map(ring => ring.map(xy)), beds: beds.map(bed => ringsOf(bed).map(ring => ring.map(xy))) };
    });
  });
}

function attachedPodium(result, top) {
  const raised = union(result.masses.filter(form => form.podium === 'layered').flatMap(podiumFootprint));
  const members = [...result.podiums, ...result.posts].map(piece => {
    const paths = podiumFootprint(piece);
    return { piece, paths, bounds: pathBounds(paths[0]), bottom: piece.y, top: piece.top ?? piece.y + piece.height };
  });
  const connected = new Set(members.filter(member => Math.abs(member.top - top) < .006
    && areaOf(intersection(member.paths, raised).flatMap(ringsOf)) >= .01));
  for (const a of connected) for (const b of members) {
    if (connected.has(b) || Math.min(a.top,b.top) < Math.max(a.bottom,b.bottom) - .015) continue;
    const [x0,z0,x1,z1] = a.bounds, [u0,v0,u1,v1] = b.bounds;
    if (x0 > u1 + .015 || u0 > x1 + .015 || z0 > v1 + .015 || v0 > z1 + .015) continue;
    const plan = a.contact ??= offset(a.paths,.012,.002);
    if (areaOf(intersection(plan,b.paths).flatMap(ringsOf)) >= .002) connected.add(b);
  }
  const retained = new Set([...connected].map(({ piece }) => piece));
  if (retained.size === members.length) return;
  result.podiums = result.podiums.filter(piece => retained.has(piece));
  result.posts = result.posts.filter(piece => retained.has(piece));
  const remainingRooms = new Set([...retained].map(piece => piece.bearingSource ?? piece));
  result.glazing = result.glazing.filter(pane => pane.rooms.some(room => remainingRooms.has(room)));
  result.groundOccupied = result.groundOccupied.filter(piece => retained.has(piece));
  result.terraces = podiumTerraces(result.terraces, result.podiums);
}

function sealPodiumRoof(result, top, limits, occupied = []) {
  const caps = result.podiums.filter(slab => Math.abs(slab.y + slab.height - top) < .001);
  const deck = union(caps.flatMap(podiumFootprint));
  const voids = boolean(deck, [], Clipper.ClipType.ctUnion).flatMap(part => part.holes).map(solidPath);
  for (const hole of voids) {
    // The cap bears around the whole opening. Protect designed courtyards and through-paths.
    if (difference([hole], limits).length) continue;
    const rim = offset([hole], .035, .003);
    const slab = caps.find(slab => slab.band && intersection(rim, podiumFootprint(slab)).length);
    if (!slab) continue;
    for (const part of intersection([hole], limits)) addInfill(part, slab);
  }
  if (occupied.length) {
    // Retain the building's landing edge where rounding trimmed the podium cap.
    for (const part of difference(occupied, deck)) {
      const rim = offset(ringsOf(part), .035, .003);
      const slab = caps.find(slab => intersection(rim, podiumFootprint(slab)).length);
      if (slab) addInfill(part, slab);
    }
  }
  return union(result.podiums.filter(slab => Math.abs(slab.y + slab.height - top) < .001).flatMap(podiumFootprint));

  function addInfill(part, slab) {
    const height = Math.min(.38, slab.height);
    const [polygon, ...holes] = ringsOf(part).map(ring => ring.map(point => ({ ...xy(point), roof: height })));
    result.podiums.push({ x: slab.x, z: slab.z, y: top - height, height, polygon, holes, tier: slab.tier,
      faceted: true, band: true, openDeck: true, podiumInfill: true });
  }
}

function podiumBodyBearing(rooms, retained, tiers, arcadeDeck) {
  let bearing;
  for (let tier = 0; tier < tiers; tier++) {
    const enclosed = union(rooms.filter(room => room.tier === tier && !room.spansPassage).flatMap(room => {
      const solids = [...retained].filter(slab => room.rooms.includes(slab.bearingSource ?? slab)).flatMap(podiumFootprint);
      // Keep the upper footprint behind recessed glazing while ignoring the shapes of the individual bays.
      return room.recessed ? intersection(offset(room.paths, -podiumWindowRecess - .01), solids).flatMap(ringsOf) : solids;
    }));
    // The arcade's transfer slab rests on the room cores and columns rather than a continuous wall.
    const floor = !tier && arcadeDeck.length ? offset(union(arcadeDeck.flatMap(podiumFootprint)), -.72, .065) : enclosed;
    if (!floor.length) return [];
    bearing = tier ? intersection(bearing, floor).flatMap(ringsOf) : floor;
    if (!bearing.length) return [];
  }
  return bearing;
}

function supportPodiumEdges({ slabs, posts }, level, sample, grade, passage, opening, shell, glazing, arcade) {
  const supported = [];
  const props = [];
  const reach = 2.75;
  const tiers = Map.groupBy(slabs, slab => slab.tier);
  const panes = Map.groupBy(glazing, pane => pane.tier);
  for (const [tier, pieces] of [...tiers].sort(([a], [b]) => a - b)) {
    const floor = level(tier);
    const landing = tier > 0 ? union(supported.filter(slab => Math.abs(slab.y + slab.height - floor) < .006).flatMap(podiumFootprint)) : [];
    props.push(...posts.filter(post => post.tier === tier && (!tier || !difference(podiumFootprint(post),landing).length)));
    const bodies = [];
    for (const slab of pieces.filter(slab=>!slab.band && !slab.spansPassage)) {
      const paths = podiumFootprint(slab);
      if (!tier || !difference(paths,landing).length) bodies.push(slab);
      else for (const part of intersection(paths,landing)) {
        if (areaOf(ringsOf(part)) >= .3) bodies.push(reseat(slab,part));
      }
    }
    supported.push(...bodies);
    for (const slab of pieces.filter(slab=>slab.band && !slab.spansPassage)) {
      const paths = podiumFootprint(slab);
      const walls = union(bodies.filter(body => Math.abs(body.y + body.height - slab.y) < .006).flatMap(podiumFootprint));
      const ledges = difference(paths, walls).flatMap(ringsOf);
      if (!ledges.length) {
        supported.push(slab);
        continue;
      }
      const stations = props.filter(post => Math.abs(post.top - slab.y) < .006
        && areaOf(intersection(podiumFootprint(post), paths).flatMap(ringsOf)) >= .01
        && (!tier || areaOf(intersection(podiumFootprint(post), landing).flatMap(ringsOf)) >= .01));
      let candidates = tier > 0 ? intersection(ledges, landing).flatMap(ringsOf) : ledges;
      if (passage && floor < passage.ceiling) candidates = difference(candidates, opening).flatMap(ringsOf);
      const arcadePier = arcade && !tier;
      const cap = arcadePier ? .59 : shell ? .36 : .25;
      const depth = arcadePier ? .47 : shell ? .135 : cap;
      const core = offset(candidates, -cap - .045, .035);
      for (const ring of core.filter(ring => Clipper.Clipper.Orientation(ring))) {
        const line = ring.map(xy);
        for (const [i, a] of line.entries()) {
          const b = line[(i + 1) % line.length];
          const run = Math.hypot(b.x - a.x, b.z - a.z);
          const count = Math.max(1, Math.ceil(run / 2.35));
          for (let j = 0; j < count; j++) {
            const t = (j + .5) / count;
            const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
            if (stations.some(post => Math.hypot(post.x - x, post.z - z) < reach * .82)) continue;
            if (panes.get(tier)?.some(({ a, b }) => nearPane(x, z, a, b))) continue;
            const y = tier ? floor : sample(x, z, grade) - .08;
            if (slab.y - y < .65) continue;
            const angle = Math.atan2(b.z - a.z, b.x - a.x);
            const waist = arcadePier ? .66 : shell ? .31 : 1;
            const polygon = Array.from({ length: 8 }, (_, i) => {
              const turn = Math.PI * i / 4;
              const u = Math.cos(turn) * cap * waist, v = Math.sin(turn) * depth * waist;
              return { x: x + u * Math.cos(angle) - v * Math.sin(angle), z: z + u * Math.sin(angle) + v * Math.cos(angle) };
            });
            const post = { x, y, z, top: slab.y, cap, depth, angle, footing: tier ? undefined : floor, straight: !shell,
              polygon, holes: [], tier, levels: 1 };
            if (arcadePier) post.waist = waist;
            stations.push(post);
            props.push(post);
          }
        }
      }
      const coverage = stations.map(({ x, z }) => path(Array.from({ length: 20 }, (_, i) => {
        const theta = 2 * Math.PI * i / 20;
        return [x + Math.cos(theta) * reach, z + Math.sin(theta) * reach];
      })));
      const bearing = union([...offset(walls,1.18), ...coverage]);
      // Blend small bites between adjacent supports without moving the original slab rim or passage cuts.
      const carried = union([...bearing, ...offset(offset(bearing, .9, .03), -.9, .03)]);
      const gaps = difference(paths, carried).flatMap(ringsOf);
      const closeToSupport = !gaps.length || (!offset(gaps, -.46, .02).length
        && areaOf(difference(gaps, offset(carried, .72, .03)).flatMap(ringsOf)) < .04);
      if (closeToSupport) supported.push(slab);
      else for (const part of intersection(paths, carried)) {
        // The bearing cut can introduce new exposed corners on the slab perimeter.
        const rounded = filletMassingCorners(part);
        if (!rounded || areaOf(ringsOf(rounded)) < .06) continue;
        supported.push(reseat(slab,rounded));
      }
    }
    const ends = union(supported.filter(piece=>piece.tier===tier).flatMap(podiumFootprint));
    for (const slab of pieces.filter(piece=>piece.spansPassage)) {
      const paths = podiumFootprint(slab);
      const shoulders = intersection(offset(paths,.10),ends).filter(part=>areaOf(ringsOf(part)) >= .055);
      // A passage roof needs a seat on each side of the opening.
      if (shoulders.length > 1 || !difference(paths,landing).length) supported.push(slab);
    }
  }
  return { slabs: supported, posts: props };
  function reseat(slab, part) {
    const [polygon, ...holes] = ringsOf(part).map(ring => ring.map(point => ({ ...xy(point), roof:slab.height })));
    return { ...slab, polygon, holes, bearingSource:slab };
  }

  function nearPane(x, z, a, b) {
    const dx = b.x - a.x, dz = b.z - a.z;
    const along = ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1);
    const t = Math.max(0, Math.min(1, along));
    return Math.hypot(x - a.x - dx * t, z - a.z - dz * t) < .47;
  }
}

function supportedPodium(slabs, posts) {
  const members = [...slabs, ...posts].map(piece => {
    const column = piece.top !== undefined;
    const paths = podiumFootprint(piece);
    return { piece, column, paths, bounds: pathBounds(paths[0]), bottom: piece.y, top: column ? piece.top : piece.y + piece.height,
      grounded: column ? piece.tier === 0 : piece.grounded };
  }).sort((a, b) => a.bottom - b.bottom);
  const supported = members.filter(member => member.grounded);
  let pending = members.filter(member => !member.grounded);
  let changed = true;
  while (changed && pending.length) {
    changed = false;
    pending = pending.filter(member => {
      if (!supported.some(neighbor => bears(neighbor, member))) return true;
      supported.push(member);
      changed = true;
      return false;
    });
  }
  const standing = new Set(supported.map(member => member.piece));
  return { slabs: slabs.filter(piece => standing.has(piece)), posts: posts.filter(piece => standing.has(piece)) };

  function bears(neighbor, member) {
    const onTop = Math.abs(neighbor.top - member.bottom) < .006;
    // A span can bear along an adjoining deck edge. Columns bear at their base.
    const joinsSide = !member.column && !neighbor.column && Math.min(neighbor.top, member.top) - Math.max(neighbor.bottom, member.bottom) > .035;
    if (!onTop && !joinsSide) return false;
    const [x0, z0, x1, z1] = member.bounds;
    const [nx0, nz0, nx1, nz1] = neighbor.bounds;
    if (x0 > nx1 + 7 || nx0 > x1 + 7 || z0 > nz1 + 7 || nz0 > z1 + 7) return false;
    if (onTop && areaOf(intersection(member.paths, neighbor.paths).flatMap(ringsOf)) >= .01) return true;
    if (!joinsSide) return false;
    neighbor.contact ??= offset(neighbor.paths, .007, .002);
    return areaOf(intersection(member.paths, neighbor.contact).flatMap(ringsOf)) >= .002;
  }
}

function podiumInfill(rims, arcade) {
  if (arcade) {
    const setback = Math.min(3.6, Math.max(2.25, Math.sqrt(areaOf(rims)) * .14));
    for (const inset of [setback, 1.55]) {
      const rooms = boolean(offset(rims, -inset, .08), [], Clipper.ClipType.ctUnion)
        .filter(room => areaOf(ringsOf(room)) >= 15 && usableFootprint(room, 3.2));
      if (rooms.length) return rooms;
    }
    return [];
  }
  const firstInset = Math.min(1.45, Math.max(1.05, Math.sqrt(areaOf(rims)) * .075));
  for (const inset of [firstInset, .75]) {
    const rooms = boolean(offset(rims, -inset, .1), [], Clipper.ClipType.ctUnion)
      .filter(room => usableFootprint(room, minMassingWidth));
    if (rooms.length) return rooms;
  }
  return [];
}

const arcadeFrontage = type => ['retail', 'dining', 'bar'].includes(type) ? type : 'mixed';

function podiumWindowBays(shape, type, tier, shop = false) {
  const rims = ringsOf(shape);
  const cuts = [], panes = [];
  const ring = shape.outer.map(xy);
  const orientation = Math.sign(Clipper.Clipper.Area(shape.outer));
  for (const [i, a] of ring.entries()) {
    const b = ring[(i + 1) % ring.length];
    const run = Math.hypot(b.x - a.x, b.z - a.z);
    if (run < 1.85) continue;
    const dx = (b.x - a.x) / run, dz = (b.z - a.z) / run;
    const point = (along, inset) => ({ x: a.x + dx * along - orientation * dz * inset, z: a.z + dz * along + orientation * dx * inset });
    const typical = commercialFrontages[commercialFrontage(type, tier, 0)];
    const count = Math.max(1, Math.round(run / (typical?.bay ?? 5.2))), bay = run / count;
    for (let j = 0; j < count; j++) {
      const program = commercialFrontage(type, tier, panes.length);
      if (!shop && j % 4 === 3) continue;
      const pier = Math.min(commercialFrontages[program]?.pier ?? .72, bay * .25);
      const left = j * bay + pier, right = (j + 1) * bay - pier;
      const strip = start => toPath([point(left, start), point(right, start), point(right, podiumWindowRecess), point(left, podiumWindowRecess)]);
      // At a narrow return or a courtyard wall, leave solid enough for the entire recess.
      if (difference([strip(.018)], rims).length) continue;
      cuts.push(strip(-.02));
      const pane = { a: point(left, .08), b: point(right, .08), program, nx: orientation * dz, nz: -orientation * dx };
      if (shop) pane.shopfront = true;
      panes.push(pane);
    }
  }
  const solids = cuts.length ? difference(rims, cuts) : [shape];
  return { solids, panes };
}

function podiumPosts(levels, slabs, enclosures, sample, grade, massing, arcade = false) {
  const decks = levels.map((_, tier) => union(slabs.filter(slab => slab.tier === tier && slab.band)
    .flatMap(slab => [slab.polygon, ...slab.holes].map(toPath))));
  const bays = levels.map((parts, tier) => {
    const rims = union(parts.flatMap(part => part.rims));
    const bearing = tier > 0 ? intersection(rims, decks[tier - 1]).flatMap(ringsOf) : rims;
    const enclosed = tier === levels.length - 1 && tier > 0 ? union([...enclosures[tier], ...massing]) : union(enclosures[tier]);
    const clear = difference(bearing, offset(enclosed, .08, .03)).flatMap(ringsOf);
    const interior = tier > 0 ? boolean(offset(rims, -.13, .018), [], Clipper.ClipType.ctUnion).map(ringsOf) : [];
    return { clear, interior, rims };
  });
  const hasPoint = (rings, point) => Clipper.Clipper.PointInPolygon(point, rings[0]) !== 0
    && rings.slice(1).every(ring => Clipper.Clipper.PointInPolygon(point, ring) === 0);
  const stations = levels.map(() => []);
  const posts = [];
  for (let tier = bays.length - 1; tier >= 0; tier--) for (const outer of bays[tier].rims.filter(ring => Clipper.Clipper.Orientation(ring))) {
    const rim = outer.map(xy);
    const edges = rim.map((point, i) => Math.hypot(point.x - rim[(i + 1) % rim.length].x, point.z - rim[(i + 1) % rim.length].z));
    const perimeter = edges.reduce((sum, length) => sum + length, 0);
    const count = Math.max(1, Math.min(12, Math.round(perimeter / 7.2)));
    const profiles = tier > 0 ? [[1.08, .30], [.95, .205], [.76, .15]]
      : arcade ? [[1.09, .91], [.86, .72], [.63, .54]] : [[.92, .92], [.52, .52]];
    const atStation = (distance, [cap, depth]) => {
      let edge = 0;
      while (distance > edges[edge] && edge + 1 < edges.length) distance -= edges[edge++];
      const a = rim[edge], b = rim[(edge + 1) % rim.length];
      const length = edges[edge];
      if (!length) return null;
      const dx = (b.x - a.x) / length, dz = (b.z - a.z) / length;
      const setback = depth + (tier > 0 ? .05 : .11);
      const x = a.x + dx * distance - dz * setback, z = a.z + dz * distance + dx * setback;
      const section = (u, v) => ({ x: x + u * dx - v * dz, z: z + u * dz + v * dx });
      const clearance = toPath([section(-cap, -depth), section(cap, -depth), section(cap, depth), section(-cap, depth)]);
      const tips = toPath([section(-cap, 0), section(cap, 0), section(0, -depth), section(0, depth)]);
      const point = toPath([{ x, z }])[0];
      const polygon = Array.from({ length: 8 }, (_, corner) => {
        const theta = Math.PI * corner / 4;
        return section(Math.cos(theta) * cap * .31, Math.sin(theta) * depth * .31);
      });
      return { x, z, point, cap, depth, angle: Math.atan2(dz, dx), clearance, tips, polygon };
    };
    for (let i = 0; i < count; i++) {
      const station = profiles.flatMap(profile => [.5, .32, .68, .17, .83]
        .map(offset => atStation(perimeter * (i + offset) / count, profile)))
        .find(candidate => candidate && supported(tier, candidate));
      if (!station) continue;
      const { x, z, point, cap, depth, angle, polygon } = station;
      const segments = [];
      for (let level = tier; level >= 0 && supported(level, station); level--) {
        const bearing = levels[level].find(part => hasPoint(part.rims, point));
        if (!bearing) break;
        const { floor, top } = bearing;
        const y = level ? floor : sample(x, z, grade) - .08;
        if (top - y < .65) break;
        stations[level].push(station);
        const segment = { x, y, z, top, cap, depth, angle, polygon, holes: [], tier: level, footing: level ? undefined : floor };
        if (arcade && !level) {
          segment.waist = .66;
          const stretch = segment.waist / .31;
          segment.polygon = polygon.map(point => ({ x: x + (point.x - x) * stretch, z: z + (point.z - z) * stretch }));
        }
        segments.push(segment);
      }
      for (const segment of segments) posts.push({ ...segment, levels: segments.length });
    }
  }
  return posts;

  function supported(tier, station) {
    const { x, z, clearance, tips } = station;
    const { clear, interior } = bays[tier];
    return clear.length && stations[tier].every(post => Math.hypot(x - post.x, z - post.z) >= 4.6)
      && tips.some(point => interior.every(rings => !hasPoint(rings, point))) && !difference([clearance], clear).length;
  }
}

export function layeredPodium(rings, top, config, sample) {
  const outline = rings.map(toPath);
  const courtyards = boolean(outline, [], Clipper.ClipType.ctUnion).flatMap(part => part.holes);
  return podiumSlabs(outline, null, courtyards, top, config, sample).slabs;
}

export function buildCells(partition) {
  return new Map(partition.cells.map(source => {
    const { rings } = source;
    const paths = rings.map(path);
    const xs = rings[0].map(coord => coord[0]), zs = rings[0].map(coord => coord[1]);
    const box = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
    return [source.id, { ...source, paths, box, center: { x: source.center[0], z: source.center[1] },
      inCell(x, z) {
        if (x < box[0] || x > box[2] || z < box[1] || z > box[3]) return false;
        const point = { X: Math.round(x * scale), Y: Math.round(z * scale) };
        return Clipper.Clipper.PointInPolygon(point, paths[0]) !== 0
          && !paths.slice(1).some(ring => Clipper.Clipper.PointInPolygon(point, ring) === 1);
      },
    }];
  }));
}

const centralBlocks = new Set([127, 128, 132, 133, 134]);
const broadPodiumParcels = new Set([131, 132, 134]);
const parcelNumber = cell => Number(cell.label?.match(/^Parcel (\d+)/)?.[1]);
export const civicPlazaParcel = cell => cell?.siteGroup === 'civic-plaza';

export function consolidateParcels(partition) {
  const aliases = new Map();
  const combined = new Map();
  for (const number of [29, 124, 127, 135]) {
    const pieces = partition.cells.filter(cell => parcelNumber(cell) === number);
    const [primary] = pieces;
    if (pieces.length < 2) continue;
    const paths = pieces.flatMap(cell => cell.rings.map(path));
    // The civic parcels need millimetre-sized seam repairs. Parcels 029 and 124 share exact boundaries.
    const outline = number === 29 || number === 124 ? paths : offset(offset(union(paths), .015, .002), -.015, .002);
    const joined = boolean(outline, [], Clipper.ClipType.ctUnion);
    if (joined.length !== 1) continue;
    const area = areaOf(ringsOf(joined[0]));
    const center = [0,1].map(axis => pieces.reduce((sum, cell) => sum + cell.center[axis] * cell.area, 0)
      / pieces.reduce((sum, cell) => sum + cell.area, 0));
    combined.set(primary.id, { ...primary, label: `Parcel ${String(number).padStart(3, '0')}`, center, area, joined:true,
      use: number === 135 ? 'amenities' : primary.use,
      rings: ringsOf(joined[0]).map(ring => ring.map(point => [point.X / scale, point.Y / scale])) });
    for (const cell of pieces.slice(1)) aliases.set(cell.id, primary.id);
  }
  const cells = partition.cells.filter(cell => !aliases.has(cell.id)).map(original => {
    const cell = combined.get(original.id) ?? original, number = parcelNumber(cell);
    if (number === 135 && combined.has(cell.id)) return { ...cell, siteGroup: 'civic-plaza' };
    if (centralBlocks.has(number)) return { ...cell, siteGroup: 'central-blocks' };
    return cell;
  });
  const previousCells = Object.fromEntries(Object.entries(partition.previousCells ?? {}).map(([id, cell]) => [id, {
    ...cell, targets: cell.targets.map(([target, overlap]) => [aliases.get(target) ?? target, overlap])
  }]));
  const previousCivicCells = {}, previous029Cells = {};
  for (const cell of partition.cells) {
    previousCells[cell.id] = { center: cell.center, targets: [[aliases.get(cell.id) ?? cell.id, cell.area]] };
    const number = parcelNumber(cell);
    if (number === 29 || number === 124) previousCivicCells[cell.id] = previousCells[cell.id];
    if (number === 124) previous029Cells[cell.id] = previousCells[cell.id];
  }
  // Migrate only the parcels whose centers changed since the saved study's revision.
  const civicRevision = partition.parcelRevision + '-joined-civic';
  const revision029 = civicRevision + '-029';
  const previousCellsByRevision = new Map([[civicRevision, previousCivicCells], [revision029, previous029Cells]]);
  return { ...partition, cells, previousCells, previousCellsByRevision, parcelRevision: revision029 + '-124' };
}

function axes(outline, center, turn) {
  let xx = 0, zz = 0, xz = 0;
  // Weight by boundary length so triangulation and dense turns in the source do not steer the split axis.
  for (let i = 0; i < outline.length; i++) {
    const a = xy(outline[i]), b = xy(outline[(i + 1) % outline.length]);
    const w = Math.hypot(b.x - a.x, b.z - a.z);
    const u = (a.x + b.x) / 2 - center.x, v = (a.z + b.z) / 2 - center.z;
    xx += w * u * u;
    zz += w * v * v;
    xz += w * u * v;
  }
  const angle = Math.atan2(2 * xz, xx - zz) / 2 + turn * Math.PI / 180;
  return orientedAxes(center, Math.cos(angle), Math.sin(angle));
}

function orientedAxes(center, c, s) {
  return {
    local: ({ x, z }) => [c * (x - center.x) + s * (z - center.z), -s * (x - center.x) + c * (z - center.z)],
    world: (u, v) => [center.x + c * u - s * v, center.z + s * u + c * v],
  };
}

const amenityCapacity = new WeakMap();

export const splashParkParcel = cell => cell?.id === '|PARCELS_GRP|Parcel_136|Parcel_Shape136';

export function amenityProgramFor(cell, { amenityType, minModuleWidth, seam, seed }) {
  if (civicPlazaParcel(cell) && (!amenityType || amenityType === 'auto')) return 'plaza';
  if (splashParkParcel(cell) && (!amenityType || ['auto', 'pool'].includes(amenityType))) return 'splash';
  if (amenityType !== 'auto' && Object.hasOwn(amenityTypes, amenityType)) return amenityType;
  if (!cell) return 'auto';
  const width = Math.max(9, minModuleWidth ?? fillDefaults.minModuleWidth);
  const gap = seam ?? minMassingGap;
  const key = `${width}/${gap}`;
  let capacity = amenityCapacity.get(cell);
  if (capacity?.key !== key) {
    const basis = axes(cell.paths[0], cell.center, 0);
    const pieces = balancedPieces(cell.paths, basis, { minModuleWidth: width, density: 2 }, gap);
    const fitsTwo = pieces.filter(piece => hasModuleSpace(openSeam(ringsOf(piece), cell.paths, gap), width)).length >= 2;
    capacity = { key, fitsTwo };
    amenityCapacity.set(cell, capacity);
  }
  if (!capacity.fitsTwo) return 'transit';
  const types = (cell.area ?? areaOf(cell.paths)) >= 380 ? ['library', 'museum', 'plaza', 'pool'] : ['library', 'museum', 'plaza'];
  return types[((Math.imul(seed ?? 1, 2654435761) >>> 0) % 65521) % types.length];
}

function fitAmenityPad(cell, sizes, preferPath, maxRelief, ground, connect) {
  const outline = cell.paths[0];
  const direction = Math.sign(Clipper.Clipper.Area(outline));
  const basis = axes(outline, cell.center, 0);
  const [uX, uZ] = basis.world(1, 0);
  const dx = uX - cell.center.x, dz = uZ - cell.center.z;
  const candidates = [{ basis }, { basis: orientedAxes(cell.center, -dz, dx) }];
  if (preferPath && connect) {
    const edges = outline.map((a, i) => {
      const b = outline[(i + 1) % outline.length];
      const u = (b.X - a.X) / scale, v = (b.Y - a.Y) / scale;
      return { mid: xy({ X: (a.X + b.X) / 2, Y: (a.Y + b.Y) / 2 }), u, v, length: Math.hypot(u, v) };
    }).filter(e => e.length >= 2.2).sort((a, b) => b.length - a.length);
    for (const { mid, u, v, length } of edges.slice(0, 8)) {
      const c = u / length, s = v / length;
      const outward = { x: direction * s, z: -direction * c };
      if (connect({ ...mid, y: ground(mid.x, mid.z) + podiumWalkLift }, outward, cell)) {
        candidates.unshift({ basis: orientedAxes(mid, direction * c, direction * s), pathSide: true });
        break;
      }
    }
  }
  for (const [width, depth] of sizes) {
    let best;
    for (const option of candidates) {
      const { basis: frame, pathSide } = option;
      const [x0, x1, z0, z1] = localBounds(cell.paths, frame);
      const roomX = x1 - x0 - width, roomZ = z1 - z0 - depth;
      if (roomX < .08 || roomZ < .08) continue;
      const sampleCount = 10;
      for (let i = 0; i <= sampleCount; i++) for (let j = 0; j <= sampleCount; j++) {
        const u = x0 + width / 2 + .035 + (roomX - .07) * i / sampleCount;
        const v = z0 + depth / 2 + .035 + (roomZ - .07) * j / sampleCount;
        const [x, z] = frame.world(u, v);
        if (!cell.inCell(x, z)) continue;
        const point = (a, b) => { const [px, pz] = frame.world(u + a, v + b); return { x: px, z: pz }; };
        const loop = [[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b]) => point(a * width / 2, b * depth / 2));
        if (!loop.every(p => cell.inCell(p.x, p.z))) continue;
        const levels = [...loop, { x, z }].map(p => ground(p.x, p.z));
        const relief = Math.max(...levels) - Math.min(...levels);
        if (relief > maxRelief) continue;
        const fitError = pathSide ? Math.abs(v - depth / 2) * .7 + Math.abs(u) * .12 - 4 : Math.hypot(x - cell.center.x, z - cell.center.z) * .35;
        const score = relief * 1.7 + fitError;
        if (best && score >= best.score || difference([solidPath(toPath(loop))], cell.paths).length) continue;
        best = { width, depth, point, score };
      }
    }
    if (best) return best;
  }
  return null;
}

function outdoorAmenity(cell, config, sample, connect) {
  const ground = (x, z) => sample(x, z, cell.y);
  if (config.amenityProgram === 'splash') return splashPark(cell, ground);
  const inset = offset(cell.paths, -.37, .06);
  const paving = boolean(inset.length ? inset : cell.paths, [], Clipper.ClipType.ctUnion);
  const pavedRings = paving.length ? paving.map(part => ringsOf(part).map(loop => loop.map(xy))) : [cell.paths.map(loop => loop.map(xy))];
  const maxRelief = config.amenityProgram === 'pool' ? 1.5 : config.amenityProgram === 'transit' ? 1.45 : 2.55;
  const fit = (sizes, preferPath) => fitAmenityPad(cell, sizes, preferPath, maxRelief, ground, connect);
  if (config.amenityProgram === 'plaza') return civicPlaza(cell, paving, ground, config.pathCuts ?? [], config.seed);
  const amenity = amenitySite(config.amenityProgram, pavedRings, fit, ground, config.seed);
  return !amenity.solids.length && config.amenityType === 'auto' && amenity.program === 'pool'
    ? civicPlaza(cell, paving, ground, config.pathCuts ?? [], config.seed) : amenity;
}

function civicPlaza(cell, paved, ground, routes, seed) {
  const paths = paved.flatMap(ringsOf);
  const basis = axes(cell.paths[0], cell.center, 0);
  const [left,right,near,far] = localBounds(paths,basis);
  const prepared = difference(offset(paths,-.8,.06),routes).flatMap(ringsOf);
  const makeRing = (u,v,du,dv,turn) => path([[-du,-dv],[du,-dv],[du,dv],[-du,dv]].map(([a,b]) =>
    basis.world(u+a*Math.cos(turn)-b*Math.sin(turn), v+a*Math.sin(turn)+b*Math.cos(turn))));
  const asRings = parts => parts.map(part=>ringsOf(part).map(ring=>ring.map(xy)));
  const run=right-left, span=far-near;
  const centerline = u => (near+far)*.5 + span*.14*Math.sin((u-left)/run*Math.PI*2.1+.65);
  const ribbon = Array.from({ length:60 },(_,i) => {
    const u=left+run*i/59;
    return [u,centerline(u)];
  });
  const inlay = solidPath(path([...ribbon.map(([u,v])=>basis.world(u,v-.23)),
    ...ribbon.slice().reverse().map(([u,v])=>basis.world(u,v+.23))]));
  let state = seed >>> 0;
  const random = () => (state = (Math.imul(state,1664525)+1013904223) >>> 0)/4294967296;
  const used = [], places = [];
  const tangent = basis.world(1,0);
  const angle = Math.atan2(tangent[1]-cell.center.z,tangent[0]-cell.center.x);
  function place(kind,u,v,du,dv,turn,extra={}) {
    const shape = makeRing(u,v,du,dv,turn);
    if (difference([shape],prepared).length || intersection([shape],used).length) return false;
    const [x,z] = basis.world(u,v);
    const corners = shape.map(xy).concat({ x,z }).map(p=>ground(p.x,p.z));
    if (Math.max(...corners)-Math.min(...corners) > (kind==='fountain' ? .55 : .72)) return false;
    places.push({ kind,x,z,angle:angle+turn,...extra });
    used.push(shape);
    return true;
  }
  const stations = Array.from({length:1400},()=>[left+random()*run,near+random()*span]);
  const centerStations = stations.slice().sort(([u,v],[a,b])=>Math.hypot(u*.55,v-centerline(u))-Math.hypot(a*.55,b-centerline(a)));
  for (const radius of [4.45,3.8,3.1,2.4,1.7]) {
    if (centerStations.some(([u,v])=>place('fountain',u,v,radius+.95,radius+.95,0,{ radius }))) break;
  }
  const pockets = stations.filter(([u,v])=>Math.abs(v-centerline(u))>2.6);
  const limit = Math.min(14,Math.max(3,Math.floor(run/7)));
  let count = 0;
  for (const [u,v] of pockets) {
    const width=2.8+random()*2.3, depth=.95+random()*.85, turn=(random()-.5)*1.75;
    if (place('planter',u,v,width*.60,depth*.5+1.1,turn,{ width,depth }) && ++count === limit) break;
  }
  const cafe = pockets.filter(([u,v]) => Math.sin((u-left)/run*Math.PI*6.3 + (v > centerline(u) ? .4 : 2.8)) > -.2);
  const tableLimit = Math.min(22,Math.max(3,Math.floor(areaOf(paths)/100)));
  count=0;
  for (const [u,v] of cafe.concat(pockets)) {
    if (place('table',u,v,1.92,1.92,random()*Math.PI/2) && ++count === tableLimit) break;
  }
  return amenityPlaza(asRings(paved),places,asRings(intersection([inlay],paths)),ground);
}

function splashPark(cell, ground) {
  const result = { program: 'splash', solids: [], panels: [], walk: [], sprays: [], players: [], furniture: [] };
  const basis = axes(cell.paths[0], cell.center, 0);
  const [left, right, near, far] = localBounds(cell.paths, basis);
  if (right - left < 26 || far - near < 19) return result;
  // The template follows the sketch in the parcel's long and short directions.
  const point = (u, v) => {
    const [x, z] = basis.world(left + (u + 22) * (right - left) / 46, near + (v + 14) * (far - near) / 30);
    return { x, z };
  };
  const points = coordinates => coordinates.map(([u, v]) => point(u, v));
  const disk = (center, rx, rz = rx, angle = 0, variation = 0, segments = 36) => Array.from({ length: segments }, (_, index) => {
    const t = 2 * Math.PI * index / segments, r = 1 + variation * Math.cos(3 * t + .5);
    const u = rx * Math.cos(t) * r, v = rz * Math.sin(t) * r;
    return { x: center.x + u * Math.cos(angle) - v * Math.sin(angle), z: center.z + u * Math.sin(angle) + v * Math.cos(angle) };
  });
  const loop = coordinates => solidPath(toPath(splashCurve(points(coordinates), true)));
  const ribbons = (line, halfWidth) => {
    const op = new Clipper.ClipperOffset(2, .025 * scale), paths = [];
    op.AddPath(toPath(line), Clipper.JoinType.jtRound, Clipper.EndType.etOpenRound);
    op.Execute(paths, halfWidth * scale);
    return paths;
  };
  const surface = (kind, pieces, surfaceLift = .23) => {
    for (const part of pieces) if (areaOf(ringsOf(part)) > .025) result.solids.push({
      kind, polygon: part.outer.map(xy), holes: part.holes.map(ring => ring.map(xy)), groundFollowing: true, surfaceLift, surfaceOnly: true,
    });
  };
  const court = offset(cell.paths, -.24);
  const spine = splashCurve(points([[-24,-12],[-18,-7.3],[-16,-.20],[-11,5.15],[-4,6.15],[2.8,6.3],[8.7,6.8],[15.8,7.6],[22.7,9.55],[27,11.5]]));
  const walk = ribbons(spine, 1.45), dryClearance = ribbons(spine, 1.82);
  const parkScale = Math.min((right-left)/46, (far-near)/30);
  const wet = fitCircleGroup([[-8.6,-4.6,6.2],[5,-.2,3.7],[11,-7.85,2.05]], dryClearance);
  if (!wet) return result;
  const wetAreas = [wet.shape.outer];
  const shadeLimits = union([...dryClearance,...offset(wetAreas,.5)]);
  const roofs = [fitCircleGroup([[-8.9,10.2,2.55],[-3.1,10.7,1.50],[1.25,9.05,.90]],shadeLimits),
    fitCircleGroup([[16.7,.10,2.28],[19.8,3.5,1.38],[22.0,.10,.82]],shadeLimits)].filter(Boolean);
  surface('splashWalk', intersection(walk, cell.paths));
  result.walk = spine.filter(p => cell.inCell(p.x, p.z)).map(p => ({ ...p, y: ground(p.x, p.z) + .235 }));
  surface('splashPad', [wet.shape]);
  for (const [zone, circle] of wet.circles.entries()) {
    const { radius } = circle;
    const ring = r => toPath(disk(circle,r,r,0,0,64));
    surface('splashInlay', [{ outer: ring(radius*.82 + .045), holes: [ring(radius*.82 - .045).reverse()] }], .244);
    const count = 7 - 2 * zone;
    for (let i=0; i<count; i++) {
      const center = aroundCircle(circle,radius*.58,zone + i/count*Math.PI*2);
      const rim = solidPath(toPath(disk(center, .30, .30, 0, 0, 18)));
      surface('splashInlay', [{ outer: rim, holes: [] }], .249);
      surface('splashNozzle', [{ outer: toPath(disk(center, .105, .105, 0, 0, 12)), holes: [] }], .255);
      result.sprays.push({ ...center, y: ground(center.x, center.z) + .26, height: 1.24 - zone*.17 + (i%3)*.26, zone });
    }
    const players = 3 - zone;
    for (let i=0; i<players; i++) {
      const center = aroundCircle(circle,players === 1 ? 0 : radius*.31,i/players*Math.PI*2 + .7);
      result.players.push({ ...center, radius: Math.min(1.15,radius*.31), child: true });
    }
  }

  const keepOpen = union([...dryClearance, ...offset([...wetAreas,...roofs.map(({ shape }) => shape.outer)], .48)]);
  const edges = [
    [[-21,-1],[-19.1,4.9],[-16.5,9.65],[-13.4,12.6],[-8.4,12.75],[-6.85,14.9],[-12.8,16.85],[-18.2,13],[-22.6,7.6]],
    [[-6.6,-13.2],[.4,-15],[7.2,-14.65],[13.5,-13.35],[18.5,-10.35],[18.85,-7.15],[15.35,-8],[10.15,-10.4],[3.7,-11.7]],
    [[19.7,-7.15],[23.3,-6.3],[25.05,-2.0],[25.7,4.8],[22.55,6.75],[21.2,5],[22,-.7],[19.45,-3.4]],
    [[.7,12.6],[3.6,11.95],[7.2,12.15],[9.9,11.45],[13.7,10.05],[13.15,13.1],[5.1,15.1],[.1,15.65],[-1.5,14.4]],
  ];
  const planted = union(edges.flatMap(edge => intersection([loop(edge)], court).flatMap(ringsOf)));
  const beds = difference(planted, keepOpen);
  const bedPaths = beds.flatMap(ringsOf);
  surface('splashGarden', beds);
  surface('splashCourt', difference(court, union([...walk, ...wetAreas, ...bedPaths])));
  const trees = [[-20,4.8],[-17.7,9.5],[-14.5,13.3],[-9.9,13.8],[-3.3,-12.8],[2.6,-13],
    [8.1,-12.3],[13.65,-10.6],[18.1,-8.6],[23.1,-4.2],[23.1,1.4],[12.0,10.65],[4.0,12.0]];
  for (const [index, center] of points(trees).entries()) {
    if (difference([toPath(disk(center, .30))], bedPaths).length) continue;
    result.furniture.push({ ...center, radius: 1.10 + index % 3 * .21, kind: 'tree' });
    surface('splashFlowers', intersection([toPath(disk(center, 1.4, .65, index * .61, .12))], offset(bedPaths, -.19)), .25);
  }

  for (const { shape, circles } of roofs) {
    const [large, medium, small] = circles;
    const angle = Math.atan2(medium.z-large.z,medium.x-large.x);
    const supports = [0,2,4.1].map(t => aroundCircle(large,large.radius*.68,angle+t));
    supports.push(aroundCircle(medium,medium.radius*.55,angle+.95),aroundCircle(medium,medium.radius*.55,angle+4.15),small);
    const roof = shape.outer.map(xy);
    const height = Math.max(...[...supports,...roof].map(post => ground(post.x,post.z))) + 2.85;
    const canopy = (x, z) => ((x-large.x)*Math.cos(angle) + (z-large.z)*Math.sin(angle))*.028;
    for (const post of supports) {
      const base = ground(post.x, post.z) + .135;
      result.solids.push(amenitySolid('splashPosts', [disk(post, .125, .125, 0, 0, 14)], base,
        height - base + canopy(post.x, post.z) + .07));
    }
    result.solids.push(amenitySolid('splashRoof', [roof], height, .24, canopy, (x, z) => canopy(x, z) + .24));
    result.furniture.push({ ...aroundCircle(large,large.radius*.36,angle+Math.PI/2), radius: large.radius*.48, turn: angle, kind:'bench' });
    result.players.push({ ...aroundCircle(large,large.radius*.20,angle-.85), radius: 0, turn:angle });
  }
  return result;

  function fitCircleGroup(template, exclusions) {
    const original = template.map(([u,v,radius]) => ({ ...point(u,v), radius:radius*parkScale }));
    const anchor = original[0];
    for (const factor of [1,.90,.80,.70]) {
      const circles = original.map(({x,z,radius}) => ({ x:anchor.x+(x-anchor.x)*factor,z:anchor.z+(z-anchor.z)*factor,radius:radius*factor }));
      const shape = wrapSplashCircles(circles);
      if (shape && !difference([shape.outer],court).length && !intersection([shape.outer],exclusions).length) return { shape,circles };
    }
    return null;
  }
}

const aroundCircle = (center,radius,angle) => ({ x:center.x+radius*Math.cos(angle),z:center.z+radius*Math.sin(angle) });

function wrapSplashCircles(circles) {
  const angles = circles.map(() => Array.from({length:64},(_,i) => i/64*Math.PI*2));
  const ribbons = [];
  for (const [i,a] of circles.slice(0,-1).entries()) {
    const b = circles[i+1], distance = Math.hypot(b.x-a.x,b.z-a.z);
    const rotation = Math.atan2(b.z-a.z,b.x-a.x);
    const requested = Math.min(a.radius,b.radius)*.46;
    const centerOfFillet = radius => {
      const ar = a.radius+radius, br = b.radius+radius;
      const u = (distance**2+ar**2-br**2)/(2*distance);
      return { u, v:Math.sqrt(Math.max(0,ar**2-u**2)) };
    };
    // A rolling circle touches both lobes. Choose its radius to leave room at the neck.
    let lower = Math.max(.01,(distance-a.radius-b.radius)/2);
    let upper = distance+Math.max(a.radius,b.radius)*6;
    for (let pass=0; pass<24; pass++) {
      const radius = (lower+upper)/2;
      if (centerOfFillet(radius).v-radius < requested) lower=radius;
      else upper=radius;
    }
    const radius = upper, { u,v } = centerOfFillet(radius);
    const sides = [-1,1].map(side => {
      const x = a.x + u*Math.cos(rotation) - side*v*Math.sin(rotation);
      const z = a.z + u*Math.sin(rotation) + side*v*Math.cos(rotation);
      const start = Math.atan2(a.z-z,a.x-x), end = Math.atan2(b.z-z,b.x-x);
      const sweep = Math.atan2(Math.sin(end-start),Math.cos(end-start));
      for (const [index,angle] of [[i,start],[i+1,end]]) angles[index].push((angle+Math.PI+Math.PI*2)%(Math.PI*2));
      const samples = Math.max(8,Math.ceil(Math.abs(sweep)*radius/.13));
      return Array.from({length:samples+1},(_,j) => aroundCircle({x,z},radius,start+sweep*j/samples));
    });
    ribbons.push(solidPath(toPath([...sides[0],b,...sides[1].reverse(),a])));
  }
  const disks = circles.map((circle,i) => solidPath(toPath(angles[i].sort((a,b)=>a-b).map(angle=>aroundCircle(circle,circle.radius,angle)))));
  const shapes = boolean([...disks,...ribbons],[],Clipper.ClipType.ctUnion);
  return shapes.length === 1 && !shapes[0].holes.length ? shapes[0] : null;
}

function splashCurve(points, closed = false) {
  const get = i => points[closed ? (i + points.length) % points.length : Math.min(points.length - 1, Math.max(0, i))];
  const segments = closed ? points.length : points.length - 1;
  const curve = Array.from({ length: segments }, (_, i) => {
    const [a, b, c, d] = [get(i - 1), get(i), get(i + 1), get(i + 2)];
    const at = (axis, t) => b[axis] + .5 * t * (c[axis] - a[axis] + t * (2 * a[axis] - 5 * b[axis] + 4 * c[axis] - d[axis]
      + t * (3 * b[axis] - a[axis] - 3 * c[axis] + d[axis])));
    return Array.from({ length: 6 }, (_, j) => ({ x: at('x', j / 6), z: at('z', j / 6) }));
  }).flat();
  if (!closed) curve.push(points.at(-1));
  return curve;
}

function localBounds(paths, basis) {
  return paths.flat().reduce(([u0, u1, v0, v1], point) => {
    const [u, v] = basis.local(xy(point));
    return [Math.min(u0, u), Math.max(u1, u), Math.min(v0, v), Math.max(v1, v)];
  }, [Infinity, -Infinity, Infinity, -Infinity]);
}

function hasModuleSpace(paths, width) {
  return areaOf(paths) >= width ** 2 && areaOf(offset(paths, -width / 2)) > .05;
}

function locateCut(lo, hi, area, cut, precision = .025) {
  for (let i = 0; i < 11 && hi - lo > precision; i++) {
    const mid = (lo + hi) / 2;
    if (cut(mid) < area) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

function balancedPieces(parents, basis, config, seam) {
  const swap = { local: point => basis.local(point).reverse(), world: (u, v) => basis.world(v, u) };
  const minimum = (config.minModuleWidth + seam) ** 2;
  return boolean(parents, [], Clipper.ClipType.ctUnion).flatMap(piece => {
    const count = Math.min(config.density, Math.floor(areaOf(ringsOf(piece)) / minimum));
    return divide(piece, count);
  });

  function divide(piece, count) {
    if (count < 2) return [piece];
    const rings = ringsOf(piece);
    const area = areaOf(rings);
    const first = Math.floor(count / 2);
    const share = first / count;
    const [u0, u1, v0, v1] = localBounds(rings, basis);
    const directions = u1 - u0 >= v1 - v0 ? [basis, swap] : [swap, basis];
    for (const direction of directions) {
      const [lo, hi, start, end] = localBounds(rings, direction);
      const margin = Math.max(hi - lo, end - start) + 2;
      const clip = u => path([[lo - margin, start - 1], [u, start - 1], [u, end + 1], [lo - margin, end + 1]]
        .map(([x, z]) => direction.world(x, z)));
      const u = locateCut(lo, hi, area * share,
        value => areaOf(intersection(rings, [clip(value)]).flatMap(ringsOf)));
      const cutter = clip(u);
      const a = intersection(rings, [cutter]), b = difference(rings, [cutter]);
      // A cut across a concave tip can create islands. Try the other direction before accepting a smaller split count.
      if (a.length !== 1 || b.length !== 1) continue;
      if ([a[0], b[0]].some(part => !hasModuleSpace(ringsOf(part), config.minModuleWidth))) continue;
      return [...divide(a[0], first), ...divide(b[0], count - first)];
    }
    return [piece];
  }
}

function masks(parents, config, basis, [uMin, uMax, vMin, vMax], gap, hub) {
  if (config.split === 'continuous') return [];
  const span = uMax - uMin, depth = vMax - vMin;
  const area = areaOf(parents);
  const minimum = (config.minModuleWidth + gap) ** 2;
  const limit = Math.min(config.density, Math.max(1, Math.floor(area / minimum)));
  const countFor = (available, request = limit) => Math.min(request, Math.max(1, Math.floor(available / minimum)));
  if (limit < 2) return [];
  const fractions = n => Array.from({ length: n - 1 }, (_, i) => (i + 1) / n);
  if (config.split === 'fan') {
    if (!hub) return [];
    const [u, v] = basis.local(hub);
    const radius = Math.hypot(Math.max(u - uMin, uMax - u), Math.max(v - vMin, vMax - v)) * 1.3 + 5;
    const n = countFor(area);
    if (n === 1) return [];
    const sector = (start, end) => {
      const ring = [basis.world(u, v)];
      const steps = Math.max(2, Math.ceil((end - start) * 24));
      for (let step = 0; step <= steps; step++) {
        const angle = (start + (end - start) * step / steps) * Math.PI * 2;
        ring.push(basis.world(u + Math.cos(angle) * radius, v + Math.sin(angle) * radius));
      }
      return path(ring);
    };
    const angles = [0, ...fractions(n).map(fraction => locateCut(0, 1, area * fraction,
      angle => areaOf(intersection(parents, [sector(0, angle)]).flatMap(ringsOf)), .0008)), 1];
    return angles.slice(1).map((end, i) => sector(angles[i], end));
  }
  const output = [];
  const rows = area < minimum * 3 || depth < (config.minModuleWidth + gap) * 2 ? 1 : 2;
  const left = uMin - 1, right = uMax + 1, bottom = vMin - 1, top = vMax + 1;
  const rectangle = (u0, u1, v0, v1) => path([[u0, v0], [u1, v0], [u1, v1], [u0, v1]]
    .map(([u, v]) => basis.world(u, v)));
  const cross = rows === 2 ? locateCut(vMin, vMax, area / 2,
    value => areaOf(intersection(parents, [rectangle(left, right, bottom, value)]).flatMap(ringsOf))) : 0;
  for (let row = 0; row < rows; row++) {
    const start = rows === 2 && row === 1 ? cross : bottom;
    const end = rows === 2 && row === 0 ? cross : top;
    const rowRings = rows === 2 ? intersection(parents, [rectangle(left, right, start, end)]).flatMap(ringsOf) : parents;
    const rowArea = areaOf(rowRings);
    if (rowArea < 2) continue;
    const n = countFor(rowArea, rows === 1 ? limit : Math.floor((limit + row) / 2));
    const cuts = [left, ...fractions(n).map(fraction => locateCut(uMin, uMax, fraction * rowArea, value =>
      areaOf(intersection(rowRings, [rectangle(left, value, start, end)]).flatMap(ringsOf)))), right];
    for (let i = 0; i < n; i++) {
      output.push(rectangle(cuts[i], cuts[i + 1], start, end));
    }
  }
  return output;
}

function usableFootprint(piece, width) {
  const { outer, holes } = piece;
  const rings = ringsOf(piece);
  if (areaOf(rings) < 2) return false;
  const direction = Math.sign(Clipper.Clipper.Area(outer));
  const convex = !holes.length && outer.every((a, i) => {
    const b = outer[(i + 1) % outer.length], c = outer[(i + 2) % outer.length];
    return direction * ((b.X - a.X) * (c.Y - b.Y) - (b.Y - a.Y) * (c.X - b.X)) >= 0;
  });
  if (!convex) return hasModuleSpace(rings, width);
  return outer.every((a, i) => {
    const b = outer[(i + 1) % outer.length];
    const dx = b.X - a.X, dy = b.Y - a.Y;
    const span = width * scale * Math.hypot(dx, dy);
    return outer.some(p => Math.abs(dx * (p.Y - a.Y) - dy * (p.X - a.X)) >= span);
  });
}

export function blockFaces(corners) {
  const base = Array.from({ length: corners }, (_, i) => i);
  const roof = base.map(i => i + corners).reverse();
  const walls = base.map((i) => {
    const j = (i + 1) % corners;
    return [i, i + corners, j + corners, j];
  });
  return [base, roof, ...walls];
}

function roofStations(divisions, peak = -1, target = 0) {
  const hinge = peak / divisions;
  const stops = Array.from({ length: divisions + 1 }, (_, index) => {
    const position = index / divisions;
    if (peak < 0) return { index, position };
    const shifted = index === peak ? target : index < peak ? position * target / hinge
      : target + (position - hinge) * (1 - target) / (1 - hinge);
    return { index, position: shifted };
  });
  if (peak === 0) stops.unshift({ index: 1, position: 0 });
  if (peak === divisions) stops.push({ index: divisions - 1, position: 1 });
  return stops;
}

function roofInterval(stations, value) {
  const position = Math.max(0, Math.min(1, value));
  const next = stations.findIndex(stop => stop.position > position);
  const index = next === -1 ? stations.length - 2 : next - 1;
  const a = stations[index].position, b = stations[index + 1].position;
  return [index, (position - a) / (b - a)];
}

function parcelRoof(config, basis, bounds, nominal, datum) {
  if (config.roofStyle === 'level' || !config.roofFlow) {
    return { at: () => datum + nominal, clip: polygon => [polygon] };
  }
  const columns = Math.min(8, Math.max(4, Math.ceil((bounds[1] - bounds[0]) / 10)));
  const breadth = bounds[3] - bounds[2];
  const rows = breadth < 12 ? 2 : breadth > 52 ? 6 : 4;
  // Extend past the perimeter by two clip units so snapping cannot shorten the roof along the edge.
  const [u0, u1, v0, v1] = bounds.map((value, i) => value + (i % 2 === 0 ? -2 : 2) / scale);
  const twist = (config.roofTwist ?? 25) / 100;
  const flow = config.roofFlow / 100;
  const spread = config.heightVariation / 100;
  // Multiplicative hashing gives successive variation seeds distinct roof profiles.
  const phase = (Math.imul(config.seed, 0x9e3779b9) >>> 0) / 2 ** 32 * Math.PI * 2;
  const heights = Array.from({ length: rows + 1 }, (_, row) => Array.from({ length: columns + 1 }, (_, column) => {
    const u = column / columns, v = row / rows;
    const along = 2 * u - 1, across = 2 * v - 1;
    const roll = twist * along * across;
    const ridge = across - .27 * twist * Math.sin(Math.PI * along);
    const crest = Math.sin(Math.PI * u);
    const sweep = .42 * crest + .17 * Math.sin(2 * Math.PI * (u - .16));
    const hips = .32 * ridge ** 2 + .084 * Math.abs(ridge);
    const shape = config.roofStyle === 'saddle' ? .40 * (along ** 2 - across ** 2) + .46 * roll
      : config.roofStyle === 'canopy' ? .43 * crest - .38 * ridge ** 2 + .17 * roll
        : sweep - hips + .22 * roll;
    const variation = .58 * spread * Math.sin(Math.PI * u + phase);
    const profile = config.depthProfile === 'crest' ? .71 + .46 * crest
      : config.depthProfile === 'terrace' ? .66 + .68 * u : 1;
    return datum + nominal * (profile + flow * shape + variation);
  }));

  let horizontal = roofStations(columns), vertical = roofStations(rows);
  const shift = (config.roofPeak ?? fillDefaults.roofPeak) / 100;
  let peak;
  if (shift) {
    const localOrigin = basis.local({ x: 0, z: 0 });
    const north = basis.local({ x: 0, z: -1 }).map((value, i) => value - localOrigin[i]);
    const alongLength = Math.abs(north[0]) > Math.abs(north[1]);
    const direction = Math.sign(shift * north[alongLength ? 0 : 1]);
    const end = direction > 0 ? .94 : .06;
    const divisions = alongLength ? columns : rows;
    peak = { height: -Infinity, index: 0, alongLength };
    for (const [row, band] of heights.entries()) for (const [column, height] of band.entries()) {
      const index = alongLength ? column : row;
      if (height > peak.height || height === peak.height && index * direction > peak.index * direction) peak = { height, index, alongLength };
    }
    const source = peak.index / divisions;
    const target = source + Math.abs(shift) * (end - source);
    peak = { ...peak, target, direction };
    const stops = roofStations(divisions, peak.index, target);
    if (alongLength) horizontal = stops;
    else vertical = stops;
  }
  function oppositeFall(u, v) {
    if (!peak) return 0;
    const station = peak.alongLength ? u : v;
    const distance = Math.max(0, (peak.target - station) * peak.direction);
    return nominal * Math.abs(shift) * flow * .45 * distance / (peak.direction > 0 ? peak.target : 1 - peak.target);
  }
  const grid = vertical.map(({ index: row, position: v }) => horizontal.map(({ index: column, position: u }) => {
    const height = heights[row][column];
    const otherPeak = peak && height === peak.height && (peak.alongLength ? column : row) !== peak.index;
    return {
      point: path([basis.world(u0 + (u1 - u0) * u, v0 + (v1 - v0) * v)])[0],
      height: otherPeak ? height - nominal * .025 * Math.abs(shift) : height,
      fall: oppositeFall(u, v),
    };
  }));
  const rowCount = vertical.length - 1, columnCount = horizontal.length - 1;
  const roofFaces = [];
  for (let j = 0; j < rowCount; j++) for (let i = 0; i < columnCount; i++) {
    const a = grid[j][i], b = grid[j][i + 1];
    const c = grid[j + 1][i + 1], d = grid[j + 1][i];
    // Keep broad planar faces and mirror the folds on the two sides of the crest.
    const planar = Math.abs(a.height + c.height - b.height - d.height) < .000001;
    if (planar) roofFaces.push([a, b, c, d]);
    else if (j < rowCount / 2) roofFaces.push([a, b, c], [a, c, d]);
    else roofFaces.push([a, b, d], [b, c, d]);
  }
  const facet = face => {
    const ring = face.map(({ point }) => ({ X: Math.round(point.X), Y: Math.round(point.Y) }));
    return { ring, box: pathBounds(ring) };
  };
  let facets = roofFaces.map(facet);
  let fallFloor = Infinity;

  function at(point) {
    const [u, v] = basis.local(point);
    const along = (u - u0) / (u1 - u0), across = (v - v0) / (v1 - v0);
    const [i, x] = roofInterval(horizontal, along);
    const [j, z] = roofInterval(vertical, across);
    const a = grid[j][i].height, b = grid[j][i + 1].height;
    const c = grid[j + 1][i + 1].height, d = grid[j + 1][i].height;
    const height = j < rowCount / 2
      ? z <= x ? a * (1 - x) + b * (x - z) + c * z : a * (1 - z) + d * (z - x) + c * x
      : x + z <= 1 ? a * (1 - x - z) + b * x + d * z : b * (1 - z) + d * (1 - x) + c * (x + z - 1);
    return fallFloor === Infinity ? height : height - Math.min(oppositeFall(along, across), Math.max(0, height - fallFloor));
  }

  function limitFall(floor) {
    if (!peak) return false;
    fallFloor = floor;
    // Keep the roof shared across massing divisions, including where the fall meets the minimum height.
    const originalHeight = vertex => vertex.height - floor;
    const loweredHeight = vertex => vertex.height - vertex.fall - floor;
    const limited = roofFaces.flatMap(face => {
      if (face.every(vertex => !vertex.fall) || face.every(vertex => originalHeight(vertex) <= 0)
        || face.every(vertex => loweredHeight(vertex) >= 0)) return [face];
      return splitRoofFace(face, originalHeight).flatMap(part => splitRoofFace(part, loweredHeight));
    });
    if (limited.length === roofFaces.length) return false;
    facets = limited.map(facet);
    return true;
  }

  function clip(polygon) {
    const [x0, z0, x1, z1] = pathBounds(polygon.outer);
    const rings = ringsOf(polygon);
    return facets.flatMap(({ ring, box: [a, b, c, d] }) =>
      x0 < c && z0 < d && a < x1 && b < z1 ? intersection(rings, [ring]) : []);
  }
  return { at, clip, limitFall };
}

function splitRoofFace(face, distance) {
  const values = face.map(distance);
  if (values.every(value => value <= 1e-8) || values.every(value => value >= -1e-8)) return [face];
  const below = [], above = [];
  for (let i = 0; i < face.length; i++) {
    const j = (i + 1) % face.length;
    const a = face[i], b = face[j], start = values[i], end = values[j];
    if (start <= 0) below.push(a);
    if (start >= 0) above.push(a);
    if (start * end >= 0) continue;
    const t = start / (start - end);
    const point = { X: a.point.X + (b.point.X - a.point.X) * t, Y: a.point.Y + (b.point.Y - a.point.Y) * t };
    const crossing = { point, height: a.height + (b.height - a.height) * t, fall: a.fall + (b.fall - a.fall) * t };
    below.push(crossing);
    above.push(crossing);
  }
  return [below, above];
}

function pathBounds(ring) {
  return ring.reduce(([x0, z0, x1, z1], { X, Y }) =>
    [Math.min(x0, X), Math.min(z0, Y), Math.max(x1, X), Math.max(z1, Y)], [Infinity, Infinity, -Infinity, -Infinity]);
}

function roofWallRings(loops, roofPatches, followsGround) {
  const vertices = [...new Map(roofPatches.flat(2).map(point => [point.x + ':' + point.z, point])).values()];
  return loops.map(ring => ring.flatMap((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz);
    if (length <= .002) return [a];
    const breaks = [];
    for (const point of vertices) {
      const x = point.x - a.x, z = point.z - a.z;
      const along = (x * dx + z * dz) / length;
      if (along <= .001 || along >= length - .001 || Math.abs(x * dz - z * dx) > .0015 * length) continue;
      breaks.push({ point, along });
    }
    breaks.sort((left, right) => left.along - right.along);
    const stations = [a, ...breaks.map(({ point, along }) => ({ x: point.x, z: point.z,
      ...(a.base === undefined ? {} : { base: a.base + (b.base - a.base) * along / length }) }))];
    if (!followsGround) return stations;
    return stations.flatMap((start, j) => {
      const end = stations[j + 1] ?? b;
      const count = Math.max(1, Math.ceil(Math.hypot(end.x - start.x, end.z - start.z) / 4));
      return [start, ...Array.from({ length: count - 1 }, (_, k) => {
        const t = (k + 1) / count;
        return { x: start.x + (end.x - start.x) * t, z: start.z + (end.z - start.z) * t };
      })];
    });
  }));
}

function localEdges(paths, basis) {
  return paths.flatMap(ring => ring.map((p, i) => [basis.local(xy(p)), basis.local(xy(ring[(i + 1) % ring.length]))]));
}

function parcelInterior(cell, basis, bounds) {
  const [u0, u1, v0, v1] = bounds;
  const edges = localEdges(cell.paths, basis);
  let best;
  for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) {
    const u = u0 + (i + .5) / 9 * (u1 - u0), v = v0 + (j + .5) / 9 * (v1 - v0);
    if (!cell.inCell(...basis.world(u, v))) continue;
    let radius = Infinity;
    for (const [[ax, ay], [bx, by]] of edges) {
      const dx = bx - ax, dy = by - ay;
      const t = Math.max(0, Math.min(1, ((u - ax) * dx + (v - ay) * dy) / (dx * dx + dy * dy || 1)));
      radius = Math.min(radius, Math.hypot(u - ax - t * dx, v - ay - t * dy));
    }
    const score = radius - .16 * Math.hypot(u, v);
    if (!best || score > best.score) best = { u, v, radius, score };
  }
  return best;
}

function fitCourtyardExtent(min, requested, fits) {
  if (fits(requested)) return requested;
  let low = min, high = requested;
  for (let i = 0; i < 10 && high - low > .015; i++) {
    const mid = (low + high) / 2;
    if (fits(mid)) low = mid;
    else high = mid;
  }
  return low;
}

function parcelCourtyard(cell, parcelBasis, interior, config) {
  if (!interior) return null;
  const depth = config.courtDepth ?? fillDefaults.courtDepth;
  const clearance = interior.radius;
  const minimumRadius = 1.8;
  const radius = clearance - Math.max(minMassingWidth, Math.min(depth, clearance * .58));
  if (radius < minimumRadius) return null;

  const turn = config.courtTurn ?? fillDefaults.courtTurn;
  const basis = axes(cell.paths[0], cell.center, turn + 90);
  const [x, z] = parcelBasis.world(interior.u, interior.v);
  const [u, v] = basis.local({ x, z });
  const edges = localEdges(cell.paths, basis);
  const reserve = offset(cell.paths, -minMassingWidth);
  const profile = Array.from({ length: 24 }, (_, i) => {
    const angle = 2 * Math.PI * i / 24;
    return [Math.cos(angle), Math.sin(angle)];
  });
  const roomAt = (width, length) => path(profile.map(([a, b]) => basis.world(u + width * a, v + length * b)));
  const fits = (width, length) => areaOf(difference([roomAt(width, length)], reserve).flatMap(ringsOf)) < .002;
  const aspect = Math.max(1.15, (config.courtStretch ?? fillDefaults.courtStretch) / 100);
  const size = radius * (config.courtSize ?? fillDefaults.courtSize) / 100;
  const requestedWidth = Math.max(minimumRadius, size / Math.sqrt(aspect));
  const requestedLength = requestedWidth * aspect;
  let across = minimumRadius, alongRadius;
  if (fits(minimumRadius, minimumRadius * aspect)) {
    // Fit the whole oval at once so a tight parcel still shows the selected proportion.
    across = fitCourtyardExtent(minimumRadius, requestedWidth, value => fits(value, value * aspect));
    alongRadius = across * aspect;
  } else {
    const minimumLength = minimumRadius * 1.15;
    if (!fits(minimumRadius, minimumLength)) return null;
    alongRadius = fitCourtyardExtent(minimumLength, requestedLength, length => fits(minimumRadius, length));
  }
  const room = roomAt(across, alongRadius);
  const [left, right, front, back] = localBounds([room], basis);
  const limited = across < requestedWidth - .02 || alongRadius < requestedLength - .02;

  const crossings = edges.filter(([[a], [b]]) => (a > u) !== (b > u)).map(([[a, y], [b, z]]) =>
    y + (z - y) * (u - a) / (b - a));
  const start = Math.max(...crossings.filter(value => value < v));
  const end = Math.min(...crossings.filter(value => value > v));
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;

  const half = Math.min(3.5, Math.max(1.2, across * .44));
  let bend = Math.min(1.5, across * .20);
  const along = distance => {
    const fraction = (distance - v) / (distance < v ? v - start : end - v);
    return u + bend * Math.sin(Math.PI * Math.max(-1, Math.min(1, fraction)));
  };
  const centreline = Array.from({ length: 17 }, (_, i) => start + .15 + (end - start - .30) * i / 16);
  if (centreline.some(station => !cell.inCell(...basis.world(along(station), station)))) bend = 0;
  const stations = Array.from({ length: 13 }, (_, i) => start - 4 + (end - start + 8) * i / 12);
  const sides = sign => stations.map(value => basis.world(along(value) + half * sign, value));
  const corridor = path([...sides(1), ...sides(-1).reverse()]);
  const joined = boolean([room, corridor], [], Clipper.ClipType.ctUnion).flatMap(ringsOf);
  const center = path([basis.world(u, v)])[0];
  const opening = intersection(joined, cell.paths).find(part => Clipper.Clipper.PointInPolygon(center, part.outer) !== 0);
  if (!opening) return null;
  return { paths: ringsOf(opening), sky: [room], roomSize: [right - left, back - front], limited };
}

function courtyardPaving(court, limits) {
  const floor = intersection(court.paths, limits).flatMap(ringsOf);
  const center = intersection(offset(court.sky, -podiumBorderWidth, .02), floor).flatMap(ringsOf);
  const outline = difference(floor, center);
  return {
    roomSize: court.roomSize, limited: court.limited,
    paving: boolean(center, [], Clipper.ClipType.ctUnion).map(part => ringsOf(part).map(ring => ring.map(xy))),
    border: outline.map(part => ringsOf(part).map(ring => ring.map(xy))),
  };
}

function podiumPassage(cell, outline, config, sample, connect, bearingCore = []) {
  const parcelBasis = axes(cell.paths[0], cell.center, 0);
  const middle = parcelInterior(cell, parcelBasis, localBounds(cell.paths, parcelBasis));
  if (!middle || middle.radius * 1.65 < minPodiumPassageWidth) return null;
  const [x, z] = parcelBasis.world(middle.u, middle.v);
  const manual = config.podiumAccess === 'manual';
  const turns = manual ? [config.openingTurn ?? 0] : [0, 22.5, -22.5, 45, -45, 67.5, -67.5, 90];
  const placements = turns.flatMap(turn => (manual ? [config.openingShift ?? 0] : connect ? [0,-2.6,2.6] : [0]).map(shift => ({ turn,shift })));
  const target = config.openingWidth ?? fillDefaults.openingWidth;
  const landscaped = config.podiumGround === 'arcade';
  const preferredWidth = !manual && landscaped ? Math.max(target, Math.min(9, middle.radius * .86)) : target;
  const width = Math.min(Math.max(minPodiumPassageWidth, preferredWidth), middle.radius * 1.65);
  const headroom = Math.max(minPodiumHeadroom, config.podiumClearance ?? fillDefaults.podiumClearance);
  const massArea = areaOf(outline);
  const choices = [];
  for (const { turn,shift } of placements) {
    const basis = turn ? axes(cell.paths[0], cell.center, turn) : parcelBasis;
    const [u, v0] = basis.local({ x, z });
    const v = v0 + shift;
    if (!cell.inCell(...basis.world(u, v))) continue;
    const crossings = localEdges(cell.paths, basis).filter(([[, a], [, b]]) => (a > v) !== (b > v))
      .map(([[a, s], [b, t]]) => a + (b - a) * (v - s) / (t - s));
    const left = Math.max(...crossings.filter(value => value < u));
    const right = Math.min(...crossings.filter(value => value > u));
    if (!Number.isFinite(left) || !Number.isFinite(right) || right - left < width * 1.4) continue;
    const point = (along, across = v) => {
      const [x, z] = basis.world(along, across);
      return { x, z, y: sample(x, z, cell.y) + podiumWalkLift };
    };
    const gates = [[left, -1], [right, 1]].map(([along, sign]) => {
      const edge = point(along);
      const outside = point(along + sign);
      const link = connect?.(edge, { x: outside.x - edge.x, z: outside.z - edge.z }, cell);
      return { along, sign, edge, link };
    });
    const portals = [[left - 3, v], [left + width * .7, v], [right - width * .7, v], [right + 3, v]];
    const sides = sign => portals.map(([along, across], i) => basis.world(along, across + sign * width * (i === 0 || i === 3 ? .66 : .52)));
    const cut = path([...sides(-1), ...sides(1).reverse()]);
    if (bearingCore.length && intersection(bearingCore, [cut]).length) continue;
    if (difference([path([basis.world(left+.15,v),basis.world(right-.15,v),basis.world(right-.15,v+.10),basis.world(left+.15,v+.10)])],cell.paths)
      .some(part=>areaOf(ringsOf(part))>.025)) continue;
    const overlap = intersection(outline, [cut]);
    const openArea = areaOf(overlap.flatMap(ringsOf));
    if (openArea > massArea * .72) continue;
    const links = gates.filter(gate => gate.link).length;
    const score = links * 65 + Math.min(openArea, 180) * .12 + Math.min(60, right - left) * .035 - Math.abs(shift)*.7;
    choices.push({ score, cut, point, left, right, u, v, gates, links, basis, turn });
  }
  choices.sort((a, b) => b.score - a.score);
  const best = choices[0];
  if (!best || connect && best.links < 2) return null;
  const { cut, gates, links } = best;
  const points = pointsAlong(best, best.left, best.right);
  if (gates[0].link) points.unshift(gates[0].link);
  if (gates[1].link) points.push(gates[1].link);
  const branch = middle.radius >= 6 && areaOf(cell.paths) >= 650 && links ? findBranch() : null;
  const walk = [...points, ...(branch?.points ?? [])];
  const overlap = intersection(cell.paths, branch ? union([cut, branch.cut]) : [cut]);
  const grade = highestGround(overlap, sample, cell.y, 1.5, config.highestTerrain);
  const ceiling = Math.max(...walk.map(p => p.y), grade + podiumWalkLift) + headroom;
  return { cut, points, width, headroom, ceiling, links: links + Number(Boolean(branch)), branch };

  function pointsAlong(axis, start, end) {
    const count = Math.max(3, Math.ceil(Math.abs(end - start) / 1.4));
    return Array.from({ length: count + 1 }, (_, i) => axis.point(start + (end - start) * i / count));
  }

  function findBranch() {
    const widthBranch = Math.max(minPodiumPassageWidth, landscaped ? width * .65 : 0);
    for (const axis of choices.slice(1)) {
      if (Math.abs(Math.sin((axis.turn - best.turn) * Math.PI / 180)) < .57) continue;
      const a = axis.basis.local(best.point(best.left)), b = axis.basis.local(best.point(best.right));
      const t = (axis.v-a[1])/(b[1]-a[1]);
      if (t < .10 || t > .90 || !Number.isFinite(t)) continue;
      const junction = a[0]+(b[0]-a[0])*t;
      for (const gate of axis.gates) {
        if (!gate.link || Math.abs(gate.along - junction) < 9
          || gates.some(({ edge }) => Math.hypot(gate.edge.x - edge.x, gate.edge.z - edge.z) < Math.max(8, width * 1.65))) continue;
        const start = junction - gate.sign, end = gate.along + gate.sign * 2;
        const [lo, hi] = [Math.min(start, end), Math.max(start, end)];
        const half = widthBranch * .54;
        const cutBranch = path([[lo, axis.v - half], [hi, axis.v - half], [hi, axis.v + half], [lo, axis.v + half]]
          .map(([a, b]) => axis.basis.world(a, b)));
        const clearance = difference(outline, [cut, cutBranch]).flatMap(ringsOf);
        if (areaOf(clearance) < massArea * .54) continue;
        if (bearingCore.length && intersection(bearingCore, [cutBranch]).length) continue;
        if (areaOf(difference([cutBranch],cell.paths).flatMap(ringsOf)) > widthBranch*3) continue;
        return { cut: cutBranch, points: [...pointsAlong(axis, junction, gate.along), gate.link], width: widthBranch };
      }
    }
    return null;
  }
}

function landscapedPodium(cell, outline, limits, exclusions, top, config, sample, connect, bearingCore = []) {
  const passage = podiumPassage(cell, outline, config, sample, connect, bearingCore);
  const podiumHeight = podiumTotalHeight(config);
  const groundBoundary = config.groundBoundary ?? cell.paths;
  const planted = config.podiumGround !== 'off';
  const arcade = config.podiumGround === 'arcade';
  const gardenWidth = arcade ? Math.min(7.6, Math.max(3.8, Math.sqrt(areaOf(groundBoundary)) * .16))
    : Math.min(3.8, Math.max(2.25, Math.sqrt(areaOf(groundBoundary)) * .095));
  const direction = config.terraceDirection ?? terraceBearing(cell, config.podiumTerraceSide, passage);
  const gardenEdge = offset(groundBoundary, -gardenWidth, .14);
  const terraceInterior = arcade ? shiftFootprint(gardenEdge, direction, -gardenWidth * .42) : gardenEdge;
  const inner = planted && limits ? union([...terraceInterior, ...outline]) : [];
  const terraceLimits = inner.length ? intersection(limits, inner).flatMap(ringsOf) : limits;
  const { slabs, terraces, posts, glazing, bodyBearing } = podiumSlabs(outline, terraceLimits, exclusions, top,
    { ...config, terraceDirection: direction, podiumHeight },
    sample, passage, bearingCore);
  const forecourt = config.forecourtOutline?.length ? [toPath(config.forecourtOutline)] : [];
  const groundOccupied = [...slabs.filter(slab => slab.grounded), ...posts.filter(post => post.tier === 0)];
  const groundBeds = planted && !arcade ? plantingAtGrade(groundBoundary, outline, slabs, [...exclusions, ...forecourt], passage, config.podiumSpread) : [];
  return { slabs, terraces, posts, glazing, bodyBearing, groundBeds, groundOccupied, passage, top };
}

function terraceBearing(cell, side, passage) {
  if (Object.hasOwn(cardinalBearings, side)) return cardinalBearings[side];
  if (!passage) return cardinalBearings.south;
  const ends = [passage.points[0], passage.points.at(-1)];
  const score = point => (point.tier || point.connected ? 16 : point.underpass ? 9 : 0) - point.y;
  const end = score(ends[0]) >= score(ends[1]) ? ends[0] : ends[1];
  const x = end.x - cell.center.x, z = end.z - cell.center.z;
  const length = Math.hypot(x, z);
  return length > .05 ? { x: x / length, z: z / length } : cardinalBearings.south;
}

function plantingAtGrade(boundary, outline, slabs, exclusions, passage, spread) {
  const garden = intersection(boundary, offset(outline, Math.max(4, spread + 5), .16)).flatMap(ringsOf);
  const occupied = union(slabs.flatMap(slab => [slab.polygon, ...slab.holes].map(toPath)));
  const access = passage ? union([passage.cut, ...(passage.branch ? [passage.branch.cut] : [])]) : [];
  const buffers = union([...offset(occupied, .42, .12), ...offset(access, .9, .12), ...exclusions]);
  const spare = difference(garden, buffers).flatMap(ringsOf);
  const beds = boolean(roundFootprint(offset(spare, -.32, .12), .45), [], Clipper.ClipType.ctUnion);
  return beds.filter(bed => areaOf(ringsOf(bed)) > 2).map(bed => ringsOf(bed).map(ring => ring.map(xy)));
}

function finishGardenArcade(platform, cell, config, sample) {
  if (config.podiumGround !== 'arcade') return;
  const slabs = platform.podiums ?? platform.slabs;
  const first = slabs.filter(slab => slab.tier === 0 && slab.band);
  if (!first.length) return;
  const boundary = config.groundBoundary ?? cell.paths;
  const datum = (x, z) => sample(x, z, cell.y);
  const roof = union(first.flatMap(podiumFootprint));
  const rooms = union(slabs.filter(slab => slab.grounded && !slab.podiumFoundation).flatMap(podiumFootprint));
  const walks = [platform.passage, platform.passage?.branch].filter(Boolean).map(walk => walk.cut);
  const existing = [...(config.pathCuts ?? []), ...(config.forecourtOutline?.length ? [toPath(config.forecourtOutline)] : []),
    ...(platform.courtyard?.paving ?? []).flatMap(rings => rings.map(toPath)),
    ...(platform.courtyard?.border ?? []).flatMap(rings => rings.map(toPath))];
  const demarcation = offset(roof, .56, .08);
  const direction = terraceBearing(cell, config.podiumTerraceSide, platform.passage);
  const apron = intersection(boundary, shiftFootprint(demarcation, direction, 3.6)).flatMap(ringsOf);
  const clear = intersection(boundary, difference(union([...demarcation, ...apron]), union([...rooms, ...existing, ...walks]))
    .flatMap(ringsOf)).flatMap(ringsOf);
  const frontage = offset(rooms, 1.65, .09);
  const columns = (platform.posts ?? []).filter(post => post.tier === 0).flatMap(podiumFootprint);
  const sheltered = intersection(clear, offset(roof, -.12, .09)).flatMap(ringsOf);
  const entry = platform.passage ? { points: platform.passage.points, paths: offset(walks, .60, .09) }
    : arcadeEntryWalk(boundary, cell, direction);
  const walkable = union([...frontage, ...entry.paths]);
  const posts = offset(columns, .26, .07);
  const courts = arcadeCourts(sheltered, walkable, entry.points, posts);
  const pockets = difference(sheltered, union([...walkable, ...posts, ...courts.map(court => court.path)])).flatMap(ringsOf);
  const shadeBeds = boolean(roundFootprint(offset(pockets, -.16, .08), .27), [], Clipper.ClipType.ctUnion)
    .filter(bed => areaOf(ringsOf(bed)) >= 3 && offset(ringsOf(bed), -.42, .08).length);
  const paving = difference(clear, shadeBeds.flatMap(ringsOf));
  const garden = intersection(boundary, offset(roof, Math.max(10, config.podiumSpread + 7), .15)).flatMap(ringsOf);
  const beds = difference(garden, offset(union([...roof, ...clear, ...existing, ...walks]), .29, .09));
  const plants = beds.filter(bed => areaOf(ringsOf(bed)) > 4 && offset(ringsOf(bed), -.61, .07).length);
  platform.groundBeds = plants.map(bed => ringsOf(bed).map(ring => ring.map(xy)));
  platform.groundShadeBeds = shadeBeds.map(bed => ringsOf(bed).map(ring => ring.map(xy)));
  platform.groundPaving = paving.filter(part => areaOf(ringsOf(part)) > 1.4).map(part => ringsOf(part).map(ring => ring.map(xy)));
  platform.groundSeating = courts.map(court => court.bench);
  platform.groundPlants = [...plants.flatMap(bed => plantedEdge(bed, false)), ...shadeBeds.flatMap(bed => plantedEdge(bed, true))];

  function plantedEdge(bed, shade) {
    const rings = offset(ringsOf(bed), shade ? -.48 : -.67, .10).filter(ring => Clipper.Clipper.Orientation(ring));
    const points = [];
    const spacing = shade ? 1.22 : 1.85;
    for (const ring of rings) {
      let next = 1.15;
      for (const [i, a] of ring.map(xy).entries()) {
        const b = xy(ring[(i + 1) % ring.length]);
        const run = Math.hypot(b.x - a.x, b.z - a.z);
        if (run < .002) continue;
        for (; next < run && points.length < 36; next += spacing) {
          const t = next / run;
          const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
          const seed = Math.abs(Math.round(x * 4099 + z * 2347));
          points.push({ kind: 'trailPlant', x, z, y: datum(x, z) + .24, seed,
            normal: [(a.z - b.z) / run, (b.x - a.x) / run], height: shade ? .34 + (seed % 8) * .051 : .46 + (seed % 8) * .073,
            drop: 0, flowers: !shade && seed % 5 < 3 });
        }
        next -= run;
        if (points.length >= 36) break;
      }
    }
    return points;
  }
}

function arcadeEntryWalk(boundary, cell, direction) {
  const { x, z } = cell.center;
  const at = (along, across) => [x + direction.x * along - direction.z * across, z + direction.z * along + direction.x * across];
  const along = boundary.flat().map(point => (point.X / scale - x) * direction.x + (point.Y / scale - z) * direction.z);
  const start = Math.min(...along) - 1.4, length = Math.max(...along) + 1.4 - start;
  const width = Math.min(2.45, Math.max(1.65, Math.sqrt(areaOf(boundary)) * .065));
  const bend = Math.min(3, length * .084);
  const markers = Array.from({ length: 15 }, (_, i) => i / 14);
  const across = t => bend * Math.sin(t * Math.PI * 2) * Math.sin(t * Math.PI);
  const edge = side => markers.map(t => at(start + t * length, across(t) + side * width * (.86 + .14 * Math.cos(t * Math.PI * 2))));
  return { paths: [solidPath(path([...edge(-1), ...edge(1).reverse()]))],
    points: markers.map(t => { const [x, z] = at(start + t * length, across(t)); return { x, z }; }) };
}

function arcadeCourts(sheltered, walkable, points, posts) {
  const area = areaOf(sheltered);
  if (area < 45) return [];
  const available = difference(sheltered, posts).flatMap(ringsOf);
  const width = area < 160 ? 2.25 : 2.8;
  const candidates = [];
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1], b = points[i + 1];
    const span = Math.hypot(b.x - a.x, b.z - a.z);
    if (span < .10) continue;
    const nx = (a.z - b.z) / span, nz = (b.x - a.x) / span;
    const station = points[i];
    for (const side of [-1, 1]) for (const setback of [width + 1.4, width + 3.1]) {
      const x = station.x + nx * setback * side, z = station.z + nz * setback * side;
      const footprint = solidPath(path(Array.from({ length: 20 }, (_, j) => {
        const angle = j * Math.PI / 10;
        return [x + width * Math.cos(angle), z + width * Math.sin(angle)];
      })));
      if (areaOf(difference([footprint], available).flatMap(ringsOf)) > .055) continue;
      const overlap = areaOf(intersection([footprint], walkable).flatMap(ringsOf));
      if (overlap < 1.3 || overlap > areaOf([footprint]) * .54) continue;
      candidates.push({ x, z, path: footprint, overlap, bench: { kind: 'bench', radius: .92,
        x: x + nx * width * .60 * side, z: z + nz * width * .60 * side, turn: Math.atan2(b.z - a.z, b.x - a.x) } });
    }
  }
  const selected = [];
  for (const candidate of candidates.sort((a, b) => a.overlap - b.overlap)) {
    if (selected.every(court => Math.hypot(candidate.x - court.x, candidate.z - court.z) > width * 3.2)) selected.push(candidate);
    if (selected.length >= (area > 350 ? 2 : 1)) break;
  }
  return selected;
}

export function buildingPodium(cell, rings, top, config, sample, connect) {
  const outline = rings.map(toPath);
  const parts = boolean(outline, [], Clipper.ClipType.ctUnion);
  if (!parts.length) return { slabs: [], terraces: [], posts: [], glazing: [], groundBeds: [], groundOccupied: [], passage: null, top };
  const footprint = boolean(offset(parts.flatMap(ringsOf), config.podiumSpread, .11), [], Clipper.ClipType.ctUnion);
  const main = footprint.reduce((largest, part) => areaOf(ringsOf(part)) > areaOf(ringsOf(largest)) ? part : largest);
  const site = buildCells({ cells: [{ id: cell.id, y: cell.y, center: [config.x, config.z],
    rings: ringsOf(main).map(ring => ring.map(point => [point.X / scale, point.Y / scale])) }] }).get(cell.id);
  const courts = parts.flatMap(part => part.holes).map(solidPath);
  const platform = landscapedPodium(site, outline, null, courts, top,
    { ...config, groundBoundary: config.groundBoundary ?? cell.paths }, sample, connect);
  const safe = difference(site.paths, courts).flatMap(ringsOf);
  const deck = sealPlatformSlabs({ podiums:platform.slabs, passage:platform.passage }, platform.top, safe);
  platform.terraces = podiumRoofTerraces(platform.terraces, deck, outline, platform.top, config);
  finishGardenArcade(platform, cell, { ...config, groundBoundary: config.groundBoundary ?? cell.paths }, sample);
  return platform;
}

export function generateMassing(cell, config, sample, palette, connect) {
  const result = { masses: [], podiums: [], terraces: [], posts: [], glazing: [], groundBeds: [], groundOccupied: [], bridges: [], passage: null, envelope: [], courtyard: null,
    availableArea: 0, builtArea: 0 };
  if (!config) return result;
  config = { ...config, split: massingSplitKind(config.split), minModuleWidth: Math.max(minMassingWidth, config.minModuleWidth ?? 6) };
  result.availableArea = areaOf(cell.paths);
  if (result.availableArea < 3) return result;
  if (config.use === 'amenities') {
    config.amenityProgram ??= amenityProgramFor(cell, config);
    if (openAmenity(config.amenityProgram)) {
      result.amenity = outdoorAmenity(cell, config, sample, connect);
      result.envelope = cell.rings.map(ring => ring.map(([x, z]) => ({ x, z })));
      return result;
    }
  }

  const podium = podiumKind(config.podium ?? 'solid');
  const hasPodium = podium === 'layered';
  const broadPodium = hasPodium && broadPodiumParcels.has(parcelNumber(cell));
  if (broadPodium) config.minModuleWidth = Math.max(config.minModuleWidth, 8.5);
  const podiumWidth = broadPodium ? Math.min(config.minModuleWidth, 9) : config.height >= 17 ? 7.5 : minMassingWidth;
  const preserveMassing = hasPodium && preservesPodiumMassing(cell, config);
  let existingMassing;
  const seatOnPodium = () => {
    const courtyards = !preserveMassing && config.courtyards === 'auto' ? 'cell' : config.courtyards;
    existingMassing ??= generateMassing(cell, { ...config, courtyards, podium: 'solid' }, sample, palette, connect);
    return existingMassing.masses.length ? seatExistingMassing(cell, existingMassing, config, sample, connect) : null;
  };
  if (preserveMassing) {
    const fitted = seatOnPodium();
    if (fitted) return fitted;
  }
  const hasCourt = config.courtyards === 'cell' || config.courtyards === 'auto' && hasPodium;
  const pathCuts = config.pathCuts ?? [];
  const parents = pathCuts.length ? difference(cell.paths, pathCuts).flatMap(ringsOf) : cell.paths;
  if (!parents.length) return result;
  let upperLimit;
  let terraceDirection;
  if (hasPodium) {
    const span = Math.min(cell.box[2] - cell.box[0], cell.box[3] - cell.box[1]);
    const fillInset = (1 - config.occupancy / 100) * Math.min(span / 2, Math.sqrt(result.availableArea) / 2);
    const arcade = config.podiumGround === 'arcade';
    const terraceShoulder = arcade ? Math.min(8, span * .19, 2.4 + config.podiumSpread * .78)
      : Math.min(7.5, span * .15, config.podiumSpread * .78) * (broadPodium ? .48 : 1);
    const approach = config.podiumTerraceSide === 'approach' ? podiumPassage(cell, parents, config, sample, connect) : null;
    terraceDirection = terraceBearing(cell, config.podiumTerraceSide, approach);
    const inset = offset(parents, -Math.max(fillInset, terraceShoulder));
    upperLimit = intersection(shiftFootprint(inset, terraceDirection, -terraceShoulder * (arcade ? .70 : .46)), parents).flatMap(ringsOf);
  }
  const basis = axes(cell.paths[0], cell.center, 0);
  const bounds = localBounds(parents, basis);
  const [uMin, uMax, vMin, vMax] = bounds;
  if (Math.min(uMax - uMin, vMax - vMin) < .1) return result;
  const rowHousing = config.use === 'residential' && config.residentialType === 'row';
  const targetHeight = rowHousing ? Math.min(config.height, maxRowHousingHeight) : config.height;
  const nominal = Math.max(minMassingHeight, targetHeight) * (1 - (config.riverReduction ?? 0));
  const parcelGrade = sample(cell.center.x, cell.center.z, cell.y);
  const interior = config.split === 'fan' || hasCourt ? parcelInterior(cell, basis, bounds) : null;
  const court = hasCourt ? parcelCourtyard(cell, basis, interior, config) : null;
  const splitBasis = config.turn ? axes(cell.paths[0], cell.center, config.turn) : basis;
  const splitBounds = config.turn ? localBounds(parents, splitBasis) : bounds;
  const [hubX, hubZ] = interior ? basis.world(interior.u, interior.v) : [];
  // Allow for contour cleanup on both sides of the seam and for polygon snapping.
  const gapAllowance = .055;
  const requestedSeam = Math.max(minMassingGap, config.seam ?? minMassingGap);
  const seam = Math.min(maxMassingGap, requestedSeam + gapAllowance);
  const splitMasks = config.split === 'balanced' ? [] : masks(parents, config, splitBasis, splitBounds, seam,
    interior && { x: hubX, z: hubZ });
  let hub = [];
  if (config.split === 'fan' && splitMasks.length) {
    const radius = Math.min(interior.radius * .6, Math.max(1.25, seam * .72));
    hub = [path(Array.from({ length: 12 }, (_, i) => {
      const angle = 2 * Math.PI * i / 12;
      return basis.world(interior.u + radius * Math.cos(angle), interior.v + radius * Math.sin(angle));
    }))];
  }
  const openings = [...hub, ...(court?.paths ?? [])];
  const buildable = openings.length ? difference(parents, openings).flatMap(ringsOf) : parents;
  result.envelope = buildable.map(ring => ring.map(xy));
  const masked = splitMasks.map(mask => intersection(parents, [mask]));
  // A cut can sweep across a recess and leave two unrelated islands in a single mask.
  // Reduce the split count before accepting a layout that creates those extra pieces.
  const clipped = config.split === 'balanced' ? balancedPieces(parents, splitBasis, config, seam)
    : masked.length ? masked.flat() : boolean(parents, [], Clipper.ClipType.ctUnion);
  const split = config.split === 'balanced' ? clipped.length > 1 : splitMasks.length > 0;
  const simpler = () => config.density > 2 ? generateMassing(cell, { ...config, density: Math.floor(config.density * .7) }, sample, palette, connect)
    : generateMassing(cell, { ...config, split: 'continuous' }, sample, palette, connect);
  if (masked.some(parts => parts.length > 1)) return simpler();
  const podiumHeight = podiumTotalHeight(config);
  const upperStep = Math.min(2.4, Math.max(.8, (nominal - minMassingHeight) * .22));
  const color = palette[config.use][1];
  const width = split || hasModuleSpace(parents, config.minModuleWidth) ? config.minModuleWidth : minMassingWidth;
  const fit = (shapes, minimum) => shapes.filter(shape => usableFootprint(shape, minimum));
  const final = [];
  for (const piece of clipped) {
    const raw = ringsOf(piece);
    // Space neighboring modules at their shared cuts, while holding the parcel edge.
    const spaced = split ? openSeam(raw, parents, seam) : raw;
    const cleaned = Clipper.Clipper.CleanPolygons(spaced, .025 * scale);
    const connected = intersection(cleaned, parents);
    if (split && connected.length !== 1) return simpler();
    for (const polygon of connected) {
      const rings = ringsOf(polygon);
      const area = areaOf(rings);
      if (area < 2) continue;
      const volumes = hasPodium ? intersection(offset(rings, -Math.min(upperStep, Math.sqrt(area) * .1)), upperLimit) : [polygon];
      let upper = fit(volumes, width);
      if (!upper.length && hasPodium) upper = fit(intersection(rings, upperLimit), width);
      if (!upper.length && split) return simpler();
      if (!upper.length && (hasPodium || width > minMassingWidth)) upper = fit([polygon], minMassingWidth);
      // Keep the fan's access junction and the courtyard open through all building layers.
      if (openings.length) upper = upper.flatMap(piece => {
        const footprint = ringsOf(piece);
        if (!intersection(footprint, openings).length) return [piece];
        const parts = difference(footprint, openings);
        if (parts.length < 2) return fit(parts, minMassingWidth);
        // Where a through-walk reaches the perimeter, its two sides can touch at a sharp tip.
        const remaining = parts.flatMap(ringsOf);
        const spaced = parts.flatMap(part => boolean(openSeam(ringsOf(part), remaining, minMassingGap + gapAllowance), [], Clipper.ClipType.ctUnion));
        return fit(spaced, minMassingWidth);
      });
      if (!upper.length) continue;
      final.push(...upper);
    }
  }

  const pieces = final.flatMap(source => {
    const footprint = filletMassingCorners(source);
    return footprint && usableFootprint(footprint, minMassingWidth) ? [{ source, footprint }] : [];
  });
  if (split && pieces.length < final.length) return simpler();
  if (hasPodium && podiumWidth > minMassingWidth) widenPodiumPieces(pieces, buildable, podiumWidth);
  const roof = parcelRoof(config, basis, bounds, nominal, parcelGrade);
  let podiumTop = null, bodyBearing = [];
  if (hasPodium && pieces.length) {
    const outline = union(pieces.flatMap(({ footprint }) => ringsOf(footprint)));
    const highGrade = outline.flat().reduce((grade, point) => Math.max(grade, sample(point.X / scale, point.Y / scale, cell.y)), parcelGrade);
    const datum = Math.max(parcelGrade, highGrade - 2);
    const platform = landscapedPodium(cell, outline, buildable, openings, datum + podiumHeight,
      { ...config, ...cell.center, grade: cell.y, color, podiumHeight, terraceDirection }, sample, connect);
    podiumTop = platform.top;
    bodyBearing = platform.bodyBearing;
    result.podiums = platform.slabs;
    result.terraces = platform.terraces;
    result.posts = platform.posts;
    result.glazing = platform.glazing;
    result.groundBeds = platform.groundBeds;
    result.groundOccupied = platform.groundOccupied;
    result.passage = platform.passage;
    result.builtArea = areaOf(union(platform.groundOccupied.flatMap(form => [form.polygon, ...form.holes].map(toPath))));
  }
  if (hasPodium && !result.podiums.length) return seatOnPodium() ?? result;
  let lift = 0;
  const storeySlabs = programSlabs(config);
  let bearingDeck = hasPodium ? union(result.podiums.filter(slab => Math.abs(slab.y + slab.height - podiumTop) < .001)
    .flatMap(podiumFootprint)) : [];
  let bearing = bearingDeck.length && bodyBearing.length ? intersection(bodyBearing, bearingDeck).flatMap(ringsOf) : [];
  const originalBearing = bearing;
  if (config.podiumBridges !== 'open' && bearing.length && pieces.length > 1) {
    const support = podiumBearingBridges(pieces.map(({ footprint }) => ringsOf(footprint)), bearing, buildable, result.passage,
      podiumTop, { ...config, ...cell.center, grade: cell.y, color }, sample);
    if (support.length) {
      result.podiums.push(...support);
      const footprints = support.flatMap(podiumFootprint);
      bearing = union([...bearing, ...footprints]);
      bearingDeck = union([...bearingDeck, ...footprints]);
    }
  }
  let landingInset;
  const passageCuts = result.passage ? [result.passage.cut, ...(result.passage.branch ? [result.passage.branch.cut] : [])] : [];
  const balconies = ['midrise', 'apartments'].includes(storeySlabs?.profile);
  const slabBoundary = storeySlabs && difference(offset(parents, .4), [...openings, ...pathCuts]).flatMap(ringsOf);
  const seatedFootprints = [];
  for (const [index, { source, footprint: piece }] of pieces.entries()) {
    const slabs = storeySlabs && { ...storeySlabs, direction: preferredSlabSide(piece.outer.map(xy), storeySlabs.side) };
    const minimumDepth = hasPodium ? podiumWidth : minMassingWidth;
    const building = slabs ? slabFootprint(source, piece, slabs, balconies, minimumDepth) : { polygon: piece, storeySlabs: null };
    let { polygon } = building;
    let slabBounds = building.bounds ?? (slabs && (pieces.length > 1
      ? intersection(slabBoundary, offset(ringsOf(piece), minMassingGap * .49)).flatMap(ringsOf) : slabBoundary));
    if (slabBounds && pathCuts.length) slabBounds = difference(slabBounds, pathCuts).flatMap(ringsOf);
    if (hasPodium) {
      const paths = ringsOf(polygon);
      // Match the building to the body through all podium tiers, including the deck it actually touches.
      const fitLanding = footprint => roundUsableFootprint(intersection(footprint, landingInset ??= offset(bearing, -.03)), minMassingWidth ** 2);
      let landing = !bearing.length ? null : !difference(paths, bearing).length ? polygon
        : fitLanding(paths) ?? (slabs ? fitLanding(ringsOf(piece)) : null);
      if (broadPodium && bearing.length) {
        const neighbors = pieces.flatMap(({ footprint }, neighbor) => neighbor === index ? [] : ringsOf(footprint));
        const reach = Math.max(3.6, Math.min(6.5, config.podiumSpread + 1.5));
        const candidates = difference(offset(paths,reach,.08),offset(union([...neighbors,...seatedFootprints]),minMassingGap,.06)).flatMap(ringsOf);
        const wide = fitLanding(candidates);
        if (wide && areaOf(ringsOf(wide)) > (landing ? areaOf(ringsOf(landing))*1.05 : 0)
          && (!landing || !usableFootprint(landing, minimumDepth) || usableFootprint(wide, minimumDepth))
          && areaOf(intersection(ringsOf(wide),paths).flatMap(ringsOf)) >= minMassingWidth) {
          landing = wide;
          if (slabs && slabBounds) slabBounds = difference(union([...slabBounds,...offset(ringsOf(wide),.6)]),[...pathCuts,...openings]).flatMap(ringsOf);
        }
      }
      if (broadPodium && landing && !usableFootprint(landing, minimumDepth) && usableFootprint(piece, minimumDepth)) {
        const fitted = seatOnPodium();
        if (fitted) return fitted;
      }
      if (!landing) {
        const fitted = seatOnPodium();
        if (fitted) return fitted;
        continue;
      }
      polygon = landing;
    }
    const area = areaOf(ringsOf(polygon));
    const loops = ringsOf(polygon).map(ring => ring.map(xy));
    const outline = loops[0];
    const x = outline.reduce((sum, p) => sum + p.x, 0) / outline.length;
    const z = outline.reduce((sum, p) => sum + p.z, 0) / outline.length;
    const roofPatches = roof.clip(polygon).map(part => ringsOf(part).map(ring => ring.map(xy)));
    if (!roofPatches.length) continue;
    if (hasPodium) seatedFootprints.push(...ringsOf(polygon));
    const followsGround = !hasPodium && config.followGround;
    const wallRings = roofWallRings(loops, roofPatches, followsGround);
    const basePoints = followsGround ? wallRings.flat() : outline;
    const elevations = basePoints.map(point => sample(point.x, point.z, cell.y));
    const grade = Math.max(...elevations);
    const y = hasPodium ? podiumTop : grade;
    const lowestRoof = Math.min(...[...loops.flat(), ...roofPatches.flat(2)].map(roof.at));
    lift = Math.max(lift, y + minMassingHeight - lowestRoof + .000001);
    if (!hasPodium) result.builtArea += area;
    if (followsGround) basePoints.forEach((point, i) => { point.base = elevations[i] - grade - .08; });
    result.masses.push({ x, z, y, polygon: outline, holes: loops.slice(1), roofPatches, wallRings, color, faceted: true, block: true,
      storeySlabs: building.storeySlabs, balconyBounds: building.bounds, slabBounds, slabBase: hasPodium ? bearingDeck : null,
      podium, commercialType: config.use === 'commercial' ? config.commercialType : undefined });
  }
  if (result.podiums.some(slab => slab.bearingBridge)) {
    const raised = result.masses.filter(form => form.podium === 'layered');
    const projecting = difference(raised.flatMap(shapePaths), originalBearing).flatMap(ringsOf);
    result.podiums = result.podiums.filter(slab => !slab.bearingBridge || intersection(podiumFootprint(slab), projecting).length);
  }
  // Link adjacent podium terraces where both ends have a landing.
  if (hasPodium && result.masses.length && config.podiumBridges !== 'open' && !result.podiums.some(slab => slab.bearingBridge)) {
    const raised = union(result.masses.filter(form => form.podium === 'layered').flatMap(shapePaths));
    const links = joinPodiumRoofs(bearingDeck,raised,buildable,result.passage,podiumTop,
      { ...config, ...cell.center, grade:cell.y,color },sample);
    result.podiums.push(...links);
  }
  let landingDeck = [];
  if (hasPodium && result.podiums.length) {
    const original = areaOf(union(result.groundOccupied.flatMap(podiumFootprint)));
    attachedPodium(result, podiumTop);
    result.builtArea += areaOf(union(result.groundOccupied.flatMap(podiumFootprint))) - original;
    landingDeck = sealPlatformSlabs(result, podiumTop, buildable);
    for (const form of result.masses) if (form.podium === 'layered') form.slabBase = landingDeck;
  }
  // Apply the fall after fitting the original roof so lowering one end cannot lift the entire parcel.
  const floor = rowHousing ? parcelGrade + minMassingHeight : Math.max(...result.masses.map(form => form.y)) + minMassingHeight + .000001 - lift;
  if (result.masses.length && roof.limitFall?.(floor)) for (const form of result.masses) {
    const footprint = { outer: toPath(form.polygon), holes: form.holes.map(toPath) };
    form.roofPatches = roof.clip(footprint).map(part => ringsOf(part).map(ring => ring.map(xy)));
    form.wallRings = roofWallRings(form.wallRings, form.roofPatches, false);
  }
  for (const form of result.masses) {
    const roofVertices = form.roofPatches.flat(2);
    const datum = form.y;
    const rowLift = rowHousing ? Math.max(0, minMassingHeight + parcelGrade - Math.min(...roofVertices.map(roof.at))) : 0;
    const roofHeight = rowHousing ? point => roof.at(point) + rowLift - parcelGrade : point => roof.at(point) + lift - datum;
    const peak = Math.max(...roofVertices.map(roofHeight));
    const rise = rowHousing && peak > maxRowHousingHeight ? (maxRowHousingHeight - minMassingHeight) / (peak - minMassingHeight) : 1;
    form.roofAt = rise < 1 ? point => minMassingHeight + rise * (roofHeight(point) - minMassingHeight) : roofHeight;
    for (const point of [...form.wallRings.flat(), ...roofVertices]) point.roof = form.roofAt(point);
    form.height = Math.max(...roofVertices.map(point => point.roof));
    const baseAt = (config.followGround || hasPodium) && form.podium !== 'layered'
      ? point => sample(point.x, point.z, cell.y) - form.y - .08 : null;
    terraceRoof(form, config, baseAt);
    if (!form.terraceBands && (storeySlabs?.profile === 'midrise' || Object.hasOwn(cardinalBearings, config.residentialTerraceSide)))
      terraceMidrise(form, roof.clip, config, baseAt);
    if (form.storeySlabs) finishSlabRoof(form, roof.clip, config.residentialTerraceUse, baseAt);
  }
  if (podium === 'lifted') {
    const [minimum, maximum] = podiumLiftRange;
    const value = Number.isFinite(config.podiumLiftHeight) ? config.podiumLiftHeight : fillDefaults.podiumLiftHeight;
    const elevation = Math.min(maximum, Math.max(minimum, value));
    for (const form of result.masses) {
      const base = form.terraceBands?.[0].shape ?? form;
      const thickness = storeySlabSpec(form.storeySlabs)?.depth ?? 0;
      const wallRings = base.wallRings.map(ring => ring.map(point => ({ ...point, roof: elevation - thickness + (point.base ?? 0) })));
      const [polygon, ...holes] = wallRings;
      const platform = { x: base.x, z: base.z, y: base.y, polygon, holes, wallRings, color, height: elevation - thickness,
        tier: 0, faceted: true, grounded: true, lifted: true };
      if (config.podiumGlazing === 'blue' && commercialFrontage(form.commercialType, 0, 0)) {
        platform.commercialType = form.commercialType;
        platform.liftedFrontage = true;
      }
      result.podiums.push(platform);
      result.groundOccupied.push(platform);
      if (thickness) {
        const capRings = wallRings.map(ring => ring.map(point => ({ ...point, base: point.roof, roof: point.roof + thickness })));
        result.podiums.push({ ...platform, polygon: capRings[0], holes: capRings.slice(1), wallRings: capRings,
          height: elevation, band: true, grounded: false, liftedFrontage: false });
        form.slabBase = shapePaths(base);
      }
      form.y += elevation;
      for (const { shape } of form.terraceBands ?? []) shape.y += elevation;
    }
  }
  for (const form of result.masses) {
    if (form.storeySlabs) {
      const roof = form.terraceBands?.at(-1);
      if (!roof?.cap) form.roofSlab = roofSlab(roof?.shape ?? form, storeySlabSpec(form.storeySlabs).depth);
    }
  }
  if (hasPodium && result.masses.length > 1 && config.podiumBridges !== 'open') {
    const skyLimits = difference(parents, [...hub, ...(court?.sky ?? [])]).flatMap(ringsOf);
    const masses = result.masses.filter(form => form.podium === 'layered');
    if (masses.length > 1) result.bridges = buildingBridges({ ...result, masses }, skyLimits, podiumTop, config, cell.center, sample);
  }
  if (hasPodium) supportPodiumSpans(result, config, sample, cell.y);
  if (landingDeck.length) programPodiumRoof(result, landingDeck, podiumTop, config, [...openings, ...passageCuts]);
  for (const form of result.masses) for (const { upper, terraces } of form.terraceBands ?? []) {
    for (const terrace of terraces ?? []) result.terraces.push({ ...terrace, y: form.y + upper, roof: true });
  }
  if (!result.masses.length && split) return simpler();
  if (court && result.masses.length) result.courtyard = courtyardPaving(court, parents);
  if (hasPodium) finishGardenArcade(result, cell, config, sample);
  if (['library', 'museum'].includes(config.amenityProgram)) {
    result.amenity = amenityBuilding(config.amenityProgram, result.masses, (ring, form) => !difference([solidPath(toPath(ring))],
      form ? [form.polygon, ...form.holes].map(toPath) : parents).length);
  }
  return result;
}

// These parcels may already have been saved with the layered podium selected.
const parcelsWithExistingMassing = new Set([1, 60]);
export const preservesPodiumMassing = (cell, config) => config.preservePodiumMassing ?? parcelsWithExistingMassing.has(parcelNumber(cell));

function widenPodiumPieces(pieces, limit, width) {
  const interior = offset(limit, -.85, .06);
  for (const [index, piece] of pieces.entries()) {
    if (usableFootprint(piece.footprint, width)) continue;
    const paths = ringsOf(piece.footprint);
    const others = union(pieces.flatMap((other, i) => i === index ? [] : ringsOf(other.footprint)));
    const room = difference(interior, offset(others, minMassingGap + .05, .04)).flatMap(ringsOf);
    const widened = intersection(offset(paths, 4.4, .08), room).flatMap(ringsOf);
    const merged = boolean([...paths, ...widened], [], Clipper.ClipType.ctUnion);
    const candidate = largestFootprint(merged, areaOf(paths) * 1.13);
    const rounded = candidate && filletMassingCorners(candidate);
    if (!rounded || areaOf(difference(paths, ringsOf(rounded)).flatMap(ringsOf)) > areaOf(paths) * .03) continue;
    pieces[index] = { ...piece, source: rounded, footprint: rounded };
  }
}

function seatExistingMassing(cell, result, config, sample, connect) {
  if (!result.masses.length) return result;
  const footprint = form => shapePaths(form.terraceBands?.[0]?.shape ?? form);
  const occupied = union(result.masses.flatMap(footprint));
  const bearingCore = offset(occupied, -.32);
  const envelope = result.envelope.map(toPath);
  const openings = boolean(occupied, [], Clipper.ClipType.ctUnion).flatMap(part => part.holes).map(solidPath);
  const datum = Math.max(sample(cell.center.x, cell.center.z, cell.y), highestGround(
    boolean(occupied, [], Clipper.ClipType.ctUnion), sample, cell.y, 3, config.highestTerrain) - 2);
  const top = Math.max(datum + podiumTotalHeight(config), ...result.masses.map(form => form.y + minPodiumGroundHeight));
  const color = result.masses[0].color;
  const settings = { ...config, ...cell.center, grade: cell.y, color };
  let platform = landscapedPodium(cell, occupied, envelope, openings, top, settings, sample, connect, bearingCore);
  const caps = union(platform.slabs.filter(slab => Math.abs(slab.y + slab.height - platform.top) < .001).flatMap(podiumFootprint));
  const uncovered = difference(occupied, caps).flatMap(ringsOf);
  if (!caps.length || offset(uncovered, -.42).length) {
    platform = compactPodium(occupied, envelope, top, settings, sample);
  }
  result.podiums = platform.slabs;
  result.posts = platform.posts;
  result.glazing = platform.glazing;
  result.groundBeds = platform.groundBeds;
  result.groundOccupied = platform.groundOccupied;
  result.passage = platform.passage;
  result.terraces = platform.terraces;
  const clear = difference(envelope, openings).flatMap(ringsOf);
  for (const form of result.masses) {
    const rise = platform.top - form.y;
    form.y = platform.top;
    form.podium = 'layered';
    for (const point of form.wallRings.flat()) delete point.base;
    if (form.roofSlab) form.roofSlab.y += rise;
    for (const { lower, upper, shape, terraces } of form.terraceBands ?? []) {
      shape.y += rise;
      if (!lower) for (const point of shape.wallRings.flat()) delete point.base;
      for (const terrace of terraces ?? []) result.terraces.push({ ...terrace, y: form.y + upper, roof: true });
    }
  }
  attachedPodium(result, platform.top);
  const deck = sealPlatformSlabs(result, platform.top, clear, occupied);
  for (const form of result.masses) form.slabBase = deck;
  if (result.masses.length > 1 && config.podiumBridges !== 'open') {
    result.bridges = buildingBridges(result, envelope, platform.top, config, cell.center, sample);
  }
  supportPodiumSpans(result, config, sample, cell.y);
  result.builtArea = areaOf(union(result.groundOccupied.flatMap(podiumFootprint)));
  result.terraces = podiumRoofTerraces(result.terraces, deck, occupied, platform.top, config);
  finishGardenArcade(result, cell, config, sample);
  if (['library', 'museum'].includes(config.amenityProgram)) {
    result.amenity = amenityBuilding(config.amenityProgram, result.masses, (ring, form) => !difference([solidPath(toPath(ring))],
      form ? shapePaths(form) : envelope).length);
  }
  return result;
}

function compactPodium(occupied, envelope, top, config, sample) {
  const { x, z, grade, color, podiumTiers, podiumSpread } = config;
  let y = top - podiumTotalHeight(config);
  const slabs = [], glazing = [];
  const supports = Array.from({ length: podiumTiers }, () => []);
  const enclosures = Array.from({ length: podiumTiers }, () => []);
  for (let tier = 0; tier < podiumTiers; tier++) {
    const grounded = tier === 0;
    const height = grounded ? podiumGroundStoreyHeight(config) : podiumStoreyHeight(config);
    const capDepth = .36;
    const spread = Math.min(1.6, podiumSpread) * (podiumTiers - tier - 1) / podiumTiers;
    const ledges = intersection(offset(occupied, spread, .05), envelope).flatMap(ringsOf);
    const parts = boolean([...occupied, ...ledges], [], Clipper.ClipType.ctUnion);
    for (const part of parts) {
      const rim = ringsOf(part);
      const inset = intersection(occupied, rim).flatMap(ringsOf);
      const underside = y + height - capDepth;
      const arcade = grounded && config.podiumGround === 'arcade' && offset(rim, -1.25, .05).length;
      const bodies = arcade ? podiumInfill(rim, true) : boolean([...offset(rim, -.38), ...inset], [], Clipper.ClipType.ctUnion);
      if (arcade) supports[tier].push({ rims: rim, floor: y, top: underside });
      for (const body of bodies) {
        enclosures[tier].push(...ringsOf(body));
        if (grounded && !arcade) add(body, y - .18, y, false, true, true);
        const { solids, panes } = arcade || config.podiumGlazing === 'blue'
          ? podiumWindowBays(body, arcade ? arcadeFrontage(config.commercialType) : config.commercialType, tier, arcade)
          : { solids: [body], panes: [] };
        const rooms = solids.map(solid => add(solid, y, underside, false, grounded));
        if (arcade) for (const room of rooms) groundArcadeRoom(room, sample, grade);
        for (const pane of panes) glazing.push({ ...pane, floor:y, top:underside, tier, followsGround:grounded, grade, rooms });
      }
      add(part, underside, y + height, true, false);
    }
    y += height;

    function add(piece, bottom, ceiling, band, followsGround, podiumFoundation = false) {
      const height = ceiling - bottom;
      const [polygon, ...holes] = ringsOf(piece).map(ring => ring.map(point => {
        const { x, z } = xy(point);
        const base = podiumFoundation ? Math.min(0, sample(x, z, grade) - bottom - .08) : 0;
        return { x, z, base, roof:height };
      }));
      const slab = { x, z, y:bottom, height, polygon, holes, color, tier, band, grounded:followsGround, faceted:true, podiumFoundation };
      slabs.push(slab);
      return slab;
    }
  }
  const posts = supports[0]?.length ? podiumPosts(supports, slabs, enclosures, sample, grade, occupied, true) : [];
  return { slabs, top, terraces: [], posts, glazing, groundBeds: [], passage: null,
    groundOccupied: [...slabs.filter(slab => slab.grounded), ...posts] };
}

function sealPlatformSlabs(result, top, limits, occupied = []) {
  const { passage } = result;
  const cuts = passage ? [passage.cut, ...(passage.branch ? [passage.branch.cut] : [])] : [];
  const restricted = cuts.length ? difference(limits, cuts).flatMap(ringsOf) : limits;
  const boundary = level => passage && level - .38 < passage.ceiling - .002 ? restricted : limits;
  const caps = new Map(result.podiums.filter(slab => slab.band).map(slab => {
    const level = slab.y + slab.height;
    return [Math.round(level * scale), level];
  }));
  caps.delete(Math.round(top * scale));
  for (const level of caps.values()) sealPodiumRoof(result, level, boundary(level));
  return sealPodiumRoof(result, top, boundary(top), occupied);
}

function supportPodiumSpans(result, config, sample, grade) {
  const { podiums, bridges, passage, posts } = result;
  const spans = [...podiums.filter(slab => slab.bearingBridge || slab.podiumLink || slab.band && !slab.spansPassage),
    ...bridges.filter(bridge => bridge.floor === 0)];
  const walkCuts = passage ? [passage.cut, ...(passage.branch ? [passage.branch.cut] : [])].map(solidPath) : [];
  const blocked = [...(config.pathCuts ?? []), ...walkCuts];
  const arcade = config.podiumGround === 'arcade';
  const cap = arcade ? .69 : .52, depth = arcade ? .39 : .25;
  const setback = arcade ? depth + .12 : .34;
  const waist = arcade ? .66 : .31;
  for (const span of spans) {
    const footprint = podiumFootprint(span);
    const nearby = podiums.filter(slab => slab.y < span.y - .01
      && areaOf(intersection(footprint, podiumFootprint(slab)).flatMap(ringsOf)) > .03);
    const obstruction = union([...blocked, ...nearby.flatMap(podiumFootprint)]);
    const clear = difference(footprint, obstruction).flatMap(ringsOf);
    if (!clear.length) continue;
    const rim = span.polygon;
    const direction = Math.sign(Clipper.Clipper.Area(footprint[0]));
    for (const [i, a] of rim.entries()) {
      const b = rim[(i + 1) % rim.length];
      const run = Math.hypot(b.x - a.x, b.z - a.z);
      if (run < 3.5) continue;
      const dx = (b.x - a.x) / run, dz = (b.z - a.z) / run;
      const stations = Math.max(1, Math.round(run / 4.8));
      for (let station = 0; station < stations; station++) {
        const distance = (station + .5) * run / stations;
        const x = a.x + dx * distance - dz * direction * setback;
        const z = a.z + dz * distance + dx * direction * setback;
        const y = sample(x, z, grade) - .08;
        if (span.y - y < 1.6 || posts.some(post => Math.abs(post.top - span.y) < .5 && Math.hypot(post.x - x, post.z - z) < 4.1)) continue;
        const at = (u, v) => ({ x: x + dx * u - dz * v, z: z + dz * u + dx * v });
        const head = toPath([at(-cap,-depth), at(cap,-depth), at(cap,depth), at(-cap,depth)]);
        if (difference([head], clear).length) continue;
        const polygon = Array.from({ length: 8 }, (_, corner) => {
          const angle = corner * Math.PI / 4;
          return at(Math.cos(angle) * cap * waist, Math.sin(angle) * depth * waist);
        });
        const post = { x, z, y, top:span.y, cap, depth, angle:Math.atan2(dz,dx), polygon, holes:[], tier:0, levels:1, spanSupport:true };
        if (arcade) post.waist = waist;
        posts.push(post);
        result.groundOccupied.push(post);
      }
    }
  }
}

function podiumRoofUse(config) {
  return config.podiumLandscape === 'paved' || config.residentialTerraceUse === 'paved' ? 'paved' : 'garden';
}

function podiumRoofTerraces(existing, deck, occupied, top, config) {
  const accessible = boolean(deck, [], Clipper.ClipType.ctUnion)
    .filter(part => intersection(ringsOf(part), occupied).length).flatMap(ringsOf);
  const terraces = terraceProgram(accessible, occupied, podiumRoofUse(config), true);
  return existing.filter(terrace => terrace.roof || Math.abs(terrace.y - top) >= .001)
    .concat(terraces.map(terrace => ({ ...terrace, y: top, roof: true, podiumRoof: true })));
}

function programPodiumRoof(result, deck, top, config, openings) {
  const towers = result.masses.filter(form => form.podium === 'layered');
  const footprint = form => shapePaths(form.terraceBands?.[0]?.shape ?? form);
  const bodies = union(result.podiums.filter(slab => !slab.band && !slab.bearingBridge && !slab.spansPassage
    && slab.y < top - .75 && slab.y + slab.height >= top - .41).flatMap(podiumFootprint));
  const interior = intersection(offset(deck, -1.8, .08), offset(bodies, -.16, .025)).flatMap(ringsOf);
  const usable = difference(interior, openings).flatMap(ringsOf);
  for (const tower of towers) {
    const base = footprint(tower);
    const neighbors = towers.flatMap(other => other === tower ? [] : footprint(other));
    const available = difference(usable, offset(union(neighbors), 2.25, .05)).flatMap(ringsOf);
    extendPodiumBase(tower, base, available, deck, config, podiumRoofUse(config));
  }
  const occupied = union(towers.flatMap(footprint));
  result.terraces = podiumRoofTerraces(result.terraces, deck, occupied, top, config);
}

function extendPodiumBase(form, base, available, deck, config, use) {
  const old = form.terraceBands ?? [];
  const bottom = old[0]?.shape ?? form;
  const spec = storeySlabSpec(form.storeySlabs);
  const storey = spec?.storey ?? podiumStoreyHeight(config);
  const depth = spec?.depth ?? 0;
  if ((old[0]?.upper ?? form.height) < storey - .001) return;
  if (bottom.roofPatches && Math.min(...bottom.roofPatches.flat(2).map(point => point.roof)) < storey + .25) return;
  const nearby = intersection(available, offset(base, 10.5, .08));
  const expanded = largestFootprint(boolean([...base, ...nearby.map(filletMassingCorners).filter(Boolean).flatMap(ringsOf)],
    [], Clipper.ClipType.ctUnion), areaOf(base) + 12);
  if (!expanded || areaOf(difference(base, ringsOf(expanded)).flatMap(ringsOf)) > .008) return;
  const wing = difference(ringsOf(expanded), base).flatMap(ringsOf);
  // This is a room extension with a shared wall and circulation, so only the added depth needs to fit here.
  if (!offset(wing, -1.08, .08).length || areaOf(intersection(wing, offset(base, .16)).flatMap(ringsOf)) < .45) return;
  const cap = spec ? coveringSlab(expanded, Math.min(spec.projection, .45), { ...form, slabBounds: deck }) : undefined;
  const shape = terraceShape(form, expanded, 0, storey - depth, null);
  const rest = old.slice(1);
  if ((old[0]?.upper ?? form.height) > storey + .001) {
    const patches = bottom.roofPatches?.map(patch => patch.map(ring => ring.map(point => ({ ...point }))));
    const higher = terraceShape(bottom, { outer: base[0], holes: base.slice(1) }, storey, bottom.height, null, patches);
    rest.unshift({ ...old[0], lower: storey, upper: old[0]?.upper ?? form.height, shape: higher });
  }
  const terraces = terraceProgram(cap ? ringsOf(cap) : ringsOf(expanded), base, use, true);
  form.terraceBands = [{ lower: 0, upper: storey, cap, shape, terraces }, ...rest];
  form.podiumExtension = true;
}


function contains(ring, x, z) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[j];
    if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}

export function pathOracle(partition) {
  const step = 10;
  const rows = new Map();
  const areas = Object.values(partition.paths).flat().map(rings => {
    const xs = rings[0].map(([x]) => x), zs = rings[0].map(([, z]) => z);
    const mapped = rings.map(ring => {
      const buckets = new Map();
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i], b = ring[j];
        if (a[1] === b[1]) continue;
        for (let row = Math.floor(Math.min(a[1], b[1]) / step); row <= Math.floor(Math.max(a[1], b[1]) / step); row++) {
          if (!buckets.has(row)) buckets.set(row, []);
          buckets.get(row).push([a, b]);
        }
      }
      return buckets;
    });
    return { mapped, rings: rings.map(path), bounds: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] };
  });
  for (const area of areas) {
    for (let row = Math.floor(area.bounds[1] / step); row <= Math.floor(area.bounds[3] / step); row++) {
      if (!rows.has(row)) rows.set(row, []);
      rows.get(row).push(area);
    }
  }
  const check = (x, z) => {
    const row = Math.floor(z / step);
    function within(buckets) {
      let inside = false;
      for (const [[ax, az], [bx, bz]] of buckets.get(row) ?? []) {
        if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside;
      }
      return inside;
    }
    return (rows.get(row) ?? []).some(({ mapped, bounds }) => x >= bounds[0] && x <= bounds[2]
      && within(mapped[0]) && !mapped.slice(1).some(within));
  };
  check.cutsFor = ({ box: [x0,z0,x1,z1] }, guides = []) => {
    const margin = .5;
    const bounds = path([[x0-margin,z0-margin],[x1+margin,z0-margin],[x1+margin,z1+margin],[x0-margin,z1+margin]]);
    const candidates = new Set();
    for (let row = Math.floor((z0-margin)/step); row <= Math.floor((z1+margin)/step); row++) {
      for (const area of rows.get(row) ?? []) if (area.bounds[0] <= x1+margin && area.bounds[2] >= x0-margin) candidates.add(area);
    }
    const drawn = [];
    for (const { a, b, width } of guides) {
      const radius = width / 2, length = Math.hypot(b.x-a.x,b.z-a.z);
      if (length < .1 || Math.max(a.x,b.x)+radius < x0-margin || Math.min(a.x,b.x)-radius > x1+margin
        || Math.max(a.z,b.z)+radius < z0-margin || Math.min(a.z,b.z)-radius > z1+margin) continue;
      const x = (b.z-a.z)/length*radius, z = (a.x-b.x)/length*radius;
      drawn.push(solidPath(path([[a.x+x,a.z+z],[a.x-x,a.z-z],[b.x-x,b.z-z],[b.x+x,b.z+z]])));
    }
    if (!candidates.size && !drawn.length) return [];
    return offset(intersection([...drawn,...[...candidates].flatMap(area => area.rings)], [bounds]).flatMap(ringsOf), .035);
  };
  return check;
}

export const mergeDefaults = { width: 9, clearance: 4.5, roofDepth: 3, landing: 3, surface: 'mapped' };

function frontage(forms, spacing = 4) {
  return forms.flatMap(form => form.polygon.flatMap((point, index) => {
    const end = form.polygon[(index + 1) % form.polygon.length];
    const steps = Math.max(1, Math.ceil(Math.hypot(end.x - point.x, end.z - point.z) / spacing));
    return Array.from({ length: steps }, (_, i) => ({
      x: point.x + (end.x - point.x) * i / steps,
      z: point.z + (end.z - point.z) * i / steps,
      form,
    }));
  }));
}

function bridgeRibbon(a, b, length, width) {
  const dx = (b.x - a.x) / length, dz = (b.z - a.z) / length;
  const half = width / 2;
  const at = (u, v) => [a.x + u * dx - v * dz, a.z + u * dz + v * dx];
  const ribbon = (start, end, inset = 0) =>
    path([at(start, -half + inset), at(end, -half + inset), at(end, half - inset), at(start, half - inset)]);
  function landing(station, side, footprint) {
    for (let depth = .5; depth <= width + .5; depth += .5) {
      const end = station + side * depth;
      const portal = ribbon(Math.min(end, end - side * .35), Math.max(end, end - side * .35));
      if (portal.some(point => Clipper.Clipper.PointInPolygon(point, footprint[0]) !== 1)) continue;
      if (!difference([portal], footprint).length) return end;
    }
    return null;
  }
  return { ribbon, landing };
}

function podiumBearingBridges(footprints, bearing, limits, passage, top, config, sample) {
  const width = minMassingWidth;
  const unbacked = footprints.map(footprint => difference(footprint, bearing).flatMap(ringsOf));
  if (unbacked.every(paths => areaOf(paths) < 1)) return [];
  const bases = footprints.flatMap((footprint, wing) => intersection(bearing, offset(footprint, width / 2)).flatMap(part => {
    const paths = ringsOf(part);
    if (areaOf(intersection(paths, footprint).flatMap(ringsOf)) < minMassingWidth ** 2) return [];
    // Locate the ends inside each podium body with room for the bridge width and its landing.
    const landings = offset(paths, -width / 2 - .22).filter(ring => Clipper.Clipper.Orientation(ring))
      .map(ring => ({ polygon: ring.map(xy) }));
    return landings.length ? [{ paths, wing, stations: frontage(landings, 1.8) }] : [];
  }));
  const openings = passage ? [passage.cut, ...(passage.branch ? [passage.branch.cut] : [])] : [];
  const bridges = [];
  for (const [i, one] of bases.entries()) for (const two of bases.slice(i + 1)) {
    if (one.wing === two.wing) continue;
    const extending = [...unbacked[one.wing], ...unbacked[two.wing]];
    if (areaOf(extending) < 1) continue;
    const pairs = [];
    for (const a of one.stations) for (const b of two.stations) {
      const run = Math.hypot(a.x - b.x, a.z - b.z);
      if (run >= width && run <= 9 + width + .5) pairs.push({ a, b, run });
    }
    pairs.sort((a, b) => a.run - b.run);
    for (const { a, b, run } of pairs.slice(0, 72)) {
      const { ribbon } = bridgeRibbon(a, b, run, width);
      const deck = [ribbon(0, run)];
      if (difference(deck, limits).length || bridges.some(bridge => intersection(deck, podiumFootprint(bridge)).length)) continue;
      if (bases.some(base => base !== one && base !== two && intersection(deck, base.paths).length)) continue;
      const gap = difference(deck, bearing);
      if (gap.length !== 1 || areaOf(ringsOf(gap[0])) > width * 9
        || areaOf(intersection(ringsOf(gap[0]), extending).flatMap(ringsOf)) < 1) continue;
      const ground = highestGround(gap, sample, config.grade, 1, config.highestTerrain);
      const opening = openings.length && intersection(deck, openings).length ? passage.ceiling : -Infinity;
      const y = Math.max(top - podiumStoreyHeight(config), ground + minPodiumHeadroom + podiumWalkLift, opening);
      if (top - y < .6) continue;
      const height = top - y;
      // Keep the landings inside both grounded bodies. The span meets the underside of the overhang.
      bridges.push({ x: config.x, z: config.z, y, height, color: config.color, tier: config.podiumTiers - 1,
        polygon: deck[0].map(point => ({ ...xy(point), roof: height })), holes: [], faceted: true, bearingBridge: true });
      break;
    }
  }
  return bridges;
}

function joinPodiumRoofs(deck, raised, limits, passage, top, config, sample) {
  const width = 2.5, thickness = .42, y = top-thickness;
  const roofs = boolean(deck,[],Clipper.ClipType.ctUnion).flatMap(part => {
    const paths = ringsOf(part);
    const landings = offset(paths,-width/2-.16).filter(ring => Clipper.Clipper.Orientation(ring));
    if (!landings.length) return [];
    return [{ paths, stations:frontage(landings.map(ring=>({polygon:ring.map(xy)})),1.55), occupied:intersection(paths,raised).length > 0 }];
  });
  const main = roofs.filter(roof=>roof.occupied);
  const openings = passage ? [passage.cut,...(passage.branch ? [passage.branch.cut] : [])] : [];
  const links = [];
  for (const roof of roofs.filter(roof=>!roof.occupied)) {
    const pairs = [];
    for (const other of main) for (const a of roof.stations) for (const b of other.stations) {
      const run = Math.hypot(a.x-b.x,a.z-b.z);
      if (run >= width && run <= 9.3) pairs.push({ a,b,run,other });
    }
    pairs.sort((a,b)=>a.run-b.run);
    for (const {a,b,run,other} of pairs.slice(0,100)) {
      const { ribbon } = bridgeRibbon(a,b,run,width);
      const span = [ribbon(0,run)];
      if (difference(span,limits).length || roofs.some(near => near!==roof && near!==other && intersection(span,near.paths).length)) continue;
      if (links.some(link=>intersection(span,podiumFootprint(link)).length)) continue;
      const gap = difference(span,deck);
      if (gap.length !== 1 || areaOf(ringsOf(gap[0])) > width*6.5 || y < highestGround(gap,sample,config.grade,1,config.highestTerrain)+minPodiumHeadroom+.12) continue;
      if (openings.length && intersection(span,openings).length && y < passage.ceiling) continue;
      links.push({ x:config.x,z:config.z,y,height:thickness,color:config.color,tier:config.podiumTiers-1, band:true,openDeck:true,podiumLink:true,
        polygon:span[0].map(point=>({...xy(point),roof:thickness})),holes:[],faceted:true });
      break;
    }
  }
  return links;
}

function buildingBridges({ masses: forms, podiums, passage }, limits, podiumTop, config, center, sample) {
  if (!limits.length) return [];
  const footprints = forms.map(form => [form.polygon, ...form.holes].map(toPath));
  const walls = union(footprints.flat());
  const cuts = passage ? [passage.cut, ...(passage.branch ? [passage.branch.cut] : [])] : [];
  const spec = storeySlabSpec(forms[0].storeySlabs);
  const { storey, depth } = spec ?? { storey: podiumStoreyHeight(config), depth: .24 };
  const storeysHigh = Math.ceil((minPodiumHeadroom + depth - .00001) / storey);
  const clearHeight = storeysHigh * storey - depth;
  const grade = podiumTop - podiumTotalHeight(config);
  const ledge = .18;
  const minimumWidth = minPodiumPassageWidth + 2 * ledge + .01;
  const preferredWidth = Math.min(7, Math.max(minimumWidth, config.podiumSpread * .9));
  const widths = preferredWidth === minimumWidth ? [minimumWidth] : [preferredWidth, minimumWidth];
  const stations = forms.map(form => frontage([form], 2.5));
  const candidates = [];
  const balconyAllowance = Math.max(...forms.map(form => form.balconyBounds ? form.storeySlabs.projection : 0));
  const maxGap = Math.max(9, preferredWidth * 2.1) + 2 * balconyAllowance;
  for (let i = 0; i < forms.length - 1; i++) for (let j = i + 1; j < forms.length; j++) {
    const nearby = [];
    for (const a of stations[i]) for (const b of stations[j]) {
      const length = Math.hypot(a.x - b.x, a.z - b.z);
      if (length >= 1.2 && length < maxGap) nearby.push({ a, b, length });
    }
    nearby.sort((a, b) => a.length - b.length);
    for (const pair of nearby.slice(0, balconyAllowance ? 72 : 48)) {
      const span = bridgeSpan(pair, widths[0], i, j) ?? (widths.length > 1 ? bridgeSpan(pair, widths[1], i, j) : null);
      if (span) { candidates.push(span); break; }
    }
  }
  if (!candidates.length) return [];
  const low = Math.min(...candidates.map(span => span.first)), high = Math.max(...candidates.map(span => span.last));
  const selected = [];
  const budget = Math.min(3, Math.max(Math.floor(forms.length / 3), 1 + Math.floor((high - low) / (storeysHigh + 1))));
  const available = candidates.flatMap(span => Array.from({ length: span.last - span.first + 1 }, (_, i) => ({ span, floor: span.first + i })));
  for (const target of [low, high, Math.round((low + high) / 2)].slice(0, budget)) {
    const options = available.filter(({ span, floor }) => !selected.some(previous => {
      if (Math.abs(floor - previous.floor) > storeysHigh) return false;
      return span === previous.span || intersection(previous.span.rings, span.rings).length;
    }));
    const score = ({ span, floor }) => Math.abs(floor - target) * 3
      + Number(selected.some(previous => previous.span === span)) * .8 + span.length * .045;
    options.sort((a, b) => score(a) - score(b));
    if (options.length) selected.push(options[0]);
  }
  const podiumCaps = podiums.filter(slab => Math.abs(slab.y + slab.height - podiumTop) < .001)
    .flatMap(slab => [slab.polygon, ...slab.holes].map(toPath));
  return selected.sort((a, b) => a.floor - b.floor).map(({ span, floor }) => {
    const bottom = podiumTop + floor * storey;
    const top = podiumTop + (floor + storeysHigh) * storey;
    const landings = span.ends.flatMap(index => footprints[index]);
    const caps = [floor, floor + storeysHigh].flatMap(level => {
      const deck = podiumTop + level * storey;
      const existing = level === 0 ? podiumCaps : span.ends.flatMap(index =>
        storeySlabMasks(forms[index], level * storey));
      // Round the exposed outline while the extension is joined to its landings.
      const joined = boolean([...span.rings, ...existing, ...landings], [], Clipper.ClipType.ctUnion);
      const boundary = joined.map(filletMassingCorners);
      const rounded = boundary.every((part, index) => part === joined[index]) ? span.rings
        : intersection(span.rings, boundary.filter(Boolean).flatMap(ringsOf)).flatMap(ringsOf);
      return difference(rounded, existing).map(part => solid(ringsOf(part), deck - depth, depth, true));
    });
    return { ...solid(span.body, bottom, clearHeight, false), width: span.width, floor, topFloor: floor + storeysHigh, caps };
  });

  function solid(rings, y, height, band) {
    const [polygon, ...holes] = rings.map(ring => ring.map(point => ({ ...xy(point), roof: height })));
    return { ...center, y, height, polygon, holes, color: forms[0].color, faceted: true, band };
  }

  function bridgeSpan({ a, b, length }, width, i, j) {
    const { ribbon, landing } = bridgeRibbon(a, b, length, width);
    const left = landing(0, -1, footprints[i]), right = landing(length, 1, footprints[j]);
    if (left === null || right === null) return null;

    // The full ribbon fits at both landings. Render only the gap between the existing façades.
    const band = [ribbon(left, right)];
    if (difference(band, limits).length) return null;
    if (footprints.some((footprint, index) => index !== i && index !== j && intersection(band, footprint).length)) return null;
    const gap = difference(band, walls);
    if (gap.length !== 1 || gap[0].holes.length) return null;
    const rings = ringsOf(gap[0]);
    if (areaOf(rings) < width * .75) return null;
    const body = difference([ribbon(left, right, ledge)], walls);
    if (body.length !== 1 || body[0].holes.length) return null;
    const ground = highestGround(gap, sample, grade, 1, config.highestTerrain);
    const passageLimit = cuts.length && intersection(rings, cuts).length ? passage.ceiling : -Infinity;
    const clearance = Math.max(ground + minPodiumHeadroom + podiumWalkLift, passageLimit);
    const first = Math.max(0, Math.ceil((clearance + depth - podiumTop - .00001) / storey));
    const roof = Math.min(bridgeRoof(forms[i], band), bridgeRoof(forms[j], band));
    const last = Math.floor((roof - podiumTop - .13) / storey) - storeysHigh;
    if (first > last) return null;
    return { rings, body: ringsOf(body[0]), width: width - 2 * ledge, first, last, length, ends: [i, j] };
  }
}

function preferredSlabSide(polygon, side) {
  if (Object.hasOwn(cardinalBearings, side)) return cardinalBearings[side];
  const direction = facadeOrientation(polygon);
  let longest = 0, normal;
  for (const [i, a] of polygon.entries()) {
    const b = polygon[(i + 1) % polygon.length];
    const dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz);
    if (length <= longest) continue;
    longest = length;
    normal = { x: direction * dz / length, z: -direction * dx / length };
  }
  return normal;
}

const slabShift = (depth, slabs) => depth * slabs.bias * .0065;

function slabFootprint(source, polygon, slabs, balconies, minimumWidth) {
  // Inset the source shape first so the wall setback can't reduce an existing fillet's radius.
  const solid = ringsOf(source);
  const bounds = ringsOf(polygon);
  const { projection } = storeySlabSpec(slabs);
  const allowance = balconies ? 0 : .35;
  if (projection <= allowance) return { polygon, storeySlabs: slabs };
  for (const depth of [projection, projection * .65]) {
    const setback = Math.max(0, depth - allowance);
    const inset = intersection(shiftFootprint(offset(solid, -setback, .04), slabs.direction, -slabShift(setback, slabs)), solid);
    if (inset.length === 1 && inset[0].holes.length === polygon.holes.length) {
      const rounded = filletMassingCorners(inset[0]);
      if (rounded && usableFootprint(rounded, minimumWidth)) {
        return { polygon: rounded, bounds: balconies ? bounds : undefined, storeySlabs: { ...slabs, projection: depth } };
      }
    }
  }
  return { polygon, storeySlabs: { ...slabs, projection: Math.min(projection, .24) } };
}

const shapePaths = ({ polygon, holes }) => [polygon, ...holes].map(toPath);

const skyPrograms = ['garden', 'pool', 'spa', 'gym'];

function atriumRoom(shape, deck) {
  const basis = axes(deck[0], shape, 0);
  const usable = offset(deck, -.9, .1);
  if (!usable.length) return;
  const [u0, u1, v0, v1] = localBounds(usable, basis);
  const span = u1 - u0, depth = v1 - v0;
  const sizes = [.94, .78, .62, .46].flatMap(u => [.94, .78, .62, .46].map(v => [span * u, depth * v]))
    .filter(([w, d]) => Math.min(w, d) >= 5.8 && w * d >= 43)
    .sort((a, b) => b[0] * b[1] - a[0] * a[1]);
  for (const [width, length] of sizes) {
    for (const [u, v] of [[.5, .5], [.33, .5], [.67, .5], [.5, .33], [.5, .67], [.33, .33], [.67, .67], [.33, .67], [.67, .33]]) {
      const x = u0 + width / 2 + (span - width) * u;
      const z = v0 + length / 2 + (depth - length) * v;
      const at = (a, b) => basis.world(x + a, z + b);
      const room = solidPath(path([at(-width / 2, -length / 2), at(width / 2, -length / 2), at(width / 2, length / 2), at(-width / 2, length / 2)]));
      if (areaOf(difference([room], usable).flatMap(ringsOf)) < .003) return { at, width, depth: length };
    }
  }
}

function atriumEdges(rings, spacing) {
  return rings.flatMap(ring => {
    const ends = ring.map(xy);
    const edges = ends.map((a, i) => {
      const b = ends[(i + 1) % ends.length];
      return { a, b, length: Math.hypot(b.x - a.x, b.z - a.z) };
    });
    const perimeter = edges.reduce((sum, edge) => sum + edge.length, 0);
    const count = Math.max(4, Math.ceil(perimeter / spacing));
    let edge = 0, travelled = 0;
    return Array.from({ length: count }, (_, i) => {
      const distance = (i + .22) * perimeter / count;
      while (edge < edges.length - 1 && distance > travelled + edges[edge].length) travelled += edges[edge++].length;
      const { a, b, length } = edges[edge];
      const t = (distance - travelled) / length;
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    });
  });
}

function atriumBand(form, bands, storey, position, bridges) {
  const target = form.height * position;
  const candidates = [];
  for (const [index, band] of bands.entries()) {
    const { lower, shape } = band;
    const lowestRoof = lower + Math.min(...(shape.roofPatches?.flat(2) ?? shape.wallRings.flat()).map(point => point.roof));
    for (let start = Math.max(2, Math.ceil(lower / storey + 1)); (start + 2) * storey <= lowestRoof; start++) {
      const bottom = start * storey;
      for (const levels of [2, 1]) {
        const top = bottom + levels * storey;
        if (top + storey > lowestRoof + .03) continue;
        const obstructed = bridges.some(bridge => bridge.y < form.y + top && bridge.y + bridge.height > form.y + bottom
          && intersection(shapePaths(bridge), shapePaths(shape)).length);
        if (!obstructed) candidates.push({ index, band, bottom, top, rank: Math.abs(bottom - target) + (2 - levels) * storey * 2 });
      }
    }
  }
  candidates.sort((a, b) => a.rank - b.rank);
  const rooms = new Map();
  for (const candidate of candidates) {
    const { index, band: { shape } } = candidate;
    const deck = shapePaths(shape);
    if (!rooms.has(index)) rooms.set(index, atriumRoom(shape, deck));
    const room = rooms.get(index);
    if (room) return { ...candidate, deck, room };
  }
}

export function addSkyAtriums(platform, config, cell) {
  const choice = config.atrium ?? fillDefaults.atrium;
  if (choice === 'none') return platform;
  const parcelNumber = Number(cell.id?.match(/Parcel_(\d+)/)?.[1]) || 0;
  const matching = platform.masses.map((form, index) => {
    if (!form.wallRings?.length || form.storeySlabs?.profile === 'row' || form.height < 11) return form;
    const storey = storeySlabSpec(form.storeySlabs)?.storey ?? podiumStoreyHeight(config);
    const bands = form.terraceBands ?? [{ lower: 0, upper: form.height, shape: form }];
    const shift = ((parcelNumber * 19 + index * 7) % 11) / 10;
    const cut = atriumBand(form, bands, storey, .26 + shift * .32, platform.bridges ?? []);
    if (!cut) return form;
    const { band, bottom, top, deck, room } = cut;
    const { shape, lower } = band;
    const depth = Math.max(.42, storeySlabSpec(form.storeySlabs)?.depth ?? 0);
    const floor = form.y + bottom, upperFloor = form.y + top, ceiling = upperFloor - depth;
    const program = skyPrograms.includes(choice) ? choice : skyPrograms[(parcelNumber + index) % skyPrograms.length];
    const cutHeight = top - lower;
    const flatHeight = bottom - lower - depth;
    const lowerWall = point => ({ ...point, roof: flatHeight });
    const upperWall = point => ({ ...point, base: 0, roof: (point.roof ?? shape.height) - cutHeight });
    const lowerShape = { ...shape, height: flatHeight, block: false, roofAt: () => flatHeight, roofPatches: undefined,
      polygon: shape.polygon.map(lowerWall), holes: shape.holes.map(ring => ring.map(lowerWall)),
      wallRings: shape.wallRings.map(ring => ring.map(lowerWall)) };
    const upperShape = { ...shape, y: upperFloor, height: shape.height - cutHeight, block: false, atriumSupported: true,
      polygon: shape.polygon.map(upperWall), holes: shape.holes.map(ring => ring.map(upperWall)),
      wallRings: shape.wallRings.map(ring => ring.map(upperWall)),
      roofAt: point => (shape.roofAt?.(point) ?? shape.height) - cutHeight,
      roofPatches: shape.roofPatches?.map(patch => patch.map(ring => ring.map(upperWall))) };
    const posts = atriumEdges(offset(deck, -.89, .12), 7.8).map(({ x, z }) =>
      ({ x, z, y: floor - .025, top: ceiling + .025, cap: .31, angle: 0, straight: true, spanSupport: true }));
    const coreHalf = Math.min(1.32, room.width * .16);
    const back = room.depth / 2;
    const coreDepth = Math.min(2.8, room.depth * .29);
    const coreY = floor - .025, coreHeight = ceiling + .025 - coreY;
    const coreOutline = [room.at(-coreHalf, back - coreDepth), room.at(coreHalf, back - coreDepth),
      room.at(coreHalf, back), room.at(-coreHalf, back)];
    const core = { x: shape.x, z: shape.z, y: coreY, height: coreHeight, band: true, holes: [], atriumSupported: true,
      polygon: solidPath(path(coreOutline)).map(point => ({ ...xy(point), roof: coreHeight })) };
    const atrium = { program, floor, ceiling, upperFloor, room, core, posts, deck,
      enclosure: offset(deck, -.22, .075), plates: [{ top: floor, depth, paths: deck }, { top: upperFloor, depth, paths: deck }] };
    return { ...form, atrium, terraceBands: [
      ...bands.slice(0, cut.index), { lower, upper: bottom, shape: lowerShape },
      { ...band, lower: top, shape: upperShape },
      ...bands.slice(cut.index + 1).map(above => ({ ...above, shape: { ...above.shape, atriumSupported: true } })),
    ] };
  });
  return { ...platform, masses: matching };
}

function terraceRoof(form, config, baseAt) {
  const { residentialTerraceSide, residentialTerraceUse } = config;
  const spec = storeySlabSpec(form.storeySlabs);
  const { storey, projection, depth } = spec ?? { storey:podiumStoreyHeight(config), projection:0, depth:0 };
  const low = Math.min(...form.roofPatches.flat(2).map(point => point.roof));
  if (form.height - low < storey * .9) return;

  const [outer, ...holes] = shapePaths(form);
  const minimumArea = Math.max(12, areaOf([outer, ...holes]) * .12);
  const facing = cardinalBearings[residentialTerraceSide];
  const bands = [];
  let current = { outer, holes }, lower = 0;
  const first = Math.max(storey, Math.ceil(low / storey) * storey);
  for (let upper = first; upper + storey * .55 <= form.height; upper += storey) {
    const occupied = ringsOf(current);
    const above = roofSection(form.roofPatches, upper + storey * .65);
    const inward = facing && shiftFootprint(occupied, facing, -1.4);
    const clipped = intersection(above, occupied);
    const candidates = inward ? intersection(clipped.flatMap(ringsOf), inward) : clipped;
    const next = roundUsableFootprint(candidates, minimumArea);
    if (!next) break;

    const terraces = terraceProgram(occupied, ringsOf(next), residentialTerraceUse, true);
    if (!terraces.length) continue;
    const cap = spec ? coveringSlab(current, projection, form) : undefined;
    bands.push({ lower, upper, cap, terraces, shape: terraceShape(form, current, lower, upper - depth, baseAt) });
    current = next;
    lower = upper;
  }
  if (!bands.length) return;

  const top = Math.min(form.height, lower + storey);
  const cap = spec ? coveringSlab(current, projection, form) : undefined;
  bands.push({ lower, upper: top, cap, shape: terraceShape(form, current, lower, top - depth, baseAt) });
  form.terraceBands = bands;
  form.height = top;
}

const roofClearance = .04;

function finishSlabRoof(form, clipRoof, use, baseAt) {
  const bands = form.terraceBands ?? [];
  const last = bands.at(-1);
  if (last?.cap || ['row', 'detached'].includes(form.storeySlabs.profile)) return;
  const shape = last?.shape ?? form;
  const { storey, projection, depth } = storeySlabSpec(form.storeySlabs);
  const lowest = Math.min(...shape.roofPatches.flat(2).map(point => point.roof));
  const firstConflict = Math.max(storey, Math.ceil((lowest - roofClearance) / storey) * storey);
  if (firstConflict > shape.height - .12) return;

  // Replace a partially intersected floor with a full slab, then seat a smaller crown on it if it fits.
  const lower = last?.lower ?? 0;
  const upper = lower + firstConflict;
  const [outer, ...holes] = shapePaths(shape);
  const footprint = { outer, holes };
  const cap = coveringSlab(footprint, projection, form);
  const area = areaOf([outer, ...holes]);
  const section = roofSection(shape.roofPatches, firstConflict + Math.max(2.4, storey * .68));
  const usable = intersection(section, offset([outer, ...holes], -.055));
  const crown = roundUsableFootprint(usable, Math.max(12, area * .12));
  const crownPatches = crown && areaOf(ringsOf(crown)) <= area * .92
    ? clipRoof(crown).map(part => ringsOf(part).map(ring => ring.map(xy))) : [];

  const band = { lower, upper, cap, shape: terraceShape(form, footprint, lower, upper - depth, baseAt) };
  form.terraceBands = [...bands.slice(0, -1), band];
  form.height = upper;
  if (!crownPatches.length) return;

  const top = Math.max(...crownPatches.flat(2).map(form.roofAt));
  const crownShape = terraceShape(form, crown, upper, top, baseAt, crownPatches);
  band.terraces = terraceProgram(ringsOf(footprint), ringsOf(crown), use, true);
  form.terraceBands.push({ lower: upper, upper: top, shape: crownShape });
  form.height = top;
}

function roundUsableFootprint(parts, minimumArea) {
  const main = largestFootprint(parts, minimumArea);
  const rounded = main && filletMassingCorners(main);
  return rounded && areaOf(ringsOf(rounded)) >= minimumArea && hasModuleSpace(ringsOf(rounded), minMassingWidth) ? rounded : null;
}

function coveringSlab(footprint, projection, form) {
  const paths = ringsOf(footprint);
  const projected = projectedSlab(footprint, projection, form.storeySlabs, form.slabBounds);
  return projected && areaOf(difference(paths, ringsOf(projected)).flatMap(ringsOf)) < .002 ? projected : footprint;
}

function terraceShape(form, footprint, lower, upper, baseAt, roofPatches) {
  const [polygon, ...holes] = ringsOf(footprint).map(ring => ring.map(xy));
  const height = upper - lower;
  const followsGround = lower === 0 && !!baseAt;
  const wallRings = roofWallRings([polygon, ...holes], roofPatches ?? [], followsGround);
  const roofAt = roofPatches ? point => form.roofAt(point) - lower : () => height;
  for (const point of wallRings.flat()) {
    point.roof = roofAt(point);
    if (followsGround) point.base = baseAt(point);
  }
  for (const point of roofPatches?.flat(2) ?? []) point.roof = roofAt(point);
  return { x: form.x, y: form.y + lower, z: form.z, polygon, holes, wallRings, roofAt, roofPatches, height,
    color: form.color, faceted: form.faceted };
}

function roofSlab(shape, depth) {
  const wallRings = shape.wallRings.map(ring => ring.map(point => ({ ...point, base: point.roof, roof: point.roof + depth })));
  const basePatches = shape.roofPatches ?? [shape.wallRings];
  const roofPatches = basePatches.map(patch =>
    patch.map(ring => ring.map(point => ({ ...point, roof: point.roof + depth }))));
  return { x: shape.x, y: shape.y, z: shape.z, polygon: shape.polygon, holes: shape.holes, wallRings, basePatches, roofPatches,
    faceted: true, height: shape.height + depth };
}

function terraceMidrise(form, clipRoof, config, baseAt) {
  const { residentialTerraceSide: side, residentialTerraceUse } = config;
  const spec = storeySlabSpec(form.storeySlabs);
  const { storey, projection, depth } = spec ?? { storey:podiumStoreyHeight(config), projection:0, depth:0 };
  const footprint = { outer: toPath(form.polygon), holes: form.holes.map(toPath) };
  const orientation = facadeOrientation(form.polygon);
  const direction = form.storeySlabs?.direction;
  const facing = Object.hasOwn(cardinalBearings, side) ? cardinalBearings[side] : null;
  const axes = facing ? [{ x: form.x, z: form.z, dx: -facing.x, dz: -facing.z }] : form.polygon.map((a, i) => {
    const b = form.polygon[(i + 1) % form.polygon.length];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const preference = direction ? orientation * ((b.z - a.z) * direction.x - (b.x - a.x) * direction.z) : 0;
    const [start, end] = form.roofAt(a) > form.roofAt(b) ? [b, a] : [a, b];
    return { ...start, dx: (end.x - start.x) / length, dz: (end.z - start.z) / length, length, score: length + .35 * preference };
  }).filter(edge => edge.length >= 5).sort((a, b) => b.score - a.score).slice(0, 6);
  let selected;
  for (const { x, z, dx, dz, length } of axes) {
    const basis = {
      local: point => [(point.x - x) * dx + (point.z - z) * dz, -(point.x - x) * dz + (point.z - z) * dx],
      world: (u, v) => [x + u * dx - v * dz, z + u * dz + v * dx],
    };
    const [u0, u1, v0, v1] = localBounds(ringsOf(footprint), basis);
    const bands = [];
    const interval = Math.max(1, Math.ceil((form.height / storey - 1) / 6));
    const span = length ?? u1 - u0;
    const start = facing ? u0 : 0;
    const step = Math.min(2.8, Math.max(1.1, span * .085));
    let current = footprint, patches = form.roofPatches;
    let lower = 0, cut = u0;
    for (let upper = interval * storey; upper < form.height; upper += interval * storey) {
      if (patches.flat(2).some(point => form.roofAt(point) < upper + .24)) break;
      const nextCut = Math.max(start, cut) + step;
      if (nextCut > start + span * .61) break;
      const mask = path([[nextCut, v0 - 2], [u1 + 2, v0 - 2], [u1 + 2, v1 + 2], [nextCut, v1 + 2]].map(([u, v]) => basis.world(u, v)));
      const [clipped, extra] = intersection(ringsOf(current), [mask]);
      const next = clipped && filletMassingCorners(clipped);
      if (!next || extra || !usableFootprint(next, minMassingWidth) || areaOf(ringsOf(current)) - areaOf(ringsOf(next)) < 1) break;
      const nextPatches = clipRoof(next).map(part => ringsOf(part).map(ring => ring.map(xy)));
      if (!nextPatches.length) break;
      const cap = spec ? coveringSlab(current, projection, form) : undefined;
      bands.push({ lower, upper, cap, shape: terraceShape(form, current, lower, upper - depth, baseAt) });
      current = next;
      patches = nextPatches;
      lower = upper;
      cut = nextCut;
    }
    if (!bands.length || bands.length <= (selected?.bands.length ?? 1) - 1) continue;
    const top = Math.max(...patches.flat(2).map(form.roofAt));
    bands.push({ lower, upper: top, shape: terraceShape(form, current, lower, top, baseAt, patches) });
    selected = { bands, axis: { x: dx, z: dz }, top };
    if (bands.length >= 5) break;
  }
  if (!selected) return;
  form.terraceBands = selected.bands;
  form.terraceAxis = selected.axis;
  form.height = selected.top;
  for (let i = 0; i < selected.bands.length - 1; i++) {
    const band = selected.bands[i];
    band.terraces = terraceProgram(shapePaths(band.shape), shapePaths(selected.bands[i + 1].shape), residentialTerraceUse);
  }
}

function terraceProgram(deck, occupied, use, broad = false) {
  return difference(deck, occupied).filter(part => {
    const paths = ringsOf(part);
    return areaOf(paths) >= (broad ? 8 : 5) && areaOf(offset(paths, broad ? -1 : -.65, .08)) > .45;
  }).map(part => {
    const paths = ringsOf(part);
    const area = areaOf(paths);
    const [x0, z0, x1, z1] = pathBounds(part.outer).map(value => value / scale);
    const basis = axes(part.outer, { x: (x0 + x1) / 2, z: (z0 + z1) / 2 }, 0);
    const seating = largestFootprint(boolean(offset(paths, -1.05, .08), [], Clipper.ClipType.ctUnion), 3);
    let bench, longest = 1;
    for (const [i, a] of (seating?.outer ?? []).entries()) {
      const b = seating.outer[(i + 1) % seating.outer.length];
      const length = Math.hypot(b.X - a.X, b.Y - a.Y) / scale;
      if (length <= longest) continue;
      longest = length;
      bench = { ...xy({ X: (a.X + b.X) / 2, Y: (a.Y + b.Y) / 2 }),
        kind: 'bench', radius: .85, turn: Math.atan2(b.Y - a.Y, b.X - a.X) };
    }
    const seatingClearance = bench ? [path(Array.from({ length: 12 }, (_, i) => {
      const angle = i * Math.PI / 6;
      return [bench.x + 1.5 * Math.cos(angle), bench.z + 1.5 * Math.sin(angle)];
    }))] : [];
    const room = use === 'paved' ? [] : difference(offset(paths, -podiumBorderWidth, .08), seatingClearance).flatMap(ringsOf);
    const planted = room.length ? terracePlanting(room, area, basis, occupied) : [];
    const patios = terraceTables(paths, planted.flatMap(ringsOf), seatingClearance, area, basis);
    return { rings: paths.map(ring => ring.map(xy)), beds: planted.map(bed => ringsOf(bed).map(ring => ring.map(xy))),
      features: bench ? [bench, ...patios] : patios };
  });
}

function terracePlanting(room, area, basis, occupied) {
  const target = Math.min(area * .30, areaOf(room) * .72);
  if (target < 2) return [];
  const [left, right, near, far] = localBounds(room, basis);
  const [, , wallNear, wallFar] = localBounds(occupied, basis);
  // Place the bed on the side away from the building so the paved side can serve as the approach.
  const outward = !occupied.length || wallNear + wallFar >= near + far ? -1 : 1;
  const edge = outward < 0 ? near - .1 : far + .1;
  const strip = depth => {
    const cut = edge - outward * depth;
    const ring = solidPath(path([[left - .1, edge], [right + .1, edge], [right + .1, cut], [left - .1, cut]]
      .map(([u, v]) => basis.world(u, v))));
    return intersection(room, [ring]).flatMap(ringsOf);
  };
  const reach = locateCut(.01, far - near + .2, target, depth => areaOf(strip(depth)), .12);
  return boolean(roundFootprint(strip(reach), .42), [], Clipper.ClipType.ctUnion)
    .filter(bed => areaOf(ringsOf(bed)) >= 2 && areaOf(offset(ringsOf(bed), -.36)) > .25);
}

function terraceTables(paths, planted, bench, area, basis) {
  if (area < 24) return [];
  const seating = difference(offset(paths, -2.12, .08), [...offset(planted, 2.05, .08), ...offset(bench, 1.35, .08)]);
  const limit = Math.min(7, Math.ceil(area / 42));
  const tables = [];
  const [x0, z0] = basis.world(0, 0), [x1, z1] = basis.world(1, 0);
  const turn = Math.atan2(z1 - z0, x1 - x0);
  for (const part of seating.sort((a, b) => areaOf(ringsOf(b)) - areaOf(ringsOf(a)))) {
    const [left, right, near, far] = localBounds(ringsOf(part), basis);
    const fraction = v => v % 1;
    for (let i = 1; i <= 64 && tables.length < limit; i++) {
      const [x, z] = basis.world(left + (right - left) * fraction(i * .618), near + (far - near) * fraction(i * .414));
      const [point] = path([[x, z]]);
      if (Clipper.Clipper.PointInPolygon(point, part.outer) !== 1 ||
          part.holes.some(hole => Clipper.Clipper.PointInPolygon(point, hole)) ||
          tables.some(table => Math.hypot(table.x - x, table.z - z) < 4.9)) continue;
      tables.push({ kind: 'patioTable', x, z, radius: .60, turn: turn + (i % 3 - 1) * .17, shade: tables.length % 2 === 0 });
    }
  }
  return tables;
}

function projectedSlab(section, projection, slabs, bounds) {
  const outer = offset([section.outer], projection, .045);
  const projected = shiftFootprint(outer, slabs.direction, slabShift(projection, slabs));
  const parts = intersection(projected, bounds ?? projected);
  // Use the original openings so that projection follows the outer facade and preserves the courtyard.
  const plate = largestFootprint(difference(parts.flatMap(ringsOf), section.holes.map(solidPath)), .5);
  return plate && filletMassingCorners(plate);
}

function largestFootprint(parts, minimumArea) {
  let best, maximum = minimumArea;
  for (const part of parts) {
    const area = areaOf(ringsOf(part));
    if (area <= maximum) continue;
    best = part;
    maximum = area;
  }
  return best;
}

function aboveSlabHeight(ring, level) {
  return toPath(ring.flatMap((point, i) => {
    const next = ring[(i + 1) % ring.length];
    const a = point.roof - level, b = next.roof - level;
    const result = a >= 0 ? [point] : [];
    if (a * b < 0) {
      const t = a / (a - b);
      result.push({ x: point.x + (next.x - point.x) * t, z: point.z + (next.z - point.z) * t });
    }
    return result;
  }));
}

function roofSection(patches, level) {
  return union(patches.flatMap(patch => patch.map(ring => aboveSlabHeight(ring, level)))
    .filter(ring => ring.length >= 3 && Clipper.Clipper.Area(ring)));
}

const plateCache = new WeakMap();
export function storeySlabPlates(form) {
  if (plateCache.has(form)) return plateCache.get(form);
  const plates = [];
  const spec = storeySlabSpec(form.storeySlabs);
  if (!spec) return plates;
  const { storey, projection, depth } = spec;
  for (const { shape, upper, cap } of form.terraceBands ?? [{ shape: form }]) {
    const footprint = { outer: toPath(shape.polygon), holes: shape.holes.map(toPath) };
    const lowest = Math.min(...(shape.roofPatches?.flat(2) ?? shape.polygon).map(point => point.roof));
    const clearHeight = Math.min(shape.height - .12, lowest - roofClearance);
    if (clearHeight >= storey) {
      const plate = cap ?? projectedSlab(footprint, projection, form.storeySlabs, form.slabBounds);
      if (plate) {
        const paths = ringsOf(plate);
        for (let floor = 1; floor * storey <= clearHeight; floor++) plates.push({ top: shape.y + floor * storey, depth, paths });
      }
    }
    if (cap) plates.push({ top: form.y + upper, depth, paths: ringsOf(cap) });
  }
  plateCache.set(form, plates);
  return plates;
}

const parcelSlabCache = new WeakMap();

export function parcelSlabs(platform) {
  if (parcelSlabCache.has(platform)) return parcelSlabCache.get(platform);
  const podiums = [];
  const plates = (platform.masses ?? []).flatMap(storeySlabPlates);
  for (const mass of platform.masses ?? []) if (mass.atrium) plates.push(...mass.atrium.plates);
  for (const slab of platform.podiums) {
    const flat = (slab.band || slab.bearingBridge) && (slab.wallRings ?? [slab.polygon, ...slab.holes]).every(ring =>
      ring.every(point => Math.abs(point.base ?? 0) < .0001 && Math.abs(point.roof - slab.height) < .0001));
    if (flat) plates.push({ top: slab.y + slab.height, depth: slab.height, paths: podiumFootprint(slab), podium: true });
    else podiums.push(slab);
  }
  for (const bridge of platform.bridges ?? []) for (const slab of bridge.caps) {
    plates.push({ top: slab.y + slab.height, depth: slab.height, paths: podiumFootprint(slab) });
  }
  const limits = platform.envelope?.length ? platform.envelope.map(toPath) : [];
  const result = { podiums, plates: joinSlabPlates(plates, limits) };
  parcelSlabCache.set(platform, result);
  return result;
}

function joinSlabPlates(plates, limits) {
  const radius = .45;
  return [...Map.groupBy(plates, plate => Math.round(plate.top * scale)).values()].flatMap(level => {
    if (level.length === 1) return level;
    const joined = boolean(level.flatMap(plate => plate.paths), [], Clipper.ClipType.ctUnion);
    return joined.flatMap(part => {
      const paths = ringsOf(part);
      const contributors = level.filter(plate => areaOf(intersection(plate.paths, paths).flatMap(ringsOf)) > 0);
      // Integer clipping can leave a sliver with no measurable overlap with any source plate.
      if (!contributors.length) return [];
      if (contributors.length === 1) return [{ ...contributors[0], paths }];

      // Fill shallow recesses only where two slab edges come together.
      const neighbors = contributors.map(plate => offset(plate.paths, radius, .008));
      const seams = neighbors.flatMap((near, i) => neighbors.slice(i + 1).flatMap(other => intersection(near, other).flatMap(ringsOf)));
      const closed = offset(offset(paths, radius, .008), -radius, .008);
      const separate = joined.filter(other => other !== part).flatMap(ringsOf);
      const openEdges = difference(closed, [part.outer, ...offset(separate, .018, .004)]).flatMap(ringsOf);
      const repairs = intersection(openEdges, union(seams)).flatMap(ringsOf);
      const additions = limits.length ? intersection(repairs, limits).flatMap(ringsOf) : repairs;
      const outline = largestFootprint(boolean([...paths, ...additions], [], Clipper.ClipType.ctUnion), 0) ?? part;
      const top = contributors[0].top;
      const podium = contributors.every(plate => plate.podium);

      // Joined top surfaces share a single perimeter even when one plate is thicker.
      const depths = [...new Set(contributors.map(plate => Math.round(plate.depth * scale)))].sort((a, b) => a - b);
      return depths.flatMap((depth, i) => {
        const above = depths[i - 1] ?? 0;
        const sections = i ? intersection(paths, union(contributors.filter(plate => Math.round(plate.depth * scale) >= depth)
          .flatMap(plate => plate.paths))) : [outline];
        return sections.map(section => ({ top: top - above / scale, depth: (depth - above) / scale, paths: ringsOf(section), podium }));
      });
    });
  });
}

function storeySlabMasks(form, level) {
  return storeySlabPlates(form).find(plate => Math.abs(plate.top - form.y - level) < .00001)?.paths ?? [];
}

function bridgeRoof(form, band) {
  let roof = form.height;
  for (const patch of form.roofPatches) for (const part of intersection(band, patch.map(toPath))) {
    roof = Math.min(roof, ...ringsOf(part).flat().map(point => form.roofAt(xy(point))));
  }
  const contact = form.terraceBands && intersection(band, [form.polygon, ...form.holes].map(toPath)).flatMap(ringsOf);
  if (contact?.length) for (const level of form.terraceBands.slice(1)) {
    if (areaOf(difference(contact, [level.shape.polygon, ...level.shape.holes].map(toPath)).flatMap(ringsOf)) > .015) {
      roof = Math.min(roof, level.lower);
      break;
    }
  }
  return form.y + roof;
}

function highestGround(parts, sample, fallback, step, highestTerrain) {
  const exact = highestTerrain?.(parts.flatMap(ringsOf));
  if (Number.isFinite(exact)) return exact;
  let highest = -Infinity;
  for (const part of parts) {
    const edges = ringsOf(part).flat();
    const xs = edges.map(p => p.X / scale), zs = edges.map(p => p.Y / scale);
    for (const p of edges) highest = Math.max(highest, sample(p.X / scale, p.Y / scale, fallback));
    for (let x = Math.min(...xs); x < Math.max(...xs); x += step) {
      for (let z = Math.min(...zs); z < Math.max(...zs); z += step) {
        const point = { X: Math.round(x * scale), Y: Math.round(z * scale) };
        if (Clipper.Clipper.PointInPolygon(point, part.outer) === 0
          || part.holes.some(hole => Clipper.Clipper.PointInPolygon(point, hole) === 1)) continue;
        highest = Math.max(highest, sample(x, z, fallback));
      }
    }
  }
  return highest;
}

const outerRing = ring => ring.map(point => [point.x, point.z]);

export function mergeAcrossPath(formsA, formsB, config, onPath, grade) {
  if (!formsA?.length || !formsB?.length) return { error: 'Populate both cells to join their forms.' };
  const from = frontage(formsA), to = frontage(formsB);
  const pairs = [];
  for (const a of from) for (const b of to) {
    const distance = Math.hypot(a.x - b.x, a.z - b.z);
    if (distance > 1 && distance < 70) pairs.push({ a, b, distance });
  }
  pairs.sort((a, b) => a.distance - b.distance);
  let encounteredPath = false;
  const roofY = ({ form, x, z }) => form.y + (form.roofAt?.({ x, z }) ?? Math.min(...form.polygon.map(point => point.roof)));
  for (const { a, b, distance } of pairs.slice(0, 260)) {
    const dx = (b.x - a.x) / distance, dz = (b.z - a.z) / distance;
    const steps = Math.max(3, Math.ceil(distance / .9));
    const ground = [];
    let crossing = 0;
    for (let i = 1; i < steps; i++) {
      const x = a.x + (b.x - a.x) * i / steps, z = a.z + (b.z - a.z) * i / steps;
      for (const side of [0, -.35, .35]) {
        const px = x - dz * side * config.width, pz = z + dx * side * config.width;
        if (onPath(px, pz)) {
          if (side === 0) crossing++;
          ground.push(grade(px, pz));
        }
      }
    }
    if (crossing < Math.max(1, Math.floor(steps * .22))) continue;
    encounteredPath = true;
    const pathY = Math.max(...ground);
    const podium = [a.form, b.form].some(form => ['layered', 'lifted'].includes(form.podium));
    const level = (config.surface ?? 'mapped') !== 'mapped' || podium ? Math.max(a.form.y, b.form.y) : -Infinity;
    const y = Math.max(pathY + config.clearance, level);
    if (y + config.roofDepth > Math.min(roofY(a), roofY(b)) + .1) continue;
    const doesLand = (form, x, z) => contains(outerRing(form.polygon), x, z)
      && !form.holes.some(hole => contains(outerRing(hole), x, z));
    const aInset = { x: a.x - dx * config.landing, z: a.z - dz * config.landing };
    const bInset = { x: b.x + dx * config.landing, z: b.z + dz * config.landing };
    if (!doesLand(a.form, aInset.x, aInset.z) || !doesLand(b.form, bInset.x, bInset.z)) continue;
    if (y + config.roofDepth > Math.min(roofY({ ...aInset, form: a.form }), roofY({ ...bInset, form: b.form })) + .1) continue;

    const theta = Math.atan2(dz, dx);
    const radius = config.width / 2;
    const faceted = a.form.faceted && b.form.faceted;
    const block = a.form.block && b.form.block;
    let polygon;
    if (block) {
      polygon = [[aInset, -1], [bInset, -1], [bInset, 1], [aInset, 1]].map(([point, side]) =>
        ({ x: point.x - side * dz * radius, z: point.z + side * dx * radius, roof: config.roofDepth }));
    } else {
      const segments = faceted ? 5 : 12;
      polygon = [];
      for (const [point, start] of [[bInset, theta - Math.PI / 2], [aInset, theta + Math.PI / 2]]) {
        for (let index = 0; index <= segments; index++) {
          const angle = start + Math.PI * index / segments;
          polygon.push({ x: point.x + Math.cos(angle) * radius, z: point.z + Math.sin(angle) * radius, roof: config.roofDepth });
        }
      }
    }
    if ([a.form, b.form].some(form => form.terraceBands && y + config.roofDepth > bridgeRoof(form, [solidPath(toPath(polygon))]) + .001)) continue;
    return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, y, polygon, holes: [], distance, clearance: y - pathY, color: a.form.color, faceted, block };
  }
  return { error: encounteredPath
    ? 'The span needs room to land and roofs above the passage. Try lower clearance, less overlap, or taller forms.'
    : 'Choose two nearby cells on opposite sides of a mapped path.' };
}
