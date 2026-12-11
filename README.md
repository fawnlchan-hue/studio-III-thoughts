# Mega Fawna's Studio III

An adjustable architectural study model for ARCH 606. Open the [GitHub Pages app](https://fawnlchan-hue.github.io/studio-III-thoughts/) to use the masterplan online.

To run locally:

    node serve.mjs

Open http://127.0.0.1:4173 in a WebGL 2 browser. The app and model are served locally without package installation or a CDN.

## Masterplan

Open **Masterplan** from the masthead for district-scale work.

- **Masterplan → Site rules** fills every program with study massing by default. Site parameters cascade into program and parcel settings. Generated buildings have a minimum usable width of 3 m and a minimum roof height of 5 m above their base. **Minimum module width** can limit subdivisions further. Turn off a program or clear a cell to keep it open.
- Parcels use the imported terrain elevations by default, and the parcel summary shows the ground variation. Enable **Site rules → Site grading** to try terraces toward nearby walks. Adjust maximum grade rise and terrace reach to compare ground profiles. **Parcels → Parcel ground** can use the imported grade or favor a lower or upper adjacent walkway. Generated massing and landmark foundations meet the local ground.
- Under **Site rules → Green / public space**, choose **Landscaping**. The app places trees and planting beds on the imported terrain and traces its existing elevations at 2 m intervals in Plan. Adjust **Planting density** for the program or an individual parcel.
- **Masterplan → Parcels** edits the selected cell. Change its program, populate it with masses, or adjust subdivision, height, and footprint. **New roof variation** changes the height variation along the parcel. **Clear massing** holds the parcel open even when its program is enabled. **Use site / program rules** clears the local massing override.
- **Generate massing** gives the selected parcel a new editable mix of subdivisions, roof settings, courtyards, podiums, and program-specific slabs. **Quick Render** in 3D view makes an illustrated PNG from the current camera and visible layers.
- **3D → Smooth massing** applies two Catmull–Clark subdivision passes to the generated building volumes for on-screen inspection and Quick Render.
- **3D → Saved views** names and recalls camera positions. **Present** opens the current model at the selected viewpoint and steps through views in save order with the Previous and Next buttons or arrow keys. Orbit freely and choose **Reframe** to return to a saved composition. **Save study** includes the viewpoints. The workflow is inspired by [Poly Nation’s saved views and live presentation mode](https://github.com/heyvian/poly-nation#design-workflow).
- In **Saved views → Camera controls**, edit the camera position and aim point in metres. Choose **Perspective** and set a 12–200 mm focal length, or choose **Orthographic** for a parallel view. **Save view** and **Update camera** keep the position, aim and lens with the viewpoint for presentations and Quick Render.
- Low-poly blocks follow the colored parcel edges, with seam width adjustable from 1.5 to 5 m. **Subdivision** offers proportional pieces, a single continuous form, paired ribbons, and a radial fan. Fan seams lead to a shared open junction. **Split rotation** turns the layout within the parcel while each connected outline stays intact. **Boundary & fill → Courtyard** carves an oval opening through the massing to expose the parcel ground. **Size** scales both axes, **Stretch** sets their ratio, and **Rotation** turns the oval and its approaches. The parcel summary shows the fitted dimensions. The cut reshapes the blocks it intersects and preserves the surrounding layout and roof flow.
- In **Height**, **Roof shape** sets one surface of connected low-poly planes across the parcel. Several folds along the length and width shape the crest and slopes before subdivision cuts it into extrusions. **Roof peak position** moves the high point south or toward the north river edge while lowering the opposite end. **Roof relief** controls the rise and fall, and **Roof twist** controls the roll. Choose **Flowing crest**, **Raised canopy**, **Twisted saddle**, or **Level roof** for the site, a program, or one parcel.
- **Ground & openings → Layered podium** adds stepped slabs, planted terraces, and a surfaced ground-level passage beneath the upper tiers. The passage can seek nearby paths and underpasses, add a side walk where there is room for another connection, or follow a manual bearing. Bridges connect massing pieces when both ends fit fully within the forms. A bridge needs at least 4 m of width and 3 m of height, with at least 3 m of headroom below. In **Building Design → Ground**, the same podium follows the silhouette of the placed OBJ. **Tectonic intent** adds shade fins, perforated panels, or viewing gaps.
- Residential podiums use slim slabs with tapered supports that flare into their undersides. Public amenities use the terraced podium. **Base glazing** can add recessed soft-blue glass below the first slab while keeping passages open.
- **Residential storeys** gives high-rise apartments, stacked row housing, and single-detached homes repeated slab edges spaced 3–4 m apart, with a tapered façade connection between levels. Edit the settings under **Site rules → Residential** or on an individual residential parcel. Plain residential keeps the simple massing style.
- **Commercial storeys** offers shallow or projecting slab edges spaced 3–4 m apart. Apply a style under **Site rules → Commercial** or edit an individual commercial parcel. Plain commercial keeps the simple massing style.
- Set the podium to **3–3.5 m floor-to-floor** and choose **1–5 storeys**. A one-storey podium works as a shallow base with a terrace beside the building. For taller podiums, **Massing bridges** joins selected pieces above the passages. **Deeper terrace side** controls which side steps back farther. **Ground landscape** places beds and trees at grade independently of terrace planting.
- Select a cell and click **Merge cells**, then click a highlighted neighbor on the plan to join the two masses above the mapped path. Use **Span settings** to adjust the join or **Delete** beside a saved merge to remove it. A dashed outline shows the overhead volume in plan.
- **Span settings → Clearance measured from** can reference a traced network layer. For a lower passage beneath a connection, trace the path and set its ground condition to **Recessed below terrain** in **Network**. The span clearance is measured above that route's level.
- In **Building Design**, click **Place major building** to upload a Y-up OBJ or **Use supplied Arena**. Name the building, select one or more cells on the plan, and confirm. One model spans the selected site at its original scale. Use **Fit to site** or adjust scale, rotation, dimensions and ground conditions manually. Each placement becomes a named point of interest. Generated massing and parks in its cells are hidden unless **Keep generated massing** is enabled.
- Use **Edit site cells** to change the assignment, or **Replace OBJ** to preserve the placement while swapping geometry. Model bridges and openings across paths in the OBJ. Adjust the entrance bearing and forecourt, then choose a mapped path or traced junction. The placement readout reports the approximate bounds, approach length and grade change.
- **Masterplan → Network** traces high, moderate and low connections over the Maya guide. Click existing nodes to join paths. Select a segment to change its tier or delete it. Name destination nodes or select a placed building, then compare the same trip for residents, visitors and event crowds. Results show distance, detour and use of the high tier.
- **Network → Test a walk** compares the direct route, an elevated route, and a route through named cultural or public stops to the same destination. Click a row to show it on the map. The comparison lists distance, above-grade length, and stops along the way. Use **Destination type → Culture / community** to mark a place such as a gallery, market or community hub on the network.
- **Masterplan → Sun study** uses 51.046° N, 114.100° W and Calgary local time, with historical clock changes and permanent Alberta Time from November 2026. The model's −Z direction is north. Set the date and drag **Time of day** for moving 3D shadows. In Plan, the parcel overlay shows average direct exposure in W/m² or the day total in kWh/m². Select a parcel for its reading and switch between roofs with exposed ground and ground beneath the massing. The estimate uses clear skies, sampled surfaces, and ray tests against the model. Daily exposure integrates half-hour samples. [NOAA solar calculation details](https://gml.noaa.gov/grad/solcalc/calcdetails.html) · [Alberta Time](https://www.alberta.ca/albertas-new-time-system-abt).
- **Layered ground & transfers** sets each tier's ground width, elevation or level datum, and X/Z offset. Compare tiers together or hide and test them independently. A shared node at the same level can join tiers automatically unless you keep it separate. To connect shifted or stacked tiers, choose their endpoints and add a ramp, stairs, bridge or at-grade junction. The transfer readout shows plan run and rise. A drawn crossing without a junction stays separate.
- **Drawing → Drawing Studio** opens the adapted [Drawing Studio](https://github.com/heyvian/dr-fixboi-drawing-studio) with the author's permission. **Sync design** sends the current Masterplan and Building Design geometry into the sheet. It retains the current sheet options when syncing changes to the same model scope. The upstream version is recorded in `drawing-studio/UPSTREAM.json`.
- **Drawing → Quick sheets** projects the design into a plan, section, elevation or axonometric with vector SVG/PDF export. The independent hidden-line test samples a depth mask while keeping the visible output vector.
- **Drawing → Physical model** exports the same scaled crop in separate layers. **Terrain only** gives a relief STL or millimetre SVG profiles to cut from the specified sheet stock and stack from the bottom up. **Proposed massings** prints flat-bottomed parcel solids registered to the crop. Automatic resolution keeps more detail on larger physical models. Choose a parcel to override its resolution, omit it from the layer, or export it separately.
- **Drawing → Plan diagram** composes plan layers and callouts into an editable SVG with a scale bar and tested walk. Save the masterplan as JSON to carry settings, routes, placements and imported OBJ files between browsers.
- **Find a setting** searches labels and common terms and opens the matching inspector. For parcel settings, select a parcel first.
- The canvas stays in view while you scroll through settings. In Masterplan 3D, open **Scene layers** to show or hide context, study massing, routes, and roaming fauna.
- **Appearance** sets color and texture by program or hierarchy tier. **Site rules → Height** adjusts the river height gradient. **3D → Scene layers → People & animals** hides roaming pedestrians, bicycles, and fauna together. The individual layer switches keep their settings when you turn the group back on.
- **Appearance → Path hierarchy** adjusts the thickness and 3D visibility of each imported network deck. The deck grows down from the OBJ's walking surface. Set its thickness to zero for a surface-only view, or use **Scene layers → Network decks** to toggle the full network.
- A refresh on the same browser restores the working study, selected cell, open inspector sections, plan extent and 3D camera. **Save study** downloads a portable copy of the design settings and imported files.

The parcel layout comes from `Parcels_Separated.obj`. Its material slots map to the app's four programs. `lambert8SG` is Commercial, `lambert9SG` is Public amenities, `lambert10SG` is Residential, and `lambert11SG` is Green / public space. Edit any classification in **Parcel program**.

## Maya conversion

The browser loads a site snapshot derived from `West_Village_3D_11-27-26._V2.ma` with separately updated OBJ layers. Maya evaluated the construction history before export. The data preserves source paths, world placement and face-material slots, and interprets one internal Maya centimetre as one design metre. The browser scale was calibrated using the source Maya scene's 1.8-unit person references. The mesh named `polySurface92` is grouped as the site network based on its extents matching `Network3`. The palette in the browser is informed by your three Phase 2 diagrams.

The snapshot includes the site terrain, river, existing buildings, network, and parcels. Proposed massing comes from the study rules and building placements. Geometry edits are independent transforms over the baked mesh. They do not reconnect the network, regenerate parcel boundaries, create new floors, or modify Maya history.

To refresh the derived mesh data with Maya 2027, run:

    mayapy tools/export_maya.py path/to/source.ma data/west-village.json --meters-per-unit 1

The converter opens the scene with script nodes disabled and resolves no external references. It does not save the Maya file. The source Maya and course slides are kept outside the repository. The derived visible geometry in `data/west-village.json` is part of the app.

The **Existing buildings** layer uses a simplified, flat-shaded copy of the Maya context. After a full Maya export, run the context simplifier once on the new snapshot. Use the `meshopt_simplifier.js` file from the [meshoptimizer 1.3.0 package](https://registry.npmjs.org/meshoptimizer/-/meshoptimizer-1.3.0.tgz).

    node tools/simplify_context.mjs data/west-village.json path/to/meshopt_simplifier.js

The site uses three separate OBJ layers for terrain, river, and existing buildings. The terrain uses flat shading, with parcel colours applied directly to its faces. The December 6 terrain and building context share the parcel coordinates. The supplied river matched the previous river in X and Y, with a +2572.027766 m displacement in Z. Refresh these layers in the site snapshot with the measured correction:

    node tools/update_site.mjs path/to/Terrain_December_06.obj path/to/River.obj path/to/Building_Context_December_06.obj data/west-village.json -2572.027766

After replacing the Maya export, regenerate the path-bounded plan cells with Python and Shapely:

    python tools/build_cells.py data/west-village.json data/path-cells.json

The script subtracts the projected blue, light-blue and white path materials from colored land, removes overlapping copies, and keeps each connected piece with at least 5 m² of plan area. Runtime polygon offsets and clipping use the vendored Clipper 6.4.2 module under its Boost licence.

Import a named, material-assigned parcel OBJ against the previous parcel snapshot. The converter uses the flat plan geometry, samples the site terrain in 3D, and records overlapping old and new parcels so the app can carry over saved studies.

    node tools/import_parcels.mjs path/to/Parcels_Separated.obj path/to/previous-path-cells.json data/west-village.json data/path-cells.json

After the parcel update, **Previous parcel study** downloads the earlier study from browsers that had saved one. It retains edits tied to parcels omitted from the new source.

The 3D decks use the supplied `Network_Smooth.obj`. Keep revision exports Y-up and aligned to the terrain and parcels. The network OBJ can identify the three walkway surfaces with `high`, `moderate`, and `low` object, group, or material names. Regenerate the compact deck geometry after an OBJ revision with:

    node tools/prepare_network.mjs path/to/Network_Smooth.obj data/networks-layered.json

Regenerate the exposed parcel ground footprints after changing the walkway or parcel geometry:

    python tools/build_grading_areas.py

The browser renderer uses [Three.js r187](https://github.com/mrdoob/three.js), OrbitControls and OBJLoader, vendored under the included MIT licence.
