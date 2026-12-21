import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { renderDrawing } from './orb.mjs';
import { demo } from './graph.mjs';
import { shareDrawing, shareMemoir, shareFormat, captureShare, findBrowser, findFfmpeg } from './share.mjs';

const exec = promisify(execFile);
const orb = fileURLToPath(new URL('orb.mjs', import.meta.url));
const PAGE_KEYS = new Set(['id', 't', 'p', 'recent', 'u', 'l', 'b']);
const dataOf = html => JSON.parse(html.match(/window\.MEMOIR_DATA=(.+?);<\/script>/)[1]);
const jsonOf = html => html.match(/window\.MEMOIR_DATA=(.+?);<\/script>/)[1];

// Every string a memoir holds, for checking that none reaches a shared file.
function memoirStrings(snapshot) {
  const out = new Set([snapshot.memoir.name, snapshot.memoir.index]);
  for (const p of snapshot.pages) {
    for (const s of [p.id, p.title, p.name, p.updated, p.parent, ...(p.links ?? []).map(l => l.target)]) if (s) out.add(s);
    for (const line of p.body.split('\n')) if (line.trim().length > 3) out.add(line.trim());
    for (const sentence of p.body.split(/(?<=\.)\s+/)) if (sentence.trim().length > 3) out.add(sentence.trim());
  }
  return [...out];
}

test('a share drawing carries structure only: no names, titles, IDs, text, sources or dates', async () => {
  const secret = 'fictional-private-marker';
  const payload = {format: 'memoir-current-pages-1', memoir: {id: 'm-' + secret, name: 'Name ' + secret, index: 'index-' + secret},
    contentRevision: 7, destinations: {['dest-' + secret]: {title: 'Dest ' + secret, memoirName: 'Other ' + secret}},
    sources: [{id: 's-' + secret, data: {description: 'Source ' + secret}}],
    pages: [
      {id: 'child-' + secret, name: 'child-' + secret, title: 'Child ' + secret, body: 'Body ' + secret + '\n\n[^a]: s-' + secret,
        parent: 'index-' + secret, updated: '2026-11-22T10:15:27.123Z', links: [{target: 'index-' + secret}, {target: 'dest-' + secret}]},
      {id: 'index-' + secret, name: 'index-' + secret, title: 'Index ' + secret, body: 'Opening ' + secret, parent: null,
        updated: '2026-10-01T08:00:00.000Z', links: []},
    ]};
  for (const growth of [false, true]) {
    const html = await renderDrawing(shareDrawing(payload, {growth}));
    assert.ok(!html.includes(secret), 'a private marker reached the share file');
    assert.ok(!html.includes('2026-11-22') && !html.includes('2026-10-01'), 'a date reached the share file');
    assert.ok(html.includes("connect-src 'none'"));
    const data = dataOf(html);
    assert.equal(data.generatedAt, null);
    assert.deepEqual(Object.keys(data.memoirs), ['share']);
    const m = data.memoirs.share;
    assert.equal(m.name, '');
    // The index comes first whatever the server's order.
    assert.deepEqual(m.pages.map(p => [p.id, p.p, p.t]), [['1', null, ''], ['2', '1', '']]);
    for (const p of m.pages) for (const key of Object.keys(p)) assert.ok(PAGE_KEYS.has(key), 'unexpected page field ' + key);
    assert.equal(m.pages.some(p => 'b' in p), growth);
  }
});

test('the fictional demo shares nothing but its shape, checked on the bytes of the CLI output', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'memoir-orb-share-'));
  t.after(() => rm(directory, {recursive: true, force: true}));
  const out = join(directory, 'share.html');
  await exec(process.execPath, [orb, '--share', '--demo', '--growth', '--out', out]);
  const html = await readFile(out, 'utf8');
  // Outside its data the file is the Orb template, byte for byte.
  const template = await renderDrawing({});
  const json = jsonOf(html);
  assert.equal(html.replace(json, 'X'), template.replace(jsonOf(template), 'X'));
  // The data holds none of the memoir's strings.
  const {personal} = demo();
  const strings = memoirStrings(personal.result);
  assert.ok(strings.length > 200);
  for (const s of strings) assert.ok(!json.includes(s), 'the share data contains ' + JSON.stringify(s));
  const data = JSON.parse(json);
  assert.equal(data.memoirs.share.pages.length, personal.result.pages.length);
  assert.ok(data.memoirs.share.pages.every(p => /^\d+$/.test(p.id) && p.t === ''));
  // Birth order is a permutation with the index first.
  const births = data.memoirs.share.pages.map(p => p.b).sort((a, b) => a - b);
  assert.deepEqual(births, births.map((_, i) => i));
  assert.equal(data.memoirs.share.pages[0].b, 0);
});

test('pages are renumbered from the index; loops and missing parents hang from the index', () => {
  const page = (id, parent, links = []) => ({id, title: id, name: id, body: '', parent, updated: '', links: links.map(target => ({target}))});
  const snapshot = {format: 'memoir-current-pages-1', memoir: {name: 'x', index: 'root'}, pages: [
    page('leaf', 'mid'), page('loop-a', 'loop-b'), page('loop-b', 'loop-a'), page('mid', 'root', ['leaf', 'gone']),
    page('root', null), page('orphan', 'missing'),
  ]};
  const m = shareMemoir(snapshot, {growth: true});
  const parent = Object.fromEntries(m.pages.map(p => [p.id, p.p]));
  assert.equal(m.pages[0].id, '1');
  assert.equal(parent['1'], null);
  assert.equal(m.pages.length, 6);
  // Every page reaches the index.
  for (const p of m.pages) { let x = p.id, n = 0; while (parent[x] && n++ < 10) x = parent[x]; assert.equal(x, '1'); }
  assert.equal(m.pages.reduce((s, p) => s + p.l.length, 0), 1);
  assert.deepEqual(m.pages.map(p => p.b).sort(), [0, 1, 2, 3, 4, 5]);
  assert.throws(() => shareMemoir({format: 'memoir-current-pages-1', memoir: {}, pages: []}), /no pages/);
});

test('the command line keeps sharing explicit', async () => {
  assert.equal(shareFormat('a.MP4'), 'mp4');
  assert.throws(() => shareFormat('a.txt'), /\.mp4/);
  const run = (...args) => exec(process.execPath, [orb, ...args]);
  await assert.rejects(run('--share', '--demo', '--out', 'never.txt'), /\.mp4/);
  await assert.rejects(run('--share', '--demo', '--private-details', '--out', 'never.html'), /private details/);
  await assert.rejects(run('--demo', '--growth', '--out', 'never.html'), /go with --share/);
  await assert.rejects(run('--share', '--demo', '--seconds', '0', '--out', 'never.html'), /--seconds/);
});

// Needs a local Chrome, Chromium or Edge (and ffmpeg for the video); skipped where they are missing.
test('images and videos are painted from the share drawing alone', {skip: !findBrowser() && 'no local browser for capture'}, async () => {
  const {personal} = demo();
  const html = await renderDrawing(shareDrawing(personal.result, {seconds: 1}));
  const formats = findFfmpeg() ? ['png', 'mp4'] : ['png'];
  for (const format of formats) {
    const bytes = await captureShare(html, {format, seconds: 1, fps: 10, width: 160, height: 160});
    assert.ok(bytes.length > 1000);
    if (format === 'png') assert.equal(bytes.subarray(1, 4).toString(), 'PNG');
    else assert.equal(bytes.subarray(4, 8).toString(), 'ftyp');
    const text = bytes.toString('latin1');
    for (const s of memoirStrings(personal.result)) assert.ok(!text.includes(s), format + ' contains ' + JSON.stringify(s));
  }
});
