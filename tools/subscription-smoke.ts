import { Agent } from '@earendil-works/pi-agent-core';
import { memoirBuiltinModels as builtinModels } from '../src/builtin-models.ts';
import { loadRuntimeConfig } from '../src/runtime-config.ts';
import { localConnections } from '../src/local-connections.ts';
import { resolveInference } from '../src/inference.ts';

if(process.argv[2]!=='--approved-one-request'||!process.argv[3])throw new Error('Requires approval for one configured diagnostic request and an explicit private Memoir state root.');
const runtime=loadRuntimeConfig(process.argv[4]??new URL('../runtime.json',import.meta.url));
const inference=await resolveInference(runtime,'system-test',localConnections(runtime,process.argv[3],builtinModels()));
const {model,thinkingLevel}=inference;
let calls=0;
const agent=new Agent({initialState:{model,thinkingLevel,tools:[]},streamFn:async(m,context,options)=>{
 if(++calls!==1)throw new Error('One-request trial finished; no continuation permitted.');
 return inference.stream(m,context,{...options,signal:AbortSignal.timeout(60000)});
}});
await agent.prompt('Reply exactly: Memoir connection works');
const message=agent.state.messages.findLast(m=>m.role==='assistant');
if(!message||message.role!=='assistant')throw new Error('No assistant result.');
const reply=message.content.filter(c=>c.type==='text').map(c=>c.text).join('');
const success=message.stopReason==='stop'&&reply.trim()==='Memoir connection works';
console.log(JSON.stringify({success,workload:'system-test',model:model.id,thinkingLevel,connection:inference.connection,calls,reply,stopReason:message.stopReason,error:message.errorMessage,usage:{input:message.usage.input,output:message.usage.output,cacheRead:message.usage.cacheRead,cacheWrite:message.usage.cacheWrite,totalTokens:message.usage.totalTokens}},null,2));
// Pi's API-price estimates are not subscription charges and are not reported as such.
if(!success)process.exitCode=1;
