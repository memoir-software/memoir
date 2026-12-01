import {requireAvailable} from './availability.ts';
/** Account commands on the one `memoir` tool (#381): the observation a menu
 * or custom UI needs, with the same names, arguments, results
 * and authorization for an AI. They act on the connection's account, not on a
 * reading context: they need no context ID, open no session and grant no
 * reading credit, so a person's UI can call them with only its own token. An
 * AI passing its context ID receives exactly the same answer. Large copies
 * (current pages, readable export) are the server's separate `current_pages`
 * and `readable_export` operations on the same /v1/commands surface. */
import {dirname} from 'node:path';
import {Type} from 'typebox';
import {Check} from 'typebox/value';
import type {Engine} from './engine/core.ts';
import {editorialCommand} from './account-editorial.ts';
import {accountMonitor} from './account-monitor.ts';
import {named} from './browsing.ts';
import {MemoirError,fail,digest} from './store.ts';
import {refusalFields} from './refusals.ts';
import {freeName} from './memoir-names.ts';
import {argumentRefusal} from './memoir-tool.ts';
import {resolveHandle,resolveArguments,handleFor} from './handles.ts';
import {deliveredCitations} from './pages.ts';
import {presentResult,labelNames} from './presentation.ts';
import {messageDone} from './engine/messages.ts';
import {inboxForCredential,heldBatches,messageForAccount} from './inbox.ts';
import type {Connection} from './command-api.ts';

const text=()=>Type.String({minLength:1}),optional=Type.Optional,cursor=()=>optional(Type.Integer({minimum:0}));
const memoir=optional(Type.String({minLength:1,description:'The connection name startup uses for the memoir; omit on a one-memoir connection.'}));
/** The memoir structure and page_view inspect, by any name the connection's
 * tools give it (#742): a connection's own, its private editor memory's or a
 * door's. */
const inspected=optional(Type.String({minLength:1,maxLength:256,description:'The memoir to inspect, by its name from memoirs; omit on a one-memoir connection for its own memoir.'}));
/** Stable IDs are for a custom UI's navigation; an AI reads names. */
const ids=optional(Type.Boolean({description:'For custom UIs: stable IDs.'}));
const readingScope=optional(Type.Union([Type.Literal('mine'),Type.Literal('memoir')],{
  description:'My external AI sessions, or all local external sessions for a memoir owner.'}));
export const accountCommands=[
  {name:'memoirs',description:'List readable memoirs, their indexes and kinds, including permitted editor memory and released teaching. No context ID or reading credit. Follow next as after.',
    inputSchema:Type.Object({memoir,after:optional(Type.String({minLength:1,maxLength:256})),limit:optional(Type.Integer({minimum:1,maximum:100})),ids},{additionalProperties:false})},
  {name:'structure',description:'Bounded editable memoir tree metadata for inspection, without page bodies or reading credit. No context ID needed. Continue next as cursor with the same root and depth; use page_view for human inspection or read for AI preparation.',
    inputSchema:Type.Object({memoir:inspected,scope:readingScope,reference:optional(Type.String({minLength:1,maxLength:256})),root:optional(Type.String({minLength:1,maxLength:256})),depth:optional(Type.Integer({minimum:0,maximum:8})),limit:optional(Type.Integer({minimum:1,maximum:200})),cursor:optional(Type.String({minLength:1,maxLength:16384})),ids},{additionalProperties:false})},
  {name:'reading_sample',description:'Sample one external reading context for this account or, for an owner, this memoir. Optional page selects contexts that received it. Current active page titles and ancestry only; no reading credit.',
    inputSchema:Type.Object({memoir,scope:readingScope,page:optional(Type.String({minLength:1,maxLength:256})),ids},{additionalProperties:false})},
  {name:'page_view',description:'One editable page as Markdown with local link targets and breadcrumbs, for inspection. page is its name from structure. No context ID or reading credit; an AI must use read before relying on this page. Oversized pages require a current-pages copy.',
    inputSchema:Type.Object({memoir:inspected,page:Type.String({minLength:1,maxLength:256}),ids},{additionalProperties:false})},
  {name:'message_read',description:'Read the full text of a message addressed to this account, without marking it handled or opening its sending task. No context ID needed.',inputSchema:Type.Object({memoir,message:text(),ids},{additionalProperties:false})},
  {name:'message_done',description:'Mark a message delivered to this account as handled, once the person has seen it or it needs nothing more. Reading it is not handling it. No context ID needed.',inputSchema:Type.Object({memoir,message:text(),ids},{additionalProperties:false})},
  {name:'inbox',description:'Unprocessed messages for this account, such as the editor\'s, and its held batches: unsent material kept for this account, with each batch\'s items. No context ID needed. Follow next as after.',inputSchema:Type.Object({memoir,after:cursor(),limit:optional(Type.Integer({minimum:1,maximum:100})),ids},{additionalProperties:false})},
  {name:'held',description:'List this account\'s held batches, or on the person\'s say-so send or discard one by its ID. A repeated send returns the same batches; nothing in a discarded one is sent.',inputSchema:Type.Object({memoir,send:optional(text()),discard:optional(text()),ids},{additionalProperties:false})},
  {name:'idle_time',description:'Set the minutes without a call to this memoir before automatic sending (initially 30). The owner sets the memoir default. Use scope account for a personal override, or minutes default with scope account to follow the memoir again.',
    inputSchema:Type.Object({memoir,minutes:Type.Union([Type.Integer({minimum:1,maximum:10080}),Type.Literal('default')]),scope:optional(Type.Union([Type.Literal('memoir'),Type.Literal('account')]))},{additionalProperties:false})},
  editorialCommand,
  {name:'monitor',description:'Observe the memoir\'s sent batches with their submitter, and the memoir\'s scribe work, as the menu shows them. view open or done lists; request (a batch), task or events need id; event needs id and event. No context ID needed; no reading credit.',
    inputSchema:Type.Object({memoir,view:Type.Union(['open','done','request','task','events','event'].map(v=>Type.Literal(v))),id:optional(text()),before:cursor(),event:cursor(),offset:cursor(),raw:optional(Type.Boolean()),ids},{additionalProperties:false})},
];
export const accountCommandNames=accountCommands.map(c=>c.name);
const refusal=(error:string,message:string)=>({isError:true,content:[{type:'text' as const,text:JSON.stringify({error,message})}]});
/** The account credential the call names: the connection's, by default or by its name. */
function accountCredential(connection:Connection,name:string|undefined){
  return name===undefined||name===connection.name?connection.credential:undefined;
}
type Named={credential:string;memoir:string};
/** The names this connection's tools give memoirs (#742), each with the
 * credential that reaches it, as a fresh context's startup issues them: the
 * connection's name first, then the memoirs it reads, a taken one prefixed
 * with the connection name as door names are (connection-bridge.ts). */
function connectionNames(engine:Engine,c:Connection){
  const names=new Map<string,Named>();
  try{names.set(c.name,{credential:c.credential,memoir:engine.store.get(account(engine,c.credential))!.memoir});}catch{}
  let own:Map<string,string>|undefined;try{own=engine.memoirNamesForAccount(c.credential,c.name);}catch{}
  for(const [name,memoir] of own??[])if(names.get(name)?.memoir!==memoir)names.set(freeName(n=>names.has(n),c.name,name),{credential:c.credential,memoir});
  return names;
}
/** The active account a credential names. */
function account(engine:Engine,credential:string){
  const c=engine.store.get(digest(credential)),a=c?.kind==='credential'&&c.state==='active'?engine.store.get(c.data.account):undefined;
  if(a?.kind!=='account'||a.state!=='active')fail('unavailable');
  return a.id;
}
export function runAccountCommand(engine:Engine,access:Connection,name:string,args:any){
  const definition=accountCommands.find(c=>c.name===name);
  // The same refusal as every other command: the faults by name, the schema and its teaching.
  if(!definition||!Check(definition.inputSchema,args))return argumentRefusal(name,definition??{inputSchema:{}},args);
  // A UI navigating by IDs costs no naming.
  let names:Map<string,Named>|undefined,labels:Map<string,string>|undefined;
  const connection=()=>names??=connectionNames(engine,access);
  const label=(memoir:string)=>(labels??=new Map([...connection()].reverse().map(([n,r])=>[r.memoir,n]))).get(memoir)??null;
  // An AI reads these answers as every other tool's (decided 2026-10-26):
  // pages and memoirs by name, every other record by its short handle.
  // ids:true keeps the stable IDs a custom UI stores.
  const answer=(result:unknown,home?:string)=>({content:[{type:'text' as const,text:JSON.stringify(
    (args as any).ids===true?result:presentResult(engine.store,result,labelNames(engine.store,label,home),false))}]});
  // structure and page_view name the memoir they inspect: a connection's
  // name reaches its own memoir with its credential, any other name the
  // memoir it names through the connection that issued it.
  const byName=(name==='structure'||name==='page_view')&&args.memoir!==undefined&&!accountCredential(access,args.memoir);
  const target=byName?connection().get(args.memoir!):undefined;
  if(byName&&!target)return refusal('memoir_unavailable','No memoir of this connection has that name; memoirs lists them. Nothing was done.');
  const credential=target?.credential??accountCredential(access,args.memoir);
  if(!credential)return refusal('memoir_unavailable',`This connection's memoir is ${access.name}; name it or omit memoir. Nothing was done.`);
  // Arguments take a handle an AI read, or the long ID an app stored.
  const {memoir:_selected,...rest}=resolveArguments(engine.store,args);
  try{
    if(name!=='monitor')requireAvailable(engine.store,engine.accountCredential(credential).memoir);
    const {ids,...query}=rest;
    // Without ids, the views an AI reads name pages, and memoirs as the
    // connection's other commands do, read in one snapshot. No memoir title
    // is looked up. An AI pages memoirs by the name next gives.
    if(name==='memoirs'&&ids!==true&&query.after!==undefined)query.after=connection().get(query.after)?.memoir??query.after;
    if(['memoirs','structure','page_view','reading_sample'].includes(name)){
      const viewed:any=engine.store.snapshot(()=>{
        const view=named(engine.store,label);
        // A UI's catalog names each memoir as structure and page_view take it, beside its ID.
        if(name==='reading_sample'){
          const result=engine.readingSampleForAccount(credential,query);
          return ids===true?result:view.readingSample(result);
        }
        return name==='memoirs'?(v=>ids===true?{...v,items:v.items.map(i=>({...i,name:label(i.id)}))}:view.memoirs(v))(engine.memoirsForAccount(credential,query))
          :name==='structure'?(v=>ids===true?v:view.structure(v))(engine.structureForAccount(credential,query,target?.memoir))
          :(v=>ids===true?v:view.pageView(v))(engine.pageViewForAccount(credential,query.page,target?.memoir));
      });
      // Footnote definitions cite sources by handle, as a worker reads them (#867).
      if(name==='page_view'&&ids!==true)viewed.markdown=deliveredCitations(viewed.markdown,source=>handleFor(engine.store,'s',source));
      return {content:[{type:'text' as const,text:JSON.stringify(viewed)}]};
    }
    // A private page presented by name includes its catalog prefix. Restrict
    // name resolution to that exact catalog entry, then let editorial_view
    // independently authorize its ID in the current account snapshot.
    if(name==='editorial_view'&&ids!==true&&typeof query.page==='string'&&query.page.includes(':')){
      const split=query.page.indexOf(':'),scope=connection().get(query.page.slice(0,split));
      if(!scope)fail('unavailable');
      const match=engine.store.db.prepare("SELECT id FROM records WHERE kind='page' AND state='active' AND memoir=? AND json_extract(data,'$.name')=?")
        .get(scope.memoir,query.page.slice(split+1));
      if(!match)fail('unavailable');
      query.page=match.id;
    }
    const home=engine.store.get(account(engine,credential))!.memoir;
    return answer(name==='message_read'?messageForAccount(engine.store,account(engine,credential),home,query.message)
      :name==='message_done'?messageDone(engine,account(engine,credential),query.message)
      :name==='inbox'?inboxForCredential(engine.store,credential,query.after,query.limit)
      :name==='held'?(query.send!==undefined&&query.discard!==undefined?fail('held_option')
        :query.send!==undefined?engine.unsent.heldSend(credential,query.send):query.discard!==undefined?engine.unsent.heldDiscard(credential,query.discard)
        :heldBatches(engine.store,account(engine,credential)))
      :name==='editorial_view'?engine.editorialViewForAccount(credential,query)
      :name==='idle_time'?engine.unsent.setIdleTime(credential,query)
      // A task or launch the AI's tools showed by handle.
      :accountMonitor(engine,credential,{...query,...(query.id===undefined?{}:{id:resolveHandle(engine.store,query.id)})},dirname(engine.databasePath)),home);
  }catch(error){
    if(!(error instanceof MemoirError))throw error;
    if(['stale_cursor','invalid_cursor','page_too_large'].includes(error.code))return refusal(error.code,
      error.code==='stale_cursor'?'The memoir changed. Restart structure without cursor; discard earlier slices.'
      :error.code==='invalid_cursor'?'This cursor does not match the requested tree. Restart structure without cursor.'
      :'This page exceeds the inspection bound. Use the current_pages operation for a copy. No reading credit was granted.');
    if(error.code==='editorial_arguments')return refusal('invalid_arguments','Specify a page for rules or issues, an issue for issue, or a task for run.');
    // A held batch that cannot be sent says why; nothing else is disclosed.
    if(['bulk_import_unsupported','nothing_unsent','idle_time','held_option'].includes(error.code)||name==='idle_time'&&error.code==='owner_required')return {isError:true,content:[{type:'text' as const,text:JSON.stringify(refusalFields(error.code,error.message))}]};
    return refusal(error.code==='monitor_query'?'invalid_arguments':'unavailable',error.code==='monitor_query'
      ?'This view needs id (and event for view event). Nothing was done.'
      :'Not available to this account. Nothing was done.');
  }
}
