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
