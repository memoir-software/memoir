import test from 'node:test';
import assert from 'node:assert/strict';
import {request as httpRequest} from 'node:http';
import {RequestGate,type GateDecision,type Admission} from '../tools/request-gate.ts';
import {createSink,toolName} from '../tools/claude-native-probe.ts';
import {expectedDecisions,modes} from '../tools/claude-gate-probe.ts';
const wait=(ms:number)=>new Promise(r=>setTimeout(r,ms));
test('native verdict requires each intended refusal, not just a generic failure',()=>{
 for(const mode of modes){
  const reason=mode.startsWith('pause-')?'Fictional resource paused':mode==='check-throws'?'Admission check failed':mode==='check-timeout'?'Admission timed out':'Invalid admission result';
  const decisions=[{allowed:true,reason:'Checked this request'},{allowed:mode==='allow',reason:mode==='allow'?'Checked this request':reason}];
  assert.equal(expectedDecisions(mode,decisions),true);
  assert.equal(expectedDecisions(mode,[decisions[0],{allowed:false,reason:'Protected context missing or changed'}]),false);
  assert.equal(expectedDecisions(mode,[decisions[0]]),false);
  assert.equal(expectedDecisions(mode,[{allowed:false,reason:'Initial denial'},decisions[1]]),false);
 }
});
test('each actual request is separately checked and unchanged bytes reach sender',async()=>{
 const checked:string[]=[],sent:string[]=[],decisions:GateDecision[]=[];
 const gate=new RequestGate(raw=>{checked.push(raw);return {allow:true};},d=>decisions.push(d));
 for(const raw of [' {"unicode":"🪻"} ','{"second":true}'])await gate.dispatch(raw,b=>sent.push(b));
 assert.deepEqual(sent,checked);assert.equal(sent.length,2);assert.deepEqual(decisions.map(d=>d.allowed),[true,true]);
});
test('denial, throwing or missing policy closes gate without sending or leaking exception',async()=>{
 for(const check of [()=>({allow:false,reason:'Paused'}),()=>{throw Error('private secret');},()=>undefined,()=>({allow:'yes'})]){
  let sent=0,checks=0;const decisions:GateDecision[]=[];
  const gate=new RequestGate(()=>{checks++;return check() as Admission;},d=>decisions.push(d));
  await assert.rejects(gate.dispatch('{}',()=>sent++));await assert.rejects(gate.dispatch('{}',()=>sent++));
  assert.equal(sent,0);assert.equal(checks,1);assert.equal(decisions.length,2);assert.ok(decisions.every(d=>!d.allowed));assert.doesNotMatch(JSON.stringify(decisions),/private secret/);
 }
});
test('deadline, late permission and synchronous overrun never dispatch',async()=>{
 let resolve!:(a:Admission)=>void,sent=0;const decisions:GateDecision[]=[];
 const gate=new RequestGate(()=>new Promise(r=>{resolve=r;}),d=>decisions.push(d),15);
 await assert.rejects(gate.dispatch('{}',()=>sent++),/timed out/);resolve({allow:true});await wait(5);
 await assert.rejects(gate.dispatch('{}',()=>sent++));assert.equal(sent,0);assert.ok(decisions.every(d=>!d.allowed));
 const blocked=new RequestGate(()=>{const end=performance.now()+10;while(performance.now()<end){}return {allow:true};},()=>{},1);
 await assert.rejects(blocked.dispatch('{}',()=>sent++),/timed out/);assert.equal(sent,0);
});
test('concurrent request cannot share an in-flight admission; close revokes pending check',async()=>{
 let resolve!:(a:Admission)=>void,sent=0;const decisions:GateDecision[]=[];
 const gate=new RequestGate(()=>new Promise(r=>{resolve=r;}),d=>decisions.push(d));
 const first=gate.dispatch('first',()=>sent++);await Promise.resolve();
 await assert.rejects(gate.dispatch('second',()=>sent++),/Overlapping/);gate.close('Session ended');
 await assert.rejects(first,/Session ended/);resolve({allow:true});await wait(1);assert.equal(sent,0);
});
test('a recording or response failure stops subsequent attempts',async()=>{
 let sent=0;
 const recording=new RequestGate(()=>({allow:true}),()=>{throw Error('disk full');});
 await assert.rejects(recording.dispatch('{}',()=>sent++),/disk full/);assert.equal(sent,0);
 let checks=0;const gate=new RequestGate(()=>{checks++;return {allow:true};},()=>{});
 await assert.rejects(gate.dispatch('{}',()=>{sent++;throw Error('uncertain response');}));
 await assert.rejects(gate.dispatch('{}',()=>sent++));assert.equal(sent,1);assert.equal(checks,1);
});
test('actual sink returns permission refusal and invokes no scripted responder on denied retry',async()=>{
 let sends=0;const decisions:GateDecision[]=[];
 const gate=new RequestGate(()=>sends===0?{allow:true}:{allow:false,reason:'Resource paused'},d=>decisions.push(d));
 const captured:any[]=[];const sink=await createSink(c=>captured.push(c),6,async(c,respond)=>{
  await gate.dispatch(c.rawBody!,()=>{sends++;respond();});
 });
 try{
  const request=()=>fetch(sink.url+'/v1/messages',{method:'POST',body:JSON.stringify({model:'fictional',tools:[{name:toolName}]})});
  const first=await request();assert.equal(first.status,200);assert.equal((await first.json() as any).content[0].name,toolName);
  for(let i=0;i<2;i++){const denied=await request();assert.equal(denied.status,403);assert.equal((await denied.json() as any).error.type,'permission_error');}
  assert.equal(sends,1);assert.deepEqual(decisions.map(d=>d.allowed),[true,false,false]);assert.deepEqual(captured.map(c=>c.status),[200,403,403]);
 }finally{gate.close();await sink.close();}
});
test('disconnected completed request is retained once, without dispatch after disconnect',async()=>{
 let entered!:()=>void,release!:()=>void,captured!:(c:any)=>void;
 const checking=new Promise<void>(r=>entered=r),hold=new Promise<void>(r=>release=r),record=new Promise<any>(r=>captured=r);
 let responded=0,records=0;
 const sink=await createSink(c=>{records++;captured(c);},6,async(_c,respond)=>{entered();await hold;respond();responded++;});
 try{
  const raw=JSON.stringify({model:'fictional',tools:[{name:toolName}]});
  const request=httpRequest(sink.url+'/v1/messages',{method:'POST'});request.on('error',()=>{});request.end(raw);
  await checking;request.destroy();const c=await record;
  assert.equal(c.rawBody,raw);assert.equal(c.responseComplete,false);assert.equal(c.status,undefined);
  release();await wait(10);assert.equal(records,1);assert.equal(responded,0);
 }finally{release();await sink.close();}
});
