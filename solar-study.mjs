export const siteLocation = { latitude: 51.046, longitude: -114.100, timeZone: 'America/Edmonton' };
const radians = Math.PI / 180;
const minute = 60_000;
const albertaTimeStart = Date.UTC(2026, 10, 1, 6);
const localClock = new Intl.DateTimeFormat('en-CA', {
  timeZone: siteLocation.timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short',
});
const wrap = (number, cycle) => ((number % cycle) + cycle) % cycle;

function localParts(instant) {
  // Use Alberta Time even on browsers whose time zone database predates the change.
  if (instant >= albertaTimeStart) {
    const stamp = new Date(instant - 360 * minute).toISOString();
    return { year: stamp.slice(0, 4), month: stamp.slice(5, 7), day: stamp.slice(8, 10),
      hour: stamp.slice(11, 13), minute: stamp.slice(14, 16), timeZoneName: 'ABT' };
  }
  return Object.fromEntries(localClock.formatToParts(instant).map(({ type, value }) => [type, value]));
}

function civilTime(parts) {
  return Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
}

export function calgaryInstant(date, minutes) {
  const wall = Date.parse(`${date}T00:00:00Z`) + minutes * minute;
  const first = wall + (wall - civilTime(localParts(wall)));
  const observed = civilTime(localParts(first));
  if (observed === wall) return first;
  const second = first + (wall - observed);
  if (civilTime(localParts(second)) === wall) return second;
  return Math.max(first, second); // Advance through a spring daylight-saving gap.
}

export function calgaryLabel(instant) {
  const { hour, minute, timeZoneName } = localParts(instant);
  return `${hour}:${minute} ${timeZoneName}`;
}

export function solarSettings(value) {
  const { year, month, day } = localParts(Date.now());
  const candidate = typeof value?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.date) ? value.date : '';
  const stamp = Date.parse(`${candidate}T00:00:00Z`);
  const validDate = Number.isFinite(stamp) && candidate >= '1901-01-01' && candidate <= '2099-12-31'
    && new Date(stamp).toISOString().slice(0, 10) === candidate;
  return {
    date: validDate ? candidate : `${year}-${month}-${day}`,
    minutes: Number.isInteger(value?.minutes) && value.minutes >= 0 && value.minutes < 1440 ? value.minutes : 12 * 60,
    metric: value?.metric === 'daily' ? 'daily' : 'instant',
    surface: value?.surface === 'ground' ? 'ground' : 'top',
    shadows: value?.shadows !== false,
    overlay: value?.overlay !== false,
  };
}

// NOAA / Meeus solar coordinates, with azimuth clockwise from true north.
export function solarPosition(instant) {
  const t = (instant / 86400000 + 2440587.5 - 2451545) / 36525;
  const meanLongitude = wrap(280.46646 + t * (36000.76983 + t * .0003032), 360) * radians;
  const anomaly = (357.52911 + t * (35999.05029 - .0001537 * t)) * radians;
  const e = .016708634 - t * (.000042037 + .0000001267 * t);
  const center = ((1.914602 - t * (.004817 + .000014 * t)) * Math.sin(anomaly)
    + (.019993 - .000101 * t) * Math.sin(2 * anomaly) + .000289 * Math.sin(3 * anomaly)) * radians;
  const omega = (125.04 - 1934.136 * t) * radians;
  const longitude = meanLongitude + center - (.00569 + .00478 * Math.sin(omega)) * radians;
  const tilt = (23 + (26 + (21.448 - t * (46.815 + t * (.00059 - .001813 * t))) / 60) / 60
    + .00256 * Math.cos(omega)) * radians;
  const declination = Math.asin(Math.sin(tilt) * Math.sin(longitude));
  const y = Math.tan(tilt / 2) ** 2;
  const equation = 4 / radians * (y * Math.sin(2 * meanLongitude) - 2 * e * Math.sin(anomaly)
    + 4 * e * y * Math.sin(anomaly) * Math.cos(2 * meanLongitude)
    - y ** 2 * Math.sin(4 * meanLongitude) / 2 - 1.25 * e ** 2 * Math.sin(2 * anomaly));
  const hour = (wrap(instant / minute + equation + 4 * siteLocation.longitude, 1440) / 4 - 180) * radians;
  const latitude = siteLocation.latitude * radians;
  const east = -Math.cos(declination) * Math.sin(hour);
  const north = Math.cos(latitude) * Math.sin(declination) - Math.sin(latitude) * Math.cos(declination) * Math.cos(hour);
  const up = Math.sin(latitude) * Math.sin(declination) + Math.cos(latitude) * Math.cos(declination) * Math.cos(hour);
  const geometric = Math.asin(Math.max(-1, Math.min(1, up))) / radians;
  const tangent = Math.tan(geometric * radians);
  const refraction = geometric > 85 ? 0 : geometric > 5 ? 58.1 / tangent - .07 / tangent ** 3 + .000086 / tangent ** 5
    : geometric > -.575 ? 1735 + geometric * (-518.2 + geometric * (103.4 + geometric * (-12.79 + geometric * .711)))
      : -20.772 / tangent;
  const altitude = geometric + refraction / 3600;
  const azimuth = wrap(Math.atan2(east, north) / radians, 360);
  const horizontal = Math.cos(altitude * radians);
  const direction = [Math.sin(azimuth * radians) * horizontal, Math.sin(altitude * radians), -Math.cos(azimuth * radians) * horizontal];
  const distance = 1.000001018 * (1 - e * e) / (1 + e * Math.cos(anomaly + center));
  // Clear-sky direct beam with an assumed optical depth, not a weather series.
  const airMass = altitude > 0 ? 1 / (direction[1] + .50572 * (altitude + 6.07995) ** -1.6364) : Infinity;
  return { azimuth, altitude, direction, beam: 1361 / distance ** 2 * Math.exp(-.18 * airMass) };
}

function triangle(positions, ia, ib, ic) {
  const ax = positions[ia], ay = positions[ia + 1], az = positions[ia + 2];
  const bx = positions[ib], by = positions[ib + 1], bz = positions[ib + 2];
  const cx = positions[ic], cy = positions[ic + 1], cz = positions[ic + 2];
  const u = [bx - ax, by - ay, bz - az], v = [cx - ax, cy - ay, cz - az];
  const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const length = Math.hypot(...normal);
  if (!(length > 1e-8)) return null;
  const sign = normal[1] < 0 ? -1 : 1;
  return { a: [ax, ay, az], u, v, normal: normal.map(value => sign * value / length),
    low: [Math.min(ax, bx, cx), Math.min(ay, by, cy), Math.min(az, bz, cz)],
    high: [Math.max(ax, bx, cx), Math.max(ay, by, cy), Math.max(az, bz, cz)] };
}

function buildTree(faces) {
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (const face of faces) for (let i = 0; i < 3; i++) {
    low[i] = Math.min(low[i], face.low[i]);
    high[i] = Math.max(high[i], face.high[i]);
  }
  if (faces.length <= 12) return { low, high, faces };
  const extent = high.map((value, i) => value - low[i]);
  const axis = extent.indexOf(Math.max(...extent));
  faces.sort((a, b) => a.low[axis] + a.high[axis] - b.low[axis] - b.high[axis]);
  const mid = faces.length >> 1;
  return { low, high, left: buildTree(faces.slice(0, mid)), right: buildTree(faces.slice(mid)) };
}

function cutTriangle(face, origin, dir) {
  const [ux, uy, uz] = face.u, [vx, vy, vz] = face.v;
  const [dx, dy, dz] = dir;
  const px = dy * vz - dz * vy, py = dz * vx - dx * vz, pz = dx * vy - dy * vx;
  const det = ux * px + uy * py + uz * pz;
  if (Math.abs(det) < 1e-9) return Infinity;
  const x = origin[0] - face.a[0], y = origin[1] - face.a[1], z = origin[2] - face.a[2];
  const u = (x * px + y * py + z * pz) / det;
  if (u < -1e-8 || u > 1 + 1e-8) return Infinity;
  const qx = y * uz - z * uy, qy = z * ux - x * uz, qz = x * uy - y * ux;
  const v = (dx * qx + dy * qy + dz * qz) / det;
  if (v < -1e-8 || u + v > 1 + 1e-8) return Infinity;
  const distance = (vx * qx + vy * qy + vz * qz) / det;
  return distance > .015 ? distance : Infinity;
}

function intersectsBox(node, origin, inverse, limit) {
  let near = 0, far = limit;
  for (let i = 0; i < 3; i++) {
    const low = node.low[i] - origin[i], high = node.high[i] - origin[i];
    if (!Number.isFinite(inverse[i])) {
      if (low > 0 || high < 0) return false;
      continue;
    }
    const a = low * inverse[i], b = high * inverse[i];
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (near > far) return false;
  }
  return true;
}

function trace(tree, origin, direction, inverse, anyHit) {
  let distance = Infinity, normal;
  const stack = [tree];
  while (stack.length) {
    const node = stack.pop();
    if (!intersectsBox(node, origin, inverse, distance)) continue;
    if (!node.faces) { stack.push(node.left, node.right); continue; }
    for (const face of node.faces) {
      const hit = cutTriangle(face, origin, direction);
      if (hit >= distance) continue;
      if (anyHit) return true;
      distance = hit;
      normal = face.normal;
    }
  }
  return normal ? { distance, normal } : null;
}

export function prepareExposure(meshes, parcels) {
  const faces = [];
  for (const { positions, indices } of meshes) for (let i = 0; i < indices.length; i += 3) {
    const face = triangle(positions, indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3);
    if (face) faces.push(face);
  }
  const tree = buildTree(faces);
  const top = Number.isFinite(tree.high[1]) ? tree.high[1] + 10 : 0;
  const down = [0, -1, 0], inverseDown = [Infinity, -1, Infinity];
  const samples = parcels.map(({ id, points }) => ({ id, points: points.map(([x, y, z, groundNormal]) => {
    const hit = trace(tree, [x, top, z], down, inverseDown, false);
    const ground = { at: [x, y + .07, z], normal: groundNormal };
    return { ground, top: hit && top - hit.distance > y + .08
      ? { at: [x, top - hit.distance + .07, z], normal: hit.normal } : ground };
  }) }));
  return { tree, samples, daily: new Map() };
}

function measure(study, surface, designSun) {
  const { beam, direction } = designSun;
  const inverse = direction.map(value => Math.abs(value) < 1e-12 ? Infinity : 1 / value);
  return study.samples.map(({ id, points }) => {
    let power = 0, lit = 0;
    if (beam > .001) for (const sample of points) {
      const { at, normal } = sample[surface];
      const cosine = normal[0] * direction[0] + normal[1] * direction[1] + normal[2] * direction[2];
      if (cosine <= 0 || trace(study.tree, at, direction, inverse, true)) continue;
      power += cosine * beam;
      lit++;
    }
    return { id, power: power / points.length, sunlit: lit / points.length };
  });
}

export function solarExposure(study, settings) {
  if (settings.metric === 'instant') return measure(study, settings.surface, solarPosition(calgaryInstant(settings.date, settings.minutes)));
  const key = settings.date + '/' + settings.surface;
  if (study.daily.has(key)) return study.daily.get(key);
  const start = calgaryInstant(settings.date, 0), end = calgaryInstant(settings.date, 1440);
  const totals = study.samples.map(({ id }) => ({ id, power: 0, sunlit: 0 }));
  for (let instant = start + 15 * minute; instant < end; instant += 30 * minute) {
    const designSun = solarPosition(instant);
    if (designSun.beam <= .001) continue;
    const values = measure(study, settings.surface, designSun);
    for (const [index, item] of values.entries()) {
      totals[index].power += item.power * .0005;
      totals[index].sunlit += item.sunlit * .5;
    }
  }
  if (study.daily.size >= 6) study.daily.clear();
  study.daily.set(key, totals);
  return totals;
}

export const openSolarWorker = () => new Worker(import.meta.url, { type: 'module' });

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  let study;
  self.onmessage = ({ data }) => {
    try {
      if (data.meshes) study = prepareExposure(data.meshes, data.parcels);
      self.postMessage({ request: data.request, results: solarExposure(study, data.settings) });
    } catch (error) {
      self.postMessage({ request: data.request, error: error.message });
    }
  };
}
