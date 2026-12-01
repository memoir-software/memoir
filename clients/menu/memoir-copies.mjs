#!/usr/bin/env node
// Local Obsidian copies of Memoir v0.4 memoirs, run by the Memoir Menu app.
//
//   node memoir-copies.mjs status
//   node memoir-copies.mjs update NAME [--replace-edited]
//   node memoir-copies.mjs export NAME
//
// `status` reads only the local copies and needs no credential. `update` and
// `export` read one account credential as a single JSON object on stdin, sent by
// the app (which keeps it in the Keychain):
//   {"name":"personal","label":"Personal","endpoint":"https://host/v1/commands",
//    "token":"...","identity":"optional memoir id"}
// The token is never taken from argv, the environment or a file, and is never
// printed. Requests go only to POST <endpoint> with the operations current_pages
// and readable_export (plus contract, only to check an expected identity). No
// conversation is opened, so no AI reading session or credit is created.
//
// Copies live in ROOT/Memoir <label> (ROOT = $MEMOIR_VAULT_ROOT or ~/Documents/Memoir),
// with earlier copies in ROOT/.previous and complete exports in ROOT/.exports.
// Output: human progress on stderr, one JSON result line {ok, message, ...} on stdout,
// exit code 0 or 1.
import {createHash} from 'node:crypto';
import {cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync, createWriteStream} from 'node:fs';
import {basename, dirname, join, relative, resolve, sep} from 'node:path';
import {homedir} from 'node:os';

const ROOT = resolve(process.env.MEMOIR_VAULT_ROOT ?? join(homedir(), 'Documents/Memoir'));
const KEEP_PREVIOUS = 3;
const NAME_RE = /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/;
const MAX_STDIN = 64 * 1024;

const log = (...a) => console.error(...a);
const done = (result) => { console.log(JSON.stringify(result)); process.exit(result.ok ? 0 : 1); };
const fail = (message, extra = {}) => done({ok: false, message, ...extra});
const sha = (data) => createHash('sha256').update(data).digest('hex');
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

// ---------- credential (stdin) ----------

const LOOPBACK = (host) => host === 'localhost' || host === '[::1]' || /^127(\.\d{1,3}){3}$/.test(host);

async function readCredential(name) {
  if (process.stdin.isTTY) fail('No account credential on stdin. The Memoir Menu app sends it.');
  let size = 0;
  const chunks = [];
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > MAX_STDIN) fail('The credential on stdin is too large.');
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) fail('No account credential on stdin. The Memoir Menu app sends it.');
  let c;
  try { c = JSON.parse(text); } catch { fail('The credential on stdin is not valid JSON.'); }
  if (!c || typeof c !== 'object' || Array.isArray(c)) fail('The credential on stdin must be one JSON object.');
  if (typeof c.name !== 'string' || !NAME_RE.test(c.name)) fail('The credential has no valid "name".');
  if (c.name !== name) fail(`The credential is for "${c.name}", not "${name}".`);
  if (typeof c.token !== 'string' || !c.token || /\s/.test(c.token)) fail('The credential has no valid "token".');
  if (c.label != null && typeof c.label !== 'string') fail('The credential "label" must be a string.');
  if (c.identity != null && typeof c.identity !== 'string') fail('The credential "identity" must be a string.');
  let url;
  try { url = new URL(c.endpoint); } catch { fail('The credential has no valid "endpoint".'); }
  if (url.username || url.password) fail('The endpoint must not carry a user name or password.');
  if (!(url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK(url.hostname)))) {
    fail('The endpoint must use https, or http on this Mac (loopback) only.');
  }
  if (!url.pathname.endsWith('/v1/commands')) fail('The endpoint must end in /v1/commands (Memoir v0.4).');
  return {name: c.name, label: c.label || '', endpoint: url.href, token: c.token, identity: c.identity || null};
}

// ---------- Memoir v0.4: POST /v1/commands ----------

async function v04Post(info, body, {stream = false} = {}) {
  let response;
  try {
    response = await fetch(info.endpoint, {
      method: 'POST', redirect: 'error',
      headers: {'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${info.token}`, ...(stream && {'accept-encoding': 'gzip'})},
      body: JSON.stringify(body),
    });
  } catch (e) { throw new Error(`Cannot reach Memoir: ${e.cause?.code ?? e.message}`); }
  return response;
}

// The server's contract; here only its identity is used, to check that the
// credential reaches the memoir the app expects.
async function v04Contract(info) {
  const response = await v04Post(info, {operation: 'contract'});
  const text = await response.text();
  if (!response.ok) throw new Error(`Memoir refused (HTTP ${response.status}): ${text.slice(0, 200)}`);
  let c;
  try { c = JSON.parse(text).result ?? {}; } catch { throw new Error('Memoir sent a contract the menu cannot read.'); }
  return {api: c.api, teaching: c.teaching, version: c.version, identity: c.identity};
}

async function checkIdentity(info) {
  if (!info.identity) return;
  let contract;
  try { contract = await v04Contract(info); } catch (e) { fail(e.message); }
  if (contract.identity !== info.identity) {
    fail(`This credential reaches a different memoir than expected (${contract.identity ?? 'no identity'}); nothing was changed.`);
  }
}

// current_pages and readable_export are sent without a contract field.
async function largeOutput(info, operation) {
  let response;
  try { response = await v04Post(info, {operation}, {stream: true}); } catch (e) { fail(e.message); }
  if (!response.ok) {
    const text = (await response.text()).slice(0, 300);
    const hint = {401: 'token not accepted', 403: 'no access to this memoir', 503: 'server busy (another export running?)'}[response.status] ?? '';
    fail(`Memoir refused (HTTP ${response.status}${hint ? `, ${hint}` : ''}): ${text}`);
  }
  return response;
}

// ---------- vault folders ----------

// A folder name from the label: no path separators, colons or control characters,
// no leading dots. Falls back to the account name.
function folderFor(info) {
  const clean = (s) => s.replace(/[\/\\:\u0000-\u001f\u007f]/g, '-').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').slice(0, 100).trim();
  const label = clean(info.label) || info.name;
  const folder = `Memoir ${label}`;
  const vault = resolve(ROOT, folder);
  if (dirname(vault) !== ROOT || basename(vault) !== folder) fail(`Refusing a vault folder outside ${ROOT}`);
  return {folder, vault};
}

function readManifest(vault) {
  try { return JSON.parse(readFileSync(join(vault, '.memoir/manifest.json'), 'utf8')); } catch { return null; }
}
const accountOf = (manifest) => manifest?.name ?? manifest?.connection ?? null;

// Copies present under ROOT: folder "Memoir *" -> {name, folder, manifest}.
function localVaults() {
  if (!existsSync(ROOT)) return [];
  return readdirSync(ROOT, {withFileTypes: true})
    .filter((e) => e.isDirectory() && e.name.startsWith('Memoir '))
    .map((e) => {
      const manifest = readManifest(join(ROOT, e.name));
      return {name: accountOf(manifest), folder: e.name, manifest};
    });
}

// ---------- rendering ----------

// Characters Obsidian cannot use in a wiki-link target or that a filesystem rejects.
const safeName = (name) => name.replace(/[\/\\:#^|\[\]]/g, '-').replace(/^\.+/, '_').slice(0, 180) || 'untitled';
const yaml = (s) => JSON.stringify(String(s));

// vaults: account name -> Obsidian vault folder, for links into other memoirs.
function render(result, account, vaults) {
  const pages = result.pages;
  const byId = new Map(pages.map((p) => [p.id, p]));
  const fileOf = new Map(pages.map((p) => [p.id, safeName(p.name)]));
  const byName = new Map(pages.map((p) => [p.name, p]));
  const sources = new Map((result.sources ?? []).map((s) => [s.id, s.data?.description ?? '']));
  const destinations = result.destinations ?? {};
  // The server sends previews of at most ~221 characters.
  const describe = (id) => { const d = (sources.get(id) ?? '').replace(/\s+/g, ' ').trim(); return !d ? 'Source' : d.length >= 220 ? `${d}…` : d; };

  const link = (inner) => {
    const [target, alias] = inner.split('|');
    const own = (p) => `[[${fileOf.get(p.id)}${alias ? `|${alias}` : (fileOf.get(p.id) === p.name ? '' : `|${p.title}`)}]]`;
    if (byId.has(target)) { const p = byId.get(target); return `[[${fileOf.get(p.id)}|${alias ?? p.title}]]`; }
    if (byName.has(target)) return own(byName.get(target));
    const colon = target.indexOf(':');
    if (colon > 0) {
      const prefix = target.slice(0, colon), name = target.slice(colon + 1);
      if (prefix === account && byName.has(name)) return own(byName.get(name));
      const vault = vaults.get(prefix);
      if (vault) {
        const url = `obsidian://open?vault=${encodeURIComponent(vault)}&file=${encodeURIComponent(safeName(name))}`;
        return `[${alias ?? name} (${prefix})](${url})`;
      }
      return `\`${prefix}: ${alias ?? name}\``; // e.g. system pages, or a memoir with no local copy
    }
    const dest = destinations[target];
    if (dest) return `*${alias ?? dest.title ?? dest.label ?? dest.name ?? target}* (connected memoir)`;
    return `[[${safeName(target)}${alias ? `|${alias}` : ''}]]`; // unresolved: keep as a dangling link
  };

  // Leave fenced and inline code untouched.
  const rewrite = (body) => body.split(/(```[\s\S]*?```|`[^`\n]*`)/g).map((part, i) => {
    if (i % 2) return part;
    return part
      .replace(/\[\[([^\]\n]+)\]\]/g, (_, inner) => link(inner))
      .replace(/^(\[\^[^\]]+\]):\s*(s_[0-9a-f]+)\s*$/gm, (_, ref, id) =>
        `${ref}: ${describe(id)} (\`${id}\`)`);
  }).join('');

  const files = new Map();
  for (const p of pages) {
    const isIndex = p.id === result.memoir.index;
    const nav = [];
    if (p.parent && byId.has(p.parent)) nav.push(`Parent: [[${fileOf.get(p.parent)}|${byId.get(p.parent).title}]]`);
    const req = (p.requires ?? []).map((id) => byId.has(id) ? `[[${fileOf.get(id)}|${byId.get(id).title}]]` : link(id));
    if (req.length) nav.push(`Required reading: ${req.join(', ')}`);
    const text = [
      '---',
      `title: ${yaml(p.title)}`,
      `memoir: ${yaml(result.memoir.name)}`,
      `updated: ${p.updated}`,
      `memoir_page: ${p.id}`,
      `revision: ${String(p.revision).slice(0, 12)}`,
      ...(isIndex ? ['tags: [memoir-index]'] : []),
      '---',
      `# ${p.title}`,
      '',
      rewrite(p.body ?? '').trimEnd(),
      ...(nav.length ? ['', '---', ...nav.map((n) => `${n}  `)] : []),
      '',
    ].join('\n');
    files.set(`${fileOf.get(p.id)}.md`, text);
  }
  return files;
}

// ---------- vault handling ----------

function walk(dir, base = dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, {withFileTypes: true})) {
    if (entry.name.startsWith('.')) continue; // .obsidian, .memoir, .trash, .DS_Store
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, base, out);
    else if (entry.isFile()) out.push(relative(base, path));
  }
  return out;
}

function localChanges(vault) {
  const manifest = readManifest(vault);
  const edited = [], added = [];
  if (!existsSync(vault)) return {manifest, edited, added};
  for (const rel of walk(vault)) {
    const known = manifest?.files?.[rel];
    if (!known) added.push(rel);
    else if (known !== sha(readFileSync(join(vault, rel)))) edited.push(rel);
  }
  return {manifest, edited, added};
}

function prunePrevious(folder) {
  const dir = join(ROOT, '.previous');
  if (!existsSync(dir)) return;
  const mine = readdirSync(dir).filter((n) => n.startsWith(`${folder} `)).sort();
  for (const old of mine.slice(0, Math.max(0, mine.length - KEEP_PREVIOUS))) rmSync(join(dir, old), {recursive: true, force: true});
}

async function update(info, replaceEdited) {
  const {folder, vault} = folderFor(info);
  const existing = readManifest(vault);
  if (existing && accountOf(existing) && accountOf(existing) !== info.name) {
    fail(`${folder} holds the copy of "${accountOf(existing)}", not "${info.name}"; nothing was changed.`);
  }
  await checkIdentity(info);
  mkdirSync(ROOT, {recursive: true, mode: 0o700});

  log(`Fetching current pages of ${info.name}…`);
  let result;
  try { ({result} = await (await largeOutput(info, 'current_pages')).json()); }
  catch (e) { fail(`Memoir sent current pages the menu cannot read: ${e.message}`); }
  if (result?.format !== 'memoir-current-pages-1') fail(`Unexpected response format ${result?.format}`);
  if (!Array.isArray(result.pages) || !result.memoir) fail('Memoir sent current pages without pages or memoir.');

  const before = localChanges(vault);
  if (before.manifest && before.manifest.contentRevision === result.contentRevision && !before.edited.length) {
    return done({ok: true, name: info.name, vault, unchanged: true, pages: result.pages.length,
      memoir: result.memoir.name, contentRevision: result.contentRevision, message: `${folder} already up to date`});
  }
  if (before.edited.length && !replaceEdited) {
    return done({ok: false, needsConfirmation: true, name: info.name, vault, edited: before.edited,
      message: `${before.edited.length} page(s) were edited inside the ${folder} vault. Updating replaces them; your edited versions are kept in the previous-copy folder.`});
  }

  // Links into other memoirs open their local copies, when present.
  const vaults = new Map(localVaults().filter((v) => v.name).map((v) => [v.name, v.folder]));
  vaults.set(info.name, folder);

  // Stage a complete fresh copy next to the vault, then verify it.
  const files = render(result, info.name, vaults);
  const staging = join(ROOT, `.staging-${folder}-${stamp()}`);
  mkdirSync(staging, {mode: 0o700});
  const manifestFiles = {};
  for (const [rel, text] of files) {
    const path = resolve(staging, rel);
    if (!path.startsWith(resolve(staging) + sep)) fail(`Refusing unsafe page name ${rel}`);
    writeFileSync(path, text, {mode: 0o600});
    manifestFiles[rel] = sha(text);
  }
  const written = walk(staging);
  if (written.length !== result.pages.length || written.some((rel) => manifestFiles[rel] !== sha(readFileSync(join(staging, rel))))) {
    fail(`Staged copy failed verification; kept at ${staging}`);
  }

  // Carry forward Obsidian settings and any notes written in the vault by hand.
  if (existsSync(join(vault, '.obsidian'))) cpSync(join(vault, '.obsidian'), join(staging, '.obsidian'), {recursive: true});
  const carried = [];
  for (const rel of before.added) {
    if (manifestFiles[rel]) continue; // a new memoir page now has this name; the old note stays in the previous copy
    mkdirSync(dirname(join(staging, rel)), {recursive: true});
    cpSync(join(vault, rel), join(staging, rel));
    carried.push(rel);
  }
  mkdirSync(join(staging, '.memoir'), {mode: 0o700});
  writeFileSync(join(staging, '.memoir/manifest.json'), JSON.stringify({
    name: info.name, label: info.label || null, memoir: result.memoir, contentRevision: result.contentRevision,
    updatedAt: new Date().toISOString(), pages: result.pages.length, files: manifestFiles,
  }, null, 1), {mode: 0o600});

  // Swap: previous good copy is kept (last few), never deleted outright.
  let previous = null;
  if (existsSync(vault)) {
    mkdirSync(join(ROOT, '.previous'), {recursive: true, mode: 0o700});
    previous = join(ROOT, '.previous', `${folder} ${stamp()}`);
    renameSync(vault, previous);
  }
  renameSync(staging, vault);
  prunePrevious(folder);

  const changed = before.manifest ? Object.keys(manifestFiles).filter((rel) => before.manifest.files?.[rel] !== manifestFiles[rel]).length : result.pages.length;
  done({ok: true, name: info.name, vault, previous, pages: result.pages.length, changed, carried, edited: before.edited,
    memoir: result.memoir.name, contentRevision: result.contentRevision,
    message: `${folder}: ${result.pages.length} pages (${changed} new or changed)`});
}

// Complete readable export (history + evidence), streamed straight to disk.
// Frames: one JSON line {name, bytes, sha256}, then exactly that many bytes,
// repeated; finally one line {complete}.
async function exportAll(info) {
  const {folder} = folderFor(info);
  await checkIdentity(info);
  const target = join(ROOT, '.exports', `${folder} ${stamp()}`);
  mkdirSync(target, {recursive: true, mode: 0o700});
  log(`Requesting complete export of ${info.name} (the server builds it first; this can take a while)…`);
  const response = await largeOutput(info, 'readable_export');
  if (!response.body) fail('Memoir sent an empty export.');
  const reader = response.body.getReader();
  const pending = [];
  let buf = Buffer.alloc(0), header = null, out = null, hash = null, remaining = 0, files = 0, complete = null;
  const finishFile = () => {
    pending.push(new Promise((r, j) => out.on('finish', r).on('error', j)));
    out.end();
    if (hash.digest('hex') !== header.sha256) throw Error(`Checksum mismatch in ${header.name}`);
    files++; header = null; out = null;
  };
  try {
    outer: for (;;) {
      const {value, done: eof} = await reader.read();
      if (value) buf = Buffer.concat([buf, Buffer.from(value)]);
      for (;;) {
        if (header) {
          const take = Math.min(remaining, buf.length);
          if (take) { const chunk = buf.subarray(0, take); out.write(chunk); hash.update(chunk); buf = buf.subarray(take); remaining -= take; }
          if (remaining === 0) { finishFile(); continue; }
          break;
        }
        const nl = buf.indexOf(10);
        if (nl < 0) break;
        const line = JSON.parse(buf.subarray(0, nl).toString('utf8'));
        buf = buf.subarray(nl + 1);
        if (line.complete) { complete = line.complete; break outer; }
        if (typeof line.name !== 'string' || !Number.isSafeInteger(line.bytes) || line.bytes < 0) throw Error('Malformed export frame');
        const path = resolve(target, line.name);
        if (!path.startsWith(resolve(target) + sep)) throw Error(`Refusing unsafe file name ${line.name}`);
        mkdirSync(dirname(path), {recursive: true, mode: 0o700});
        header = line; remaining = line.bytes; hash = createHash('sha256');
        out = createWriteStream(path, {mode: 0o600});
        if (remaining === 0) finishFile();
      }
      if (eof) break;
    }
  } catch (e) {
    writeFileSync(join(target, 'Failed.txt'), `${e.message}\n`);
    fail(`Export failed: ${e.message}. Partial folder kept at ${target}`);
  }
  if (!complete) { writeFileSync(join(target, 'Failed.txt'), 'No final receipt\n'); fail(`Export incomplete (no final receipt). Partial folder kept at ${target}`); }
  await Promise.all(pending);
  writeFileSync(join(target, 'Complete.json'), JSON.stringify(complete, null, 2) + '\n');
  done({ok: true, name: info.name, vault: target, files, message: `Complete export of ${folder}: ${files} files`});
}

// ---------- status ----------

const RESERVED = new Set(['ok', 'message', 'root']);
function status() {
  const out = {};
  for (const {name, folder, manifest: m} of localVaults()) {
    const key = name ?? folder.slice('Memoir '.length);
    if (RESERVED.has(key) || out[key]) { log(`Skipping ${folder}: its name "${key}" is reserved or already listed.`); continue; }
    const vault = join(ROOT, folder);
    out[key] = m ? {vault, updatedAt: m.updatedAt, pages: m.pages, memoir: m.memoir?.name, contentRevision: m.contentRevision} : {vault, updatedAt: null};
  }
  done({ok: true, root: ROOT, ...out});
}

// ---------- main ----------

const USAGE = 'Usage: memoir-copies.mjs status | update NAME [--replace-edited] | export NAME (credential as JSON on stdin)';
const [action, name, ...rest] = process.argv.slice(2);
if (action === 'status' && !name) status();
else if (action !== 'update' && action !== 'export') fail(USAGE);
else if (typeof name !== 'string' || !NAME_RE.test(name)) fail(`No valid account name given. ${USAGE}`);
else if (action === 'export' && rest.length) fail(USAGE);
else if (action === 'update' && (rest.length > 1 || (rest.length && rest[0] !== '--replace-edited'))) fail(USAGE);
else {
  const info = await readCredential(name);
  if (action === 'update') await update(info, rest[0] === '--replace-edited');
  else await exportAll(info);
}
