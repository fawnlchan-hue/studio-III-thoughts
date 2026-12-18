import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const files = {
  '/': 'index.html',
  '/index.html': 'index.html',
  '/authorship.html': 'authorship.html',
  '/authorship.css': 'authorship.css',
  '/model.html': 'model.html',
  '/masterplan.html': 'masterplan.html',
  '/masterplan.css': 'masterplan.css',
  '/masterplan.js': 'masterplan.js',
  '/plan-core.mjs': 'plan-core.mjs',
  '/cell-massing.mjs': 'cell-massing.mjs',
  '/massing-smooth.mjs': 'massing-smooth.mjs',
  '/drawing-sheets.mjs': 'drawing-sheets.mjs',
  '/appearance.mjs': 'appearance.mjs',
  '/arena-design.mjs': 'arena-design.mjs',
  '/building-obj.mjs': 'building-obj.mjs',
  '/landmark-designs.mjs': 'landmark-designs.mjs',
  '/amenities.mjs': 'amenities.mjs',
  '/brand.css': 'brand.css',
  '/sheet-geometry.mjs': 'sheet-geometry.mjs',
  '/fauna.mjs': 'fauna.mjs',
  '/people.mjs': 'people.mjs',
  '/parks.mjs': 'parks.mjs',
  '/park-landscape.mjs': 'park-landscape.mjs',
  '/site-grading.mjs': 'site-grading.mjs',
  '/solar-study.mjs': 'solar-study.mjs',
  '/mobility-lanes.mjs': 'mobility-lanes.mjs',
  '/tectonics.mjs': 'tectonics.mjs',
  '/tower-design.mjs': 'tower-design.mjs',
  '/network-decks.mjs': 'network-decks.mjs',
  '/journeys.mjs': 'journeys.mjs',
  '/journey-presentation.mjs': 'journey-presentation.mjs',
  '/journey-render.mjs': 'journey-render.mjs',
  '/presentation-render.mjs': 'presentation-render.mjs',
  '/project-presentation.mjs': 'project-presentation.mjs',
  '/project-presentation.css': 'project-presentation.css',
  '/physical-model.mjs': 'physical-model.mjs',
  '/print-kit.mjs': 'print-kit.mjs',
  '/print-solids.mjs': 'print-solids.mjs',
  '/vendor/manifold.mjs': 'vendor/manifold.mjs',
  '/vendor/manifold.wasm': 'vendor/manifold.wasm',
  '/casino-study.mjs': 'casino-study.mjs',
  '/parcel-migration.mjs': 'parcel-migration.mjs',
  '/vendor/clipper.mjs': 'vendor/clipper.mjs',
  '/data/path-cells.json': 'data/path-cells.json',
  '/data/networks-layered.json': 'data/networks-layered.json',
  '/data/high-deck-outline.json': 'data/high-deck-outline.json',
  '/data/micromobility.json': 'data/micromobility.json',
  '/data/grading-areas.json': 'data/grading-areas.json',
  '/data/arena.obj': 'data/arena.obj',
  '/vendor/OBJLoader.js': 'vendor/OBJLoader.js',
  '/redlines.html': 'redlines.html',
  '/model.css': 'model.css',
  '/model.js': 'model.js',
  '/model-view.mjs': 'model-view.mjs',
  '/quick-render.mjs': 'quick-render.mjs',
  '/studio.css': 'studio.css',
  '/studio.js': 'studio.js',
  '/data/west-village.json': 'data/west-village.json',
  '/data/studies/where-paths-wander.json': 'data/studies/where-paths-wander.json',
  '/data/riverside-cultural-centre-plan.svg': 'data/riverside-cultural-centre-plan.svg',
  '/data/presentation/site-pan.webm': 'data/presentation/site-pan.webm',
  '/vendor/three.module.js': 'vendor/three.module.js',
  '/vendor/three.core.js': 'vendor/three.core.js',
  '/vendor/OrbitControls.js': 'vendor/OrbitControls.js',
};
const types = {
  html: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json',
  obj: 'text/plain', txt: 'text/plain', svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', ico: 'image/x-icon', webmanifest: 'application/manifest+json',
  wasm: 'application/wasm',
  webm: 'video/webm',
};

const server = createServer(async (request, response) => {
  const pathname = new URL(request.url, 'http://localhost').pathname;
  const drawingFile = /^\/drawing-studio\/(?:[\w.-]+\/)*[\w.-]+$/.test(pathname)
    && pathname.slice(1).split('/').every(part => part !== '.' && part !== '..') ? pathname.slice(1) : false;
  const presentationFile = /^\/data\/presentation\/[a-z0-9-]+\.webp$/.test(pathname) && pathname.slice(1);
  const authorshipImage = /^\/data\/authorship\/[a-z0-9-]+\.jpg$/.test(pathname) && pathname.slice(1);
  const file = Object.hasOwn(files, pathname) ? files[pathname] : drawingFile || presentationFile || authorshipImage;
  if (!file) {
    response.writeHead(404).end();
    return;
  }
  try {
    const content = await readFile(new URL(file, import.meta.url));
    const type = types[file.split('.').at(-1)];
    if (type === 'video/webm') {
      const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes' };
      const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? '');
      if (range) {
        const start = Number(range[1]);
        const end = Math.min(range[2] ? Number(range[2]) : content.length - 1, content.length - 1);
        if (start > end) {
          response.writeHead(416, { ...headers, 'Content-Range': `bytes */${content.length}` }).end();
          return;
        }
        const part = content.subarray(start, end + 1);
        response.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${content.length}`,
          'Content-Length': part.length }).end(part);
        return;
      }
      response.writeHead(200, { ...headers, 'Content-Length': content.length }).end(content);
      return;
    }
    response.writeHead(200, { 'Content-Type': type + '; charset=utf-8' }).end(content);
  } catch {
    response.writeHead(500).end('Unable to read application file');
  }
});

const port = Number(process.env.STUDIO_PORT ?? 4173);
server.listen(port, '127.0.0.1', () => console.log('Studio III: http://127.0.0.1:' + server.address().port));
