"""Generate lane centerlines from the projected high network deck."""
import json
from collections import Counter
from pathlib import Path

from shapely import MultiLineString, MultiPoint, Polygon, line_merge, prepare, union_all, voronoi_polygons


root = Path(__file__).resolve().parents[1]
decks = json.loads((root / 'data/networks-layered.json').read_text(encoding='utf-8'))
blue = next(deck for deck in decks if deck['tier'] == 'high')
vertices = list(zip(blue['positions'][0::3], blue['positions'][2::3]))
indices = blue['triangles']
triangles = [Polygon(vertices[index] for index in indices[i:i + 3]) for i in range(0, len(indices), 3)]
footprint = union_all([face for face in triangles if face.area > .001], grid_size=.015)
safe = footprint.buffer(-3.5)
boundary = footprint.boundary.segmentize(2.0)
rings = boundary.geoms if boundary.geom_type == 'MultiLineString' else [boundary]
sites = MultiPoint([point for ring in rings for point in ring.coords])
branches = voronoi_polygons(sites, only_edges=True)
prepare(safe)
edges = [edge for edge in branches.geoms if edge.length > .003 and safe.covers(edge)]
joined = line_merge(MultiLineString(edges))
lines = list(joined.geoms) if joined.geom_type == 'MultiLineString' else [joined]

# Keep junction links and remove the short tips that point off the usable network.
for _ in range(3):
    junctions = Counter(point for line in lines for point in (line.coords[0], line.coords[-1]))
    lines = [line for line in lines if line.length >= 15 or (junctions[line.coords[0]] > 1 and junctions[line.coords[-1]] > 1)]
    joined = line_merge(MultiLineString(lines))
    lines = list(joined.geoms) if joined.geom_type == 'MultiLineString' else [joined]

tracks = []
for line in sorted(lines, key=lambda entry: -entry.length):
    sparse = line.simplify(.6)
    if not safe.covers(sparse):
        sparse = line.simplify(.18)
    if not safe.covers(sparse):
        sparse = line
    tracks.append([[round(x, 3), round(z, 3)] for x, z in sparse.coords])
(root / 'data/micromobility.json').write_text(json.dumps(tracks, separators=(',', ':')) + '\n', encoding='utf-8')
print(f'{len(tracks)} lane segments covering {sum(line.length for line in lines):.0f} m')
