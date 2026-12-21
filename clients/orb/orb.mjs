import { readFile, open } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { loadConnection } from '../common/accounts.mjs';
import { accountCommand, accountResponse } from '../common/transport.mjs';
import { applyViewerBrand } from '../common/brand.mjs';
import { orbGraph, crossLinks, demo } from './graph.mjs';
import { shareDrawing, shareFormat, captureShare } from './share.mjs';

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

async function inspectAccount(account, request) {
  const response = await accountResponse(account, request, fetch, AbortSignal.timeout(60000));
  if (!response.ok) throw Error('Memoir refused the request (HTTP '+response.status+').');
  return (await response.json()).result;
}

async function sessionHistory(account) {
  try {
    const result = await inspectAccount(account, {operation:'reading_history'});
    if (result?.format === 'memoir-reading-history-1' && Array.isArray(result.sessions) && result.sessions.length) return result.sessions;
  } catch { /* Older servers can supply the graph without chronological history. */ }
  // Retained deliveries can outlive their timestamps. Earlier servers also
  // provide samples without chronology. In both cases keep that distinction.
  const samples=[],seen=new Set(),signal=AbortSignal.timeout(8000);
  try {
    for(let attempt=0;attempt<4;attempt++){
      const packet=await accountCommand(account,'reading_sample',{scope:'mine',ids:true},fetch,signal);
      const sample=JSON.parse(packet.content[0].text);
      if(sample.format!=='memoir-reading-sample-1'||sample.scope!=='mine')break;
      const pages=sample.nodes.filter(n=>n.delivered&&typeof n.id==='string').map(n=>n.id).sort();
      if(!pages.length)return samples;
      const key=JSON.stringify(pages);
      if(!seen.has(key))samples.push({sampled:true,ordered:false,pages,truncated:sample.truncated===true});
      seen.add(key);
    }
  } catch { /* A timeout can still leave a usable partial set. */ }
  return samples.length?samples:null;
}

async function currentPages(account, memoir) {
  const result = await inspectAccount(account, {operation:'current_pages', memoir});
  if (result?.format !== 'memoir-current-pages-1' || !Array.isArray(result.pages)) {
    throw new Error('The server returned an unsupported current-page snapshot.');
  }
  return result;
}

// Only ordinary, readable memoirs belong in the viewer. Account session
// samples and usage are scoped to the home memoir by the server.
async function additionalMemoirs(account) {
  const ids = new Set(), cursors = new Set();
  const signal = AbortSignal.timeout(15000);
  let after;
  do {
    let packet;
    try {
      packet = await accountCommand(account, 'memoirs', {ids:true, limit:100, ...(after ? {after} : {})}, fetch, signal);
    } catch {
      console.error('Memoir catalog unavailable. Showing the configured home memoir.');
      return [];
    }
    if (packet?.isError) return [];
    const catalog = JSON.parse(packet.content[0].text);
    if (catalog.format !== 'memoir-catalog-1') return [];
    for (const item of catalog.items) {
      if (item.tree && !item.home && item.kind === 'ordinary') ids.add(item.id);
    }
    after = catalog.next;
    if (after && cursors.has(after)) throw Error('Repeated memoir catalog cursor.');
    cursors.add(after);
  } while (after);
  return [...ids];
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

function detailedDrawing(entries, pairedExample=false) {
  const raw = Object.create(null), memoirs = Object.create(null);
  for (const [slot, {result, reads, sessions}] of Object.entries(entries)) {
    raw[slot] = result;
    memoirs[slot] = {...orbGraph(result, null, reads), sessions};
  }
  // Only the paired example declares bindings between its accounts.
  // Local connection labels and equal page IDs cannot establish a binding.
  const cross = pairedExample ? crossLinks(raw, memoirs) : [];
  for (const m of Object.values(memoirs)) delete m.named;
  return {memoirs, cross};
}

export async function renderDrawing(drawing) {
  const template = await readFile(new URL('orb.html', import.meta.url), 'utf8');
  const branded = await applyViewerBrand(template, 'Orb');
  const json = JSON.stringify({generatedAt: new Date().toISOString(), ...drawing, errors:{}})
    .replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return branded.replace('/*MEMOIR_DATA*/null', () => json);
}

export function renderOrb(shape) {
  return renderDrawing({memoirs:{personal:portableMemoir(shape)}, cross:[]});
}

export async function accountDrawing(accounts, privateDetails) {
  const memoirs = Object.create(null), entries = Object.create(null);
  const routes=[...accounts];
  // At most two connections refresh concurrently. Preserve configured order
  // in the chooser regardless of which connection responds first.
  for(let i=0;i<routes.length;i+=2){
    const batch=await Promise.all(routes.slice(i,i+2).map(async ([slot,account])=>{
      const [home, additional, sessions, reads] = await Promise.all([
        currentPages(account), additionalMemoirs(account),
        privateDetails ? sessionHistory(account) : null,
        privateDetails ? readership(account) : null,
      ]);
      const snapshots=[[slot,{result:home,reads,sessions}]];
      for(const id of additional)snapshots.push([slot+'/'+id,{result:await currentPages(account,id),reads:null,sessions:null}]);
      return snapshots;
    }));
    for(const snapshots of batch)for(const [key,entry] of snapshots){
      if(privateDetails)entries[key]=entry;
      else {
        const position=Object.keys(memoirs).length+1;
        const m=portableMemoir(shapeOf(entry.result));
        if(accounts.size>1||snapshots.length>1)m.name='Memoir '+position;
        memoirs['view-'+position]=m;
      }
    }
  }
  return privateDetails ? detailedDrawing(entries) : {memoirs,cross:[]};
}

async function main() {
  const {values} = parseArgs({options:{
    demo:{type:'boolean'}, settings:{type:'string'}, connection:{type:'string'}, account:{type:'string'},
    personal:{type:'string'}, shared:{type:'string'}, 'private-details':{type:'boolean'}, out:{type:'string'},
    share:{type:'boolean'}, growth:{type:'boolean'}, seconds:{type:'string'}, size:{type:'string'},
    browser:{type:'string'}, ffmpeg:{type:'string'},
  }});
  if (values.share) return shareMain(values);
  if (values.growth || values.seconds || values.size || values.browser || values.ffmpeg) throw Error('--growth, --seconds, --size, --browser and --ffmpeg go with --share.');
  if (values.settings && values.connection) throw Error("Choose one settings or connection file.");
  const connectionPath = values.settings ?? values.connection;
  const pair = Boolean(values.personal || values.shared);
  if (Number(Boolean(values.demo)) + Number(Boolean(connectionPath)) + Number(pair) !== 1 ||
      !values.out || (values.account && !connectionPath) || (values.demo && values['private-details'])) {
    throw new Error('Choose --demo, --connection FILE [--account NAME], or --personal FILE / --shared FILE. Supply --out NEW.html.');
  }
  let drawing;
  if (values.demo) drawing = {...detailedDrawing(demo(),true), example:true};
  else {
    const accounts = new Map();
    if (connectionPath) {
      const config = loadConnection(resolve(connectionPath));
      if (values.account) {
        const account = config.routes?.get(values.account);
        if (!account) throw Error('Select one configured account.');
        accounts.set(values.account, account);
      } else if (config.routes) {
        for (const [name, account] of config.routes) accounts.set(name, account);
      } else accounts.set('personal', config);
    } else {
      for (const slot of ['personal', 'shared']) {
        if (values[slot]) accounts.set(slot, loadConnection(resolve(values[slot])));
      }
    }
    drawing = await accountDrawing(accounts,values['private-details']);
  }
  const html = await renderDrawing(drawing);
  const handle = await open(values.out, 'wx', 0o600);
  try { await handle.writeFile(html); } finally { await handle.close(); }
  console.log('Open ' + resolve(values.out));
}
// The shareable export: one memoir, structure only, as a video, GIF, PNG or HTML.
async function shareMain(values) {
  const connectionPath = values.settings ?? values.connection;
  if (values.settings && values.connection) throw Error('Choose one settings or connection file.');
  const sources = Number(Boolean(values.demo)) + Number(Boolean(connectionPath)) + Number(Boolean(values.personal)) + Number(Boolean(values.shared));
  if (sources !== 1 || !values.out || (values.account && !connectionPath)) {
    throw Error('Share one memoir: --share with --demo, --connection FILE [--account NAME], --personal FILE or --shared FILE, and --out NEW.mp4 (or .webm, .gif, .png, .html).');
  }
  if (values['private-details']) throw Error('A shared Orb never carries private details. Leave out --private-details.');
  const format = shareFormat(values.out);
  const seconds = values.seconds === undefined ? (values.growth ? 15 : 12) : Number(values.seconds);
  if (!Number.isFinite(seconds) || seconds < 1 || seconds > 120) throw Error('Choose --seconds from 1 to 120.');
  const size = /^(\d{2,4})x(\d{2,4})$/.exec(values.size ?? '1080x1080');
  if (!size) throw Error('Give --size as WIDTHxHEIGHT, for example 1080x1080 or 1920x1080.');
  let snapshot;
  if (values.demo) snapshot = demo().personal.result;
  else {
    let account;
    if (connectionPath) {
      const config = loadConnection(resolve(connectionPath));
      if (values.account) account = config.routes?.get(values.account);
      else account = config.routes ? config.routes.values().next().value : config;
      if (!account) throw Error('Select one configured account.');
    } else account = loadConnection(resolve(values.personal ?? values.shared));
    snapshot = await currentPages(account);
  }
  const html = await renderDrawing(shareDrawing(snapshot, {growth: Boolean(values.growth), seconds}));
  const bytes = await captureShare(html, {format, seconds, width: Number(size[1]), height: Number(size[2]),
    browser: values.browser, ffmpeg: values.ffmpeg});
  const handle = await open(values.out, 'wx', 0o644);
  try { await handle.writeFile(bytes); } finally { await handle.close(); }
  console.log('Saved ' + resolve(values.out) + '. It shows only the shape of the memoir: no titles, names or text.');
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
