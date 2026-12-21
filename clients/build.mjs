// Build one relocatable client in a new directory. Its runtime only needs Node.
import { build } from 'esbuild';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, rename, rm, writeFile, lstat } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const sources = {
  obsidian: {
    entry: 'clients/obsidian/export.mjs',
    files: ['clients/obsidian/mirror.py'],
  },
  // Memoir Menu's status report. The Mac app around it is built by clients/menu/build.sh.
  menu: {
    entry: 'clients/menu/status.mjs',
    files: [],
  },
  mcp: {
    entry: 'bin/memoir-mcp.mjs',
    files: ['public/icon.svg', 'public/icon.png', 'public/favicon.ico', 'public/favicon.png', 'public/apple-touch-icon.png'],
  },
  atlas: {
    entry: 'clients/atlas/server.mjs',
    files: ['clients/atlas/server.mjs', 'clients/atlas/demo.mjs',
      'clients/atlas/editorial-demo.mjs', 'clients/atlas/explorer-demo.mjs'],
  },
  orb: {
    entry: 'clients/orb/orb.mjs',
    files: ['clients/orb/orb.mjs', 'clients/orb/orb.html', 'clients/orb/graph.mjs', 'clients/orb/share.mjs',
      'clients/orb/macos-open.mjs', 'clients/common/brand.mjs', 'clients/common/brand.css', 'public/icon.svg'],
  },
};
const [name, destination, ...extra] = process.argv.slice(2);
if (!Object.hasOwn(sources, name) || !destination || extra.length)
  throw Error('Usage: node clients/build.mjs (orb | atlas | mcp | obsidian | menu) NEW_DIRECTORY');
const output = resolve(destination);
try {
  await lstat(output);
  throw Error('Choose a new output directory.');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
const stage = await mkdtemp(join(dirname(output), '.' + basename(output) + '-'));
try {
  const { entry, files } = sources[name];
  for (const file of [...files, 'LICENSE.md']) {
    await mkdir(dirname(join(stage, file)), { recursive: true });
    await copyFile(join(root, file), join(stage, file));
  }
  if (name === 'atlas') {
    const { buildAtlas } = await import('./atlas/build.mjs');
    await buildAtlas(join(stage, 'clients/atlas/dist'));
    const licenses = join(stage, 'licenses');
    await mkdir(licenses);
    for (const [pkg, filename] of [['marked','LICENSE'], ['dompurify','LICENSE'], ['dompurify','LICENSE-MPL'], ['marked-footnote','package.json']])
      await copyFile(join(root,'clients/atlas/node_modules',pkg,filename),join(licenses,pkg+'-'+filename));
  }
  const mcp = name === 'mcp';
  const bundled = mcp || name === 'obsidian' || name === 'menu';
  await build({
    absWorkingDir: root,
    entryPoints: mcp ? { 'bin/memoir-mcp': 'src/client-main.ts' } : bundled ? [entry] :
      ['clients/common/accounts.mjs', 'clients/common/transport.mjs'],
    outbase: '.', outdir: stage, outExtension: { '.js': '.mjs' },
    format: 'esm', splitting: !bundled, bundle: true, platform: 'node', target: 'node24',
    chunkNames: 'clients/common/shared-[hash]',
    banner: { js: "import {createRequire as memoirRequire} from 'node:module'; const require = memoirRequire(import.meta.url);" },
  });
  if (existsSync(join(root, 'RELEASE'))) await copyFile(join(root, 'RELEASE'), join(stage, 'RELEASE'));
  await copyFile(join(root, 'node_modules/yaml/LICENSE'), join(stage, 'YAML-LICENSE'));
  if (mcp) {
    await copyFile(join(root, 'node_modules/jose/LICENSE.md'), join(stage, 'JOSE-LICENSE'));
    await copyFile(join(root, 'node_modules/typebox/license'), join(stage, 'TYPEBOX-LICENSE'));
  }
  await writeFile(join(stage, 'package.json'), JSON.stringify({
    name: 'memoir-' + name, private: true, type: 'module', engines: { node: '>=24.4.0 <25' },
    scripts: {start: 'node ' + entry},
  }, null, 2) + '\n');
  await rename(stage, output);
} finally {
  await rm(stage, {recursive: true, force: true});
}
