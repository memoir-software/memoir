/** Existing current native runner supplies synthetic parser-negative data, never historical custody acceptance. */
import {rawParserFixture} from '../raw-parser-fixture.ts';
/** Scripted producer with optional constructed residual conversation. The
 * retained variant copies an authentic precleanup snapshot beside the completed
 * backend; it is a retention control, not an unchanged same-time capture. */
import assert from 'node:assert/strict';
import {chmodSync,copyFileSync,mkdirSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {createUnitInstallation} from '../../src/unit-creation.ts';
import {loadSystem} from '../../src/system.ts';
import {captureInstallation} from '../../src/installation-capture.ts';
import {snapshotDatabase} from '../../src/snapshot-files.ts';
import type {LegacyHostCustodyRequest} from '../../src/legacy-host-custody.ts';
import {scriptedExecutor} from './local-processing-script.ts';
import {attachFixtureResources,prepare,sendMemory} from '../helpers.ts';

export async function runtimeCustodyFixture(root:string,retained=false){
  const installation=join(root,'installation'),residuals=join(root,'precleanup');mkdirSync(residuals,{mode:0o700});
  const database=join(installation,'unit.sqlite'),{engine:e,unit}=createUnitInstallation(installation,'Runtime workshop','found',null,{systemPages:loadSystem()});attachFixtureResources(e,join(root,'resources.sqlite'));e.setResource('simulation',true);
  const m={memoir:unit.memoir,index:unit.ordinary.root},owner=e.createAccount(m.memoir,'Owner',true),member=e.createAccount(m.memoir,'Reader');e.fund(m.memoir,10000,'fund');
  const outside=e.contexts.open(owner.token,'runtime-input');prepare(e,outside.token,outside.entry);prepare(e,outside.token,m.index);
  const sent=sendMemory(e,outside.token,'The fictional workshop accepts deliveries until 17:00.',{pages:[m.index]}),task=e.tasks.launchBatch(sent.batch,'batch');
  let last='';
  const result=await scriptedExecutor({beforeAnswer:(_e,_t,step)=>{
    if(!retained)return;
    const run=e.store.list('runner',{parent:task.task})[0]!;last=join(residuals,`${step}.sqlite`);snapshotDatabase(run.data.durable.file,last);
  }})(e,task.task,{maxCalls:100,contextCeiling:100000,charge:()=>2,durable:{storageDir:join(installation,'durable'),lostRequestCharge:2}}) as {state:string;run:string;calls:number};
  assert.equal(result.state,'finished');const original=e.store.get(result.run)!;rawParserFixture(e.store.db,join(installation,'instance.sqlite'));e.close();
  if(retained){assert.ok(last);copyFileSync(last,join(installation,'durable',result.run+'.sqlite'));chmodSync(join(installation,'durable',result.run+'.sqlite'),0o600);}
  for(const file of readdirSync(installation).filter(f=>f!=='durable'))chmodSync(join(installation,file),0o600);
  const capture=captureInstallation({installation},join(root,'capture'),{sourceStopped:true});
  const selection:LegacyHostCustodyRequest={format:'memoir-legacy-host-custody-1',captureChecksum:capture.checksum,backend:{root:'installation',path:'instance.sqlite'},clients:[],runtime:{root:'installation',sourceRoot:installation,reviewedBy:'Fictional runtime reviewer',rationale:retained?'Constructed retained residual: authentic precleanup conversation plus completed backend. No same-time original or replay claim.':'Direct original host root captured after completed runtime cleanup.'}};
  return {root,installation,m,owner,member,original,capture,selection,run:result.run};
}
