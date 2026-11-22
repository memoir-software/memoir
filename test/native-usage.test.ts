import {test} from 'node:test';
import assert from 'node:assert/strict';
import {NativeUsageGate,observedUsage,estimateRequest} from '../tools/native-usage.ts';
import type {Captured} from '../tools/claude-native-probe.ts';

const model='fictional-model',capacity={model,ceiling:10000,responseReserve:1000,overhead:100};
const raw=(text='hello',extra={})=>JSON.stringify({model,max_tokens:500,messages:[{role:'user',content:text}],...extra});
const usage={input_tokens:100,cache_read_input_tokens:200,cache_creation_input_tokens:50,output_tokens:20};
function capture(body=raw(),u:any=usage):Captured{return {path:'/v1/messages',rawBody:body,body:JSON.parse(body),status:200,responseComplete:true,response:JSON.stringify({type:'message',role:'assistant',id:'msg1',model,stop_reason:'end_turn',usage:u})};}
const sse=(type:string,data:any={})=>`event: ${type}\ndata: ${JSON.stringify({type,...data})}\n\n`;
function stream(u:any=usage){
 const c=capture(raw('hello',{stream:true}));
 c.response=sse('message_start',{message:{type:'message',role:'assistant',id:'msg1',model,usage:{...u,output_tokens:0}}})+sse('message_delta',{usage:{output_tokens:10}})+sse('message_delta',{usage:{output_tokens:20},delta:{stop_reason:'end_turn'}})+sse('message_stop');return c;
}
test('cache-inclusive input and cumulative output are observed separately',()=>{
 const o=observedUsage(stream(),model);assert.equal(o.known,true);if(o.known)assert.deepEqual(o.usage,{input:100,cacheRead:200,cacheWrite:50,output:20,totalInput:350,occupied:370});
 assert.deepEqual(observedUsage(capture(),model),o);
});
test('missing, invalid, incomplete, errored and changed-model observations remain unknown',()=>{
 const missing={...usage} as any;delete missing.cache_read_input_tokens;
 for(const c of [capture(raw(),missing),capture(raw(),{...usage,output_tokens:-1}),{...capture(),responseComplete:false},{...capture(),status:503},{...stream(),response:stream().response!.replace(sse('message_stop'),'')},{...stream(),response:stream().response!+sse('error')},{...stream(),response:stream().response!.replace('"output_tokens":20','"output_tokens":2')},capture(raw(),{...usage,input_tokens:Number.MAX_SAFE_INTEGER})])assert.equal(observedUsage(c,model).known,false);
 assert.equal(observedUsage(capture(),'different').known,false);
});
test('one completed request is required before subsequent admission, with identity-bound receipts',()=>{
 const gate=new NativeUsageGate(capacity),body=raw(),n=gate.begin(body);
 assert.equal(gate.inspect(body).reason,'Prior request usage unknown');
 const incomplete={...capture(body),responseComplete:false};assert.equal(gate.settle(n,incomplete).known,false);assert.equal(gate.inspect(body).allow,false);
 const done=capture(body);assert.equal(gate.settle(n,done).known,true);assert.equal(gate.inspect(body).allow,true);
 assert.equal(gate.settle(n,done).known,true);assert.equal(gate.inspect(body).reportedOccupied,370);
 assert.equal(gate.settle(n,capture(body,{...usage,output_tokens:21})).known,false);assert.equal(gate.inspect(body).reason,'Conflicting usage receipt');
});
test('wrong response identity and stale receipts cannot settle a different call',()=>{
 const gate=new NativeUsageGate(capacity);const n=gate.begin(raw());
 assert.equal(gate.settle(n,capture(raw('wrong'))).known,false);assert.equal(gate.inspect(raw()).allow,false);
 const other=new NativeUsageGate(capacity);other.begin(raw());other.settle(1,capture());other.begin(raw());
 assert.equal(other.settle(1,capture()).known,true);assert.equal(other.inspect(raw()).reason,'Prior request usage unknown');
 const second=capture();second.response=second.response!.replace('msg1','msg2');assert.equal(other.settle(2,second).known,true);
});
test('new tool-result growth and host max_tokens consume capacity independently of prior small usage',()=>{
 const gate=new NativeUsageGate(capacity);gate.begin(raw());gate.settle(1,capture(raw(),{...usage,input_tokens:1}));
 const next=raw('é🪻'.repeat(3000));assert.equal(gate.inspect(next).reason,'Insufficient context capacity');
 const output=raw('hello',{max_tokens:10000});assert.equal(gate.inspect(output).allow,false);
 const estimate=estimateRequest(raw('é🪻'),100);assert.equal(estimate.input,Buffer.byteLength(raw('é🪻'),'utf8')+100);
});
test('reported cached occupancy cannot disappear behind a smaller byte estimate',()=>{
 const gate=new NativeUsageGate(capacity);gate.begin(raw());gate.settle(1,capture(raw(),{...usage,cache_read_input_tokens:9500}));
 const d=gate.inspect(raw());assert.equal(d.allow,false);assert.equal(d.reportedOccupied,9670);assert.equal(d.required,10670);
});
test('unknown capacity, model changes, output limits and unsupported representations refuse',()=>{
 assert.equal(new NativeUsageGate(null).inspect(raw()).reason,'Compatible capacity unknown');
 const gate=new NativeUsageGate(capacity);
 for(const body of [raw('x',{model:'other'}),raw('x',{max_tokens:null}),raw('x',{max_tokens:0}),raw('x',{thinking:{type:'enabled'}}),raw('x',{messages:[{role:'user',content:[{type:'image',source:{}}]}]}),'invalid'])assert.equal(gate.inspect(body).allow,false);
});
test('capacity is copied, receipts cannot be mutated, and request inspection performs no admission',()=>{
 const c={...capacity},gate=new NativeUsageGate(c);c.ceiling=1;assert.equal(gate.inspect(raw()).allow,true);assert.equal(gate.inspect(raw()).allow,true);
 gate.begin(raw());const o=gate.settle(1,capture());if(o.known)o.usage.occupied=0;assert.equal(gate.inspect(raw()).reportedOccupied,370);
 assert.throws(()=>new NativeUsageGate({...capacity,overhead:-1}));
});
test('malformed stop reasons and invalid stream ordering never settle usage',()=>{
 for(const stop of [{},'invented',42,true]){
  for(const c of [capture(),stream()]){
   c.response=c.response!.replace('"stop_reason":"end_turn"','"stop_reason":'+JSON.stringify(stop));
   const gate=new NativeUsageGate(capacity);gate.begin(c.rawBody!);
   assert.equal(gate.settle(1,c).known,false);assert.equal(gate.inspect(raw()).allow,false);
  }
 }
 const c=stream();
 for(const response of [sse('content_block_delta',{index:0,delta:{type:'text_delta',text:'x'}})+c.response,c.response!.replace(sse('message_stop'),sse('content_block_start',{index:0})+sse('message_stop')),c.response!.replace('"stop_reason":"end_turn"','"stop_reason":null'),c.response!.replace('"usage":{"output_tokens":20}','"usage":{}')])assert.equal(observedUsage({...c,response},model).known,false);
});
test('reused response IDs and altered parsed capture cannot settle a fresh request',()=>{
 const gate=new NativeUsageGate(capacity);gate.begin(raw());gate.settle(1,capture());gate.begin(raw());assert.equal(gate.settle(2,capture()).known,false);assert.equal(gate.inspect(raw()).allow,false);
 const c=capture();c.body.stream=true;assert.equal(observedUsage(c,model).known,false);
});
