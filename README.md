# West Village · Studio III

An adjustable architectural study model for ARCH 606. Run:

    node serve.mjs

Open http://127.0.0.1:4173 in a WebGL 2 browser. The app and model are served locally without package installation or a CDN.

## Model study

- Use **Axo**, **Plan**, or **Elevation**, then **Project** or **Site** to frame the intended study area.
- Select an element in the viewport or Inspector. Change its height or plan dimensions as a percentage of the Maya geometry, rotate around Y, move in plan, or change elevation in metres. Scaling uses the centre of the footprint and the bottom of the element as its anchor. Flat meshes have no height control.
- Use the Phase 2 program palette to recolour study elements. Color assignments are for visual comparison. They do not carry inferred area, quantities or circulation.
- Compare massing, context, terrain, river, site network and parcel layers independently. **Section preview** clips along a world axis. It's an open cut through the meshes, with no generated cut faces.
- **Save study** downloads the editable settings. Reopen those settings on another browser running this revision of the app. The browser also remembers the latest edit on the current device.
- The PNG is a snapshot of the current camera and cut. The OBJ contains visible, transformed triangles in metres and Y-up without materials or clipping. Find the original Phase 3 checklist and drawing-overlay tools under **Redlines & brief**.

## Maya conversion

The browser loads a snapshot of 165 evaluated, scene-visible polygon meshes from `West_Village_3D_11-27-26._V2.ma`. Maya evaluated the construction history before export. The data preserves source paths, world placement and face-material slots, and interprets one internal Maya centimetre as one design metre. The scene is tagged centimetres, but its person-reference meshes are 1.8 units high. The browser scale uses those figures as 1.8 m and has not been surveyed against the site. The mesh named `polySurface92` is grouped as the site network based on its extents matching `Network3`. The palette in the browser is informed by your three Phase 2 diagrams. The view uses softer colours for terrain, river and the surrounding buildings.

Hidden alternates and archive objects, Maya cameras, image references, textures, and script nodes are outside the browser snapshot. Geometry edits are independent transforms over the baked mesh. They do not reconnect the network, regenerate parcel boundaries, create new floors, or modify Maya history.

To refresh the derived mesh data with Maya 2027, run:

    mayapy tools/export_maya.py path/to/source.ma data/west-village.json --meters-per-unit 1

The converter opens the scene with script nodes disabled and resolves no external references. It does not save the Maya file. The source Maya and course slides are kept outside the repository. The derived visible geometry in `data/west-village.json` is part of the app.

The browser renderer uses [Three.js r187](https://github.com/mrdoob/three.js) and its OrbitControls, vendored under the included MIT licence.
