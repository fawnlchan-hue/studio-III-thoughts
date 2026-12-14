// Columns keep their real projected silhouette and are masked by the same geometry as the other drawing strokes.
function columnPerimeters(polygons, occlusion, width, tolerance, optics) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const polygon of polygons) for (const [x, y] of polygon) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  }
  const dx = right - left, dy = bottom - top;
  if (!(dx > 0 && dy > 0)) return [];
  // Sample only the column's paper bounds. A finer grid keeps slender supports at site scales.
  const resolution = Math.max(1, Math.min(4, Math.sqrt(1000000 / (dx * dy))));
  const columns = Math.ceil(dx * resolution), rows = Math.ceil(dy * resolution);
  const depths = new Float32Array(columns * rows).fill(-Infinity);
  for (const polygon of polygons) {
    rasterDrawingPolygon(depths, columns, rows, polygon.map(([x, y, z]) => [(x - left) * resolution, (y - top) * resolution, z]));
  }
  const visible = new Uint8Array(depths.length);
  let depthSum = 0, count = 0;
  for (let i = 0; i < depths.length; i++) {
    const z = depths[i];
    if (!Number.isFinite(z)) continue;
    const x = left + (i % columns + 0.5) / resolution, y = top + (Math.floor(i / columns) + 0.5) / resolution;
    if (drawingStrokeOccluded(occlusion, width, x, y, z + (optics ? optics.depthTolerance(z, tolerance) : tolerance))) continue;
    visible[i] = 1;
    depthSum += z;
    count++;
  }
  const region = drawingPixelRegions(visible, columns, rows)[0];
  if (!region) return [];
  const stride = columns + 1;
  return region.loops.map(loop => {
    const points = loop.map(corner => [left + (corner % stride) / resolution, top + Math.floor(corner / stride) / resolution]);
    const area = points.reduce((sum, [x, y], i) => {
      const [nx, ny] = points[(i + 1) % points.length];
      return sum + x * ny - nx * y;
    }, 0) / 2;
    return { points, depth: depthSum / count, area };
  }).filter(loop => loop.area >= 0.5).sort((a, b) => b.area - a.area).slice(0, 4);
}

function simplifyColumnStroke(points, tolerance) {
  if (points.length <= 2) return points;
  const a = points[0], b = points.at(-1);
  const dx = b[0] - a[0], dy = b[1] - a[1], length = dx * dx + dy * dy;
  let index = -1, farthest = tolerance * tolerance;
  for (let i = 1; i < points.length - 1; i++) {
    const x = points[i][0] - a[0], y = points[i][1] - a[1];
    const t = clamp((x * dx + y * dy) / (length || 1), 0, 1);
    const distance = (x - dx * t) ** 2 + (y - dy * t) ** 2;
    if (distance > farthest) {
      index = i;
      farthest = distance;
    }
  }
  if (index < 0) return [a, b];
  return simplifyColumnStroke(points.slice(0, index + 1), tolerance).slice(0, -1)
    .concat(simplifyColumnStroke(points.slice(index), tolerance));
}

function drawingColumnMarks({ id, component, polygons }, occlusion, width, tolerance, optics, light, coordinate) {
  const perimeters = columnPerimeters(polygons, occlusion, width, tolerance, optics);
  return perimeters.flatMap(({ points, depth }) => {
    const x = points.map(point => point[0]), y = points.map(point => point[1]);
    const w = Math.max(...x) - Math.min(...x), h = Math.max(...y) - Math.min(...y);
    const corners = new Set();
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      let corner = 0, farthest = -Infinity;
      for (const [i, [x, y]] of points.entries()) {
        const distance = u * x / w + v * y / h;
        if (distance > farthest) {
          corner = i;
          farthest = distance;
        }
      }
      corners.add(corner);
    }
    const cuts = [...corners].sort((a, b) => a - b);
    const outline = cuts.map((start, i) => {
      const end = cuts[i + 1];
      const run = end === undefined ? points.slice(start).concat(points.slice(0, cuts[0] + 1)) : points.slice(start, end + 1);
      return simplifyColumnStroke(run, Math.min(0.48, w * 0.22, h * 0.22));
    });
    const command = (stroke) => 'M' + stroke.map(coordinate).join('L');
    const mark = { column: id, component, depth, detail: 0, boundary: 'silhouette' };
    if (perimeters.length > 1) {
      // A foreground object can split the silhouette. Keep each visible piece closed.
      const loop = outline.flatMap(run => run.slice(0, -1));
      return [{ ...mark, illumination: light ? 0.5 : undefined, command: command(loop) + 'Z' }];
    }
    return outline.map(run => {
      const a = run[0], b = run.at(-1), dx = b[0] - a[0], dy = b[1] - a[1];
      const illumination = light ? clamp((1 + (dy * light[0] - dx * light[1]) / (Math.hypot(dx, dy) || 1)) / 2, 0, 1) : undefined;
      return { ...mark, illumination, command: command(run) };
    });
  });
}
