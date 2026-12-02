"""Export evaluated polygon meshes from the Studio III Maya scene.

Usage: mayapy export_maya.py INPUT.ma OUTPUT.json --meters-per-unit 1
"""
import argparse
import json
import os
from pathlib import Path

import maya.standalone

maya.standalone.initialize(name="python")
from maya import cmds
from maya.api import OpenMaya as om


def category(path):
    root, *children = path.split("|")[1:]
    if root == "TERRAIN_GRP":
        return "river" if children[0].startswith("River") else "terrain"
    if root == "CONTEXT_GRP":
        return "context"
    if root == "polySurface92":
        return "network"
    if root.startswith("PERSON_REF"):
        return "figures"
    if root == "PARCELS_GRP" or "Parcel" in root:
        return "parcels"
    if root == "MASSING_GRP":
        return "massing"
    return "detail"


def material_color(shader):
    try:
        materials = cmds.listConnections(shader + ".surfaceShader", source=True, destination=False) or []
        for material in materials:
            for plug in ("color", "baseColor"):
                attribute = material + "." + plug
                if cmds.objExists(attribute):
                    value = cmds.getAttr(attribute)[0]
                    if len(value) == 3:
                        return [round(float(component), 4) for component in value]
    except (RuntimeError, TypeError, ValueError):
        pass
    return None


def display_layers():
    visibility = {}
    for layer in cmds.ls(type="displayLayer"):
        if layer == "defaultLayer":
            continue
        visible = cmds.getAttr(layer + ".visibility")
        for member in cmds.editDisplayLayerMembers(layer, query=True, fullNames=True) or []:
            visibility[member] = visible
    return visibility


def export_scene(source, meters_per_unit):
    cmds.file(str(source), open=True, force=True, prompt=False, executeScriptNodes=False, loadReferenceDepth="none")
    if cmds.upAxis(query=True, axis=True) != "y":
        raise ValueError("Expected a Maya Y-up scene")
    layers = display_layers()
    objects = []
    for path in sorted(set(cmds.ls(type="mesh", long=True, noIntermediate=True, allPaths=True) or [])):
        selection = om.MSelectionList()
        selection.add(path)
        dag = selection.getDagPath(0)
        if not dag.isVisible() or any(not shown and (path == member or path.startswith(member + "|")) for member, shown in layers.items()):
            continue
        mesh = om.MFnMesh(dag)
        if not mesh.numPolygons:
            continue

        # MFnMesh returns internal centimeters. This scene was modeled at a different design scale.
        positions = [round(coordinate * meters_per_unit, 4) for point in mesh.getPoints(om.MSpace.kWorld) for coordinate in (point.x, point.y, point.z)]
        counts, triangles = mesh.getTriangles()
        shaders, face_shaders = mesh.getConnectedShaders(dag.instanceNumber())
        colors = [material_color(om.MFnDependencyNode(shader).name()) for shader in shaders]
        by_material = {}
        cursor = 0
        for face, count in enumerate(counts):
            slot = face_shaders[face] if face < len(face_shaders) else -1
            by_material.setdefault(slot, []).extend(triangles[cursor:cursor + 3 * count])
            cursor += 3 * count
        parts = [{"color": colors[slot] if 0 <= slot < len(colors) else None, "triangles": indices}
                 for slot, indices in by_material.items() if indices]
        if parts:
            objects.append({"path": path, "group": category(path), "positions": positions, "parts": parts})

    return {"version": 1, "source": source.name, "unit": "m", "metersPerMayaUnit": meters_per_unit, "up": "Y", "objects": objects}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--meters-per-unit", type=float, required=True)
    args = parser.parse_args()
    if not (0 < args.meters_per_unit < float("inf")):
        parser.error("--meters-per-unit must be positive and finite")
    model = export_scene(args.source, args.meters_per_unit)
    args.output.write_text(json.dumps(model, separators=(",", ":"), allow_nan=False), encoding="utf-8")
    print(f"Exported {len(model['objects'])} evaluated meshes to {args.output}", flush=True)
    # Standalone plug-in teardown can raise an Arnold access violation after export.
    os._exit(0)
