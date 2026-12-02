import { createViewport, groups, programs } from './model-view.mjs';

const $ = id => document.getElementById(id);
const fields = {
  height: ['Height (%)', 25, 300, 1, 100],
  width: ['Plan X (%)', 25, 300, 1, 100],
  depth: ['Plan Z (%)', 25, 300, 1, 100],
  rotation: ['Rotation (°)', -180, 180, 1, 0],
  offsetX: ['Move X (m)', -250, 250, 0.1, 0],
  offsetZ: ['Move Z (m)', -250, 250, 0.1, 0],
  lift: ['Lift Y (m)', -50, 150, 0.1, 0],
};
const storageKey = 'studio-iii.west-village.v1';
const sourceKey = 'west-village-maya-2026-12-02';

function initialState() {
  return {
    version: 1,
    source: sourceKey,
    layers: Object.fromEntries(Object.keys(groups).map(group => [group, true])),
    edits: {},
    cut: { axis: 'off', level: 0, flipped: false },
  };
}

function readStudy(value, viewport) {
  if (!value || value.version !== 1 || value.source !== sourceKey) throw new Error('Choose a West Village study JSON file.');
  if (!value.layers || !value.edits || !value.cut) throw new Error('The study is missing layer, edit or cut settings.');
  const result = initialState();
  for (const group of Object.keys(groups)) {
    if (typeof value.layers[group] === 'boolean') result.layers[group] = value.layers[group];
  }
  for (const [id, edit] of Object.entries(value.edits)) {
    if (!viewport.meshes.get(id)?.editable || !edit || typeof edit !== 'object') continue;
    const values = {};
    for (const [key, [, min, max, , fallback]] of Object.entries(fields)) {
      if (Number.isFinite(edit[key])) values[key] = Math.min(max, Math.max(min, edit[key]));
      else values[key] = fallback;
    }
    values.program = Object.hasOwn(programs, edit.program) ? edit.program : 'original';
    result.edits[id] = values;
  }
  const { axis, level, flipped } = value.cut;
  if (['x', 'y', 'z'].includes(axis) && Number.isFinite(level)) {
    result.cut = {
      axis,
      level: Math.min(Math.ceil(viewport.bounds.max[axis]), Math.max(Math.floor(viewport.bounds.min[axis]), level)),
      flipped: flipped === true,
    };
  }
  return result;
}

function download(blob, filename) {
  const address = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = address;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(address), 1000);
}

function init(data, roamingTracks) {
  let selected = '';
  let view = 'axo';
  let state = initialState();
  let restored = {};
  let camera;
  let restoring = true;
  try { restored = JSON.parse(localStorage.getItem(storageKey + '.workspace')) ?? {}; } catch {}
  let fauna = restored.fauna !== false;
  function saveWorkspace() {
    if (restoring) return;
    try {
      const details = [...document.querySelectorAll('aside details')].map(item => item.open);
      localStorage.setItem(storageKey + '.workspace', JSON.stringify({ selected, view, camera, fauna, details }));
    } catch {}
  }
  const viewport = createViewport($('stage'), data, setSelection, {
    roamingTracks,
    onCameraChange(next) { camera = next; saveWorkspace(); },
  });
  $('show-fauna').addEventListener('click', event => {
    fauna = !fauna;
    event.target.setAttribute('aria-pressed', fauna);
    viewport.showFauna(fauna);
    saveWorkspace();
  });
  const layerInputs = new Map();

  try {
    const saved = localStorage.getItem(storageKey);
    if (saved) state = readStudy(JSON.parse(saved), viewport);
  } catch {
    $('status').textContent = 'Saved study could not be read.';
  }

  function save() {
    viewport.apply(state);
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
      $('status').textContent = 'Study saved in this browser';
    } catch {
      $('status').textContent = 'Browser storage unavailable. Use Save study to keep a copy.';
    }
  }

  const objectOptions = new Map();
  for (const [group, label] of Object.entries(groups)) {
    const layer = document.createElement('label');
    layer.className = 'check';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = state.layers[group];
    input.addEventListener('change', () => {
      state.layers[group] = input.checked;
      save();
    });
    layerInputs.set(group, input);
    layer.append(input, label);
    $('layers').append(layer);

    const options = document.createElement('optgroup');
    options.label = label;
    objectOptions.set(group, options);
  }

  for (const [id, item] of viewport.meshes) {
    if (!item.editable) continue;
    const label = item.group === 'network' ? 'Site network' : item.label;
    objectOptions.get(item.group).append(new Option(label, id));
  }
  for (const options of objectOptions.values()) {
    if (options.children.length) $('object').append(options);
  }

  for (const [id, [label, color]] of Object.entries(programs)) {
    $('program').append(new Option(label, id));
    if (!color) continue;
    const item = document.createElement('li');
    const swatch = document.createElement('span');
    swatch.className = 'swatch';
    swatch.style.setProperty('--swatch', color);
    item.append(swatch, label);
    $('palette').append(item);
  }

  for (const [key, [title, min, max, step]] of Object.entries(fields)) {
    const field = document.createElement('div');
    field.className = 'parameter';
    const label = document.createElement('label');
    const input = document.createElement('input');
    label.htmlFor = input.id = 'edit-' + key;
    label.textContent = title;
    input.type = 'number';
    Object.assign(input, { min, max, step });
    input.addEventListener('change', () => {
      if (!selected) return;
      if (Number.isFinite(input.valueAsNumber)) {
        const edit = state.edits[selected] ??= {};
        edit[key] = Math.min(max, Math.max(min, input.valueAsNumber));
        save();
      }
      updateInspector();
    });
    field.append(label, input);
    $('fields').append(field);
  }

  function updateInspector() {
    $('parameters').hidden = !selected;
    $('object').value = selected;
    $('object-id').textContent = selected || 'Choose proposed massing, a detail or a parcel in the model.';
    if (!selected) return;
    const edit = state.edits[selected];
    const mesh = viewport.meshes.get(selected).mesh;
    const hasHeight = mesh.geometry.boundingBox.max.y - mesh.geometry.boundingBox.min.y > 0.001;
    for (const [key, [, , , , fallback]] of Object.entries(fields)) {
      const input = $('edit-' + key);
      input.disabled = key === 'height' && !hasHeight;
      input.value = edit?.[key] ?? fallback;
    }
    $('program').value = edit?.program ?? 'original';
    const { min, max } = mesh.geometry.boundingBox;
    const dimensions = [
      (max.x - min.x) * (edit?.width ?? 100) / 100,
      (max.z - min.z) * (edit?.depth ?? 100) / 100,
      (max.y - min.y) * (edit?.height ?? 100) / 100,
    ];
    $('dimensions').textContent = dimensions.map(value => value.toFixed(1)).join(' × ') + ' m (X × Z × height)';
  }

  function setSelection(id, reveal = true) {
    selected = id;
    if (id) {
      const group = viewport.meshes.get(id).group;
      if (reveal && !state.layers[group]) {
        state.layers[group] = true;
        layerInputs.get(group).checked = true;
        save();
      }
    }
    viewport.select(id);
    updateInspector();
    saveWorkspace();
  }

  function updateCut() {
    const { axis, level, flipped } = state.cut;
    $('cut-axis').value = axis;
    $('flip-cut').checked = flipped;
    $('flip-cut').disabled = $('cut-level').disabled = axis === 'off';
    $('cut-value').textContent = axis === 'off' ? '' : level.toFixed(1) + ' m';
    if (axis !== 'off') {
      Object.assign($('cut-level'), {
        min: Math.floor(viewport.bounds.min[axis]),
        max: Math.ceil(viewport.bounds.max[axis]),
        step: 0.1,
        value: level,
      });
    }
  }

  function replaceStudy(next) {
    state = next;
    for (const [group, input] of layerInputs) input.checked = state.layers[group];
    save();
    setSelection('');
    updateCut();
  }

  $('object').addEventListener('change', event => setSelection(event.target.value));
  $('program').addEventListener('change', event => {
    if (!selected) return;
    const edit = state.edits[selected] ??= {};
    edit.program = event.target.value;
    save();
  });
  $('reset-element').addEventListener('click', () => {
    delete state.edits[selected];
    updateInspector();
    save();
  });
  $('reset-study').addEventListener('click', () => {
    if (window.confirm('Reset the current study to the original mesh settings?')) replaceStudy(initialState());
  });

  $('cut-axis').addEventListener('change', event => {
    const axis = event.target.value;
    const level = axis === 'off' ? 0 : Math.round((viewport.bounds.min[axis] + viewport.bounds.max[axis]) * 5) / 10;
    state.cut = { axis, level, flipped: false };
    updateCut();
    save();
  });
  $('cut-level').addEventListener('input', event => {
    state.cut.level = event.target.valueAsNumber;
    $('cut-value').textContent = state.cut.level.toFixed(1) + ' m';
    viewport.apply(state);
  });
  $('cut-level').addEventListener('change', save);
  $('flip-cut').addEventListener('change', event => {
    state.cut.flipped = event.target.checked;
    save();
  });

  const views = document.querySelectorAll('[data-view]');
  for (const button of views) {
    button.addEventListener('click', () => {
      view = button.dataset.view;
      viewport.setView(view);
      for (const item of views) item.setAttribute('aria-pressed', String(item === button));
      saveWorkspace();
    });
  }
  $('focus').addEventListener('click', () => viewport.setView(view, 'project'));
  $('fit').addEventListener('click', () => viewport.setView(view, 'site'));
  $('save-study').addEventListener('click', () => {
    download(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }), 'west-village-study.json');
  });
  $('open-study').addEventListener('click', () => $('study-file').click());
  $('study-file').addEventListener('change', async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
      replaceStudy(readStudy(JSON.parse(await file.text()), viewport));
      $('status').textContent = 'Opened ' + file.name;
    } catch (error) {
      $('status').textContent = error.message;
    }
  });
  $('obj').addEventListener('click', () => download(viewport.exportObj(), 'west-village.obj'));
  $('png').addEventListener('click', () => viewport.png(blob => {
    if (blob) download(blob, 'west-village-view.png');
  }));

  viewport.apply(state);
  if (['axo', 'plan', 'elevation'].includes(restored.view)) view = restored.view;
  viewport.setView(view, restored.camera?.frame === 'site' ? 'site' : 'project');
  if (restored.camera) viewport.restoreCamera(restored.camera);
  camera = viewport.cameraState();
  for (const button of views) button.setAttribute('aria-pressed', button.dataset.view === view);
  if (viewport.meshes.get(restored.selected)?.editable) setSelection(restored.selected, false);
  $('show-fauna').setAttribute('aria-pressed', fauna);
  viewport.showFauna(fauna);
  [...document.querySelectorAll('aside details')].forEach((item, index) => {
    if (typeof restored.details?.[index] === 'boolean') item.open = restored.details[index];
    item.addEventListener('toggle', saveWorkspace);
  });
  restoring = false;
  updateCut();
  for (const id of ['object', 'save-study', 'reset-study', 'png', 'obj']) $(id).disabled = false;
  $('source').textContent = data.source + ' · meters · Y up';
  $('scene-count').textContent = data.objects.length + ' source meshes';
  $('loading').hidden = true;
}

try {
  const [response, partition] = await Promise.all([
    fetch(new URL('./data/west-village.json', import.meta.url)),
    fetch(new URL('./data/path-cells.json', import.meta.url)).then(result => result.ok ? result.json() : {}).catch(() => ({})),
  ]);
  if (!response.ok) throw new Error('Could not load the Maya mesh data');
  init(await response.json(), partition.roamingTracks ?? []);
} catch (error) {
  $('loading').textContent = 'The model could not open. Serve the project over HTTP and use a browser with WebGL 2.';
  console.error(error);
}
