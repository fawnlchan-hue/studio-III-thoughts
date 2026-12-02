import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const files = {
  '/': 'index.html',
  '/index.html': 'index.html',
  '/model.html': 'model.html',
  '/masterplan.html': 'masterplan.html',
  '/masterplan.css': 'masterplan.css',
  '/masterplan.js': 'masterplan.js',
  '/plan-core.mjs': 'plan-core.mjs',
  '/cell-massing.mjs': 'cell-massing.mjs',
  '/drawing-sheets.mjs': 'drawing-sheets.mjs',
  '/sheet-geometry.mjs': 'sheet-geometry.mjs',
  '/fauna.mjs': 'fauna.mjs',
  '/vendor/clipper.mjs': 'vendor/clipper.mjs',
  '/data/path-cells.json': 'data/path-cells.json',
  '/data/arena.obj': 'data/arena.obj',
  '/vendor/OBJLoader.js': 'vendor/OBJLoader.js',
  '/redlines.html': 'redlines.html',
  '/model.css': 'model.css',
  '/model.js': 'model.js',
  '/model-view.mjs': 'model-view.mjs',
  '/studio.css': 'studio.css',
  '/studio.js': 'studio.js',
  '/data/west-village.json': 'data/west-village.json',
  '/vendor/three.module.js': 'vendor/three.module.js',
  '/vendor/three.core.js': 'vendor/three.core.js',
  '/vendor/OrbitControls.js': 'vendor/OrbitControls.js',
};
const types = { html: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', obj: 'text/plain' };

const server = createServer(async (request, response) => {
  const pathname = new URL(request.url, 'http://localhost').pathname;
  const file = Object.hasOwn(files, pathname) && files[pathname];
  if (!file) {
    response.writeHead(404).end();
    return;
  }
  try {
    const content = await readFile(new URL(file, import.meta.url));
    response.writeHead(200, { 'Content-Type': types[file.split('.').at(-1)] + '; charset=utf-8' }).end(content);
  } catch {
    response.writeHead(500).end('Unable to read application file');
  }
});

const port = Number(process.env.STUDIO_PORT ?? 4173);
server.listen(port, '127.0.0.1', () => console.log('Studio III: http://127.0.0.1:' + server.address().port));
