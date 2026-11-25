/** Short handles: what an outside AI reads and types for an internal ID, such
 * as `t-k3x9qa` for a task, in the scheme of batch `b-` and context `c-` IDs.
 * Stored identities never change (many records are content-addressed): a
 * handle is a separate record naming its target, issued the first time a
 * result shows that target and stable afterwards. Arguments accept the
 * handle or the long ID; authorization always checks the resolved target. */
import {Store,row,fail} from './store.ts';
import {randomInt} from 'node:crypto';

const alphabet='abcdefghijklmnopqrstuvwxyz0123456789';
/** Short IDs, such as `b-k3x9qa`: an AI reads and repeats them. */
export function shortId(store:Store,prefix:string) {
  for(;;){const key=`${prefix}-${Array.from({length:6},()=>alphabet[randomInt(alphabet.length)]).join('')}`;if(!store.get(key))return key;}
}

/** Handle letters by internal ID prefix; any other long internal ID gets
 * `i-`. Batch `b-`, held `h-` and context `c-` IDs are already short. Page
 * and memoir IDs are named instead (presentation.ts), and a session record
 * (`ctx_`) is no AI's concern: it is dropped. */
const prefixes:Record<string,string>={task:'t',pub:'e',rev:'r',s:'s',msg:'m',review:'w',citation:'n',launch:'l',a:'a',passage:'p'};
const named=new Set(['p','m']);
const longId=/\b([a-z]+)_(?:[0-9a-f]{64}|[0-9a-f]{32})\b/g;
const session=/^ctx_[0-9a-f]{32}$/;
/** A content digest, such as a page revision or a source's content
 * version, gets `v-`. */
const contentDigest=/^[0-9a-f]{64}$/,embeddedDigest=/\b[0-9a-f]{64}\b/g;
const shape=/^[a-z]-[a-z0-9]{6}$/;
/** Exact content is never rewritten, even where it looks like an ID; a
 * source tool's `text` is source content too. */
const verbatim=new Set(['content','markdown','quote','preceding','following','excerpt','beforeMarkdown','afterMarkdown']);
/** Arguments that name a handled target. */
const handled=new Set(['task','publication','snapshot','before','source','sources','version','evidencePassages',
  'revision','changesSince','ruleRevision','message','token','review','intentionalCitationRemovals','to']);

export function handleFor(store:Store,letter:string,target:string):string {
  return store.transaction(()=>{
    const issued=store.list('handle',{parent:target}).find(h=>h.id.startsWith(`${letter}-`));
    if(issued)return issued.id;
    const handle=shortId(store,letter);
    store.put(row('handle',handle,store.localScope,{},'',target));
    return handle;
  });
}
/** The internal ID a handle names; any other value passes unchanged. */
export function resolveHandle(store:Store,value:unknown):unknown {
  if(typeof value!=='string'||!shape.test(value))return value;
  const h=store.get(value);
  return h?.kind==='handle'?h.parent:value;
}
/** A value with every handle, at any depth, resolved to its internal ID. */
export function longIds(store:Store,value:unknown,source=false):any {
  if(Array.isArray(value))return value.map(v=>longIds(store,v,source));
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,verbatim.has(k)||source&&k==='text'?v:longIds(store,v,source)]));
  return resolveHandle(store,value);
}
/** A command's arguments with handles resolved to internal IDs: under a
 * handled name at any depth, so a structure a result hands back to pass on,
 * such as `waitForMaintenance` entries naming a `task` (#806), resolves too. */
export function resolveArguments(store:Store,args:any,key=''):any {
  if(Array.isArray(args))return args.map(v=>resolveArguments(store,v,key));
  if(args&&typeof args==='object')return Object.fromEntries(Object.entries(args).map(([k,v])=>[k,resolveArguments(store,v,k)]));
  return handled.has(key)?resolveHandle(store,args):args;
}
/** A result as an AI reads it: each long internal ID, as a value or within
 * free text, replaced by its short handle, each content digest by a `v-`
 * handle and each session record dropped. Outside results keep a source's
 * `contentSha256`, which an outside AI can compare with a local checksum. */
export function shortHandles(store:Store,value:unknown,key='',internal=false,source=false,scope=''):any {
  return renderHandles(value,(letter,target)=>{const h=handleFor(store,letter,target);return scope?`${scope}/${h}`:h;},key,internal,source);
}
/** Shared presentation walk; a receiver uses source-issued mappings, never its local store. */
export function renderHandles(value:unknown,issue:(letter:string,target:string)=>string,key='',internal=false,source=false):any {
  const kept=(v:unknown)=>!(typeof v==='string'&&session.test(v));
  if(Array.isArray(value))return value.filter(kept).map(v=>renderHandles(v,issue,key,internal,source));
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([k,v])=>verbatim.has(k)||source&&k==='text'||kept(v))
    .map(([k,v])=>[k,verbatim.has(k)||source&&k==='text'?v:renderHandles(v,issue,k,internal,source)]));
  if(typeof value!=='string')return value;
  if(contentDigest.test(value))return key==='contentSha256'&&!internal?value:issue('v',value);
  return value.replace(longId,(id,kind)=>named.has(kind)?id:kind==='ctx'?'session':issue(prefixes[kind]??'i',id))
    .replace(embeddedDigest,digest=>issue('v',digest));
}

/** Source-owned mappings accompany raw authenticated results, without rewriting them. */
export type HandleTable=Record<string,string>;
export function captureHandles(store:Store,value:unknown,internal:boolean,source:boolean,scope:string):HandleTable {
  const table:HandleTable={};
  renderHandles(value,(letter,target)=>table[target]??=`${scope}/${handleFor(store,letter,target)}`,'',internal,source);
  return table;
}
export function remoteHandles(value:unknown,table:HandleTable,scope:string,internal:boolean,source:boolean):any {
  if(!table||typeof table!=='object'||Array.isArray(table)||Object.entries(table).some(([target,handle])=>
    !/^(?:[a-z]+_(?:[a-f0-9]{32}|[a-f0-9]{64})|[a-f0-9]{64})$/.test(target)||
    typeof handle!=='string'||!handle.startsWith(scope+'/')||!shape.test(handle.slice(scope.length+1))))fail('remote_read_response');
  const targets=new Map<string,string>();
  for(const [target,handle] of Object.entries(table)){if(targets.has(handle)&&targets.get(handle)!==target)fail('remote_read_response');targets.set(handle,target);}
  return renderHandles(value,(letter,target)=>{
    const handle=Object.hasOwn(table,target)?table[target]:undefined;
    if(!handle||!handle.startsWith(`${scope}/${letter}-`))fail('remote_read_response');
    return handle;
  },'',internal,source);
}
