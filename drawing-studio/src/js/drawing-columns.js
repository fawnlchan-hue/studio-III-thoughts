// Find each part's outer profile on a finer grid than the sheet's depth buffer.
function drawingPartPerimeters(polygons, occlusion, width, tolerance, optics, thin) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const polygon of polygons) for (const [x, y] of polygon) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  }
  const dx = right - left, dy = bottom - top;
  if (!(dx > 0 && dy > 0)) return [];
  const resolution = Math.max(1, Math.min(4, Math.sqrt(1000000 / (dx * dy))));
  const columns = Math.ceil(dx * resolution), rows = Math.ceil(dy * resolution);
  const depths = new Float32Array(columns * rows).fill(-Infinity);
  for (const polygon of polygons) {
    rasterDrawingPolygon(depths, columns, rows, polygon.map(([x, y, z]) => [(x - left) * resolution, (y - top) * resolution, z]));
  }
  const visible = new Uint8Array(depths.length);
  const projected = thin ? visible : new Uint8Array(depths.length);
  let depthSum = 0, count = 0;
  for (let i = 0; i < depths.length; i++) {
    const z = depths[i];
    if (!Number.isFinite(z)) continue;
    if (!thin) projected[i] = 1;
    const x = left + (i % columns + 0.5) / resolution, y = top + (Math.floor(i / columns) + 0.5) / resolution;
    if (drawingStrokeOccluded(occlusion, width, x, y, z + (optics ? optics.depthTolerance(z, tolerance) : tolerance))) continue;
    visible[i] = 1;
    depthSum += z;
    count++;
  }
  const region = drawingPixelRegions(projected, columns, rows)[0];
  if (!region || !count) return [];
  const stride = columns + 1;
  const toPaper = ([x, y]) => [left + x / resolution, top + y / resolution];
  return region.loops.map(loop => {
    const grid = loop.map(corner => [corner % stride, Math.floor(corner / stride)]);
    const area = grid.reduce((sum, [x, y], i) => {
      const [nx, ny] = grid[(i + 1) % grid.length];
      return sum + x * ny - nx * y;
    }, 0) / (2 * resolution ** 2);
    return { grid, depth: depthSum / count, area };
  }).filter(loop => loop.area >= 0.5).sort((a, b) => b.area - a.area).slice(0, thin ? 4 : Infinity)
    .flatMap(({ grid, depth }) => {
      if (thin) return [{ points: grid.map(toPaper), depth, closed: true }];
      // An overlapping object may hide the profile. Its shadows and boundary never become edges of this part.
      const runs = [];
      let active = [];
      for (const [index, [x, y]] of grid.entries()) {
        const [endX, endY] = grid[(index + 1) % grid.length];
        const u = Math.sign(endX - x), v = Math.sign(endY - y);
        const steps = Math.abs(endX - x) + Math.abs(endY - y);
        for (let i = 0; i < steps; i++) {
          const atX = x + i * u, atY = y + i * v;
          const column = Math.floor(atX + (u - v) * .5), row = Math.floor(atY + (u + v) * .5);
          if (visible[row * columns + column]) {
            if (!active.length) active.push([atX, atY]);
            active.push([atX + u, atY + v]);
          } else if (active.length) {
            runs.push(active);
            active = [];
          }
        }
      }
      if (!runs.length && active.length && active[0][0] === active.at(-1)[0] && active[0][1] === active.at(-1)[1])
        return [{ points: grid.map(toPaper), depth, closed: true }];
      if (active.length) {
        const first = runs[0]?.[0], last = active.at(-1);
        if (first && first[0] === last[0] && first[1] === last[1]) {
          runs[0] = active.slice(0, -1).concat(runs[0]);
        } else runs.push(active);
      }
      return runs.map(run => ({ points: run.map(toPaper), depth, closed: false }));
    });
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

function drawingPartMarks({ id, part, component, polygons }, occlusion, width, tolerance, optics, light, coordinate, minimumInkLength, coverage) {
  const thin = thinDrawingPart(part);
  const perimeters = drawingPartPerimeters(polygons, occlusion, width, tolerance, optics, thin);
  const command = (stroke) => 'M' + stroke.map(coordinate).join('L');
  return perimeters.flatMap(({ points, depth, closed }) => {
    const x = points.map(point => point[0]), y = points.map(point => point[1]);
    const w = Math.max(...x) - Math.min(...x), h = Math.max(...y) - Math.min(...y);
    const mark = { part, partId: id, component, depth, detail: 0 };
    function strokeMark(run, exterior = false) {
      const a = run[0], b = run.at(-1), dx = b[0] - a[0], dy = b[1] - a[1];
      const illumination = light ? clamp((1 + (dy * light[0] - dx * light[1]) / (Math.hypot(dx, dy) || 1)) / 2, 0, 1) : undefined;
      const boundary = exterior ? 'silhouette' : part === 'mass' ? 'building' : '';
      return { ...mark, illumination, fine: !boundary, boundary, command: command(run) };
    }
    function profileMarks(run) {
      if (thin) return [strokeMark(run)];
      const spans = [];
      for (let i = 1; i < run.length; i++) {
        for (const { from, to, exterior } of drawingProfileRuns(run[i - 1], run[i], coverage, width)) {
          const last = spans.at(-1);
          if (last?.exterior === exterior) last.points.push(to);
          else spans.push({ points: [from, to], exterior });
        }
      }
      return spans.map(({ points, exterior }) => strokeMark(points, exterior));
    }
    if (!closed) {
      if (Math.max(w, h) < minimumInkLength) return [];
      const simplified = simplifyColumnStroke(points, .43);
      // Give each long side of a partly hidden profile its own light and shade.
      return simplified.slice(1).flatMap((point, index) => {
        const previous = simplified[index];
        return Math.hypot(point[0] - previous[0], point[1] - previous[1]) >= minimumInkLength
          ? profileMarks([previous, point]) : [];
      });
    }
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
    if (thin && perimeters.length > 1) {
      // A foreground object can split the silhouette. Keep each visible piece closed.
      const loop = outline.flatMap(run => run.slice(0, -1));
      return [{ ...mark, fine: true, illumination: light ? 0.5 : undefined, command: command(loop) + 'Z' }];
    }
    return outline.flatMap(profileMarks);
  });
}
