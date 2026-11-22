import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {MemoryBridge} from '../src/memory-bridge.ts';
import {ConnectionBridge} from '../src/connection-bridge.ts';
import {contextTool,connectorTool} from '../src/memoir-tool.ts';
import {workerTools} from '../src/runner.ts';
import type {Role} from '../src/engine/core.ts';
import {setup} from './helpers.ts';

/** Every command definition an AI sees, outside and inside, as JSON. Outside
 * AIs' surface must not change by accident (#742); internal changes show in
 * the fixture's diff. Regenerate with UPDATE_COMMAND_SURFACE=1. */
const fixture=fileURLToPath(new URL('./fixtures/command-surface.json',import.meta.url));
const plain=(value:unknown)=>JSON.parse(JSON.stringify(value));
/** Each distinct definition once, by name; each surface lists its commands'
 * definitions in order, as name or name#variant. */
function normalized(surfaces:Record<string,any[]>){
  const definitions:Record<string,any[]>={};
  const lists=Object.fromEntries(Object.entries(surfaces).map(([surface,tools])=>[surface,plain(tools).map((t:any)=>{
    const variants=definitions[t.name]??=[],at=variants.findIndex(v=>JSON.stringify(v)===JSON.stringify(t));
    const n=at<0?variants.push(t)-1:at;return n?`${t.name}#${n}`:t.name;
  })]));
  return {surfaces:lists,definitions};
}
function surface(){
  const {e,m,a}=setup();
  try{
    const peer=e.createAccount(m.memoir,'Contributor');
    const outside=(credential:string,testMode=false)=>plain(new MemoryBridge(e,credential,testMode).list());
    const connection=new ConnectionBridge(e,{name:'memoir',credential:a.token});
    const definition=(t:any)=>({name:t.name,description:t.description,parameters:t.parameters});
    const internal=Object.fromEntries((['report','editor','reviewer'] as Role[]).flatMap(role=>[false,true].map(testMode=>
      [`${role}${testMode?'+test':''}`,plain(workerTools(undefined,'',role,undefined,undefined,testMode).map(definition))])));
    return {outside:normalized({tools:[contextTool,connectorTool],ordinary:outside(peer.token),owner:outside(a.token),testMode:outside(peer.token,true),connection:plain(connection.list())}),internal:normalized(internal)};
  }finally{e.close();}
}
test('the command surface every AI sees matches its fixture (#742)',()=>{
  const current=surface();
  if(process.env.UPDATE_COMMAND_SURFACE)writeFileSync(fixture,JSON.stringify(current,null,1)+'\n');
  const expected=JSON.parse(readFileSync(fixture,'utf8'));
  assert.deepEqual(current.outside,expected.outside);
  assert.deepEqual(current.internal,expected.internal);
  // Property order is part of what an AI reads.
  assert.equal(JSON.stringify(current),JSON.stringify(expected));
});
