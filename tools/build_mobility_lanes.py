"""Extract a connected lane graph and cross-sections from the dark-blue deck."""
import heapq
import json
from collections import defaultdict
from math import ceil, hypot
from pathlib import Path

from shapely import LineString, MultiLineString, MultiPoint, Point, Polygon
from shapely import line_merge, prepare, shortest_line, union_all, voronoi_polygons


def lines_of(geometry):
    if geometry.is_empty:
        return []
    if geometry.geom_type == 'LineString':
        return [geometry]
    return [line for part in geometry.geoms for line in lines_of(part)] if hasattr(geometry, 'geoms') else []


def endpoints(lines):
    linked = defaultdict(list)
    for i, line in enumerate(lines):
        linked[line.coords[0]].append(i)
        linked[line.coords[-1]].append(i)
    return linked


def components(lines):
    linked = endpoints(lines)
    visited = set()
    groups = []
    for i in range(len(lines)):
        if i in visited:
            continue
        part, queue = [], [i]
        while queue:
            index = queue.pop()
            if index in visited:
                continue
            visited.add(index)
            line = lines[index]
            part.append(line)
            queue.extend(linked[line.coords[0]])
            queue.extend(linked[line.coords[-1]])
        groups.append(MultiLineString(part))
    return groups


def outward_end(line, safe):
    start = Point(line.coords[0])
    inside = line.interpolate(min(6, line.length * .62))
    dx, dz = start.x - inside.x, start.y - inside.y
    length = hypot(dx, dz)
    if length < .1:
        return line
    aim = (start.x + 13 * dx / length, start.y + 13 * dz / length)
    ray = LineString([start, aim])
    segment = next((part for part in lines_of(ray.intersection(safe)) if part.distance(start) < .008), None)
    if segment is None or segment.length < .25:
        return line
    end = max((segment.coords[0], segment.coords[-1]), key=lambda p: start.distance(Point(p)))
    return LineString([end, *line.coords])


def make_graph(footprint):
    safe = footprint.buffer(-.30)
    prepare(safe)
    rim = footprint.boundary
    boundaries = lines_of(footprint.boundary.segmentize(1.5))
    sites = MultiPoint([point for ring in boundaries for point in ring.coords])
    voronoi = voronoi_polygons(sites, only_edges=True)
    segments = [edge for edge in voronoi.geoms if safe.covers(edge)]
    lines = lines_of(line_merge(union_all(segments, grid_size=.003)))

    for _ in range(4):
        linked = endpoints(lines)
        trimmed = []
        for line in lines:
            a, b = line.coords[0], line.coords[-1]
            tip = a if len(linked[a]) == 1 else b if len(linked[b]) == 1 else None
            join = b if tip == a else a
            reach = max(12, min(30, rim.distance(Point(join)) * 1.8))
            if tip is None or line.length >= reach:
                trimmed.append(line)
        lines = lines_of(line_merge(MultiLineString(trimmed)))

    groups = components(lines)
    while len(groups) > 1:
        links = [shortest_line(a, b) for i, a in enumerate(groups) for b in groups[:i]]
        bridges = [link for link in links if link.length < 4 and safe.covers(link)]
        if not bridges:
            raise ValueError('Could not join the lane graph within the deck footprint.')
        lines = lines_of(line_merge(union_all([*lines, min(bridges, key=lambda g: g.length)], grid_size=.003)))
        next_groups = components(lines)
        if len(next_groups) >= len(groups):
            raise ValueError('A deck join did not connect to both lane branches.')
        groups = next_groups

    linked = endpoints(lines)
    extended = []
    for line in lines:
        a, b = line.coords[0], line.coords[-1]
        if len(linked[a]) == 1:
            line = outward_end(line, safe)
        if len(linked[b]) == 1:
            line = outward_end(line.reverse(), safe).reverse()
        simplified = line.simplify(.40)
        extended.append(simplified if safe.covers(simplified) else line)
    return extended


def network_distances(lines, linked):
    start = min(linked)
    distances = {start: 0}
    queue = [(0, start)]
    while queue:
        distance, node = heapq.heappop(queue)
        if distance != distances[node]:
            continue
        for i in linked[node]:
            line = lines[i]
            end = line.coords[-1] if line.coords[0] == node else line.coords[0]
            new_distance = distance + line.length
            if new_distance < distances.get(end, float('inf')):
                distances[end] = new_distance
                heapq.heappush(queue, (new_distance, end))
    return distances


def station_sections(line, footprint):
    count = max(3, ceil(line.length / 1.7))
    sections = []
    distances = {line.length * i / count for i in range(count + 1)}
    cumulative = 0
    coords = list(line.coords)
    for a, b in zip(coords, coords[1:]):
        cumulative += hypot(b[0] - a[0], b[1] - a[1])
        if line.length - cumulative > .002:
            distances.add(cumulative)
    for distance in sorted(distances):
        if sections and distance - previous < .002:
            continue
        point = line.interpolate(distance)
        before = line.interpolate(max(0, distance - 2.1))
        after = line.interpolate(min(line.length, distance + 2.1))
        dx, dz = after.x - before.x, after.y - before.y
        span = hypot(dx, dz)
        if span < .001:
            continue
        nx, nz = -dz / span, dx / span
        ray = LineString([(point.x - nx * 44, point.y - nz * 44), (point.x + nx * 44, point.y + nz * 44)])
        cross = next((part for part in lines_of(footprint.intersection(ray)) if part.distance(point) < .005), None)
        if cross is None:
            raise ValueError(f'Lane station at {point} is outside the deck.')
        room = [(x - point.x) * nx + (z - point.y) * nz for x, z in (cross.coords[0], cross.coords[-1])]
        sections.append([round(value, 4) for value in (point.x, point.y, nx, nz, max(room), -min(room))])
        previous = distance
    if len(sections) < 2:
        raise ValueError('Lane branch has no usable cross-sections.')
    return sections


def main():
    root = Path(__file__).resolve().parents[1]
    decks = json.loads((root / 'data/networks-layered.json').read_text(encoding='utf-8'))
    blue = next(deck for deck in decks if deck['tier'] == 'high')
    vertices = list(zip(blue['positions'][0::3], blue['positions'][2::3]))
    indices = blue['triangles']
    triangles = [Polygon(vertices[index] for index in indices[i:i + 3]) for i in range(0, len(indices), 3)]
    footprint = union_all([face for face in triangles if face.area > .001], grid_size=.015)
    lines = make_graph(footprint)
    linked = endpoints(lines)
    distances = network_distances(lines, linked)
    if len(distances) != len(linked):
        raise ValueError('The exported lane graph is disconnected.')
    ids = {point: i for i, point in enumerate(linked)}
    nodes = [[round(x, 4), round(z, 4), len(linked[x, z]), round(footprint.boundary.distance(Point(x, z)), 3)] for x, z in linked]
    branches = []
    for line in sorted(lines, key=lambda entry: (-entry.length, entry.coords[0])):
        if distances[line.coords[-1]] < distances[line.coords[0]]:
            line = line.reverse()
        branches.append([ids[line.coords[0]], ids[line.coords[-1]], station_sections(line, footprint)])
    target = root / 'data/micromobility.json'
    polygons = [footprint] if footprint.geom_type == 'Polygon' else footprint.geoms
    outline = [[[round(x, 3), round(z, 3)] for x, z in list(ring.coords)[:-1]]
               for polygon in polygons for ring in (polygon.exterior, *polygon.interiors)]
    with target.open('w', encoding='utf-8', newline='\n') as output:
        output.write('{"outline":' + json.dumps(outline, separators=(',', ':')) + ',\n')
        output.write('"nodes":' + json.dumps(nodes, separators=(',', ':')) + ',"branches":[\n')
        output.write(',\n'.join(json.dumps(branch, separators=(',', ':')) for branch in branches))
        output.write('\n]}\n')
    print(f'{len(branches)} joined branches covering {sum(line.length for line in lines):.0f} m')


if __name__ == '__main__':
    main()
