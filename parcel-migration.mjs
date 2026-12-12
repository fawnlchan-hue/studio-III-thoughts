export function previousParcelCells(partition, revision) {
  if (revision === partition.parcelRevision) return null;
  return partition.previousCellsByRevision?.get(revision) ?? partition.previousCells;
}

export function parcelTargets(id, cells, previousCells) {
  if (previousCells && Object.hasOwn(previousCells, id)) return previousCells[id].targets.filter(([target]) => cells.has(target));
  return cells.has(id) ? [[id, Infinity]] : [];
}

export function migrateParcelStudy(study, cells, previousCells, legacyCenters) {
  const targets = id => parcelTargets(id, cells, previousCells);
  function parcelValues(values) {
    const strongest = new Map();
    const result = {};
    for (const [id, value] of Object.entries(values ?? {})) for (const [target, overlap] of targets(id)) {
      if (overlap <= (strongest.get(target) ?? -1)) continue;
      strongest.set(target, overlap);
      result[target] = value;
    }
    return result;
  }

  const placed = {}, moved = new Map();
  const placements = Object.entries(study.placed ?? {}).filter(([, building]) => building && typeof building === 'object');
  placements.sort(([a], [b]) => (targets(b)[0]?.[1] ?? 0) - (targets(a)[0]?.[1] ?? 0));
  for (const [id, building] of placements) {
    const old = previousCells[id]?.center;
    const anchor = study.version === 1 ? legacyCenters.get(id) : null;
    const origin = anchor ?? (old && { x: old[0], z: old[1] });
    const world = origin && { x: origin.x + (Number.isFinite(building.x) ? building.x : 0), z: origin.z + (Number.isFinite(building.z) ? building.z : 0) };
    const eligible = targets(id).map(([target]) => target).filter(target => !Object.hasOwn(placed, target));
    const selected = world && eligible.find(target => cells.get(target).inCell(world.x, world.z)) || eligible[0];
    if (!selected) continue;
    const site = new Set(targets(id).map(([target]) => target));
    for (const parcel of Array.isArray(building.siteCells) ? building.siteCells : []) {
      for (const [target] of targets(parcel)) site.add(target);
    }
    site.delete(selected);
    const center = cells.get(selected).center;
    placed[selected] = { ...building, siteCells: [...site], ...(world && { x: world.x - center.x, z: world.z - center.z }) };
    moved.set(id, selected);
  }

  const merges = (Array.isArray(study.merges) ? study.merges : []).flatMap(item => {
    const a = item && targets(item.a)[0]?.[0], b = item && targets(item.b)[0]?.[0];
    return a && b && a !== b ? [{ ...item, a, b }] : [];
  });
  const walk = study.walk?.to?.startsWith?.('landmark:') && moved.has(study.walk.to.slice(9))
    ? { ...study.walk, to: 'landmark:' + moved.get(study.walk.to.slice(9)) } : study.walk;

  const grading = study.grading && { ...study.grading, parcels: parcelValues(study.grading.parcels) };
  const physical = study.drawing?.physical;
  const drawing = physical ? { ...study.drawing, physical: { ...physical,
    parcel: targets(physical.parcel)[0]?.[0] ?? '', overrides: parcelValues(physical.overrides),
    selectedParcels: Array.isArray(physical.selectedParcels) ? physical.selectedParcels.flatMap(id => targets(id).map(([target]) => target)) : [],
  } } : study.drawing;
  return { ...study, fills: parcelValues(study.fills), excluded: parcelValues(study.excluded), classifications: parcelValues(study.classifications),
    grading, placed, merges, walk, drawing };
}
