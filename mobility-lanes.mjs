import { walkwayMesh } from './park-landscape.mjs';

export const mobilityDefaults = { enabled: true, width: 3.6 };
export const mobilityPaint = { lane: '#386168', marking: '#d4e4cf' };

function stations(track) {
  const points = [{ x: track[0][0], z: track[0][1] }];
  for (let i = 1; i < track.length; i++) {
    const [x, z] = track[i - 1];
    const dx = track[i][0] - x, dz = track[i][1] - z;
    const count = Math.ceil(Math.hypot(dx, dz) / 1.6);
    for (let j = 1; j <= count; j++) points.push({ x: x + dx * j / count, z: z + dz * j / count });
  }
  return points;
}

export function buildMobilityLanes(tracks, width, deckHeight) {
  const lanes = [], ridingTracks = [];
  const surfaces = ['lane', 'marking'].map(kind => ({ kind, positions: [], indices: [] }));
  function append(surface, mesh) {
    const offset = surface.positions.length / 3;
    for (const coordinate of mesh.positions) surface.positions.push(coordinate);
    for (const index of mesh.indices) surface.indices.push(index + offset);
  }
  for (const track of tracks) {
    if (track.length < 2) continue;
    const points = stations(track).map(p => ({ ...p, y: deckHeight(p.x, p.z) + .085 }));
    if (points.length < 2 || points.some(p => !Number.isFinite(p.y))) continue;
    const drape = (x, z) => deckHeight(x, z) + .01;
    const lane = walkwayMesh({ points, width, drape, flare: 0 }, 'lane');
    append(surfaces[0], lane);
    for (let i = 1; i < points.length; i += 3) {
      const segment = [points[i - 1], points[i]].map(p => ({ ...p, y: p.y + .025 }));
      append(surfaces[1], walkwayMesh({ points: segment, width: .16, flare: 0 }));
    }
    lanes.push(points);

    const length = points.reduce((sum, p, i) => i ? sum + Math.hypot(p.x - points[i - 1].x, p.z - points[i - 1].z) : 0, 0);
    if (length < 21) continue;
    // Both directions follow the rendered ribbon, with room to turn at the end of the track.
    const route = [[], []];
    for (let i = 1; i < points.length - 1; i++) for (const side of [0, 1]) {
      const row = i * 9;
      const edge = side * 6;
      route[side].push([
        (lane.positions[row + 3] + lane.positions[row + edge]) / 2,
        (lane.positions[row + 5] + lane.positions[row + edge + 2]) / 2,
        (lane.positions[row + 4] + lane.positions[row + edge + 1]) / 2,
      ]);
    }
    const loop = [...route[0], ...route[1].reverse(), route[0][0]];
    if (loop.every(point => point.every(Number.isFinite))) ridingTracks.push({ points: loop, closed: true });
  }
  return { lanes, ridingTracks, surfaces };
}
