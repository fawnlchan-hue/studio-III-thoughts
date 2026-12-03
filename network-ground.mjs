export const deckGroundPalette = { shoulder: '#a7a88a', pier: '#8b8589' };

export function deckGround(layer, thickness, sample, deckAt, keepOpen) {
  const shoulder = { kind: 'shoulder', positions: [], indices: [] };
  const pier = { kind: 'pier', positions: [], indices: [] };
  const point = i => ({ x: layer.positions[i * 3], y: layer.positions[i * 3 + 1], z: layer.positions[i * 3 + 2] });
  const edgePoint = new Map();

  function toe(id, a, nx, nz) {
    const floor = sample(a.x, a.z);
    const clearance = a.y - thickness - floor;
    if (!Number.isFinite(floor) || clearance < -.45 || clearance > 2.1 || keepOpen(a.x, a.z)) return null;
    const width = Math.max(.75, Math.min(4.5, (a.y - floor + .45) * 1.65)) * Math.min(1, (2.35 - clearance) * 2.2);
    for (const sign of [1, -1]) {
      const x = a.x + nx * width * sign, z = a.z + nz * width * sign;
      if (deckAt(x, z) !== undefined || keepOpen(x, z)) continue;
      const y = sample(x, z);
      if (y === undefined || Math.abs(a.y - y) > 3.7) continue;
      if (!edgePoint.has(id)) edgePoint.set(id, { x, y: y + .055, z });
      return edgePoint.get(id);
    }
    return null;
  }

  for (let i = 0; i < layer.boundary.length; i += 2) {
    const ia = layer.boundary[i], ib = layer.boundary[i + 1], a = point(ia), b = point(ib);
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (length < .10) continue;
    const nx = -(b.z - a.z) / length, nz = (b.x - a.x) / length;
    const left = toe(ia, a, nx, nz), right = toe(ib, b, nx, nz);
    if (!left || !right || keepOpen((left.x + right.x + a.x + b.x) / 4, (left.z + right.z + a.z + b.z) / 4)) continue;
    const offset = shoulder.positions.length / 3;
    shoulder.positions.push(a.x, a.y - .06, a.z, b.x, b.y - .06, b.z, right.x, right.y, right.z, left.x, left.y, left.z);
    shoulder.indices.push(offset, offset + 1, offset + 2, offset, offset + 2, offset + 3);
  }

  const spacing = layer.tier === 'high' ? 26 : layer.tier === 'moderate' ? 22 : 17;
  const radius = layer.tier === 'high' ? .79 : layer.tier === 'moderate' ? .54 : .38;
  const choices = new Map();
  for (let i = 0; i < layer.triangles.length; i += 12) {
    const [a, b, c] = layer.triangles.slice(i, i + 3).map(point);
    const x = (a.x + b.x + c.x) / 3, z = (a.z + b.z + c.z) / 3;
    const top = (a.y + b.y + c.y) / 3 - thickness;
    const y = sample(x, z);
    if (y === undefined || top - y < 2.15 || keepOpen(x, z)) continue;
    if (![0, Math.PI / 2, Math.PI, Math.PI * 1.5].every(angle => {
      const px = x + Math.cos(angle) * radius * 1.65, pz = z + Math.sin(angle) * radius * 1.65;
      const edge = deckAt(px, pz);
      return edge !== undefined && Math.abs(edge - (top + thickness)) < 1 && !keepOpen(px, pz);
    })) continue;
    const column = Math.floor(x / spacing), row = Math.floor(z / spacing), key = column + ':' + row;
    const score = Math.hypot(x / spacing - column - .5, z / spacing - row - .5);
    if (!choices.has(key) || choices.get(key).score > score) choices.set(key, { x, z, y, top, score });
  }
  const built = [];
  const sides = 7;
  for (const { x, y, z, top } of choices.values()) {
    if (built.some(p => Math.hypot(p.x - x, p.z - z) < spacing * .62)) continue;
    built.push({ x, z });
    const base = pier.positions.length / 3;
    for (const [level, size] of [[y - .17, radius * 1.22], [top + .04, radius]]) for (let i = 0; i < sides; i++) {
      const angle = 2 * Math.PI * i / sides;
      pier.positions.push(x + Math.cos(angle) * size, level, z + Math.sin(angle) * size);
    }
    for (let i = 0; i < sides; i++) {
      const a = base + i, b = base + (i + 1) % sides;
      pier.indices.push(a, b, a + sides, b, b + sides, a + sides);
    }
  }
  return [shoulder, pier];
}
