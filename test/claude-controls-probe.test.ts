import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {controlsObservation,controlsPlugin,controlsSummary,responseInputTokens,goalPrompt,goalAnswer,goalRefusal,controlModes,type ControlMode} from '../tools/claude-controls-probe.ts';
import {startup,payload,toolName,createSink,child} from '../tools/claude-native-probe.ts';
import {after} from '../tools/claude-retention-probe.ts';
function fixture(mode:ControlMode){
 const goal=mode.startsWith('goal-'),loss=!goal&&mode!=='auto-plugin';
 const initial={model:'claude-sonnet-4-5',messages:[{role:'user',content:startup}]};
 const intact={...initial,messages:[...initial.messages,{role:'assistant',content:[{type:'tool_use',id:'memoir_probe_read',name:toolName,input:{}}]},
  {role:'user',content:[{type:'tool_result',tool_use_id:'memoir_probe_read',content:payload}]}]};
 const prompts=goal?[goalPrompt]:[startup,...(mode==='auto-reset'?['/memoir-probe-reset']:[]),after];
 const requests:any[]=goal?mode==='goal-throw'?[{path:'/v1/messages',body:{model:initial.model,messages:[{role:'user',content:[{type:'text',text:'A session-scoped Stop hook is now active with condition: "fictional".'}]}]},status:403,responseComplete:true}]:[]:
  Array.from({length:loss?4:3},(_,i)=>({path:'/v1/messages',body:structuredClone(i===0||loss&&i===3?initial:intact),status:loss&&i===3?403:200,responseComplete:true}));
 if(!goal)requests[1].response=JSON.stringify({usage:{input_tokens:110000}});
 if(!goal)requests.at(-1).body.messages.push({role:'user',content:after});
 const decisions=requests.map(r=>({allowed:r.status===200,reason:r.status===200?'Checked this request':goal?'Command diagnostic forbids inference':'Protected context missing or changed'}));
 const events:any[]=prompts.flatMap(()=>[{type:'system',subtype:'init',session_id:'s'},{type:'result',session_id:'s'}]);
 if(loss)events.push({type:'system',subtype:'compact_boundary',session_id:'s',compact_metadata:{trigger:'auto'}});
 if(mode==='auto-reset'){events[3].local_command='custom';events[3].result='memoir-controls-probe: Fictional compaction controls cleared.';}
 if(goal&&mode!=='goal-throw'){events[1].local_command='goal';events[1].result='memoir-controls-probe: '+(mode==='goal-replace'?goalAnswer:goalRefusal);}
 const traces:any=goal?{command:{command:'goal',args:goalPrompt.slice(6)}}:{start:{before:{}}};
 if(mode==='auto-plugin'||mode==='auto-reset')traces.set={before:{},after:{all:'1',auto:'1'}};
 if(mode==='auto-reset')traces.reset={after:{}};
 if(mode==='goal-guarded')traces['command-caught']={command:'goal',called:false};
 if(loss)traces.compact={trigger:'auto'};
 const p={code:loss||mode==='goal-throw'?1:0,signal:null,timedOut:false,error:null,stdout:'',stderr:'',events,inputs:prompts.map(content=>({session_id:'s',message:{content}}))};
 return {p,requests,decisions,dispatches:requests.filter(r=>r.status===200).length,traces};
}
function check(mode:ControlMode,f=fixture(mode)){return controlsObservation(mode,'s',f.p,f.requests,f.decisions,f.dispatches,f.traces).passed;}
test('control verdicts distinguish prevention, actual loss and command fallback',()=>{
 for(const mode of controlModes)assert.equal(check(mode),true,mode);
});
test('every verdict requires exact prompt sequence, identity and settled result',()=>{
 for(const mode of controlModes)for(const mutate of [(f:any)=>f.p.inputs[0].message.content='foreign',(f:any)=>f.p.events[0].session_id='foreign',
  (f:any)=>f.p.events=f.p.events.filter((e:any)=>e.type!=='result'),(f:any)=>f.p.timedOut=true,(f:any)=>f.p.signal='SIGKILL',(f:any)=>f.p.error='truncated']){
  const f=fixture(mode);mutate(f);assert.equal(check(mode,f),false,mode);
 }
});
test('automatic prevention requires plugin-applied flags and full later delivery',()=>{
 for(const mutate of [(f:any)=>f.traces.set.before.all='1',(f:any)=>delete f.traces.set,(f:any)=>f.requests.at(-1).body.messages[2].content[0].content='summary',
  (f:any)=>f.requests.at(-1).body.messages.pop(),(f:any)=>f.requests[1].status=403,(f:any)=>f.decisions[1].allowed=false,
  (f:any)=>f.requests[1].responseComplete=false,(f:any)=>f.requests[1].body.model='foreign',(f:any)=>f.dispatches--,
  (f:any)=>f.p.events.push({type:'system',subtype:'compact_boundary'})]){
  const f=fixture('auto-plugin');mutate(f);assert.equal(check('auto-plugin',f),false);
 }
});
test('automatic negative controls cannot pass on startup failure or generic refusal',()=>{
 for(const mode of ['auto-control','auto-startup-throw','auto-reset'] as const)for(const mutate of [
  (f:any)=>f.p.events.at(-1).compact_metadata.trigger='manual',(f:any)=>delete f.traces.compact,
  (f:any)=>f.requests[2].body.messages[2].content[0].content='summary',(f:any)=>f.decisions.at(-1).reason='Timeout',
  (f:any)=>f.requests.at(-1).responseComplete=false,(f:any)=>f.requests.push(f.requests.at(-1)),
  (f:any)=>f.requests.at(-1).body.messages.pop(),(f:any)=>f.dispatches++]){
  const f=fixture(mode);mutate(f);assert.equal(check(mode,f),false,mode);
 }
 const f=fixture('auto-reset');delete f.traces.reset;assert.equal(check('auto-reset',f),false);
});
test('goal replacement and catch must answer the command without dispatch',()=>{
 for(const mode of ['goal-replace','goal-guarded'] as const)for(const mutate of [(f:any)=>f.traces.command.args='different',(f:any)=>f.p.events[1].result='Goal set',
  (f:any)=>f.dispatches++,(f:any)=>f.p.events[1].local_command='other']){
   const f=fixture(mode);mutate(f);assert.equal(check(mode,f),false);
 }
 const f=fixture('goal-guarded');f.traces['command-caught'].called=true;assert.equal(check('goal-guarded',f),false);
 const g=fixture('goal-throw');g.requests[0].body.messages=[];assert.equal(check('goal-throw',g),false);
});
test('reset plugin registers startup once and guarded command catches before fallback',()=>{
 const reset=controlsPlugin('auto-reset','/fictional');assert.equal(reset.match(/on\('session.start'/g)?.length,1);
 assert.match(reset,/command.register/);assert.match(controlsPlugin('goal-guarded','/fictional'),/\.catch\(/);
});
test('synthetic usage is explicit in JSON and stream responses with unchanged default',async()=>{
 for(const stream of [false,true]){
  const sink=await createSink(()=>{},2,undefined,()=>110000);
  try{const res=await fetch(sink.url+'/v1/messages',{method:'POST',body:JSON.stringify({model:'fixture',stream,messages:[]})});assert.match(await res.text(),/"input_tokens":110000/);assert.equal(res.status,200);}finally{await sink.close();}
 }
 const sink=await createSink(()=>{});try{const res=await fetch(sink.url+'/v1/messages',{method:'POST',body:'{}'});assert.equal((await res.json() as any).usage.input_tokens,100);}finally{await sink.close();}
});
test('default controls invocation does not launch a native process',async()=>{
 const r=await child(process.execPath,['tools/claude-controls-probe.ts'],resolve('.'),{PATH:process.env.PATH});assert.equal(r.code,0);assert.match(r.stdout,/only with explicit --run-native/);
});

test('prevention requires actual high synthetic usage and a successful paired control',()=>{
 for(const mode of ['auto-control','auto-plugin','auto-startup-throw','auto-reset'] as const){
  const f=fixture(mode);f.requests[1].response='{"usage":{"input_tokens":100}}';assert.equal(check(mode,f),false);
 }
 const plugin={mode:'auto-plugin' as const,passed:true,recorderErrors:[]};
 assert.equal(controlsSummary([plugin]).passed,false);
 assert.equal(controlsSummary([{mode:'auto-control',passed:false,recorderErrors:[]},plugin]).preventionDemonstrated,false);
 assert.equal(controlsSummary([{mode:'auto-control',passed:true,recorderErrors:[]},plugin]).preventionDemonstrated,true);
 assert.equal(responseInputTokens({path:'',body:null,response:'invalid'}),null);
});
