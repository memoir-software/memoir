/** Private operator CLI acceptance: no live service or external provider. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {chmodSync,existsSync,mkdtempSync,readFileSync,realpathSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {releasedStorage} from './released-storage.ts';
import {createHash} from 'node:crypto';
import {openUnitEngine,unitHostDirectory} from '../src/unit.ts';

function fixture(){
  const x=releasedStorage(),{dir:root,m:memoir,owner,store}=x,source=join(root,'snapshot.sqlite'),snapshotHash=()=>createHash('sha256').update(readFileSync(source)).digest('hex'),mapping=join(root,'mapping.json'),destination=join(root,'converted');
  store.db.prepare('VACUUM INTO ?').run(source);store.close();chmodSync(source,0o600);
  const review={format:'memoir-memory-import-1',memoir:memoir.memoir,reviewedBy:'PRIVATE-CLI-REVIEWER',reviewedAt:'2026-11-13T00:00:00.000Z',rationale:'PRIVATE-CLI-EDITORIAL-REASON',history:{mode:'preserve',rationale:'The selected fictional history maps reliably.'},guidanceDisposition:'Old fictional guidance is obsolete; wanted policy is carried in current rules.',companions:[{page:memoir.index,rules:{thisPage:'PRIVATE-CLI-COMPANION-TEXT',everythingBelow:''}}],owner:{name:'New owner',endpoint:'http://127.0.0.1:4321/v1/commands'}};
  writeFileSync(mapping,JSON.stringify(review),{mode:0o600});return {source,snapshotHash,mapping,destination,memoir,owner};
}
function invoke(f:ReturnType<typeof fixture>){return spawnSync(process.execPath,['tools/legacy-unit-conversion.ts',f.source,f.snapshotHash(),f.destination,'convert-cli',f.mapping],{cwd:process.cwd(),encoding:'utf8',timeout:120_000});}

test('private conversion CLI returns a usable identity without source text, review text or secrets',()=>{
  const f=fixture(),before=readFileSync(f.source),result=invoke(f);assert.equal(result.error,undefined);assert.equal(result.status,0,result.stderr);
  const output=result.stdout+result.stderr;for(const hidden of [f.owner.token,'Fictional v0.3.25 orchard','Fictional orchard owner','PRIVATE-CLI-REVIEWER','PRIVATE-CLI-EDITORIAL-REASON','PRIVATE-CLI-COMPANION-TEXT'])assert.equal(output.includes(hidden),false,hidden);
  const summary=JSON.parse(result.stdout);assert.ok(JSON.stringify(summary).includes(f.memoir.memoir));
  const connection=JSON.parse(readFileSync(summary.connection,'utf8'));
  const e=openUnitEngine(f.destination);try{assert.throws(()=>e.connectionAccess(f.owner.token));const account=e.connectionAccess(connection.token).account;assert.equal(e.store.get(`budget:${f.memoir.memoir}`)!.data.balance,0);e.fund(f.memoir.memoir,9,'later');e.revokeCredential(account);}finally{e.close();}
  const retry=invoke(f);assert.equal(retry.status,0,retry.stderr);const repeated=JSON.parse(retry.stdout);assert.equal(repeated.credential,'superseded');assert.equal(repeated.connection,undefined);assert.equal(repeated.initialFunding,'zero');assert.equal(repeated.funding,undefined);
  const resumed=openUnitEngine(f.destination);try{assert.equal(resumed.store.get(`budget:${f.memoir.memoir}`)!.data.balance,9);}finally{resumed.close();}
  assert.deepEqual(readFileSync(f.source),before);
});

test('private conversion CLI refuses a world-readable mapping before reserving a destination',()=>{
  const f=fixture(),before=readFileSync(f.source);chmodSync(f.mapping,0o644);const result=invoke(f);assert.equal(result.error,undefined);assert.notEqual(result.status,0);
  assert.match(result.stdout+result.stderr,/delegated_configuration/);assert.equal(existsSync(f.destination),false);assert.equal(existsSync(f.destination+'.creation'),false);assert.equal(existsSync(unitHostDirectory(f.destination)),false);assert.deepEqual(readFileSync(f.source),before);
  assert.equal((result.stdout+result.stderr).includes('PRIVATE-CLI-EDITORIAL-REASON'),false);
});

test('private conversion CLI rejects ambiguous duplicate mapping keys before reservation',()=>{
  const f=fixture(),before=readFileSync(f.source),original=readFileSync(f.mapping,'utf8');
  writeFileSync(f.mapping,original.slice(0,-1)+',"reviewedBy":"SECOND-PRIVATE-REVIEWER"}');
  const result=invoke(f);assert.equal(result.error,undefined);assert.notEqual(result.status,0);
  assert.match(result.stderr,/delegated_configuration/);assert.equal(result.stdout,'');
  assert.equal(result.stderr.includes('PRIVATE-REVIEWER'),false);
  assert.equal(existsSync(f.destination),false);assert.equal(existsSync(f.destination+'.creation'),false);
  assert.equal(existsSync(unitHostDirectory(f.destination)),false);assert.deepEqual(readFileSync(f.source),before);
});
