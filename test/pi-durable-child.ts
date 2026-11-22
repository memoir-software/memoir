import {attachFixtureResources} from './helpers.ts';
// One process of the Pi Durable crash drill. It runs or resumes a worker and,
// at the requested point, kills itself with SIGKILL: no cleanup, no close.
import {openUnitEngine} from '../src/unit-engine.ts';
import {dirname} from 'node:path';
import {runDurableWorker} from '../src/durable-runner.ts';
import {durableScript,durableStep,fictionalModel} from './pi-durable-fixture.ts';
import {writeFileSync} from 'node:fs';
const {path,hostPath,storageDir,task,index,model,crash,contextCeiling=100000,capture,instructionUpdate=false}=JSON.parse(process.argv[2]!) as
  {path:string;hostPath:string;storageDir:string;task:string;index:string;model:string;contextCeiling?:number;capture?:string;instructionUpdate?:boolean;crash?:{at:'after_operation'|'before_operation'|'mid_request'|'request_seen';tool?:string;step?:number}};
const die=()=>{process.stdout.write(JSON.stringify({crashed:crash})+'\n');process.kill(process.pid,'SIGKILL');};
const e=openUnitEngine(dirname(path));attachFixtureResources(e,hostPath);
const scripted=durableScript(e.store.get(index)!.data.name,e.store.get(index)!.data.title,{instructionUpdate,midRequest:step=>{
  if(crash?.at==='mid_request'&&crash.step===step){setTimeout(die,400);return true;}
  return false;
}});
const stream:typeof scripted=(model,context,options)=>{
  if(capture)writeFileSync(capture,JSON.stringify(context));
  const step=durableStep(context.messages);
  if(crash?.at==='request_seen'&&crash.step===step)die();
  return scripted(model,context,options);
};
const result=await runDurableWorker(e,task,{model:fictionalModel(model),stream,thinkingLevel:'medium',maxCalls:20,contextCeiling,
  charge:()=>1,durable:{storageDir,lostRequestCharge:1,partialIntervalMs:100},
  beforeOperation:name=>{if(crash?.at==='before_operation'&&crash.tool===name)die();},
  afterOperation:name=>{if(crash?.at==='after_operation'&&crash.tool===name)die();}});
e.close();
process.stdout.write(JSON.stringify(result)+'\n');
