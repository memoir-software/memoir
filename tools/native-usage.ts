/** Fictional transport diagnostic. These observations are not dollar charges or
 * proof of a provider's tokenizer/capacity. No production caller uses this file. */
import {createHash} from 'node:crypto';
import type {Captured} from './claude-native-probe.ts';

export const requestHash=(raw:string)=>createHash('sha256').update(raw).digest('hex');
const count=(n:unknown):n is number=>Number.isSafeInteger(n)&&(n as number)>=0;
const terminal=(value:unknown)=>typeof value==='string'&&['end_turn','tool_use','max_tokens','stop_sequence'].includes(value);
const sum=(...values:number[])=>{const n=values.reduce((a,b)=>a+b,0);if(!count(n))throw Error('Token count overflow');return n;};
export interface Usage {input:number;cacheRead:number;cacheWrite:number;output:number;totalInput:number;occupied:number;}
export type Observation={known:true;message:string;model:string;usage:Usage}|{known:false;reason:string};

/** Parse a completed captured response. Require explicit cache counts, rather
 * than assuming a missing field is zero. Later streaming counters replace earlier
 * cumulative values. The caller, not a transcript, binds this response to a call. */
export function observedUsage(capture:Captured,model:string):Observation{
 try{
  if(capture.status!==200||capture.responseComplete!==true||!capture.response)throw Error('Response incomplete or unsuccessful');
  if(!capture.rawBody||JSON.stringify(JSON.parse(capture.rawBody))!==JSON.stringify(capture.body))throw Error('Capture request mismatch');
  let message:any,values:Record<string,unknown>={},ended=false,delta=false,stopped=false;
  const openBlocks=new Set<number>(),seenBlocks=new Set<number>();
  const merge=(u:any)=>{
   if(!u||typeof u!=='object'||Array.isArray(u))throw Error('Usage absent');
   for(const key of ['input_tokens','cache_read_input_tokens','cache_creation_input_tokens','output_tokens']){
    if(!(key in u))continue;
    if(!count(u[key]))throw Error('Invalid usage count');
    if(key in values&&(u[key] as number)<(values[key] as number))throw Error('Usage counter decreased');
    values[key]=u[key];
   }
  };
  if(capture.body?.stream===true){
   const stream=capture.response.replace(/\r\n/g,'\n');
   if(!stream.endsWith('\n\n'))throw Error('Incomplete SSE event');
   for(const part of stream.split('\n\n').filter(Boolean)){
    const lines=part.split('\n'),data=lines.filter(l=>l.startsWith('data:')).map(l=>l.slice(5).trimStart()).join('\n');
    if(!data){if(lines.every(l=>!l||l.startsWith(':')))continue;throw Error('SSE data missing');}
    const event=JSON.parse(data),names=lines.filter(l=>l.startsWith('event:')).map(l=>l.slice(6).trim());
    if(names.length!==1||names[0]!==event.type)throw Error('SSE event identity mismatch');
    if(ended)throw Error('Events after message stop');
    if(event.type==='message_start'){
     if(message)throw Error('Duplicate message start');message=event.message;merge(message?.usage);
    }else if(event.type==='message_delta'){
     if(!message||stopped)throw Error('Delta outside active message');merge(event.usage);delta=true;
     if(event.delta?.stop_reason!==undefined&&event.delta.stop_reason!==null){
      if(!terminal(event.delta.stop_reason)||openBlocks.size)throw Error('Invalid terminal event');
      if(!count(event.usage?.output_tokens))throw Error('Final output usage absent');stopped=true;
     }
    }else if(event.type==='message_stop'){
     if(!message||!delta||!stopped)throw Error('Missing completed usage');ended=true;
    }else if(event.type==='error')throw Error('Provider stream error');
    else if(['content_block_start','content_block_delta','content_block_stop'].includes(event.type)){
     if(!message||stopped||!count(event.index))throw Error('Content outside active message');
     if(event.type==='content_block_start'){
      if(seenBlocks.has(event.index))throw Error('Duplicate content block');seenBlocks.add(event.index);openBlocks.add(event.index);
     }else{
      if(!openBlocks.has(event.index))throw Error('Content block not open');
      if(event.type==='content_block_stop')openBlocks.delete(event.index);
     }
    }else if(event.type!=='ping')throw Error('Unsupported SSE event');
   }
   if(!ended)throw Error('Missing message stop');
  }else {message=JSON.parse(capture.response);merge(message?.usage);if(!terminal(message?.stop_reason))throw Error('Message not complete');}
  if(message?.type!=='message'||message.role!=='assistant'||typeof message.id!=='string'||!message.id||message.model!==model)throw Error('Response identity/model mismatch');
  const fields=['input_tokens','cache_read_input_tokens','cache_creation_input_tokens','output_tokens'];
  if(!fields.every(k=>count(values[k])))throw Error('Usage fields missing');
  const [input,cacheRead,cacheWrite,output]=fields.map(k=>values[k] as number),totalInput=sum(input,cacheRead,cacheWrite);
  return {known:true,message:message.id,model,usage:{input,cacheRead,cacheWrite,output,totalInput,occupied:sum(totalInput,output)}};
 }catch(e){return {known:false,reason:String(e)};}
}

export interface Capacity {model:string;ceiling:number;responseReserve:number;overhead:number;}
export interface Estimate {kind:'utf8-json-byte-estimate';requestHash:string;input:number;}
/** Deliberately conservative fixture estimate, not exact tokenization or a bound.
 * JSON bytes include tools, schemas, system text, history and new results. Only
 * the text/tool representations exercised by this diagnostic are accepted. */
export function estimateRequest(raw:string,overhead:number):Estimate{
 if(!count(overhead))throw Error('Invalid overhead');
 const body=JSON.parse(raw);
 const textBlocks=(v:any):boolean=>typeof v==='string'||Array.isArray(v)&&v.every(b=>{
  if(b?.type==='text')return typeof b.text==='string';
  if(b?.type==='tool_use')return typeof b.id==='string'&&typeof b.name==='string'&&b.input!==undefined;
  if(b?.type==='tool_result')return typeof b.tool_use_id==='string'&&textBlocks(b.content);
  return false;
 });
 if(!body||!Array.isArray(body.messages)||!body.messages.length||!body.messages.every((m:any)=>['user','assistant'].includes(m?.role)&&textBlocks(m.content))||body.system!==undefined&&!textBlocks(body.system))throw Error('Unsupported request representation');
 if(body.thinking!==undefined&&JSON.stringify(body.thinking)!==JSON.stringify({type:'disabled'}))throw Error('Unsupported thinking mode');
 if(body.context_management!==undefined&&JSON.stringify(body.context_management)!==JSON.stringify({edits:[{type:'clear_thinking_20251015',keep:'all'}]}))throw Error('Unsupported context mode');
 if(body.tools!==undefined&&(!Array.isArray(body.tools)||!body.tools.every((t:any)=>typeof t.name==='string'&&t.input_schema&&t.type===undefined)))throw Error('Unsupported tool representation');
 return {kind:'utf8-json-byte-estimate',requestHash:requestHash(raw),input:sum(Buffer.byteLength(raw,'utf8'),overhead)};
}

export type CapacityDecision={allow:boolean;reason:string;estimate?:Estimate;reportedOccupied:number|null;required?:number;ceiling:number|null;};
export function validateCapacity(capacity:Capacity|null){
 if(capacity&&(typeof capacity.model!=='string'||!capacity.model.trim()||![capacity.ceiling,capacity.responseReserve,capacity.overhead].every(count)||capacity.ceiling===0||capacity.responseReserve===0))throw Error('Invalid capacity configuration');
}
/** Shared admission arithmetic; estimates never replace response observations. */
export function inspectCapacity(capacity:Capacity|null,reportedOccupied:number|null,pending:boolean,fault:string|null,raw:string,reserveResponse=true):CapacityDecision{
  const base={reportedOccupied,ceiling:capacity?.ceiling??null};
  if(fault)return {allow:false,reason:fault,...base};
  if(pending)return {allow:false,reason:'Prior request usage unknown',...base};
  if(!capacity)return {allow:false,reason:'Compatible capacity unknown',...base};
  try{
   const body=JSON.parse(raw),c=capacity;
   if(body.model!==c.model)return {allow:false,reason:'Model changed',...base};
   if(!count(body.max_tokens)||body.max_tokens<1)return {allow:false,reason:'Response limit unknown',...base};
   const estimate=estimateRequest(raw,c.overhead);
   const required=sum(Math.max(estimate.input,reportedOccupied??0),(reserveResponse?Math.max(body.max_tokens,c.responseReserve):0));
   return {allow:required<=c.ceiling,reason:required<=c.ceiling?'Estimated capacity available':'Insufficient context capacity',...base,estimate,required};
  }catch(e){return {allow:false,reason:'Request estimate unavailable: '+String(e),...base};}
 }
/** One native session and one serialized transport. The outstanding slot stays
 * occupied on missing usage; callers cannot mistake it for an unused session.
 * Only the latest receipt is kept here. Raw evidence belongs to the recorder. */
export class NativeUsageGate{
 private sequence=0;
 private pending:{sequence:number;hash:string}|null=null;
 private receipt:{sequence:number;hash:string;responseHash:string;observation:Observation}|null=null;
 private fault:string|null=null;
 private readonly capacity:Capacity|null;
 constructor(capacity:Capacity|null){
  validateCapacity(capacity);
  this.capacity=capacity?{...capacity}:null;
 }
 inspect(raw:string):CapacityDecision{
  const prior=this.receipt?.observation;
  return inspectCapacity(this.capacity,prior?.known?prior.usage.occupied:null,!!this.pending,this.fault,raw);
 }
 /** Call inside the serialized dispatch callback, immediately before sending. */
 begin(raw:string){
  const decision=this.inspect(raw);if(!decision.allow)throw Error(decision.reason);
  this.pending={sequence:++this.sequence,hash:requestHash(raw)};return this.sequence;
 }
 settle(sequence:number,capture:Captured):Observation{
  const hash=requestHash(capture.rawBody??''),responseHash=requestHash(JSON.stringify([capture.status,capture.responseComplete,capture.response]));
  if(this.receipt?.sequence===sequence){
   if(this.receipt.hash===hash&&this.receipt.responseHash===responseHash)return structuredClone(this.receipt.observation);
   this.fault='Conflicting usage receipt';return {known:false,reason:this.fault};
  }
  if(!this.pending||this.pending.sequence!==sequence||this.pending.hash!==hash){this.fault='Usage request identity mismatch';return {known:false,reason:this.fault};}
  const observation=observedUsage(capture,this.capacity!.model);
  if(observation.known){
   if(this.receipt?.observation.known&&this.receipt.observation.message===observation.message){this.fault='Response message identity reused';return {known:false,reason:this.fault};}
   this.receipt={sequence,hash,responseHash,observation};this.pending=null;
  }
  return structuredClone(observation);
 }
}
