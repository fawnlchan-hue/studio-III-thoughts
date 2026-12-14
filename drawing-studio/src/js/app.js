// App bootstrap for file and project operations, the model layer list, and the handoff between
// the 3D viewer and the drawing workspace.

(() => {
  const status = $('importStatus'),
    fileMenu = $('fileMenu'),
    fileMenuToggle = $('fileMenuToggle'),
    dropZone = $('dropZone'),
    fileInput = $('fileInput'),
    replaceRhinoInput = $('replaceRhinoInput'),
    controls = $('drawingControls'),
    workspace = $('drawingsPhase'),
    fileName = $('fileName'),
    layerList = $('layerList'),
    unitSelect = $('unitSelect'),
    saveProject = $('saveProject'),
    replaceRhinoModel = $('replaceRhinoModel'),
    projectModelSource = $('projectModelSource');
  let current = null, // the model currently drawn
    lastFile = null, // a file or a deferred OBJ for the synced Masterplan
    projectId = null,
    projectName = '',
    busy = false,
    mode = 'draw'; // 'nav' (3D navigation) or 'draw' (the drawing sheet)
  let selectedArea = null, areaStart = null, areaCamera = null;
  const areaOverlay = $('navAreaOverlay'), areaBox = $('navAreaBox'), areaToggle = $('navSelectArea');

  function setAreaTool(armed) {
    areaOverlay.toggleAttribute('data-armed', armed);
    areaOverlay.hidden = !armed && !selectedArea;
    areaToggle.setAttribute('aria-pressed', String(armed));
    $('navClearArea').hidden = !selectedArea;
  }
  function clearArea() {
    selectedArea = areaStart = areaCamera = null;
    areaBox.hidden = true;
    setAreaTool(false);
    $('navToDrawing').textContent = 'Capture to sheet';
  }
  function captureView() {
    const snapshot = viewer.snapshot();
    return selectedArea ? { ...snapshot, region: selectedArea } : snapshot;
  }

  // Seed a new sheet from the camera. Later camera changes reach the sheet on explicit capture.
  function setMode(next, capture = false) {
    const snapshot = current && viewer.ok && next === 'draw' ? captureView() : null;
    mode = next;
    workspace.dataset.mode = next;
    $('navStage').hidden = next !== 'nav';
    $('drawingStage').hidden = next !== 'draw';
    $('skipViewport').href = next === 'nav' ? '#navCanvas' : '#drawingSheet';
    $('modeNav').setAttribute('aria-pressed', String(next === 'nav'));
    $('modeDraw').setAttribute('aria-pressed', String(next === 'draw'));
    if (next === 'nav') {
      openDrawingWorkspace.suspend();
      viewer.redraw();
    } else {
      if (viewer.ok) viewer.suspend();
      if (snapshot) openDrawingWorkspace.setBase(snapshot, capture);
      else if (current) openDrawingWorkspace.refresh();
    }
  }

  // Show a message under the header. 'kind' is '' (info), 'warn' or 'error'; 'lines' are bullet points.
  function say(text, kind = '', lines = []) {
    status.hidden = !text;
    status.className = 'import-status ' + kind;
    status.replaceChildren(document.createTextNode(text));
    if (lines.length) {
      const list = document.createElement('ul');
      for (const line of lines) list.append(Object.assign(document.createElement('li'), { textContent: line }));
      status.append(list);
    }
  }
  const canReplaceRhino = () => Boolean(current && /\.3dm$/i.test(lastFile?.name ?? ''));
  function setImportBusy(value) {
    busy = value;
    workspace.setAttribute('aria-busy', String(value));
    workspace.inert = value;
    for (const control of [$('openFile'), $('openFileZone'), $('openProject'), $('loadSample'), $('loadSampleZone')])
      control.disabled = value;
    unitSelect.disabled = value || !lastFile;
    saveProject.disabled = value || !current;
    replaceRhinoModel.disabled = value || !canReplaceRhino();
    projectModelSource.hidden = !lastFile;
    projectModelSource.textContent = lastFile ? 'Source model · ' + lastFile.name : '';
  }
  function loadingModel(message, done, total) {
    say(message, 'loading');
    const progress = document.createElement('progress');
    progress.className = 'studio-progress';
    progress.setAttribute('aria-label', 'Model import progress');
    if (total > 0) {
      progress.max = total;
      progress.value = done;
    }
    status.append(progress);
  }
  const yieldForImport = () => new Promise((resolve) => setTimeout(resolve, 20));
  const embedded = new URLSearchParams(location.search).has('embedded') && window.parent !== window;
  let siteScope = null, siteModel = null, showModelAfterImport = false;
  let masterplanViews = [], masterplanViewToOpen = '';

  function makeSiteFile(builder) {
    const encoder = new TextEncoder(), parts = [];
    const lines = ['# Mega Fawna Studio III · metres, Z up'];
    let base = 1;
    function append(line) {
      lines.push(line);
      if (lines.length >= 16384) {
        parts.push(encoder.encode(lines.join('\n') + '\n'));
        lines.length = 0;
      }
    }
    function vertex(positions, offset) {
      append(`v ${positions[offset]} ${positions[offset + 1]} ${positions[offset + 2]}`);
    }
    for (const object of builder.objects) {
      append('g ' + object.name);
      if (object.indices) {
        for (let i = 0; i < object.positions.length; i += 3) vertex(object.positions, i);
        for (let i = 0; i < object.indices.length; i += 3)
          append(`f ${base + object.indices[i]} ${base + object.indices[i + 1]} ${base + object.indices[i + 2]}`);
        base += object.positions.length / 3;
      }
      for (let i = 0; i < object.segs.length; i += 6) {
        vertex(object.segs, i);
        vertex(object.segs, i + 3);
        append(`l ${base} ${base + 1}`);
        base += 2;
      }
    }
    parts.push(encoder.encode(lines.join('\n')));
    return new File(parts, 'West-Village.obj', { type: 'text/plain' });
  }

  const workingModelFile = () => lastFile?.create ? lastFile.create() : lastFile;

  function syncMasterplanViews() {
    const siteAvailable = openDrawingWorkspace.canRenderCapture();
    openDrawingWorkspace.setMasterplanViews(siteAvailable ? masterplanViews : []);
    if (siteAvailable && !busy && masterplanViewToOpen) {
      openDrawingWorkspace.openMasterplanView(masterplanViewToOpen);
      masterplanViewToOpen = '';
    }
  }

  // Same-origin handoff from Mega Fawna's Design workspace. Keep the first
  // datum and sheet settings when later revisions update the same model scope.
  if (embedded) {
    document.body.classList.add('mega-fawna-embedded');
    window.addEventListener('message', async event => {
      if (event.origin !== location.origin || event.source !== window.parent) return;
      if (event.data?.type === 'mega-fawna:saved-views') {
        const { views, open } = event.data;
        masterplanViews = Array.isArray(views)
          ? views.filter(view => typeof view?.name === 'string' && validSavedCamera(view.frame))
          : [];
        if (open) masterplanViewToOpen = open;
        syncMasterplanViews();
        return;
      }
      if (event.data?.type === 'mega-fawna:plan-diagram') {
        if (event.data.open) {
          if (!current) {
            dropZone.hidden = true;
            $('skipViewport').hidden = false;
            $('modeDraw').disabled = false;
            $('modeNav').disabled = false;
            fileName.hidden = false;
            fileName.textContent = 'West Village plan diagram';
            controls.inert = false;
            workspace.querySelector('.project-browser').hidden = true;
          }
          if (mode !== 'draw' || $('drawingStage').hidden) setMode('draw');
        }
        openDrawingWorkspace.setPlanDiagram(event.data);
        if (event.data.open) window.parent.postMessage({ type: 'mega-fawna:diagram-ready' }, location.origin);
        return;
      }
      if (event.data?.type !== 'mega-fawna:design') return;
      const { meshes, scope, study } = event.data;
      if (!Array.isArray(meshes) || !['project','site'].includes(scope)) return;
      if (busy) {
        window.parent.postMessage({ type: 'mega-fawna:drawing-error' }, location.origin);
        return;
      }
      const id = 'mega-fawna:west-village:' + scope + (typeof study === 'string' && /^[a-z0-9-]{1,64}$/.test(study) ? ':' + study : '');
      const replacing = siteScope === scope && current === siteModel;
      setImportBusy(true);
      try {
        loadingModel('Preparing West Village drawing geometry…');
        await yieldForImport();
        const builder = new ModelBuilder('West Village');
        const sourcePoint = ([x, y, z]) => [-x, z, y];
        for (const mesh of meshes) {
          const name = mesh.label || mesh.group;
          const colour = /^#[0-9a-f]{6}$/i.test(mesh.color ?? '') ? rgb(mesh.color) : undefined;
          const layer = builder.layer(name, colour);
          const record = builder.object(layer, name, typeof mesh.objectColor === 'string' ? rgb(mesh.objectColor) : undefined);
          if (mesh.polylines) {
            for (const line of mesh.polylines) for (let i = 1; i < line.length; i++) {
              builder.seg(record, sourcePoint(line[i - 1]), sourcePoint(line[i]));
            }
            continue;
          }
          const positions = mesh.positions;
          for (let i = 0; i < positions.length; i += 3) {
            const y = positions[i + 1];
            positions[i] *= -1;
            positions[i + 1] = positions[i + 2];
            positions[i + 2] = y;
          }
          builder.indexed(record, positions, mesh.indices);
        }
        const model = registerComponents(builder.finish(resolveModelUnits('m'), replacing ? current.datum : undefined));
        show(model, 'West Village design', replacing ? { identity:id, replacement:'Design workspace' }
          : { identity:id, project:{mode:showModelAfterImport ? 'nav' : 'draw'} });
        lastFile = { name: 'West-Village.obj', create: () => makeSiteFile(builder) };
        projectId = null;
        projectName = '';
        siteScope = scope;
        siteModel = model;
        $('renderCapturedView').hidden = !openDrawingWorkspace.canRenderCurrentCapture();
        window.parent.postMessage({type:'mega-fawna:drawing-ready'}, location.origin);
      } catch (error) {
        say('Could not open the site design: ' + error.message,'error');
        window.parent.postMessage({type:'mega-fawna:drawing-error',message:error.message},location.origin);
      } finally {
        showModelAfterImport = false;
        setImportBusy(false);
        syncMasterplanViews();
      }
    });
    window.parent.postMessage({type:'mega-fawna:drawing-online'}, location.origin);
  }

  // Hand a finished model to the workspace and rebuild the layer list.
  function show(model, label, { identity, reinterpret = false, project = null, replacement = null } = {}) {
    clearArea();
    const unitRatio = reinterpret ? model.units.metresPerUnit / current.units.metresPerUnit : 1;
    const reuse = Boolean(reinterpret || replacement);
    current = model;
    workspace.querySelector('.project-browser').hidden = false;
    controls.inert = false;
    dropZone.hidden = true;
    $('skipViewport').hidden = false;
    fileName.hidden = false;
    fileName.textContent = label;
    fileName.title = label;
    openDrawingWorkspace(model, { fresh: !reuse, identity, project: project?.drawings, replace: Boolean(replacement) });
    buildLayerList(model);
    if (reuse) {
      if (viewer.ok) viewer.setModel(model, false, unitRatio);
    } else if (viewer.ok) {
      for (const id of ['modeNav', 'modeDraw']) $(id).disabled = false;
      if (project?.mode === 'draw') $('navStage').hidden = true;
      else setMode('nav');
      viewer.setModel(model, true);
      if (Number.isInteger(model.initialAxonometric)) viewer.axo(model.initialAxonometric);
      if (project?.navigation) {
        viewer.restoreProject(project.navigation);
        const lines = viewer.lines;
        for (const box of document.querySelectorAll('#navLines [data-line]')) box.checked = lines[box.dataset.line];
        $('navCreaseAngle').value = lines.creaseAngle;
        $('navCreaseOut').textContent = `${lines.creaseAngle}°`;
      }
      if (project?.mode === 'draw') setMode('draw');
    } else setMode('draw');
    const { units } = model;
    unitSelect.value = units.choice;
    const unitSource = { file: 'from file', override: 'override', assumed: 'assumed', sample: 'sample' }[units.source];
    const unitNote = `${units.label} (${unitSource})`;
    const fileNote = units.source !== 'file' && units.fileLabel ? ` File specifies ${units.fileLabel.toLowerCase()}.` : '';
    const unitsUsed = $('modelUnitsUsed');
    unitsUsed.textContent = `Using ${unitNote.toLowerCase()}.${fileNote}`;
    unitsUsed.hidden = false;
    const height = model.height > 0 && model.height < 1
      ? `${(model.height * 1000).toLocaleString(undefined, { maximumSignificantDigits: 4 })} mm`
      : `${model.height.toFixed(1)} m`;
    const source = replacement ? `Model updated from ${replacement}` : label;
    const summary = `${source}: ${model.layers.length} layer${model.layers.length === 1 ? '' : 's'}, ${model.triangleCount.toLocaleString()} triangles, ${height} tall · ${unitNote}.`;
    if (model.warnings.length) say(summary, 'warn', model.warnings);
    else say(summary);
    if (embedded && siteModel && !identity?.startsWith('mega-fawna:west-village:')) {
      window.parent.postMessage({ type: 'mega-fawna:custom-drawing-model' }, location.origin);
      syncMasterplanViews();
    }
  }

  openDrawingWorkspace.onApplyLayers = () => {
    buildLayerList(current);
    if (viewer.ok) viewer.setModel(current, false);
  };
  openDrawingWorkspace.onOpenSavedView = () => {
    if (mode === 'nav') setMode('draw');
  };

  function refreshLayerGeometry(model) {
    openDrawingWorkspace(model, { fresh: false });
    if (viewer.ok) viewer.setModel(model, false);
  }

  function buildLayerList(model) {
    $('layerCount').textContent = model.layers.length;
    layerList.replaceChildren(
      ...model.layers.map((layer) => {
        const row = document.createElement('div'),
          visibility = document.createElement('label'),
          box = document.createElement('input'),
          swatch = document.createElement('span'),
          color = document.createElement('input'),
          reset = document.createElement('button');
        const original = '#' + layer.color.map((channel) => Math.round(channel * 255).toString(16).padStart(2, '0')).join('');
        row.className = 'layer-row';
        box.type = 'checkbox';
        box.checked = layer.visible;
        box.onchange = () => {
          layer.visible = box.checked;
          refreshLayerGeometry(model);
        };
        const count = layer.triangles ? `${layer.triangles.toLocaleString()} triangles` : `${layer.segments} lines`;
        visibility.title = `${layer.label} · ${count}`;
        visibility.append(box, layer.label);
        swatch.className = 'swatch';
        swatch.style.backgroundColor = original;
        swatch.title = `Original colour · ${original}`;
        swatch.setAttribute('role', 'img');
        swatch.setAttribute('aria-label', `Original colour for ${layer.label}, ${original}`);
        color.type = 'color';
        color.setAttribute('aria-label', `Colour for ${layer.label}`);
        reset.type = 'button';
        reset.className = 'layer-colour-reset';
        reset.textContent = 'Reset colour';
        reset.setAttribute('aria-label', `Reset colour for ${layer.label}`);
        function syncColor() {
          color.value = layer.overrideColor || original;
          color.title = `Current colour · ${color.value}`;
          reset.hidden = !layer.overrideColor;
        }
        color.onchange = () => {
          layer.overrideColor = color.value === original ? '' : color.value;
          syncColor();
          refreshLayerGeometry(model);
        };
        reset.onclick = () => {
          color.focus();
          layer.overrideColor = '';
          syncColor();
          refreshLayerGeometry(model);
        };
        syncColor();
        row.append(visibility, swatch, color, reset);
        return row;
      })
    );
  }

  // Read a user-chosen model or a model embedded in a project.
  async function readModel(file, unitChoice, options) {
    if (!file) {
      loadingModel('Building the sample model…');
      await yieldForImport();
      return sampleModel();
    }
    const base = file.name.replace(PROJECT_MODEL_EXTENSION, '');
    if (/\.obj$/i.test(file.name)) {
      loadingModel('Reading ' + file.name + '…');
      const contents = await file.text();
      loadingModel('Building geometry…');
      await yieldForImport();
      return importObj(contents, base, unitChoice);
    }
    if (!/\.3dm$/i.test(file.name)) throw Error('Choose a Rhino .3dm, OBJ, or Drawing Studio .fixboi project.');
    loadingModel('Loading the Rhino reader…');
    const rhino = await timed(loadRhino(), 45000);
    loadingModel('Reading ' + file.name + '…');
    const bytes = new Uint8Array(await file.arrayBuffer());
    return importRhino(rhino, bytes, base, unitChoice, (done, total) =>
      loadingModel(`Building geometry… ${done} of ${total} objects`, done, total), options);
  }

  async function openFile(file, { unitChoice = 'auto', reinterpret = false } = {}) {
    if (busy || !file) return;
    setImportBusy(true);
    unitSelect.value = unitChoice;
    try {
      let project = null;
      if (PROJECT_EXTENSION.test(file.name)) {
        loadingModel('Reading project…');
        project = await readDrawingProject(file);
      }
      const modelFile = project ? project.modelFile : file;
      const reference = reinterpret ? current.sourceReference : project?.sourceReference;
      const model = await readModel(modelFile, project?.units ?? unitChoice, { reference, reinterpret });
      loadingModel('Preparing the model view…');
      await yieldForImport();
      const identity = project ? `project:${project.id}` : JSON.stringify([file.name, file.size, file.lastModified]);
      const label = reinterpret ? fileName.textContent : file.name;
      show(model, label, { identity, reinterpret, project });
      lastFile = modelFile;
      if (!reinterpret) {
        projectId = project?.id ?? null;
        projectName = project ? file.name.replace(PROJECT_EXTENSION, '') : '';
      }
    } catch (error) {
      unitSelect.value = current?.units.choice ?? 'auto';
      console.error('Import failed', error);
      say(
        'Could not open ' + file.name + ': ' + (error && error.message ? error.message : error),
        'error',
        /download|fetch|import|network/i.test(String(error && error.message))
          ? ['The Rhino reader loads from a CDN, so an internet connection is needed the first time. An .obj file or the sample works offline.']
          : []
      );
    } finally {
      setImportBusy(false);
    }
  }

  async function openSample() {
    if (busy) return;
    setImportBusy(true);
    try {
      const model = await readModel(null);
      loadingModel('Preparing the model view…');
      await yieldForImport();
      show(model, model.name, { identity: 'sample:valentine' });
      lastFile = null;
      projectId = null;
      projectName = '';
    } catch (error) {
      console.error('Sample failed', error);
      say('Could not build the sample: ' + error.message, 'error');
    } finally {
      setImportBusy(false);
    }
  }

  async function replaceRhinoFile(file) {
    if (busy || !file || !canReplaceRhino()) return;
    if (!/\.3dm$/i.test(file.name)) {
      say('Choose a Rhino .3dm file to replace the model.', 'error');
      return;
    }
    setImportBusy(true);
    try {
      // Parse the revision first so an unreadable file leaves the working model and project intact.
      const model = await readModel(file, 'auto', { reference: current.sourceReference });
      const name = projectName || current.name;
      show(model, fileName.textContent, { replacement: file.name });
      projectName = name;
      lastFile = file;
    } catch (error) {
      console.error('Rhino replacement failed', error);
      say('Could not replace the Rhino model: ' + error.message, 'error');
    } finally {
      setImportBusy(false);
    }
  }

  saveProject.onclick = () => {
    if (!current || busy) return;
    try {
      projectId ??= projectIdentifier();
      const project = makeDrawingProject(projectId, {
        drawings: openDrawingWorkspace.projectState(),
        mode,
        units: current.units.choice,
        sourceReference: current.sourceReference,
        navigation: viewer.ok ? viewer.projectState() : null
      }, workingModelFile());
      const name = (projectName || current.name).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim() || 'Drawing Studio';
      downloadBlob(project, PROJECT_FILE_TYPE, `${name}.fixboi`);
      closeFileMenu(true);
    } catch (error) {
      console.error('Project save failed', error);
      say('Could not save the project: ' + error.message, 'error');
    }
  };

  function closeFileMenu(restoreFocus = false) {
    if (!fileMenu.open) return;
    fileMenu.open = false;
    if (restoreFocus) fileMenuToggle.focus();
  }
  document.addEventListener('pointerdown', (event) => {
    if (!fileMenu.contains(event.target)) closeFileMenu();
  });
  fileMenu.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && fileMenu.open) {
      event.preventDefault();
      closeFileMenu(true);
    }
  });
  fileMenu.addEventListener('focusout', (event) => {
    if (event.relatedTarget && !fileMenu.contains(event.relatedTarget)) closeFileMenu();
  });
  $('openCredits').onclick = () => {
    closeFileMenu(true);
    $('studioCredits').showModal();
  };
  // Controls
  $('modeNav').onclick = () => {
    if (!current && embedded) {
      showModelAfterImport = true;
      window.parent.postMessage({ type: 'mega-fawna:request-design' }, location.origin);
    } else if (mode !== 'nav') setMode('nav');
  };
  $('modeDraw').onclick = () => mode !== 'draw' && setMode('draw');
  $('navToDrawing').onclick = () => {
    setMode('draw', true);
    $('drawingSheet').focus({ preventScroll: true });
  };
  $('navExtents').onclick = () => viewer.zoomExtents();
  openDrawingWorkspace.captureView = captureView;
  openDrawingWorkspace.canRenderCapture = () => embedded && Boolean(siteModel) && current === siteModel;
  openDrawingWorkspace.masterplanFrame = ({ name, frame }) => {
    const [datumX, datumZ, datumY] = current.datum;
    const [x, y, z] = frame.target;
    return { ...frame, masterplanName: name, target: [x + datumX, y - datumY, z - datumZ] };
  };
  openDrawingWorkspace.renderMasterplanView = masterplanView => {
    if (!openDrawingWorkspace.canRenderCapture()) return;
    window.parent.postMessage({ type: 'mega-fawna:presentation-render', masterplanView }, location.origin);
  };
  openDrawingWorkspace.renderCapture = (camera, name) => {
    if (!openDrawingWorkspace.canRenderCapture()) return;
    const [datumX, datumZ, datumY] = current.datum;
    const target = [...camera.target];
    let { halfWidth, halfHeight } = camera;
    if (camera.region) {
      const { left, right, top, bottom } = camera.region;
      const axes = orbitBasis(camera);
      const across = (left + right) / 2 - dot(target, axes.right);
      const vertical = -(top + bottom) / 2 - dot(target, axes.up);
      for (let axis = 0; axis < 3; axis++) target[axis] += across * axes.right[axis] + vertical * axes.up[axis];
      halfWidth = (right - left) / 2;
      halfHeight = (bottom - top) / 2;
    }
    window.parent.postMessage({ type: 'mega-fawna:presentation-render', name,
      camera: { az: camera.az, el: camera.el, target: [target[0] - datumX, target[1] + datumY, target[2] + datumZ],
        halfWidth, halfHeight, perspectiveDistance: camera.perspectiveDistance }
    }, location.origin);
  };
  areaToggle.onclick = () => {
    const armed = !areaOverlay.hasAttribute('data-armed');
    if (armed) {
      clearArea();
      viewer.setPicking(false);
      $('navSetFocus').setAttribute('aria-pressed', 'false');
    }
    setAreaTool(armed);
    if (armed) $('navStatus').textContent = 'Drag a rectangle around the area to capture.';
  };
  $('navClearArea').onclick = clearArea;
  function areaPoint(event) {
    const { left, top, width, height } = areaOverlay.getBoundingClientRect();
    return [clamp((event.clientX - left) / width, 0, 1), clamp((event.clientY - top) / height, 0, 1)];
  }
  function drawArea(point) {
    const [left, top] = areaStart.map((value, i) => Math.min(value, point[i]));
    const [right, bottom] = areaStart.map((value, i) => Math.max(value, point[i]));
    Object.assign(areaBox.style, { left: left*100+'%', top: top*100+'%', width: (right-left)*100+'%', height: (bottom-top)*100+'%' });
    areaBox.hidden = false;
    return { left, top, right, bottom };
  }
  areaOverlay.onpointerdown = (event) => {
    if (event.button !== 0 || areaStart) return;
    areaStart = areaPoint(event);
    areaOverlay.setPointerCapture(event.pointerId);
    drawArea(areaStart);
  };
  areaOverlay.onpointermove = (event) => { if (areaStart) drawArea(areaPoint(event)); };
  areaOverlay.onpointercancel = clearArea;
  areaOverlay.onpointerup = (event) => {
    if (!areaStart) return;
    const { left, top, right, bottom } = drawArea(areaPoint(event));
    if ((right-left)*areaOverlay.clientWidth < 8 || (bottom-top)*areaOverlay.clientHeight < 8) {
      areaStart = null;
      areaBox.hidden = true;
      return;
    }
    areaCamera = viewer.snapshot();
    const { right: axis, up } = orbitBasis(areaCamera);
    const x = u => dot(areaCamera.target, axis) + (2*u-1)*areaCamera.halfWidth;
    const y = v => -dot(areaCamera.target, up) + (2*v-1)*areaCamera.halfHeight;
    selectedArea = { left: x(left), top: y(top), right: x(right), bottom: y(bottom) };
    areaStart = null;
    setAreaTool(false);
    $('navToDrawing').textContent = 'Capture selected area';
    $('navStatus').textContent = 'Area selected. Capture it to preview and export the sheets.';
  };
  $('navStage').addEventListener('keydown', event => {
    if (event.key === 'Escape' && (selectedArea || areaOverlay.hasAttribute('data-armed'))) clearArea();
  });
  // "Set orbit centre" arms the next click on the 3D view; it disarms itself once a point is picked.
  if (viewer.ok) {
    for (const box of document.querySelectorAll('#navLines [data-line]'))
      box.onchange = () => viewer.setLines({ [box.dataset.line]: box.checked });
    $('navCreaseAngle').oninput = (event) => {
      $('navCreaseOut').textContent = `${event.target.value}°`;
      viewer.setLines({ creaseAngle: Number(event.target.value) });
    };
    const orientationStatus = $('navOrientationStatus');
    $('syncNavOrientations').onclick = () => {
      viewer.syncOrientations();
      orientationStatus.textContent = 'Direction copied to the 3D projections.';
      orientationStatus.hidden = false;
    };
    const showHeading = createViewCompass($('navAxoCompass'), (heading) => {
      const el = viewer.snapshot().el;
      if (el > Math.PI / 2 - 0.001) viewer.plan(heading);
      else if (el === 0 && viewer.activeAxo === null) viewer.elevation(heading);
      else viewer.axo(heading / 45);
    });
    const syncNavCompass = () => {
      orientationStatus.hidden = true;
      const snapshot = viewer.snapshot();
      const { az, el } = snapshot;
      if (areaCamera && (['az', 'el', 'halfHeight', 'halfWidth'].some(key => snapshot[key] !== areaCamera[key])
        || snapshot.target.some((value, index) => value !== areaCamera.target[index]))) clearArea();
      const axo = viewer.activeAxo !== null;
      const elevation = el === 0 && !axo;
      const plan = el > Math.PI / 2 - 0.001 && !axo;
      $('navViewContext').textContent = axo ? 'Axonometric' : elevation ? 'Elevation' : plan ? 'Plan' : 'Orbit';
      $('navAxoCompass').setAttribute('aria-label', plan ? '3D plan orientation compass' : '3D view direction compass');
      showHeading(axo || elevation || plan ? compassHeading(az + (plan ? Math.PI : 0)) : null, plan);
      document.querySelector('#navStage [data-view="iso"]').setAttribute('aria-pressed', String(axo));
      document.querySelector('#navStage [data-view="elevation"]').setAttribute('aria-pressed', String(elevation));
      document.querySelector('#navStage [data-view="top"]').setAttribute('aria-pressed', String(plan));
    };
    viewer.onMove = syncNavCompass;
    syncNavCompass();
    const setFocus = $('navSetFocus');
    viewer.onPick = () => setFocus.setAttribute('aria-pressed', 'false');
    setFocus.onclick = () => {
      const on = setFocus.getAttribute('aria-pressed') !== 'true';
      if (on && areaOverlay.hasAttribute('data-armed')) clearArea();
      setFocus.setAttribute('aria-pressed', String(on));
      viewer.setPicking(on);
    };
  }
  for (const button of document.querySelectorAll('[data-view]'))
    button.onclick = () => viewer.preset(button.dataset.view);
  $('navStatus').textContent = 'Drag to orbit · Shift-drag to pan · Scroll to zoom';
  if (!viewer.ok) $('modeNav').hidden = $('modeDraw').hidden = true;
  setMode(viewer.ok ? 'nav' : 'draw');
  function pickFile(accept) {
    closeFileMenu(true);
    fileInput.accept = accept;
    fileInput.click();
  }
  $('openFile').onclick = () => pickFile('.3dm,.obj');
  $('openProject').onclick = () => pickFile('.fixboi');
  replaceRhinoModel.onclick = () => {
    closeFileMenu(true);
    replaceRhinoInput.click();
  };
  replaceRhinoInput.onchange = () => {
    replaceRhinoFile(replaceRhinoInput.files[0]);
    replaceRhinoInput.value = '';
  };
  $('openFileZone').onclick = () => pickFile('.3dm,.obj,.fixboi');
  $('loadSample').onclick = () => {
    closeFileMenu(true);
    openSample();
  };
  $('loadSampleZone').onclick = openSample;
  fileInput.onchange = () => {
    openFile(fileInput.files[0]);
    fileInput.value = '';
  };
  // Changing the unit re-reads the last file so the new scale applies.
  unitSelect.onchange = () => {
    if (lastFile && !busy) openFile(workingModelFile(), { unitChoice: unitSelect.value, reinterpret: true });
  };

  // Drag and drop anywhere on the page.
  let depth = 0;
  window.addEventListener('dragenter', (event) => {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    depth++;
    dropZone.hidden = false;
    dropZone.classList.add('dragging');
  });
  window.addEventListener('dragover', (event) => event.preventDefault());
  window.addEventListener('dragleave', () => {
    if (--depth > 0) return;
    dropZone.classList.remove('dragging');
    dropZone.hidden = Boolean(current);
  });
  window.addEventListener('drop', (event) => {
    event.preventDefault();
    depth = 0;
    dropZone.classList.remove('dragging');
    dropZone.hidden = Boolean(current);
    openFile(event.dataTransfer.files[0]);
  });
})();
