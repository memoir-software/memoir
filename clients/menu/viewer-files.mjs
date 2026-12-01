// Build-time helper for build.sh: lists what Orb and Atlas load when they run,
// so the app bundles exactly those files from the Memoir repository.
// Usage: node viewer-files.mjs <repository folder> <entry> [<entry> ...]
// Prints JSON {files: [...], packages: [...]}: files relative to the repository
// (modules reached through relative imports, plus files a module reads beside
// itself with `new URL("...", import.meta.url)`), packages by name. Type-only
// imports are left out: Node strips them before running.
import {readFileSync, existsSync} from 'node:fs';
import {dirname, resolve, relative} from 'node:path';

const [root, ...entries] = process.argv.slice(2);
if (!root || !entries.length) {
  console.error('usage: node viewer-files.mjs <repository folder> <entry> [<entry> ...]');
  process.exit(2);
}
const files = new Set();
const packages = new Set();
const moduleRef = /(?:^|[\s;])(?:import|export)\s+(?!type\s)(?:[^'"]*?\sfrom\s*)?['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
const assetRef = /new URL\(\s*['"]([^'"]+)['"]\s*,\s*import\.meta\.url\s*\)/g;

function add(file) {
  if (files.has(file)) return;
  if (!existsSync(file)) throw new Error(`missing ${relative(root, file)}`);
  files.add(file);
  if (!/\.(mjs|js|ts)$/.test(file)) return;
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(moduleRef)) {
    const spec = m[1] ?? m[2];
    if (spec.startsWith('node:')) continue;
    if (spec.startsWith('.')) add(resolve(dirname(file), spec));
    else packages.add(spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]);
  }
  for (const m of text.matchAll(assetRef)) add(resolve(dirname(file), m[1]));
}

for (const entry of entries) add(resolve(root, entry));
console.log(JSON.stringify({
  files: [...files].map(f => relative(root, f)).sort(),
  packages: [...packages].sort(),
}, null, 2));
