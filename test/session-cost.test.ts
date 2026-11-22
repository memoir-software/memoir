import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const tool=fileURLToPath(new URL('../tools/session-cost.ts',import.meta.url));
const measure=()=>JSON.parse(execFileSync(process.execPath,[tool,'--json'],{encoding:'utf8',timeout:120_000,stdio:['ignore','pipe','ignore']})).branch;

test('session-cost drives the typical session on this checkout and counts every category, the same each run',()=>{
  const first=measure(),{categories,calls}=first;
  assert.equal(first.version,'native-unit');
  assert.equal(first.fixtureVersion,'harbor-bakery-v2');
  assert.equal(first.protocolVersion,'contribute-v1');
  assert.deepEqual(calls.map((c:any)=>c.step),['initialize instructions','tools/list','startup','read','read','read','contribute','contribute','source','contribute','send','wait']);
  for(const category of ['tools','startup','pages','other'])assert.ok(categories[category]>0,`${category} is ${categories[category]}`);
  assert.equal(categories.total,calls.reduce((n:number,c:any)=>n+c.tokens,0));
  assert.deepEqual(calls.filter((c:any)=>c.category==='pages').length,3);
  const second=measure();
  assert.deepEqual(second.calls,calls,'seeded IDs and clock give the same per-call counts');
  assert.deepEqual(second.categories,categories,'seeded IDs and clock give the same totals');
});
