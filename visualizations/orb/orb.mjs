import { readFile, open } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { loadConnection } from '../atlas/server.mjs';

// Only integers cross from the account response into the portable drawing.
export function shapeOf(snapshot, now = Date.now()) {
  if (snapshot?.format !== 'memoir-current-pages-1' || !Array.isArray(snapshot.pages)) {
    throw new Error('The server returned an unsupported current-page snapshot.');
  }
  const index = new Map(snapshot.pages.map((page, position) => [page.id, position]));
  if (index.size !== snapshot.pages.length) throw new Error('Duplicate page in snapshot.');
  const links = new Set();
  const nodes = snapshot.pages.map((page, position) => {
    const parent = index.get(page.parent) ?? -1;
    for (const link of page.links ?? []) {
      const other = index.get(link.target);
      if (other !== undefined && other !== position) {
        links.add(JSON.stringify([Math.min(position, other), Math.max(position, other)]));
      }
    }
    const age = now - Date.parse(page.updated);
    const recent = Number.isFinite(age) && age >= 0 && age < 7 * 86400000;
    return [parent, Number(recent)];
  });
  return { nodes, links: Array.from(links, pair => JSON.parse(pair)) };
}

function fictionalShape() {
  const nodes = [[-1, 0]], links = [];
  for (let i = 1; i <= 224; i++) {
    const parent = i <= 14 ? 0 : i <= 112 ? 1 + i % 14 : 15 + i % 98;
    nodes.push([parent, Number(i % 11 === 0 || i % 17 === 0)]);
    if (i > 25 && i % 3 === 0) links.push([i, (i * 17) % 23]);
  }
  return { nodes, links };
}

async function currentPages(account) {
  const response = await fetch(account.endpoint, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(60000),
    headers: { Authorization: 'Bearer ' + account.token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ operation: 'current_pages' }),
  });
  if (!response.ok) throw new Error('Memoir refused the snapshot (HTTP ' + response.status + ').');
  return (await response.json()).result;
}

export async function renderOrb(shape, demo = false) {
  const [template, renderer] = await Promise.all([
    readFile(new URL('orb.html', import.meta.url), 'utf8'),
    readFile(new URL('draw.js', import.meta.url), 'utf8'),
  ]);
  return template.replace('/* drawing code */', () => renderer)
    .replace('/* numeric snapshot */', () => JSON.stringify(shape))
    .replace('<!-- snapshot label -->', demo ? 'Fictional memoir' : 'Memoir snapshot');
}

async function main() {
  const { values } = parseArgs({ options: {
    demo: { type: 'boolean' }, connection: { type: 'string' },
    account: { type: 'string' }, out: { type: 'string' },
  } });
  if (!!values.demo === !!values.connection || !values.out || (values.demo && values.account)) {
    throw new Error('Use --demo or --connection FILE [--account NAME], together with --out NEW.html.');
  }
  let shape;
  if (values.demo) shape = fictionalShape();
  else {
    const config = loadConnection(resolve(values.connection));
    const account = config.routes ? config.routes.get(values.account) : config;
    if (!account || (!config.routes && values.account)) throw new Error('Select one configured account.');
    shape = shapeOf(await currentPages(account));
  }
  const html = await renderOrb(shape, values.demo);
  const handle = await open(values.out, 'wx', 0o600);
  try { await handle.writeFile(html); } finally { await handle.close(); }
  console.log('Open ' + resolve(values.out));
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
