import test from 'node:test';
import assert from 'node:assert/strict';
import {chmodSync,mkdtempSync,realpathSync,rmSync,readFileSync,statSync,writeFileSync,existsSync,renameSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createUnitEngine,openUnitEngine,fenceUnitSource,holdUnitForRestore} from '../src/unit.ts';
import {applyDollarCutover,previewDollarCutover,dollarCutover} from '../src/dollar-cutover.ts';
import {ownLocalInstance} from '../src/local-ownership.ts';
import {fundLocalUnit} from '../src/local-admin.ts';
import {fixtureConfig} from './fixtures/local-processing-script.ts';
import {USD_BASIS} from '../src/dollar-accounting.ts';
import {row,digest} from '../src/store.ts';
function fixture(t:any){
 const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-unit-usd-'))),directory=join(root,'workshop');t.after(()=>rmSync(root,{recursive:true,force:true}));
 const {engine,unit}=createUnitEngine(directory,'Fictional workshop','create');engine.close();
 const proposal={processing:{...fixtureConfig,runtime:'/private/host/runtime.json',privateStateRoot:'/private/host/credentials',
  limits:{...fixtureConfig.limits,maxRuns:null,durationMs:null},accounting:{kind:'api-equivalent' as const,unknownUsageMicrodollars:100,
  prices:[{provider:'simulation',api:'openai-responses',model:'local-script',source:'https://example.invalid/prices',asOf:'2026-11-02',rates:{input:1,output:1,cacheRead:0,cacheWrite:0}}]}},balances:{[unit.memoir]:1000000}};
 return {root,directory,unit,proposal};
}
test('reviewed unit USD cutover shares one pool, preserves history and retry, and retains no host configuration',t=>{
 const f=fixture(t),e=openUnitEngine(f.directory);e.fund(f.unit.memoir,91,'old');
 const history=row('usage','historic',f.unit.memoir,{amount:7},'','finished-task','known');e.store.put(history);
 const page=e.store.get(f.unit.ordinary.root),editor=e.store.get(f.unit.editor.root);e.close();
 const sibling=createUnitEngine(join(f.root,'sibling'),'Unrelated fictional sibling','create');sibling.engine.close();renameSync(join(f.root,'sibling'),join(f.root,'absent-sibling'));
 const before=readFileSync(join(f.root,'absent-sibling','unit.sqlite'));
 const preview=previewDollarCutover(f.directory,f.proposal);assert.equal(preview.ready,true);assert.equal(preview.processor,'stopped');
 assert.equal(preview.pools.length,1);assert.equal(preview.pools[0].previous.balance,91);assert.equal(preview.placement?.memoir,f.unit.memoir);
 const result=applyDollarCutover(f.directory,f.proposal,preview.reviewToken);assert.equal(result.applied,true);
 const current=openUnitEngine(f.directory);
 try{
  assert.deepEqual(current.store.get(f.unit.ordinary.root),page);assert.deepEqual(current.store.get(f.unit.editor.root),editor);assert.deepEqual(current.store.get('historic'),history);
  const budget=current.store.get(`budget:${f.unit.memoir}`)!;assert.equal(budget.data.accountingBasis,USD_BASIS);assert.equal(budget.data.balance,1000000);
  const receipt=current.store.list('accounting-cutover')[0];assert.equal(receipt.data.processing,undefined);assert.equal(receipt.data.processingDigest,digest(JSON.stringify(f.proposal.processing)));
  assert.equal(receipt.data.previous.balance,91);assert.equal(JSON.stringify(receipt).includes('/private/host'),false);
  budget.data.balance-=17;current.store.put(budget);
 }finally{current.close();}
 fundLocalUnit(f.directory,5,'usd-topup');assert.equal(applyDollarCutover(f.directory,f.proposal,preview.reviewToken).alreadyApplied,true);
 const after=openUnitEngine(f.directory);try{assert.equal(after.store.get(`budget:${f.unit.memoir}`)!.data.balance,999988);}finally{after.close();}
 const changed=structuredClone(f.proposal);changed.processing.privateStateRoot='/private/different';
 assert.throws(()=>applyDollarCutover(f.directory,changed,preview.reviewToken),{code:'accounting_cutover_stale'});
 assert.throws(()=>previewDollarCutover(f.directory,f.proposal),{code:'accounting_cutover_already_priced'});
 assert.deepEqual(readFileSync(join(f.root,'absent-sibling','unit.sqlite')),before);assert.equal(existsSync(join(f.directory,'processing-owner.json')),false);
});
test('unit cutover refuses changed inputs/state, another unit, active ownership, and unfinished or unknown editor work',t=>{
 const f=fixture(t),initial=previewDollarCutover(f.directory,f.proposal),unlock=ownLocalInstance(f.directory);
 try{assert.equal(previewDollarCutover(f.directory,f.proposal).processor,'running');assert.throws(()=>applyDollarCutover(f.directory,f.proposal,initial.reviewToken),{code:'processing_owned'});}finally{unlock();}
 const changed=structuredClone(f.proposal);changed.balances[f.unit.memoir]++;
 assert.throws(()=>applyDollarCutover(f.directory,changed,initial.reviewToken),{code:'accounting_cutover_stale'});
 fundLocalUnit(f.directory,1,'state-changed');assert.throws(()=>applyDollarCutover(f.directory,f.proposal,initial.reviewToken),{code:'accounting_cutover_stale'});
 for(const memoir of [f.unit.memoir,f.unit.editor.scope]){
  const e=openUnitEngine(f.directory);e.store.put(row('task','unfinished',memoir,{role:'memory'},'','','pending'));e.close();
  const blocked=previewDollarCutover(f.directory,f.proposal);assert.equal(blocked.ready,false);assert.deepEqual(blocked.pools[0].unfinished,['unfinished']);
  assert.throws(()=>applyDollarCutover(f.directory,f.proposal,blocked.reviewToken),{code:'accounting_cutover_not_drained'});
  const clear=openUnitEngine(f.directory);clear.store.db.prepare("DELETE FROM records WHERE id='unfinished'").run();clear.close();
 }
 const e=openUnitEngine(f.directory);e.store.put(row('task','editor-history',f.unit.editor.scope,{role:'memory',spent:0},'','','finished'));e.funding.recordUsage('editor-history','unknown',null);e.close();
 const blocked=previewDollarCutover(f.directory,f.proposal);assert.equal(blocked.ready,false);assert.deepEqual(blocked.pools[0].unknown,['usage:editor-history:unknown']);
 assert.throws(()=>applyDollarCutover(f.directory,f.proposal,blocked.reviewToken),{code:'accounting_cutover_not_drained'});
 const other=fixture(t);assert.throws(()=>applyDollarCutover(other.directory,other.proposal,initial.reviewToken),{code:'accounting_cutover_stale'});
 assert.equal(existsSync(join(f.directory,'processing-owner.json')),false);
});
test('unit selection, holds, private proposal and malformed input refuse without cutover effects',t=>{
 const f=fixture(t);
 for(const name of ['maxCalls','maxCallsPerRun']){
  const proposal={...f.proposal,processing:{...f.proposal.processing,limits:{...f.proposal.processing.limits,[name]:null}}};
  assert.throws(()=>previewDollarCutover('/missing-unit',proposal),{code:'supervised_test_mode_required'});
  assert.throws(()=>applyDollarCutover('/missing-unit',proposal,'unused'),{code:'supervised_test_mode_required'});
 }
 for(const ordinaryMemoirs of [[],[f.unit.editor.scope],['m_'+'0'.repeat(32)]]){
  const proposal={...f.proposal,processing:{...f.proposal.processing,ordinaryMemoirs}};
  assert.throws(()=>previewDollarCutover(f.directory,proposal),{code:'processing_memoir_selection'});
  assert.throws(()=>applyDollarCutover(f.directory,proposal,'unused'),{code:'processing_memoir_selection'});
 }
 assert.throws(()=>applyDollarCutover('/missing-unit',{...f.proposal,extra:1} as any,'unused'),{code:'accounting_cutover_config'});
 const file=join(f.root,'proposal.json');
 writeFileSync(file,JSON.stringify(f.proposal),{mode:0o600});
 chmodSync(file,0o644);
 assert.equal(statSync(file).mode&0o777,0o644);
 assert.throws(()=>dollarCutover(['preview','--unit','/missing-unit',file]),{code:'delegated_configuration'});
 assert.equal(existsSync(join(f.directory,'processing-owner.json')),false);
 const preview=previewDollarCutover(f.directory,{...f.proposal,processing:{...f.proposal.processing,ordinaryMemoirs:[f.unit.memoir]}});assert.equal(preview.ready,true);
 holdUnitForRestore(f.directory,{memoir:f.unit.memoir,generation:1,operation:'restore',processesStopped:true});
 assert.throws(()=>applyDollarCutover(f.directory,f.proposal,preview.reviewToken),{code:'unit_fenced'});
 const fenced=fixture(t);fenceUnitSource(fenced.directory,{memoir:fenced.unit.memoir,generation:1,operation:'fence'});
 assert.throws(()=>previewDollarCutover(fenced.directory,fenced.proposal),{code:'unit_fenced'});
});
