import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [snapshot, simplifier] = process.argv.slice(2);
if (!snapshot || !simplifier) throw new Error('Usage: node tools/simplify_context.mjs SNAPSHOT MESHOPT_SIMPLIFIER_JS');

const { MeshoptSimplifier } = await import(pathToFileURL(resolve(simplifier)));
await MeshoptSimplifier.ready;
const model = JSON.parse(await readFile(snapshot, 'utf8'));

for (const context of model.objects.filter(object => object.group === 'context')) {
  const source = context.positions;
  const input = Float32Array.from(source);
  const positions = [];
  const remap = new Map();
  function compact(index) {
    if (!remap.has(index)) {
      remap.set(index, positions.length / 3);
      positions.push(...source.slice(index * 3, index * 3 + 3));
    }
    return remap.get(index);
  }
  const faceCount = parts => parts.reduce((sum, part) => sum + part.triangles.length / 3, 0);
  const originalFaces = faceCount(context.parts);
  context.parts = context.parts.map(part => {
    const indices = Uint32Array.from(part.triangles);
    const target = Math.max(12, Math.floor(indices.length / 3 * .30)) * 3;
    const [reduced] = target < indices.length ? MeshoptSimplifier.simplify(indices, input, 3, target, .18,
      ['LockBorder', 'ErrorAbsolute', 'PreserveFolds']) : [indices];
    return { ...part, triangles: Array.from(reduced, compact) };
  });
  context.positions = positions;
  console.log(context.path, originalFaces, '→', faceCount(context.parts), 'triangles');
}

await writeFile(snapshot, JSON.stringify(model) + '\n');
