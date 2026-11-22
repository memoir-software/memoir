/** Exact model-input storage. Physical references are private storage details;
 * resolve them only after the enclosing event's ordinary authorization check. */
import type {DatabaseSync,StatementSync} from 'node:sqlite';
import {digest,fail,row,type Store,type RecordRow} from './store.ts';
import {resolveJson,storedRow} from './content.ts';

export interface InputScope {memoir:string;actor:string;task:string;run:string;session:string;}
interface InputRef {format:'model-input-chain-1';run:string;session:string;head:string|null;count:number;}
/** A node as addressed: its message as the exact JSON text the model received. */
interface InputNode {run:string;session:string;previous:string|null;count:number;message:string;}
/** A node as stored: the same message as a JSON value, so its long strings
 * share the content store with the events that carried them (content.ts). */
type StoredNode=Omit<InputNode,'message'>&{message:unknown};
export const storedNode=(n:InputNode):StoredNode=>({...n,message:JSON.parse(n.message)});
export const logicalNode=(n:StoredNode):InputNode=>({...n,message:JSON.stringify(n.message)});
export interface InputEvent {memoir:string;actor:string;subject:string;type:string;data:any;}
const bad=()=>fail('model_input_integrity','The retained model input is incomplete or inconsistent; no complete evidence can be supplied.');
/** A node's content address; the #686 rename re-addresses renamed actors' chains. */
export const modelInputId=(memoir:string,actor:string,task:string,data:InputNode)=>'model-input:'+digest(JSON.stringify([memoir,actor,task,data]));
const nodeId=(r:RecordRow<InputNode>)=>modelInputId(r.memoir,r.actor,r.parent,r.data);
function node(db:DatabaseSync,key:string,lookup?:Pick<StatementSync,'get'>):RecordRow<StoredNode> {
  const r=(lookup??db.prepare('SELECT * FROM records WHERE id=?')).get(key) as any;
  if(!r||r.kind!=='model-input'||r.state!=='retained')return bad();
  const {refs,...fields}=r,data=resolveJson(db,r),n={...fields,data};
  if(!data||typeof data.run!=='string'||typeof data.session!=='string'||!Number.isSafeInteger(data.count)||data.count<1||
    !(data.previous===null||typeof data.previous==='string')||!Object.hasOwn(data,'message')||data.message===undefined||
    nodeId({...n,data:logicalNode(data)})!==key)return bad();
  return n;
}
/** A node's scope and links without its message, for checks that follow
 * nodes whose addresses validateModelInputs has already verified. */
function header(db:DatabaseSync,key:string):RecordRow<Omit<StoredNode,'message'>> {
  const r=db.prepare(`SELECT id,kind,memoir,actor,parent,state,json_extract(data,'$.run') AS run,json_extract(data,'$.session') AS session,
    json_extract(data,'$.count') AS count,json_extract(data,'$.previous') AS previous FROM records WHERE id=?`).get(key) as any;
  if(!r||r.kind!=='model-input'||r.state!=='retained')return bad();
  return {id:r.id,kind:r.kind,memoir:r.memoir,actor:r.actor,parent:r.parent,state:r.state,data:{run:r.run,session:r.session,count:r.count,previous:r.previous}};
}
function sameScope(n:RecordRow<Omit<StoredNode,'message'>>,s:InputScope) {
  if(n.memoir!==s.memoir||n.actor!==s.actor||n.parent!==s.task||n.data.run!==s.run||n.data.session!==s.session)bad();
}
function reference(db:DatabaseSync,e:InputEvent,verifiedScope?:InputScope,archive?:string):{ref:InputRef;scope:InputScope}|undefined {
  if(e.type!=='model_request'||!Object.hasOwn(e.data,'messagesRef'))return undefined;
  const ref=e.data.messagesRef;
  if(Object.hasOwn(e.data,'messages')||!ref||ref.format!=='model-input-chain-1'||typeof ref.run!=='string'||typeof ref.session!=='string'||
    !Number.isSafeInteger(ref.count)||ref.count<0||!(ref.head===null||typeof ref.head==='string')||(ref.count===0)!==(ref.head===null)||
    typeof e.data.call!=='string'||!e.data.call.startsWith(ref.run+':')||!/^\d+$/.test(e.data.call.slice(ref.run.length+1)))return bad();
  const scope={memoir:e.memoir,actor:e.actor,task:e.subject,run:ref.run,session:ref.session};
  if(verifiedScope&&JSON.stringify(verifiedScope)===JSON.stringify(scope))return {ref,scope};
  // Validate ownership without materializing large mutable runner records.
  const table=archive?'archive_records':'records',suffix=archive?' AND archive=?':'',args=archive?[archive]:[];
  const runner=db.prepare(`SELECT memoir,actor,parent,json_extract(data,'$.session') AS session FROM ${table} WHERE id=? AND kind='runner'${suffix}`).get(ref.run,...args);
  const session=db.prepare(`SELECT memoir,actor,parent FROM ${table} WHERE id=? AND kind='session'${suffix}`).get(ref.session,...args);
  if(!runner||!session||[runner,session].some(r=>r.memoir!==e.memoir||r.actor!==e.actor||r.parent!==e.subject)||runner.session!==ref.session)return bad();
  return {ref,scope};
}
/** Returns the legacy logical payload, never a partial reference projection. */
export function modelInputEvent(db:DatabaseSync,e:InputEvent,lookup?:Pick<StatementSync,'get'>,archive?:string):any {
  const selected=reference(db,e,undefined,archive);if(!selected)return e.data;
  const {ref,scope}=selected,messages:any[]=[];lookup??=archive?{get:(key:any)=>db.prepare('SELECT id,kind,memoir,actor,parent,state,data,refs FROM archive_records WHERE archive=? AND id=?').get(archive,key)}:db.prepare('SELECT * FROM records WHERE id=?');let head=ref.head;
  for(let count=ref.count;count>0;count--){
    if(head===null)return bad();const n=node(db,head,lookup);sameScope(n,scope);
    if(n.data.count!==count)return bad();messages.push(n.data.message);head=n.data.previous;
  }
  if(head!==null)return bad();messages.reverse();
  const {messagesRef,...metadata}=e.data;return {...metadata,messages};
}
/** One writer per runner. Cache only the current prefix, never retained history. */
export class ModelInputWriter {
  private encoded:string[]=[];
  private heads:string[]=[];
  private store:Store;
  private scope:InputScope;
  constructor(store:Store,scope:InputScope){this.store=store;this.scope=scope;}
  event(data:{call:string;messages:unknown[];[key:string]:unknown},audience:string,at:string) {
    const encoded=Array.from(data.messages,m=>JSON.stringify(m)??'null');
    let common=0;while(common<encoded.length&&common<this.encoded.length&&encoded[common]===this.encoded[common])common++;
    // A caller may have rolled back an enclosing transaction after our return.
    // Discard that disposable cache if its last shared node no longer exists.
    if(common&&!this.store.db.prepare("SELECT 1 FROM records WHERE id=? AND kind='model-input'").get(this.heads[common-1]))common=0;
    const heads=this.heads.slice(0,common),s=this.scope;
    this.store.transaction(()=>{
      for(let i=common;i<encoded.length;i++){
        const n=row<InputNode>('model-input','',s.memoir,{run:s.run,session:s.session,previous:heads[i-1]??null,count:i+1,message:encoded[i]},s.actor,s.task,'retained');
        n.id=nodeId(n);
        const existing=this.store.db.prepare('SELECT 1 FROM records WHERE id=?').get(n.id);
        if(existing){const found=node(this.store.db,n.id);sameScope(found,s);}else this.store.put({...n,data:storedNode(n.data)});
        heads.push(n.id);
      }
      const {messages,...metadata}=data;
      const messagesRef:InputRef={format:'model-input-chain-1',run:s.run,session:s.session,head:heads.at(-1)??null,count:encoded.length};
      this.store.event(s.memoir,s.actor,audience,s.task,'model_request',{...metadata,messagesRef},at);
    });
    this.encoded=encoded;this.heads=heads;
  }
}
/** Explicit backup/restore check. A bounded number of passes visits distinct
 * node bodies; repeated request heads never repeat large-body validation. SQL
 * groups/sorts metadata; application memory retains only one head at a time. */
export function validateModelInputs(db:DatabaseSync) {
  for(const r of db.prepare("SELECT id FROM records WHERE kind='model-input'").iterate()){
    const n=node(db,String(r.id)),d=n.data;
    if((d.count===1)!==(d.previous===null))bad();
  }
  // A valid predecessor has one scope and ordinal, even when many suffixes
  // branch from it. Group those edges before reading the predecessor body.
  for(const edge of db.prepare(`SELECT memoir,actor,parent,json_extract(data,'$.run') AS run,
    json_extract(data,'$.session') AS session,json_extract(data,'$.previous') AS previous,
    min(json_extract(data,'$.count')) AS first,max(json_extract(data,'$.count')) AS last
    FROM records WHERE kind='model-input' AND json_extract(data,'$.previous') IS NOT NULL
    GROUP BY memoir,actor,parent,run,session,previous`).iterate()){
    const p=header(db,String(edge.previous));
    sameScope(p,{memoir:String(edge.memoir),actor:String(edge.actor),task:String(edge.parent),run:String(edge.run),session:String(edge.session)});
    if(edge.first!==edge.last||p.data.count!==Number(edge.first)-1)bad();
  }
  let previousHead:string|null=null,headCount=0,headScope:InputScope|undefined,verifiedScope:InputScope|undefined;
  for(const e of db.prepare(`SELECT memoir,actor,subject,type,data,refs FROM events
    WHERE type='model_request' AND json_type(data,'$.messagesRef') IS NOT NULL
    ORDER BY memoir,actor,subject,json_extract(data,'$.messagesRef.run'),json_extract(data,'$.messagesRef.session'),json_extract(data,'$.messagesRef.head')`).iterate()){
    const {ref,scope}=reference(db,storedRow(db,e) as InputEvent,verifiedScope)!;
    verifiedScope=scope;
    if(ref.head!==null){
      if(ref.head!==previousHead){
        const n=header(db,ref.head);previousHead=ref.head;headCount=n.data.count;
        headScope={memoir:n.memoir,actor:n.actor,task:n.parent,run:n.data.run,session:n.data.session};
      }
      if(headCount!==ref.count||JSON.stringify(headScope)!==JSON.stringify(scope))bad();
    }
  }
}
