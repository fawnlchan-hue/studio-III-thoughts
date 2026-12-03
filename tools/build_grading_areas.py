"""Extract parcel ground footprints around the actual 3D walkway surfaces."""
import json
from pathlib import Path

from shapely import Polygon, union_all
from shapely.geometry.polygon import orient


root = Path(__file__).resolve().parents[1] / 'data'
decks = json.loads((root / 'networks-layered.json').read_text(encoding='utf-8'))
parcels = json.loads((root / 'path-cells.json').read_text(encoding='utf-8'))
faces = []
for deck in decks:
    points = list(zip(deck['positions'][0::3], deck['positions'][2::3]))
    indices = deck['triangles']
    faces.extend(Polygon(points[i] for i in indices[j:j + 3]) for j in range(0, len(indices), 3))
decks_in_plan = union_all([face for face in faces if face.area > .0005], grid_size=.01).buffer(.075)

areas = {}
for cell in parcels['cells']:
    outline, *holes = cell['rings']
    available = Polygon(outline, holes).difference(decks_in_plan)
    pieces = [available] if available.geom_type == 'Polygon' else available.geoms
    areas[cell['id']] = []
    for piece in pieces:
        if piece.geom_type != 'Polygon' or piece.area < 1:
            continue
        piece = orient(piece.simplify(.025, preserve_topology=True))
        rings = [[[round(x, 3), round(z, 3)] for x, z in list(ring.coords)[:-1]] for ring in (piece.exterior, *piece.interiors)]
        anchor = piece.representative_point()
        areas[cell['id']].append({'rings': rings, 'center': [round(anchor.x, 3), round(anchor.y, 3)], 'area': round(piece.area, 3)})

with (root / 'grading-areas.json').open('w', encoding='utf-8', newline='\n') as output:
    output.write('{\n' + ',\n'.join(json.dumps(id) + ':' + json.dumps(areas[id], separators=(',', ':')) for id in areas) + '\n}\n')
print(f'{sum(map(len, areas.values()))} ground zones across {len(areas)} parcels')
