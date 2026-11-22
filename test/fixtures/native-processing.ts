/** Fictional native processor composition: one unit, with resource authority
 * outside its portable directory. No legacy instance manifest or scope scan. */
import {writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {createUnitEngine,openUnitEngine} from '../../src/unit.ts';
import {fundLocalUnit,localAdmin} from '../../src/local-admin.ts';
import {openHostStateFile} from '../../src/host-state-file.ts';

export const processingHostState=(directory:string)=>join(dirname(directory),'processing-host.sqlite');
export function initializeProcessingUnit(directory:string,name:string,account:string){
  const {engine,unit}=createUnitEngine(directory,name,'fictional-create');
  try{
    const owner=engine.createCredential(unit.memoir,account,'owner');
    writeFileSync(join(directory,'connection.json'),JSON.stringify({token:owner.token,database:'unit.sqlite',memoir:unit.memoir}),{mode:0o600});
    return {memoir:unit.memoir,editor:unit.editor.scope,index:unit.ordinary.root,account:owner.credential};
  }finally{engine.close();}
}
export const fundProcessingUnit=(directory:string,amount:number,operation:string)=>fundLocalUnit(directory,amount,operation);
export function setProcessingResource(directory:string,resource:string,available:boolean){
  return localAdmin(['host-resource',processingHostState(directory),resource,available?'available':'paused']);
}
export function openProcessingUnit(directory:string,now?:()=>string){
  const engine=openUnitEngine(directory,{now}),host=openHostStateFile(processingHostState(directory));
  engine.attachResourceState(host);
  const close=engine.close.bind(engine);let closed=false;
  engine.close=()=>{if(closed)return;closed=true;try{close();}finally{host.close();}};
  return engine;
}
