import { readFile, open } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { loadConnection, accountCommand } from '../atlas/server.mjs';
import { applyViewerBrand } from '../brand.mjs';
import { orbGraph, crossLinks, demo, sessionSamples } from './graph.mjs';

// The default account export keeps only relationships and coarse recency.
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
    return [parent, Number(Number.isFinite(age) && age >= 0 && age < 7 * 86400000)];
  });
  return { nodes, links: Array.from(links, pair => JSON.parse(pair)) };
}

function portableMemoir(shape) {
  const pages = shape.nodes.map(([parent, recent], i) => ({
    id: String(i + 1), t: 'Page ' + (i + 1), p: parent < 0 ? null : String(parent + 1),
    recent, u: recent ? 'recent' : 'undated', l: [],
  }));
  for (const [a, b] of shape.links) pages[a].l.push([pages[b].id, 0]);
  return { name: 'Memoir snapshot', index: pages.find(p => p.p === null)?.id, portable: true, pages };
}

async function currentPages(account) {
  const response = await fetch(account.endpoint, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(60000),
    headers: { Authorization: 'Bearer ' + account.token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ operation: 'current_pages' }),
  });
  if (!response.ok) throw new Error('Memoir refused the snapshot (HTTP ' + response.status + ').');
  const result = (await response.json()).result;
  if (result?.format !== 'memoir-current-pages-1' || !Array.isArray(result.pages)) {
    throw new Error('The server returned an unsupported current-page snapshot.');
  }
  return result;
}

async function readership(account) {
  const pages = new Map(), seen = new Set();
  let activity, cursor;
  const signal = AbortSignal.timeout(60000);
  try {
    do {
      const packet = await accountCommand(account, 'structure', {
        scope: 'mine', ids: true, depth: 8, limit: 200, ...(cursor ? {cursor} : {}),
      }, fetch, signal);
      const result = JSON.parse(packet.content.find(c => c.type === 'text').text);
      if (!result.readActivity?.available) return null;
      activity ??= result.readActivity;
      for (const node of [result.root, ...(result.nodes ?? [])]) {
        if (node?.readership) pages.set(node.id, node.readership);
      }
      cursor = result.next;
      if (cursor && seen.has(cursor)) throw new Error('Repeated cursor');
      seen.add(cursor);
    } while (cursor);
    return { activity, pages };
  } catch {
    console.error('Reading activity unavailable; drawing the pages without readership.');
    return null;
  }
}

function detailedDrawing(entries) {
  const raw = {}, memoirs = {};
  for (const [slot, {result, reads, sessions}] of Object.entries(entries)) {
    raw[slot] = result;
    memoirs[slot] = {...orbGraph(result, null, reads), sessions};
  }
  return {memoirs, cross:crossLinks(raw, memoirs)};
}

async function renderDrawing(drawing) {
  const template = await readFile(new URL('orb.html', import.meta.url), 'utf8');
  const branded = await applyViewerBrand(template, 'Orb');
  const json = JSON.stringify({generatedAt: new Date().toISOString(), ...drawing, errors:{}})
    .replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return branded.replace('/*MEMOIR_DATA*/null', () => json);
}

export function renderOrb(shape) {
  return renderDrawing({memoirs:{personal:portableMemoir(shape)}, cross:[]});
}

async function main() {
  const {values} = parseArgs({options:{
    demo:{type:'boolean'}, connection:{type:'string'}, account:{type:'string'},
    personal:{type:'string'}, shared:{type:'string'}, 'private-details':{type:'boolean'}, out:{type:'string'},
  }});
  const pair = Boolean(values.personal || values.shared);
  if (Number(Boolean(values.demo)) + Number(Boolean(values.connection)) + Number(pair) !== 1 ||
      !values.out || (values.account && !values.connection) || (values.demo && values['private-details'])) {
    throw new Error('Choose --demo, --connection FILE [--account NAME], or --personal FILE / --shared FILE. Supply --out NEW.html.');
  }
  let drawing;
  if (values.demo) drawing = {...detailedDrawing(demo()), example:true};
  else {
    const slots = values.connection ? {personal:values.connection} : {personal:values.personal, shared:values.shared};
    const memoirs = {}, entries = {};
    for (const [slot, file] of Object.entries(slots)) {
      if (!file) continue;
      const config = loadConnection(resolve(file));
      const account = config.routes ? config.routes.get(values.account) : config;
      if (!account || (!config.routes && values.account)) throw new Error('Select one configured account.');
      const result = await currentPages(account);
      if (values['private-details']) {
        const signal = AbortSignal.timeout(8000);
        const sessions = await sessionSamples(async () => {
          const packet = await accountCommand(account, 'reading_sample', {scope:'mine', ids:true}, fetch, signal);
          return JSON.parse(packet.content[0].text);
        });
        entries[slot] = {result, reads:await readership(account), sessions};
      } else memoirs[slot] = portableMemoir(shapeOf(result));
    }
    drawing = values['private-details'] ? detailedDrawing(entries) : {memoirs, cross:[]};
  }
  const html = await renderDrawing(drawing);
  const handle = await open(values.out, 'wx', 0o600);
  try { await handle.writeFile(html); } finally { await handle.close(); }
  console.log('Open ' + resolve(values.out));
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
