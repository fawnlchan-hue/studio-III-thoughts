import { parcelPlacementSvg, physicalStl, prepareMassingLayer, prepareTerrainTiles, resolvedPrintDetail } from './physical-model.mjs';

function checkPart(buffer, label, printArea) {
  const view = new DataView(buffer);
  const count = view.getUint32(80, true);
  const edges = new Map();
  const parent = new Int32Array(count).map((_, index) => index);
  const bed = new Float64Array(count), volume = new Float64Array(count);
  const size = [0, 0, 0];
  const badMesh = () => new RangeError(label + ' could not be made into a closed print solid. Try a simpler massing resolution or a different crop.');
  function root(i) {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  }
  for (let face = 0; face < count; face++) {
    const offset = 96 + 50 * face;
    const points = Array.from({ length: 3 }, (_, i) => size.map((_, axis) => view.getFloat32(offset + 12 * i + 4 * axis, true)));
    for (const point of points) for (const [axis, value] of point.entries()) {
      if (!Number.isFinite(value) || value < -.001) throw badMesh();
      size[axis] = Math.max(size[axis], value);
    }
    const [a, b, c] = points;
    const u = b.map((value, axis) => value - a[axis]), v = c.map((value, axis) => value - a[axis]);
    const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    if (!Math.hypot(...normal)) throw badMesh();
    volume[face] = a.reduce((sum, value, axis) => sum + value * normal[axis], 0) / 6;
    if (points.every(point => Math.abs(point[2]) < .001)) bed[face] = Math.abs(normal[2]) / 2;
    const keys = points.map(point => point.join(','));
    for (const [index, from] of keys.entries()) {
      const to = keys[(index + 1) % 3], forward = from < to;
      const key = forward ? from + '/' + to : to + '/' + from;
      const edge = edges.get(key);
      if (!edge) edges.set(key, { face, forward, paired: false });
      else {
        if (edge.paired || edge.forward === forward) throw badMesh();
        edge.paired = true;
        parent[root(face)] = root(edge.face);
      }
    }
  }
  if (!count || [...edges.values()].some(edge => !edge.paired)) throw badMesh();
  for (let face = 0; face < count; face++) {
    const component = root(face);
    if (component === face) continue;
    bed[component] += bed[face];
    volume[component] += volume[face];
  }
  if (parent.some((component, face) => component === face && (volume[face] <= 0 || bed[face] <= 0))) throw badMesh();
  if (size.some(value => value > printArea + .001)) {
    throw new RangeError(label + ' exceeds the ' + printArea + ' mm print envelope (' +
      size.map(value => value.toFixed(1)).join(' × ') + ' mm). Use a smaller model scale or crop, or increase the print area.');
  }
  return { size, volume: volume.reduce((sum, value, face) => sum + (parent[face] === face ? value : 0), 0) };
}

const number = value => +value.toFixed(4);
const csvField = value => '"' + String(value).replaceAll('"', '""') + '"';

function assemblyDrawing(parts, width, depth, scale) {
  const unit = Math.max(width, depth) / 130;
  const padding = unit * 8;
  const outline = (x, y, w, h, stroke) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="${stroke}"/>`;
  const figure = parts.map(part => {
    const [x, y] = part.placement;
    const [w, h] = part.size;
    const north = depth - (y + h);
    const color = part.layer === 'terrain' ? '#7b8275' : '#144f7a';
    const outlineWidth = part.layer === 'terrain' ? .32 * unit : .2 * unit;
    const center = x + w / 2, middle = north + h / 2;
    return `<g stroke-width="${outlineWidth}" stroke-dasharray="${part.layer === 'terrain' ? 'none' : unit + ' ' + unit / 2}">${outline(x, north, w, h, color)}</g>
      <text x="${center}" y="${middle}" text-anchor="middle" dominant-baseline="central" fill="${color}">${part.number}</text>`;
  }).join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="260mm" viewBox="${-padding} ${-padding} ${width + 2 * padding} ${depth + 2 * padding}">
    <title>West Village print-kit placement plan at 1:${scale}</title>
    <rect x="${-padding}" y="${-padding}" width="${width + 2 * padding}" height="${depth + 2 * padding}" fill="#fff"/>
    <g font-family="sans-serif" font-size="${unit * 2}">
      <text y="${-unit * 3}">West Village · 1:${scale} · Placement plan</text>
      ${outline(0, 0, width, depth, '#293d43')}
      ${figure}
      <text y="${depth + unit * 5}">Solid lines and gray numbers mark terrain tiles. Dashed blue boxes mark parcels.</text>
    </g>
  </svg>`;
}

const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let bit = 0; bit < 8; bit++) i = (i >>> 1) ^ (i & 1 ? 0xedb88320 : 0);
  return i;
});

// Store prebuilt STLs directly so the archive doesn't require a compression dependency.
function zip(files) {
  const encoder = new TextEncoder();
  const entries = [], directory = [];
  let offset = 0, directorySize = 0;
  for (const [path, value] of files) {
    const name = encoder.encode(path);
    const bytes = typeof value === 'string' ? encoder.encode(value) : new Uint8Array(value);
    let crc = 0xffffffff;
    for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
    crc ^= 0xffffffff;
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint16(12, 0x21, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, bytes.length, true);
    local.setUint32(22, bytes.length, true);
    local.setUint16(26, name.length, true);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    new Uint8Array(central.buffer, 6, 26).set(new Uint8Array(local.buffer, 4, 26));
    central.setUint32(42, offset, true);
    entries.push(local.buffer, name, bytes);
    directory.push(central.buffer, name);
    offset += local.byteLength + name.length + bytes.length;
    directorySize += central.byteLength + name.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);
  return new Blob([...entries, ...directory, end.buffer], { type: 'application/zip' });
}

export async function buildPrintKit({ crop, ground, parcels, settings, onProgress }) {
  const [left, north, width, depth] = crop;
  const factor = 1000 / settings.scale;
  const { printArea, scale } = settings;
  const files = [], parts = [];
  let repaired = 0;
  const place = (model, layer, label, detail, parcel) => {
    const contents = physicalStl(model, settings);
    const [x, z, , d] = model.crop;
    const number = String(parts.length + 1).padStart(3, '0');
    const file = 'parts/' + number + '-' + label.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.stl';
    const placement = [(x - left) * factor, (north + depth - z - d) * factor];
    const { size, volume } = checkPart(contents, label, printArea);
    parts.push({ number, file, label, layer, placement, size, detail, parcel });
    files.push([file, contents]);
    return volume;
  };
  if (settings.layer !== 'massing') {
    const columns = Math.ceil(width * factor / printArea), rows = Math.ceil(depth * factor / printArea);
    if (columns * rows > 1024) throw new RangeError('This crop requires more than 1,024 terrain tiles. Use a smaller model scale or a tighter crop.');
    const tiles = prepareTerrainTiles(crop, ground, columns, rows);
    for (const [index, tile] of tiles.entries()) {
      if (index % 8 === 0) await onProgress?.('Checking terrain tile ' + (index + 1) + ' of ' + tiles.length + '…');
      place(tile, 'terrain', 'Terrain R' + (Math.floor(index / columns) + 1) + ' C' + (index % columns + 1), ground ? 'relief' : 'flat base');
    }
  }
  if (settings.layer !== 'terrain') for (const [index, { label, parcel }] of parcels.entries()) {
    const detail = resolvedPrintDetail(settings, parcel.id);
    if (detail === 'omit') continue;
    if (index % 8 === 0) await onProgress?.('Checking parcel ' + (index + 1) + ' of ' + parcels.length + '…');
    const model = await prepareMassingLayer([parcel], crop, settings);
    if (!model.triangles.length) continue;
    const [x, z] = model.origin;
    const [w, d] = model.footprintSize;
    const sized = { ...model, crop: [x, z, w, d] };
    const columns = Math.ceil(w * factor / printArea), rows = Math.ceil(d * factor / printArea);
    if (columns * rows === 1 || model.high * factor > printArea + .001) {
      repaired += model.repairedParcels;
      place(sized, 'massing', label, detail, parcel.id);
      continue;
    }
    const original = checkPart(physicalStl(sized, settings), label, Infinity).volume;
    let splitVolume = 0, splitRepaired = model.repairedParcels;
    for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
      const section = [x + column * w / columns, z + row * d / rows, w / columns, d / rows];
      const piece = await prepareMassingLayer([parcel], section, settings);
      if (!piece.triangles.length) continue;
      splitRepaired ||= piece.repairedParcels;
      const partLabel = label + ' R' + (row + 1) + ' C' + (column + 1);
      splitVolume += place({ ...piece, crop: [...piece.origin, ...piece.footprintSize] }, 'massing', partLabel, detail, parcel.id);
    }
    if (Math.abs(splitVolume - original) > original * .03) {
      throw new RangeError(label + ' could not be split cleanly at this scale. Try a simpler massing resolution or a smaller model scale.');
    }
    repaired += splitRepaired;
  }
  if (!parts.length) throw new RangeError('There are no printable parts in this crop.');
  const [printWidth, printDepth] = [width * factor, depth * factor];
  const csv = parts.map(part => [part.number, part.label, part.file, part.layer, part.detail, ...part.size.map(number), ...part.placement.map(number)]);
  csv.unshift(['Part', 'Label', 'File', 'Layer', 'Resolution', 'Width mm', 'Depth mm', 'Height mm', 'Placement X mm', 'Placement Y mm']);
  files.push(
    ['parts.csv', csv.map(row => row.map(csvField).join(',')).join('\r\n') + '\r\n'],
    ['placement.json', JSON.stringify({ units: 'mm', scale, printArea, siteCropMetres: crop, planSize: [printWidth, printDepth], parts }, null, 2)],
    ['assembly.svg', assemblyDrawing(parts, printWidth, printDepth, scale)],
    ['parcel-placement.svg', parcelPlacementSvg(parcels, crop, settings)],
    ['README.txt', [
      'West Village print kit · 1:' + scale,
      '',
      'Import each numbered STL in millimetres at 100%. Each piece is oriented flat on the bed.',
      'The files fit the ' + printArea + ' mm print envelope. Review overhangs and support settings in the slicer.',
      '',
      'Use assembly.svg for placement in plan and parts.csv for part numbers and sizes.',
      'Print parcel-placement.svg at 100% for an overlay with the massing footprints and parcel numbers.',
      'placement.json gives XY offsets from the crop’s lower-left corner in the placement drawing.',
      'Match the numbered terrain tile edges using the plan. All terrain tiles share one elevation datum.',
      'Parcels with a row and column suffix print in multiple sections. Match their seams using the placement plan.',
      'Parcel pieces have flat bases. Test the seating of each parcel on the terrain before fixing it in place.',
      '',
    ].join('\n')],
  );
  return { blob: zip(files), count: parts.length, repaired };
}
