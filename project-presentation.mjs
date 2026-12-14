const massingDevelopment = `<svg viewBox="0 0 650 340" role="img" aria-label="Three schematic stages of building development from parcel outline to stepped occupied podium">
  <defs>
    <g id="deck-parcel"><path d="M0 146 82 110 179 143 151 183 65 210Z" fill="#c3c9b9" stroke="#7f8b7d" stroke-width="1.4"/></g>
    <g id="deck-volume">
      <path d="M30 114 30 37 85 12 151 35 150 109 127 135 69 156Z" fill="#a6b4d7" stroke="#364c77" stroke-width="1.5"/>
      <path d="M30 37 69 59 128 55 151 35 85 12Z" fill="#e9edf5" stroke="#364c77" stroke-width="1.5"/>
      <path d="M69 59V156L128 135V55Z" fill="#778dbd" stroke="#364c77" stroke-width="1.5"/>
    </g>
  </defs>
  <g transform="translate(16 34)">
    <use href="#deck-parcel"/>
    <path d="M28 147 82 124 151 145 129 175 66 192Z" fill="none" stroke="#fff" stroke-width="2.5" stroke-dasharray="6 4"/>
  </g>
  <g transform="translate(235 34)">
    <use href="#deck-parcel"/><use href="#deck-volume" transform="translate(0 24)"/>
    <path d="M30 138 69 180 128 159 150 133" fill="none" stroke="#f8f7f0" stroke-width="2"/>
  </g>
  <g transform="translate(454 34)">
    <use href="#deck-parcel"/>
    <path d="M39 163v23m34-4v22m103-54v11m-48 9v20" stroke="#344e66" stroke-width="5"/>
    <path d="M19 149 79 123 174 143 150 170 59 193 19 159Z" fill="#718497" stroke="#344e66" stroke-width="1.5"/>
    <path d="M19 149 79 123 174 143 150 162 59 185Z" fill="#faf8f1" stroke="#344e66" stroke-width="1.5"/>
    <path d="m33 151 27 27 84-23 18-11-21-4-14 10-64 15-20-19Z" fill="#8da78e"/>
    <use href="#deck-volume"/>
    <path d="M30 93 69 115 128 96 150 76M30 69l39 22 59-18 22-20" fill="none" stroke="#e9edf5" stroke-width="2"/>
  </g>
  <g fill="#263f53" font-size="19" font-weight="700" text-anchor="middle">
    <text x="104" y="284">Parcel</text><text x="325" y="284">Building volume</text><text x="542" y="284">Stepped podium</text>
  </g>
</svg>`;

const atriumSection = `<svg viewBox="0 0 650 400" role="img" aria-label="Concept section showing a landscaped atrium floor below an upper volume carried by columns and a vertical core">
  <path d="M99 360H609" stroke="#849aa3" stroke-width="1.3"/>
  <path d="M120 265H482V360H120ZM153 58H548V166H153Z" fill="#c9d5e4" stroke="#3e5878" stroke-width="2.1"/>
  <path d="M154 94H547m-394 35h395m-428 171h362m-362 30h362" fill="none" stroke="#849db4" stroke-width="1.2"/>
  <path d="M190 163h13v102h-13zM415 163h13v102h-13zM496 163h13v102h-13z" fill="#344e66"/>
  <path d="M278 168h61v97h-61Z" fill="#a3afbb" stroke="#547189" stroke-width="1.4"/>
  <path d="M94 260H527v12H94ZM143 158h416v12H143Z" fill="#fbf9f3" stroke="#344e66" stroke-width="2.1"/>
  <path d="M108 257v-24m0 1h48m0 1v24m-24-24v24" fill="none" stroke="#739190" stroke-width="2"/>
  <path d="M220 250h45v9h-45zm135 0h46v9h-46z" fill="#7d9a78"/>
  <path d="M239 251v-23m130 22v-21m19 21v-27" fill="none" stroke="#567869" stroke-width="2"/>
  <path d="M224 229q-2-12 11-14 6-13 14 1 13 5 3 15-13 4-28-2zm129 2q-2-13 12-16 14 1 16 12-9 11-28 4zm23-9q-7-9 2-15 6-12 16-3 14 4 9 17-14 7-27 1z" fill="#92ae8d"/>
  <path d="M442 247h33m-29 2v10m25-10v10" fill="none" stroke="#ab7b56" stroke-width="3"/>
  <path d="M353 213H470l26-18m-382 54H52m256-42H90" fill="none" stroke="#607586" stroke-width="1.1" stroke-dasharray="3 3"/>
  <g fill="#253f53" font-size="14" font-weight="700">
    <text x="518" y="203">Columns</text><text x="46" y="205">Core</text><text x="45" y="238">Deck</text>
    <text x="151" y="42">Upper floors</text><text x="122" y="390">Lower floors</text>
  </g>
</svg>`;

const fabrication = `<svg viewBox="0 0 640 310" role="img" aria-label="Schematic showing numbered contour layers stacking beneath a separately printed massing">
  <g transform="translate(25 0)" fill="none" stroke="#806447" stroke-width="1.8">
    <path d="M20 251Q70 218 162 220Q232 221 283 245Q228 278 145 280Q72 283 20 251Z" fill="#f2e7d3"/>
    <path d="M39 221Q84 194 165 194Q227 195 270 217Q227 239 154 248Q82 247 39 221Z" fill="#eee0c6"/>
    <path d="M56 191Q95 167 168 167Q217 168 254 185Q220 209 157 214Q94 214 56 191Z" fill="#e8d6b7"/>
    <path d="M75 158Q114 141 168 142Q207 142 234 156Q211 177 158 182Q106 181 75 158Z" fill="#dec8a4"/>
  </g>
  <g transform="translate(25 0)" fill="#664f3f" font-size="17" font-weight="700">
    <text x="136" y="263">01</text><text x="146" y="234">02</text><text x="150" y="201">03</text><text x="153" y="169">04</text>
  </g>
  <path d="M412 218v31m61-20v43m111-82v33" stroke="#526c7c" stroke-width="5"/>
  <path d="m380 220 121-55 111 35-93 54Z" fill="#dae4e5" stroke="#3d5d70" stroke-width="1.6"/>
  <path d="M424 199V103l67-26 78 26v77l-61 50Z" fill="#b0c4ca" stroke="#3d5d70" stroke-width="1.6"/>
  <path d="m424 103 67-26 78 26-62 36Z" fill="#ebf1ef" stroke="#3d5d70" stroke-width="1.6"/>
  <path d="m507 139 1 91 61-50v-77" fill="#819fa8" stroke="#3d5d70" stroke-width="1.6"/>
  <g fill="#263f53" font-size="18" font-weight="700"><text x="58" y="94">Labelled relief layers</text><text x="422" y="47">Printed massing</text></g>
</svg>`;

function exhibit(file, description, caption) {
  const source = new URL('./data/presentation/' + file + '.webp', import.meta.url).href;
  const image = `<img src="${source}" alt="${description}">`;
  const artwork = file.startsWith('reference-') ? `<a href="${source}" target="_blank" rel="noopener" title="Open drawing at full size">${image}</a>` : image;
  return `<figure class="project-exhibit">${artwork}<figcaption>${caption}</figcaption></figure>`;
}

const slides = [
  { title: 'West Village', className: 'project-cover', text: `
    <div class="project-cover-text"><p>Studio III</p><h2>West Village</h2><p>Ground connections across Calgary’s West Village</p></div>
    <figure data-figure="cover"></figure>` },
  { title: 'One study across the app', text: `
    <h2>One study across the app</h2>
    <div class="project-slide-columns">
    ${exhibit('masterplan-app', 'Masterplan showing the plan, network and parcel design controls', 'Masterplan workspace')}
    <dl class="project-workflow">
      <dt>Masterplan</dt><dd>Set site-wide rules and refine individual parcels. Trace networks, compare connections and walk the routes with animated characters.</dd>
      <dt>Building Design</dt><dd>Place an imported model on its parcel or across a site. Study its footprint, entry and relationship to paths and podiums.</dd>
      <dt>Drawing</dt><dd>Take the same geometry into scaled drawings, saved camera renders and physical model exports.</dd>
    </dl>
    </div>` },
  { title: 'The West Village 3D model', text: `
    <h2>The West Village 3D model</h2>
    ${exhibit('model-overview', 'Aerial view of the West Village 3D model with buildings, terrain and layered paths', '3D Masterplan capture showing the relationship between buildings, decks and the river edge')}` },
  { title: 'Three levels of convergence', className: 'project-network-slide', text: `
    <h2>Three levels of convergence</h2>
    <div class="project-slide-columns">
      <figure data-figure="networks"><figcaption>Network decks and parcel programs in the current study</figcaption></figure>
      <div class="project-slide-copy">
        <ul data-legend="network" aria-label="Network hierarchy"></ul>
        <p>High convergence gathers movement along the main routes. Moderate convergence distributes it across the site. Low convergence supports quieter local trips.</p>
        <p>Ramps, stairs and bridges connect routes at different elevations. Dashed lines mark sections that pass beneath another deck.</p>
        <ul data-legend="programs" aria-label="Parcel programs"></ul>
      </div>
    </div>` },
  { title: 'From parcel to podium', text: `
    <h2>From parcel to podium</h2>
    <div class="project-slide-columns">
      <figure>${massingDevelopment}<figcaption>Massing development diagram</figcaption></figure>
      <div class="project-slide-copy">
        <p>Parcel shape guides the footprint and the passages through it. Parcel 001 establishes how a layered podium raises the existing volume on stepped slabs.</p>
        <p>Parcels 131, 132 and 134 called for fuller massing. Reviews of 057, 137 and 138 called for continuous, closed slabs. Parcel 131 shows where columns can support an overhang.</p>
        <p>Open terraces use planting sized to the deck, with seating, tables and shade. Parcel 124 is the terrace study.</p>
      </div>
    </div>` },
  { title: 'Atriums inside the massing', text: `
    <h2>Atriums inside the massing</h2>
    <div class="project-slide-columns">
      <figure>${atriumSection}<figcaption>Concept section based on the supplied atrium reference</figcaption></figure>
      <div class="project-slide-copy">
        <p>The same podium logic moves up into the building. Columns and a core support the upper volume above a continuous amenity deck.</p>
        <p>Open-air decks hold landscaping and recreation. Clear glazing encloses pools, spas and gyms while keeping their interiors visible.</p>
        <p>The original roof height stays in place. Eligible buildings can have their atrium at different floor levels.</p>
      </div>
    </div>` },
  { title: 'Podiums and atriums in the model', text: `
    <h2>Podiums and atriums in the model</h2>
    <div class="project-exhibit-pair">
      ${exhibit('model-131', 'Parcel 131 modeled with stepped podiums and landscaped terraces', 'Parcel 131 · Layered podium and landscaped terraces')}
      ${exhibit('model-137', 'Parcel 137 modeled with podium decks and glazed amenity floors', 'Parcel 137 · Glazed atrium above the podium')}
    </div>` },
  { title: 'Journeys test everyday routes', text: `
    <h2>Journeys test everyday routes</h2>
    <div class="project-slide-columns">
      ${exhibit('journeys-app', 'Older resident tracked on the route map and followed by the 3D playback camera', 'Journeys workspace with a mapped route and 3D playback')}
      <div class="project-slide-copy">
        <p><strong>Family outing</strong> follows quieter paths, doubles back for a dropped toy and stops at a playground.</p>
        <p><strong>Older resident</strong> links a reading bench, a pond and the community centre.</p>
        <p><strong>Solo visitor</strong> asks for directions, browses beneath a podium and reaches the river.</p>
        <button type="button" class="primary" data-deck-open-journeys>Open live Journeys</button>
      </div>
    </div>` },
  { title: 'The older resident’s community walk', text: `
    <h2>The older resident’s community walk</h2>
    <div class="project-slide-columns">
      <figure data-figure="journey"><figcaption></figcaption></figure>
      <div class="project-slide-copy project-parcel-stops">
        <p><strong>063</strong><span>Read the newspaper on a bench in a landscaped setting.</span></p>
        <p><strong>058</strong><span>Pause at the naturalistic pond to feed the ducks.</span></p>
        <p><strong>056–057</strong><span>Follow the public approach to the community centre for older residents.</span></p>
      </div>
    </div>` },
  { title: 'Lineweight conveys light and depth', text: `
    <h2>Lineweight conveys light and depth</h2>
    <div class="project-slide-columns">
      ${exhibit('drawing-app', 'Drawing Studio showing a sheet preview and its view and paper controls', 'Drawing Studio sheet preview')}
      <div class="project-slide-copy">
        <p>In the front elevation precedent, light comes from the right. The lit roof edge is thin. The underside and the shadow-side silhouette carry more weight.</p>
        <p>Give overlapping buildings their own visible perimeter. Keep mass outlines finer than the overall silhouette, with faint windows and lighter buildings in the distance.</p>
        <p>At 1:1000, keep slabs rectangular in elevation. Draw columns and screens as thin, connected profiles. Use up to four continuous lines for a column.</p>
      </div>
    </div>` },
  { title: 'Design drawings · Plan and front elevation', text: `
    <h2>Plan and front elevation</h2>
    <div class="project-exhibit-pair">
      ${exhibit('reference-plan', 'Original plan showing the wall outline, furnishing, occupation and shadows', 'Supplied plan · Cut walls and cast shadows establish depth')}
      ${exhibit('reference-front', 'Original front elevation from the design reference set', 'Supplied front elevation · Directional lineweight and lighter background')}
    </div>` },
  { title: 'Design drawings · Left and right elevations', text: `
    <h2>Left and right elevations</h2>
    <div class="project-exhibit-pair">
      ${exhibit('reference-left', 'Original left elevation from the design reference set', 'Supplied left elevation')}
      ${exhibit('reference-right', 'Original right elevation from the design reference set', 'Supplied right elevation')}
    </div>` },
  { title: 'Design drawings · Back elevation and column', text: `
    <h2>Back elevation and column study</h2>
    <div class="project-exhibit-pair project-elevation-column">
      ${exhibit('reference-back', 'Original back elevation from the design reference set', 'Supplied back elevation')}
      ${exhibit('reference-column', 'The connected curves in the supplied column drawing', 'Supplied SVG column detail with strokes enlarged for viewing')}
    </div>` },
  { title: 'Drawings, renders and physical models', text: `
    <h2>Drawings, renders and physical models</h2>
    <div class="project-slide-columns">
      <figure>${fabrication}<figcaption>Fabrication diagram</figcaption></figure>
      <div class="project-slide-copy">
        <p><strong>Drawing Studio</strong> uses the program palette and actual building silhouettes. Select a crop, set the scale and divide the plan across sheets.</p>
        <p><strong>Saved views</strong> bring Masterplan cameras into Drawing Studio for colour or white-model presentation renders. Export a selected area as OBJ.</p>
        <p><strong>Physical model</strong> uses numbered relief layers with smooth contour cuts for 76.2 × 58 cm stock. At 1:1000, print selected massings with fewer columns, 2 mm across, and omit parcel bases.</p>
      </div>
    </div>` },
];

function fillLegend(list, items) {
  for (const { label, color, fill } of items) {
    const entry = document.createElement('li');
    const swatch = document.createElement('span');
    swatch.style.backgroundColor = color ?? fill;
    entry.append(swatch, label);
    list.append(entry);
  }
}

let activeCleanup;
export async function showProjectPresentation(dialog, getStudy, mountJourneys) {
  if (dialog.open) return;
  activeCleanup?.();
  const field = selector => dialog.querySelector(selector);
  const previous = field('[data-deck-previous]'), next = field('[data-deck-next]');
  const jump = field('[data-deck-jump]'), print = field('[data-deck-print]');
  const live = field('[data-deck-live]'), livePanel = field('#project-live-journeys');
  const navigation = field('[data-deck-navigation]');
  const count = field('[data-deck-count]'), stage = field('[data-deck-slides]');
  const loading = Object.assign(document.createElement('p'), { className: 'project-deck-message', textContent: 'Preparing the presentation…' });
  stage.replaceChildren(loading);
  dialog.showModal();
  const listeners = new AbortController();
  const signal = listeners.signal;
  let unmountJourneys;
  function showJourneys(active) {
    if (active === Boolean(unmountJourneys)) return;
    if (active) {
      livePanel.hidden = false;
      unmountJourneys = mountJourneys(livePanel);
    } else {
      unmountJourneys();
      unmountJourneys = undefined;
      livePanel.hidden = true;
    }
    stage.hidden = navigation.hidden = jump.disabled = active;
    live.setAttribute('aria-pressed', String(active));
    live.textContent = active ? 'Back to slides' : 'Live Journeys';
    dialog.scrollTop = 0;
    (active ? live : stage).focus({ preventScroll: true });
  }
  activeCleanup = () => {
    if (unmountJourneys) showJourneys(false);
    listeners.abort();
    stage.replaceChildren();
  };
  dialog.addEventListener('close', activeCleanup, { once: true, signal });
  previous.disabled = next.disabled = jump.disabled = print.disabled = live.disabled = true;
  jump.replaceChildren();
  count.value = '';
  await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
  if (signal.aborted) return;
  let study;
  try {
    study = getStudy();
  } catch (error) {
    loading.textContent = 'The presentation could not be prepared. Close it and try again.';
    console.error(error);
    return;
  }
  const pages = slides.map(({ title, className, text }, index) => {
    const page = document.createElement('article');
    page.className = 'project-slide' + (className ? ' ' + className : '');
    const label = index === 0 && study.title ? study.title : title;
    page.setAttribute('aria-label', label);
    page.innerHTML = text;
    if (index === 0) page.querySelector('h2').textContent = label;
    for (const figure of page.querySelectorAll('[data-figure]')) figure.prepend(study[figure.dataset.figure]);
    for (const list of page.querySelectorAll('[data-legend]')) fillLegend(list, study[list.dataset.legend]);
    const caption = page.querySelector('[data-figure=journey] figcaption');
    if (caption) caption.textContent = study.journeyCaption;
    jump.add(new Option(label, index));
    return page;
  });
  stage.replaceChildren(...pages);
  stage.querySelector('[data-deck-open-journeys]').addEventListener('click', () => showJourneys(true), { signal });
  live.addEventListener('click', () => showJourneys(!unmountJourneys), { signal });
  let current = 0;
  function show(index) {
    current = Math.min(pages.length - 1, Math.max(index, 0));
    for (const [i, page] of pages.entries()) page.toggleAttribute('hidden', i !== current);
    jump.value = current;
    count.value = `${current + 1} / ${pages.length}`;
    previous.disabled = current === 0;
    next.disabled = current === pages.length - 1;
    stage.scrollTop = 0;
  }
  jump.disabled = print.disabled = live.disabled = false;
  jump.addEventListener('change', () => show(Number(jump.value)), { signal });
  previous.addEventListener('click', () => show(current - 1), { signal });
  next.addEventListener('click', () => show(current + 1), { signal });
  print.addEventListener('click', async () => {
    await Promise.all([...stage.querySelectorAll('img')].map(img => img.decode().catch(() => {})));
    if (dialog.open) window.print();
  }, { signal });
  dialog.addEventListener('keydown', event => {
    if (unmountJourneys || event.target === jump || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'ArrowRight' || event.key === 'PageDown') show(current + 1);
    else if (event.key === 'ArrowLeft' || event.key === 'PageUp') show(current - 1);
    else return;
    event.preventDefault();
  }, { signal });
  show(0);
  stage.focus({ preventScroll: true });
}
