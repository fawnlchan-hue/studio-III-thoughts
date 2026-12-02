"""Derive path-bounded masterplan pieces from the evaluated Maya projection."""
import json
import sys
from collections import Counter, deque
from pathlib import Path

from shapely import LineString, Polygon, contains_xy, prepare, set_precision, union_all
from shapely.geometry.polygon import orient

PATH_COLORS = {(0.5782, 0.7754, 0.9661): "white",
               (0.2684, 0.321, 0.762): "lightBlue",
               (0.174, 0.2107, 0.5225): "blue"}
PROGRAMS = {(0.1693, 0.1621, 0.0944): "public",
            (0.1794, 0.0452, 0.0876): "amenities",
            (0.2063, 0.1714, 0.3219): "commercial",
            (0.2444, 0.1546, 0.352): "commercial",
            (0.214, 0.0917, 0.1527): "residential"}
GRID = 0.015


def polygons(geometry):
    if geometry.geom_type == "Polygon" and not geometry.is_empty:
        yield geometry
    elif hasattr(geometry, "geoms"):
        for part in geometry.geoms:
            yield from polygons(part)


def project(obj, parts):
    vertices = obj["positions"]
    triangles = []
    for part in parts:
        indices = part["triangles"]
        for index in range(0, len(indices), 3):
            coords = [(vertices[i * 3], vertices[i * 3 + 2]) for i in indices[index:index+3]]
            face = Polygon(coords)
            if face.area > 0.0005:
                triangles.append(face)
    return union_all(triangles, grid_size=GRID)


def outline(poly):
    poly = orient(poly)
    return [[[round(x, 3), round(z, 3)] for x, z in list(ring.coords)[:-1]]
            for ring in (poly.exterior, *poly.interiors)]


def roaming_tracks(paths):
    """Find walkable display paths on the wide projected corridors."""
    from math import ceil, floor, hypot

    ground = paths.buffer(-2.7)
    if ground.is_empty:
        return []
    prepare(ground)
    x0, z0, x1, z1 = ground.bounds
    step = 10
    grid = {(x, z) for x in range(floor(x0), ceil(x1), step) for z in range(floor(z0), ceil(z1), step)
            if contains_xy(ground, x, z)}
    adjacent = {point: [] for point in grid}
    for x, z in sorted(grid):
        for dx, dz in ((step, 0), (0, step), (step, step), (step, -step)):
            neighbor = x + dx, z + dz
            if neighbor in grid and ground.covers(LineString([(x, z), neighbor])):
                adjacent[x, z].append(neighbor)
                adjacent[neighbor].append((x, z))
    anchors = [(-690, -40), (-548, 116), (-435, 37), (-375, 141), (-317, 67), (-254, 139),
               (-221, 38), (-119, 159), (38, 56), (226, 24), (357, 110), (425, 146)]
    used = set()
    tracks = []
    for anchor in anchors:
        candidates = [point for point, links in adjacent.items() if links and point not in used]
        if not candidates:
            break
        start = min(candidates, key=lambda point: hypot(point[0] - anchor[0], point[1] - anchor[1]))
        queue = deque([start])
        parents = {start: None}
        depth = {start: 0}
        while queue:
            here = queue.popleft()
            if depth[here] >= 11:
                continue
            for target in adjacent[here]:
                if target in parents:
                    continue
                parents[target] = here
                depth[target] = depth[here] + 1
                queue.append(target)
        finish = max(depth, key=lambda point: (depth[point], hypot(point[0] - start[0], point[1] - start[1])))
        if depth[finish] < 3:
            continue
        route = []
        while finish is not None:
            route.append(finish)
            finish = parents[finish]
        used.update(route)
        tracks.append(route[::-1])
    return tracks


def partition(model):
    from re import findall

    network = next(obj for obj in model["objects"] if obj["group"] == "network")
    corridor = {}
    for name in ("white", "lightBlue", "blue"):
        projected = project(network, [part for part in network["parts"] if PATH_COLORS.get(tuple(part["color"] or ())) == name])
        # Fill tiny internal pinholes between projected polygon faces while keeping the traced edges.
        corridor[name] = set_precision(projected.buffer(0.07).buffer(-0.07), GRID)
    public_paths = union_all(list(corridor.values()), grid_size=GRID)
    # Keep the cell edges inside the land even where projection grid snapping
    # shifts a vertex next to a historical path mesh.
    path_exclusion = set_precision(public_paths.buffer(GRID * 2), GRID)
    sources = []
    for obj in model["objects"]:
        if obj["group"] == "parcels":
            assigned = max(obj["parts"], key=lambda p: len(p["triangles"]))
            sources.append((obj["path"], obj, obj["parts"], PROGRAMS.get(tuple(assigned["color"] or ()), "unassigned")))
    painted = list(network["parts"])
    for part in painted:
        color = tuple(part["color"] or ())
        if color not in PATH_COLORS and color in PROGRAMS:
            sources.append((network["path"] + "::infill-" + PROGRAMS[color], network, [part], PROGRAMS[color]))

    cells = []
    covered = Polygon()
    # The visible parcel set is primary. Later standalone copies and the painted network infill
    # contribute only where there is no already represented colored land.
    for source, obj, parts, use in sources:
        land = project(obj, parts)
        if not land.area:
            continue
        open_areas = land.difference(path_exclusion, grid_size=GRID).difference(covered, grid_size=GRID)
        pieces = sorted((part for part in polygons(open_areas) if part.area >= 5),
                        key=lambda part: (-part.area, part.centroid.x, part.centroid.y))
        if not pieces:
            continue
        covered = union_all([covered, *pieces], grid_size=GRID)
        name = source.split("|")[-2]
        ids = findall(r"Parcel_(\d+)", name)
        label = "Parcel " + ids[-1] if ids else ("Network infill" if "::infill-" in source else name)
        for index, piece in enumerate(pieces, start=1):
            representative = piece.representative_point()
            cells.append({
                "id": source if index == 1 else f"{source}::piece-{index}",
                "source": source,
                "label": label,
                "use": use,
                "rings": outline(piece),
                "center": [round(representative.x, 3), round(representative.y, 3)],
                "area": round(piece.area, 2),
                "y": max(obj["positions"][1::3]),
            })
    labels = Counter(cell["label"] for cell in cells)
    sequence = Counter()
    for cell in cells:
        name = cell["label"]
        if labels[name] > 1:
            sequence[name] += 1
            cell["label"] = f"{name} · {sequence[name]}"
    print(len(cells), "pieces from", len(set(cell["source"] for cell in cells)), "source surfaces", Counter(cell["use"] for cell in cells))
    print("Corridor area", {name: round(geom.area) for name, geom in corridor.items()})
    return {"version": 1, "paths": {name: [outline(poly) for poly in polygons(geom) if poly.area >= 0.25] for name, geom in corridor.items()},
            "cells": cells, "roamingTracks": roaming_tracks(public_paths)}


if __name__ == "__main__":
    source, destination = map(Path, sys.argv[1:])
    result = partition(json.loads(source.read_text(encoding="utf-8")))
    destination.write_text(json.dumps(result, separators=(",", ":")), encoding="utf-8")
