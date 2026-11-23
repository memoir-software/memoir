import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shapeOf, renderOrb } from './orb.mjs';

test('the portable shape contains positions and recent flags only', async () => {
  const secret = 'fictional-private-marker';
  const payload = {format:'memoir-current-pages-1', memoir:{name:secret},
    pages:[
      {id:secret, title:secret, body:secret, links:[{target:'child'}, {target:'fictional-external-target'}]},
      {id:'child', name:secret, parent:secret, updated:'2026-11-22T10:15:27.123Z', links:[{target:secret}]},
    ], sources:[{description:secret}]};
  const shape = shapeOf(payload, Date.parse('2026-11-23'));
  assert.deepEqual(shape, {nodes:[[-1,0],[0,1]],links:[[0,1]]});
  const html = await renderOrb(shape);
  assert.ok(!html.includes(secret) && !html.includes('fictional-external-target') && !html.includes('2026-11-22T10:15:27.123Z'));
  assert.ok(html.includes("connect-src 'none'"));
});
test('small and empty memoirs are representable, unrelated formats are rejected', () => {
  assert.deepEqual(shapeOf({format:'memoir-current-pages-1',pages:[]}), {nodes:[],links:[]});
  assert.throws(() => shapeOf({}), /unsupported/);
});

test('the fictional Orb retains both original example memoirs and their cross-memoir thread', async () => {
  const {demo, orbGraph, crossLinks} = await import('./graph.mjs');
  const {personal, shared} = demo();
  assert.equal(personal.result.pages.length, 70);
  assert.equal(shared.result.pages.length, 88);
  const raw = {personal:personal.result, shared:shared.result};
  const graphs = {personal:orbGraph(raw.personal, null, personal.reads), shared:orbGraph(raw.shared, null, shared.reads)};
  assert.equal(crossLinks(raw, graphs).length, 1);
  assert.ok(graphs.personal.reads);
  assert.equal(graphs.shared.reads, null);
  const html = await renderOrb({nodes:[[-1, 1]],links:[]});
  assert.match(html, /id="btn-flat"/);
  assert.match(html, /class="memoir-signature"/);
  assert.match(html, /data:image\/svg\+xml;base64,/);
});

test('private pages keep the whole opening and body, including text beyond the old excerpt', async () => {
  const {demo, orbGraph} = await import('./graph.mjs');
  const {result} = demo().personal;
  const opening = 'A short opening.';
  const body = opening + '\n\n' + 'A longer page. '.repeat(200) + '\n\n[^end]: final source';
  result.pages[0].body = body;
  const page = orbGraph(result, null, null).pages[0];
  assert.equal(page.narrative, opening);
  assert.equal(page.body, body);
});

test('private session sampling preserves first visits and keeps older unordered samples together', async () => {
  const {sessionSamples} = await import('./graph.mjs');
  const packet = nodes => ({format:'memoir-reading-sample-1',scope:'mine',nodes});
  const a = {id:'fictional-a', delivered:true}, b = {id:'fictional-b', delivered:true};
  const ordered = packet([{...a, firstVisit:1}, {...b, firstVisit:0}, {id:'ancestor', delivered:false}]);
  const packets = [ordered, ordered, packet([a,b]), packet([b,a]), {...ordered,scope:'memoir'}];
  assert.deepEqual(await sessionSamples(() => packets.shift()), [
    {ordered:true, pages:[b.id,a.id]}, {ordered:false, pages:[a.id,b.id]},
  ]);
  assert.deepEqual(await sessionSamples(() => { throw Error('unsupported'); }), []);
});
