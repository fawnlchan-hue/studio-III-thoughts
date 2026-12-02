# Mega Fawna's Studio III

An adjustable architectural study model for ARCH 606. Open the [GitHub Pages app](https://fawnlchan-hue.github.io/studio-III-thoughts/) to use the masterplan online.

To run locally:

    node serve.mjs

Open http://127.0.0.1:4173 in a WebGL 2 browser. The app and model are served locally without package installation or a CDN.

## Masterplan

Open **Masterplan** from the masthead for district-scale work.

- **Design → Site rules** fills every program with study massing by default. Site parameters cascade into program and parcel settings. Turn off a program or clear a cell when you want to keep it open. Selecting an empty cell shows if its current setback or subdivision leaves no usable footprint.
- **Development → Parcels** edits the selected cell. Change its program, populate it with masses, or adjust density, height variation, diversity, and footprint. **New variation** changes the seeded arrangement. **Clear massing** holds the parcel open even when its program is enabled. **Use site / program rules** clears the local massing override.
- Organic massing follows the actual colored pieces between the three path surfaces. Under **Boundary & fill**, set the inward setback, coverage and corner radius. Choose a continuous form or split it with curved bands, paired or staggered ribbons, radial cuts or wider-spaced clusters. Courtyards can be carved in the whole cell, in individual modules or at both scales. The coverage readout measures the generated footprint against the land left after the setback. In 3D, the selected cell is outlined and **Frame parcel** zooms to the piece.
- Select a cell and click **Merge cells**, then click a highlighted neighbor on the plan to join the two masses above the mapped path. Use **Span settings** to adjust the join or **Delete** beside a saved merge to remove it. A dashed outline shows the overhead volume in plan.
- Place the supplied Arena OBJ or a casino or tower placeholder. **Import OBJ** replaces that landmark type with your Y-up model. Source units are interpreted at the West Village study scale. Automatically fit the footprint or change its scale, rotation and plan offsets. An imported landmark sits on the sampled terrain. A landmark replaces generated massing in its parcel unless **Keep generated massing** is enabled.
- Adjust the entrance bearing and forecourt, then choose the junction it connects to. The plan reports the approach length, parcel overlap and estimated entry grade change. The entrance is a conceptual point on the placement envelope. The site has no detailed door locations, graded ramp or accessibility check.
- **Development → Network** traces high, moderate and low connections over the Maya guide. Click existing nodes to join paths. Select a segment to change its tier or delete it. Name destination nodes, then compare the same trip for residents, visitors and event crowds. Select a comparison row to see its route on the plan. Results show distance, detour and use of the high tier. These tests use hierarchy preferences and do not assess crowd capacity or obstacles along an approach.
- **Layered ground & transfers** sets each tier's ground width, elevation or level datum, and X/Z offset. Compare tiers together or hide and test them independently. A shared node at the same level can join tiers automatically unless you keep it separate. To connect shifted or stacked tiers, choose their endpoints and add a ramp, stairs, bridge or at-grade junction. The transfer readout shows plan run and rise. A drawn crossing without a junction stays separate.
- **Drawing → Drawing sheets** projects the design into a plan, section, elevation or axonometric. Set the direction, cut position, layers, paper, scale and lineweights. Export vector SVG or PDF, and save named sheet settings to reopen in this browser. The hidden-line test samples a depth mask while keeping the visible output vector.
- **Drawing → Plan diagram** composes plan layers and callouts into an editable SVG with a scale bar and tested walk. Save the masterplan as JSON to carry settings, routes, placements and imported OBJ files between browsers.
- **Find a setting** searches labels and common terms and opens the matching inspector. For parcel settings, select a parcel first.
- The canvas stays in view while you scroll through settings. In Masterplan 3D, open **Scene layers** to show or hide context, study massing, routes, and roaming fauna.
- A refresh on the same browser restores the working study, selected cell, open inspector sections, plan extent and 3D camera. **Save study** downloads a portable copy of the design settings and imported files.

Parcel categories are inferred from the four Maya parcel material colours and the Phase 2 diagrams. Edit any classification in **Parcel program**. The 3D Study and Masterplan keep independent study files.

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

After replacing the Maya export, regenerate the path-bounded plan cells with Python and Shapely:

    python tools/build_cells.py data/west-village.json data/path-cells.json

The script subtracts the projected blue, light-blue and white path materials from colored land, removes overlapping copies, and keeps each connected piece with at least 5 m² of plan area. Runtime polygon offsets and clipping use the vendored Clipper 6.4.2 module under its Boost licence.

The browser renderer uses [Three.js r187](https://github.com/mrdoob/three.js), OrbitControls and OBJLoader, vendored under the included MIT licence.
