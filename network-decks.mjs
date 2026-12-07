export function deckGroundContact({ positions, triangles }, sample) {
  const tolerance = .025;
  const onGround = [];
  for (let i = 0; i < positions.length; i += 3) {
    onGround.push(Math.abs(positions[i + 1] - sample(positions[i], positions[i + 2])) <= tolerance);
  }
  const indices = [];
  for (let i = 0; i < triangles.length; i += 3) {
    const [a, b, c] = triangles.slice(i, i + 3);
    if (!onGround[a] || !onGround[b] || !onGround[c]) continue;
    const x = (positions[a * 3] + positions[b * 3] + positions[c * 3]) / 3;
    const y = (positions[a * 3 + 1] + positions[b * 3 + 1] + positions[c * 3 + 1]) / 3;
    const z = (positions[a * 3 + 2] + positions[b * 3 + 2] + positions[c * 3 + 2]) / 3;
    if (Math.abs(y - sample(x, z)) <= tolerance) indices.push(a, b, c);
  }
  return { positions, indices };
}

export function thickenDeck(layer, thickness) {
  const positions = layer.positions.slice(), indices = layer.triangles.slice();
  const topSize = indices.length;
  if (thickness <= 0) return { positions, indices, topSize };

  const count = positions.length / 3;
  const point = index => layer.positions.slice(index * 3, index * 3 + 3);
  function lower(index) {
    const [x, y, z] = point(index);
    return [x, y - thickness, z];
  }
  for (let i = 0; i < count; i++) positions.push(...lower(i));
  for (let i = 0; i < topSize; i += 3) {
    const [a, b, c] = layer.triangles.slice(i, i + 3);
    indices.push(c + count, b + count, a + count);
  }
  for (let i = 0; i < layer.boundary.length; i += 2) {
    const [a, b] = layer.boundary.slice(i, i + 2);
    const offset = positions.length / 3;
    // Separate side vertices keep the surface normals from rolling over the edges.
    positions.push(...point(a), ...point(b), ...lower(a), ...lower(b));
    indices.push(offset, offset + 2, offset + 1, offset + 1, offset + 2, offset + 3);
  }
  return { positions, indices, topSize };
}
