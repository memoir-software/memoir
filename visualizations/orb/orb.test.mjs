import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shapeOf, renderOrb } from './orb.mjs';

test('the portable shape contains positions and recent flags only', async () => {
  const secret = 'fictional-private-marker';
  const payload = {format:'memoir-current-pages-1', memoir:{name:secret},
    pages:[
      {id:secret, title:secret, body:secret, links:[{target:'child'}, {target:'elsewhere'}]},
      {id:'child', name:secret, parent:secret, updated:'2026-11-22', links:[{target:secret}]},
    ], sources:[{description:secret}]};
  const shape = shapeOf(payload, Date.parse('2026-11-23'));
  assert.deepEqual(shape, {nodes:[[-1,0],[0,1]],links:[[0,1]]});
  const html = await renderOrb(shape);
  assert.ok(!html.includes(secret) && !html.includes('elsewhere') && !html.includes('2026-11-22'));
  assert.ok(html.includes("connect-src 'none'"));
});
test('small and empty memoirs are representable, unrelated formats are rejected', () => {
  assert.deepEqual(shapeOf({format:'memoir-current-pages-1',pages:[]}), {nodes:[],links:[]});
  assert.throws(() => shapeOf({}), /unsupported/);
});
