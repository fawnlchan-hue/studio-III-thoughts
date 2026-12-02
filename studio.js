const storageKey = 'studio-iii.board.v1';
const defaults = { underlay: '', strokes: [], checked: {} };
const requirements = {
  concept: 'Concept collage and study artefact',
  site: 'Site analysis (2 graphics) and site plan · 1:500',
  program: 'Program diagram and program axonometric',
  massing: 'Updated massing model · 1:500',
  plans: 'Representative plans and two sections · 1:200',
  urban: 'Urban material study and soil strategy · 1:1000',
  building: 'Building material study and three study models · 1:200',
  tectonic: 'Tectonic sectional axonometric · 1:25',
  axos: 'Structural and circulation axonometrics',
  model: 'Physical building model · 1:200',
  views: 'Two exterior and two interior perspectives',
  elevations: 'Four elevations · 1:200',
  review: 'Slides, printed panel and process appendix',
};
const board = document.querySelector('#board');
const ink = document.querySelector('#ink');
const base = document.querySelector('#base');
const undo = document.querySelector('#undo');
const status = document.querySelector('#status');
const image = document.querySelector('#image');

let state = defaults;
try {
  const previous = localStorage.getItem(storageKey);
  if (previous) state = JSON.parse(previous);
} catch {
  status.textContent = 'Could not reload saved work';
}
let tool = 'pen';
let draft;

function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
    status.textContent = 'Saved in this browser';
  } catch {
    status.textContent = 'Storage unavailable. Export a copy before closing.';
  }
}

function draw({ tool, points }) {
  const tag = { pen: 'polyline', line: 'line', rectangle: 'rect' }[tool];
  const element = document.createElementNS(board.namespaceURI, tag);
  const [x, y] = points[0];
  const [endX, endY] = points.at(-1);
  const attributes = {
    pen: { points: points.map(point => point.join(',')).join(' ') },
    line: { x1: x, y1: y, x2: endX, y2: endY },
    rectangle: { x: Math.min(x, endX), y: Math.min(y, endY), width: Math.abs(x - endX), height: Math.abs(y - endY) },
  };
  for (const [name, value] of Object.entries(attributes[tool])) element.setAttribute(name, value);
  return element;
}

function render() {
  base.setAttribute('href', state.underlay);
  ink.replaceChildren(...state.strokes.map(draw));
  undo.disabled = state.strokes.length === 0;
}

function boardPoint(event) {
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(board.getScreenCTM().inverse());
  return [Number(point.x.toFixed(2)), Number(point.y.toFixed(2))];
}

function extendDraft(event) {
  const point = boardPoint(event);
  if (draft.tool === 'pen') draft.points.push(point);
  else draft.points[1] = point;
  draft.preview.remove();
  draft.preview = ink.appendChild(draw(draft));
}

board.addEventListener('pointerdown', event => {
  if (draft || event.button !== 0) return;
  board.setPointerCapture(event.pointerId);
  const point = boardPoint(event);
  draft = { tool, points: [point, point], pointer: event.pointerId };
  draft.preview = ink.appendChild(draw(draft));
});
board.addEventListener('pointermove', event => {
  if (draft?.pointer === event.pointerId) extendDraft(event);
});
board.addEventListener('pointerup', event => {
  if (draft?.pointer !== event.pointerId) return;
  extendDraft(event);
  state.strokes.push({ tool: draft.tool, points: draft.points });
  draft = undefined;
  undo.disabled = false;
  save();
});
board.addEventListener('lostpointercapture', event => {
  if (draft?.pointer !== event.pointerId) return;
  draft.preview.remove();
  draft = undefined;
});

const tools = document.querySelectorAll('[data-tool]');
for (const button of tools) {
  button.addEventListener('click', () => {
    tool = button.dataset.tool;
    for (const option of tools) option.setAttribute('aria-pressed', String(option === button));
  });
}

undo.addEventListener('click', () => {
  state.strokes.pop();
  render();
  save();
});

document.querySelector('#underlay').addEventListener('click', () => image.click());
image.addEventListener('change', async () => {
  const file = image.files[0];
  image.value = '';
  if (!file) return;
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    status.textContent = 'Choose a PNG, JPEG, or WebP image';
    return;
  }
  try {
    const preview = await createImageBitmap(file);
    preview.close();
    const reader = new FileReader();
    const source = await new Promise((resolve, reject) => {
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    state.underlay = source;
    base.setAttribute('href', source);
    save();
  } catch {
    status.textContent = 'Could not open this image';
  }
});

document.querySelector('#export').addEventListener('click', () => {
  const sheet = board.cloneNode(true);
  sheet.setAttribute('width', '1000');
  sheet.setAttribute('height', '700');
  if (draft) sheet.querySelector('#ink').lastElementChild.remove();
  if (!state.underlay) sheet.querySelector('#base').remove();
  const blob = new Blob([new XMLSerializer().serializeToString(sheet)], { type: 'image/svg+xml' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'studio-iii-redlines.svg';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

for (const [key, title] of Object.entries(requirements)) {
  const label = document.createElement('label');
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.checked = Boolean(state.checked[key]);
  checkbox.addEventListener('change', () => {
    state.checked[key] = checkbox.checked;
    save();
  });
  label.append(checkbox, title);
  document.querySelector('#checklist').append(label);
}
render();
