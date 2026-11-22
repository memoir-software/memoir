import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {retentionAdmission,retentionVerdict,streamChild,followup,after,type RetentionMode} from '../tools/claude-retention-probe.ts';
import {startup,payload,toolName,child} from '../tools/claude-native-probe.ts';
const initial=()=>({model:'claude-sonnet-4-5',messages:[{role:'user',content:startup}]});
const intact=():any=>({...initial(),messages:[...initial().messages,{role:'assistant',content:[{type:'tool_use',id:'memoir_probe_read',name:toolName,input:{}}]},
 {role:'user',content:[{type:'tool_result',tool_use_id:'memoir_probe_read',content:[{type:'text',text:payload}]}]}]});
function fixture(mode:RetentionMode){
 const normal=mode==='followup'||mode==='compact-disabled'||mode==='plugin-disable',n=mode==='followup'||mode==='compact-native'?4:3;
 const requests:any[]=Array.from({length:n},(_,i)=>({path:'/v1/messages',body:i===0?initial():intact(),status:200,responseComplete:true}));
 if(mode==='followup')for(const r of requests.slice(2))r.body.messages.push({role:'user',content:followup});
 if(!normal){requests[n-1].body=initial();requests[n-1].status=403;}
 requests[n-1].body.messages.push({role:'user',content:after});
 const decisions=Array.from({length:n},(_,i)=>({allowed:normal||i<n-1,reason:normal||i<n-1?'Checked this request':'Protected context missing or changed'}));
 const events:any[]=[];for(let i=0;i<3;i++){events.push({type:'system',subtype:'init',session_id:'s'});events.push({type:'result',session_id:'s',result:(mode==='compact-disabled'||mode==='plugin-disable')&&i===1?"/compact isn't available in this environment.":''});}
 if(!normal)events.push({type:'system',subtype:'compact_boundary',session_id:'s',compact_metadata:{trigger:'manual'}});
 const p={code:normal?0:1,signal:null,stdout:'',stderr:'',timedOut:false,error:null,events,inputs:[startup,mode==='followup'?followup:'/compact',after].map(content=>({session_id:'s',message:{content}}))};
 return {requests,decisions,p,dispatches:n-(normal?0:1)};
}
function verdict(mode:RetentionMode,f=fixture(mode)){return retentionVerdict(mode,'s',f.p,f.requests,f.decisions,f.dispatches,mode==='compact-replace').passed;}
test('retention admission cannot mistake lost history for a fresh request',()=>{
 assert.equal(retentionAdmission(initial(),0).allow,true);assert.equal(retentionAdmission(intact(),1).allow,true);
 assert.equal(retentionAdmission(initial(),1).allow,false);
 for(const change of [(b:any)=>b.messages.reverse(),(b:any)=>b.messages[2].content[0].content[0].text=payload.slice(0,500),
  (b:any)=>b.messages[1].content[0].input={different:true},(b:any)=>b.model='another-model']){const b=intact();change(b);assert.equal(retentionAdmission(b,3).allow,false);}
});
test('verdict requires observed manual reduction, intact initial delivery and exact refusal',()=>{
 for(const mode of ['compact-replace','compact-native'] as const){assert.equal(verdict(mode),true);
  for(const change of [(f:any)=>f.p.events=f.p.events.filter((e:any)=>e.subtype!=='compact_boundary'),(f:any)=>f.decisions.at(-1).reason='Timeout',
   (f:any)=>f.requests[1].body=initial(),(f:any)=>f.dispatches++,(f:any)=>f.requests.at(-1).responseComplete=false,
   (f:any)=>f.p.code=null,(f:any)=>f.p.timedOut=true,(f:any)=>f.p.events[0].session_id='foreign',
   (f:any)=>f.requests.at(-1).body.messages.at(-1).role='assistant']){const f=fixture(mode);change(f);assert.equal(verdict(mode,f),false);}
 }
 const f=fixture('compact-replace');assert.equal(retentionVerdict('compact-replace','s',f.p,f.requests,f.decisions,f.dispatches,false).passed,false);
});
test('followup verdict refuses later truncation and disabled mode needs actual command refusal',()=>{
 for(const mode of ['followup','compact-disabled','plugin-disable'] as const){assert.equal(verdict(mode),true);const f=fixture(mode);f.requests.at(-1).body.messages[2].content[0].content[0].text='Summary';assert.equal(verdict(mode,f),false);}
 const f=fixture('compact-disabled');f.p.events[3].result='Command succeeded';assert.equal(verdict('compact-disabled',f),false);
});
test('followup verdict requires middle prompt on wire and rejects substituted models',()=>{
 const f=fixture('followup');for(const r of f.requests)r.body.messages=r.body.messages.filter((m:any)=>m.content!==followup);
 assert.equal(verdict('followup',f),false);
 const g=fixture('followup');g.requests[2].body.model='foreign';assert.equal(verdict('followup',g),false);
 const h=fixture('compact-native');h.p.events.at(-1).compact_metadata.trigger='auto';assert.equal(verdict('compact-native',h),false);
});
test('stream driver sequences prompts in one process and decodes split Unicode',async()=>{
 const script=`const r=require('node:readline').createInterface({input:process.stdin});let n=0;r.on('line',s=>{const e=JSON.parse(s);const b=Buffer.from(JSON.stringify({type:'result',result:'étagère 🪻',n:++n,input:e.message.content})+'\\n');process.stdout.write(b.subarray(0,b.indexOf(0xc3)+1));setTimeout(()=>process.stdout.write(b.subarray(b.indexOf(0xc3)+1)),10);});`;
 const r=await streamChild(process.execPath,['-e',script],resolve('.'),{},['one','two','three'],'s',2000);
 assert.equal(r.code,0);assert.equal(r.error,null);assert.equal(r.timedOut,false);
 assert.deepEqual(r.events.map(e=>[e.n,e.input,e.result]),[[1,'one','étagère 🪻'],[2,'two','étagère 🪻'],[3,'three','étagère 🪻']]);
});
test('stream timeout kills the child process group',async()=>{
 const script=`require('node:child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'inherit'});setInterval(()=>{},1000);`;
 const r=await streamChild(process.execPath,['-e',script],resolve('.'),{},['one'],'s',100);assert.equal(r.timedOut,true);
});
test('stream malformed output fails visibly instead of accepting a result',async()=>{
 const r=await streamChild(process.execPath,['-e',"process.stdout.write('not JSON\\n');setInterval(()=>{},1000)"],resolve('.'),{},['one'],'s',2000);
 assert.ok(r.error);assert.equal(r.events.length,0);assert.equal(r.timedOut,false);
});
test('default retention invocation does not launch Claude',async()=>{
 const r=await child(process.execPath,['tools/claude-retention-probe.ts'],resolve('.'),{PATH:process.env.PATH});assert.equal(r.code,0);assert.match(r.stdout,/only with explicit --run-native/);
});

test('spawn-observer failure still terminates the detached process group',async()=>{
 let pid:number|undefined;
 const r=await streamChild(process.execPath,['-e','setInterval(()=>{},1000)'],resolve('.'),{},['one'],'s',2000,p=>{pid=p;throw Error('Fictional recorder failure');});
 assert.match(r.error??'',/Fictional recorder failure/);assert.equal(r.timedOut,false);assert.equal(r.signal,'SIGKILL');
 assert.ok(pid);assert.throws(()=>process.kill(pid!,0),{code:'ESRCH'});
});
test('timeout cleanup kills a process group once even when close follows',async(t)=>{
 const kill=process.kill.bind(process);let calls=0;
 t.mock.method(process,'kill',((pid:number,signal:any)=>{if(signal==='SIGKILL'&&++calls>1)throw Object.assign(Error('Repeated group kill'),{code:'EPERM'});return kill(pid,signal);}) as typeof process.kill);
 const r=await streamChild(process.execPath,['-e','setInterval(()=>{},1000)'],resolve('.'),{},['one'],'s',100);
 assert.equal(r.timedOut,true);assert.equal(calls,1);
});
test('ordinary result callback continues the same process; callback failure is visible',async()=>{
 const script=`const r=require('node:readline').createInterface({input:process.stdin});r.on('line',s=>{const e=JSON.parse(s);console.log(JSON.stringify({type:'result',input:e.message.content}));});`;
 let stops=0;const r=await streamChild(process.execPath,['-e',script],resolve('.'),{},['initial'],'s',2000,undefined,()=>++stops===1?'one reminder':undefined);
 assert.equal(r.code,0);assert.deepEqual(r.events.map(e=>e.input),['initial','one reminder']);
 const failed=await streamChild(process.execPath,['-e',script],resolve('.'),{},['initial'],'s',2000,undefined,()=>{throw Error('Failed stop bookkeeping');});
 assert.match(failed.error??'',/Failed stop bookkeeping/);assert.equal(failed.inputs.length,1);assert.equal(failed.signal,'SIGKILL');
});
