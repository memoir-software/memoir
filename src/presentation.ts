/** The one boundary through which every AI-facing result passes (Seb M.,
 * 2026-10-26): AIs name pages and memoirs as people do, by name. Internal
 * page (`p_…`) and memoir (`m_…`) IDs exist only for the system to track
 * them through renames. Every transport, the runner, the outside bridge and
 * the account commands, presents results here; stored records, page bodies and sources never
 * change. Every other long internal ID becomes a short handle and a session
 * record is dropped (handles.ts), so no AI carries a long ID. */
import type {Engine} from './engine/core.ts';
import type {Page} from './pages.ts';
import {fail,type Store} from './store.ts';
import {shortHandles} from './handles.ts';
type Session=ReturnType<Engine['session']>;

const longPageId=/\bp_[0-9a-f]{32}\b/;
const longMemoirId=/\bm_[0-9a-f]{32}\b/;
const embedded=/(\[\[)?\b(p_[0-9a-f]{32})\b(\]\])?|\b(m_[0-9a-f]{32})\b/g;
/** Exact content is never rewritten: page markdown, which draft_edit must
 * match, and source content, which is evidence; a source tool's `text` is
 * source content too. */
const verbatim=new Set(['content','markdown','quote','preceding','following','excerpt','beforeMarkdown','afterMarkdown']);
/** Arguments that are free text, not page or memoir references. */
const freeText=new Set([...verbatim,'text']);

/** How one reader names pages and memoirs: undefined for a page or memoir it
 * cannot use, which is then shown as unavailable. */
export interface Names {page(id:string):string|undefined;memoir(id:string):string|undefined;}

/** A reader's names. A worker names pages as its tools take them: by name in
 * its own memoir, otherwise memoir-name:page-name. An outside reader passes
 * its memoir `labels` and the memoir its call named (`home`). `reader` is a
 * session token or the session itself. */
export function readerNames(e:Engine,reader:string|Session,labels?:Record<string,string>,home?:string):Names {
  // Opened on first use: most results name no ID.
  let opened=typeof reader==='string'?undefined:reader;
  const session=()=>opened??=e.session(reader as string,false);
  const memoir=(id:string)=>{
    const s=session();if(!e.allowed(s,id))return undefined;if(s.data.role==='external')return labels?.[id];
    const label=e.memoirLabel(s.memoir,id);return label===id?undefined:label;
  };
  return {memoir,page:id=>{
    const s=session(),record=e.store.get<Page>(id);
    // A page that exists only as a draft is named by that draft.
    const p=record?.kind==='page'?record.data:e.store.list<Page>('draft',{parent:id}).at(-1)?.data;
    if(!p||!e.allowed(s,p.memoir))return undefined;
    if(p.memoir===(home??s.memoir))return p.name;
    const label=memoir(p.memoir);return label&&`${label}:${p.name}`;
  }};
}
/** A connection's names, for account commands, which have no session: each
 * memoir by its `label` name, and a page by name in `home`, otherwise
 * memoir-name:page-name. A memoir the connection does not name is not one
 * it uses. */
export function labelNames(store:Store,label:(memoir:string)=>string|null,home?:string):Names {
  const memoir=(id:string)=>label(id)??undefined;
  return {memoir,page:id=>{
    const record=store.get<Page>(id),p=record?.kind==='page'?record.data:undefined;
    if(!p)return undefined;
    if(p.memoir===home)return p.name;
    const named=memoir(p.memoir);return named&&`${named}:${p.name}`;
  }};
}
const pageShown=(names:Names,id:string)=>names.page(id)??'Unavailable page';
const memoirShown=(names:Names,id:string)=>names.memoir(id)??'Unavailable memoir';
/** Free text with each embedded page ID as a [[link]] and each memoir ID by name. */
export function presentText(text:string,names:Names):string {
  return text.replace(embedded,(_all,_open,page,_close,memoir)=>page?`[[${pageShown(names,page)}]]`:memoirShown(names,memoir));
}
/** A result as an AI receives it. A value that is a page or memoir ID becomes
 * its name; `id` naming a page becomes `page`, or is dropped beside one.
 * `source` keeps a source tool's `text` exact. */
export function present(value:unknown,names:Names,key='',source=false):any {
  if(Array.isArray(value))return value.map(v=>present(v,names,key,source));
  if(value&&typeof value==='object'){
    const page=(k:string,v:unknown)=>k==='id'&&typeof v==='string'&&(exactPage(v)||systemPage.test(v));
    const entries=Object.entries(value).filter(([k,v])=>k!=='doorBindings'&&!(page(k,v)&&'page' in value));
    return Object.fromEntries(entries.map(([k,v])=>[page(k,v)?'page':exactPage(k)?pageShown(names,k):k,present(v,names,k,source)]));
  }
  if(typeof value!=='string'||verbatim.has(key)||source&&key==='text')return value;
  if(exactPage(value))return pageShown(names,value);
  if(exactMemoir(value))return memoirShown(names,value);
  return presentText(value,names);
}
/** A whole result as an AI receives it: short handles, then names.
 * Internal workers' results also shorten source checksums; `source` keeps
 * a source tool's `text` exact. */
export function presentResult(store:Store,value:unknown,names:Names,internal:boolean,source=false,scope=''):any {
  return present(shortHandles(store,value,'',internal,source,scope),names,'',source);
}
/** System teaching, which workers name by its `sys_` name. */
const systemPage=/^sys_[a-z0-9-]+$/;
const exactPage=(value:string)=>value.length===34&&longPageId.test(value);
const exactMemoir=(value:string)=>value.length===34&&longMemoirId.test(value);
/** Refuse a page or memoir ID an AI passes as an argument, naming the name
 * to use instead. Free text is not a reference. */
export function refuseIdArguments(args:unknown,names:Names,key=''):void {
  if(Array.isArray(args)){for(const v of args)refuseIdArguments(v,names,key);return;}
  if(args&&typeof args==='object'){for(const [k,v] of Object.entries(args))refuseIdArguments(v,names,k);return;}
  if(typeof args!=='string'||freeText.has(key))return;
  const page=/^(?:\[\[)?(?:[^:\]]+:)?(p_[0-9a-f]{32})(?:\]\])?$/.exec(args.trim())?.[1],memoir=/^m_[0-9a-f]{32}$/.exec(args.trim())?.[0];
  if(page)fail('page_name_required',{argument:key,message:names.page(page)
    ?`Pages are named by name, not by internal ID: pass "${names.page(page)}". Nothing was done.`
    :'Pages are named by name, not by internal ID, and this one names no page you can use. Nothing was done.'});
  if(memoir)fail('memoir_name_required',{argument:key,message:names.memoir(memoir)
    ?`Memoirs are named by name, not by internal ID: pass "${names.memoir(memoir)}". Nothing was done.`
    :'Memoirs are named by name, not by internal ID, and this one names no memoir you can use. Nothing was done.'});
}
/** Refuse draft text that names a page or memoir by internal ID, in a link
 * or bare, naming each name to write instead. */
export function refuseIdsInDraft(text:string,names:Names):void {
  const found=[...new Set([...text.matchAll(embedded)].map(m=>m[2]??m[4]))];
  if(!found.length)return;
  const shown=found.map(id=>id.startsWith('p_')?`[[${pageShown(names,id)}]]`:memoirShown(names,id));
  fail('page_name_required',{message:`Write page and memoir names, not internal IDs: replace each with ${shown.join(', ')}, in order. Nothing was saved.`});
}

/** Authenticated source naming knowledge travels beside raw protocol metadata.
 * Receivers validate identities first, then use this table with the same presenter.
 * Source page/evidence text is never part of this table and stays exact. */
export interface NameTable {pages:Record<string,string>;memoirs:Record<string,string>;}
export function captureNames(value:unknown,names:Names,source=false):NameTable {
  const table:NameTable={pages:{},memoirs:{}};
  present(value,{page:id=>{const name=names.page(id);if(name)table.pages[id]=name;return name;},
    memoir:id=>{const name=names.memoir(id);if(name)table.memoirs[id]=name;return name;}},'',source);
  return table;
}
export function tableNames(table:NameTable):Names {
  if(!table||Object.keys(table).sort().join()!=='memoirs,pages'||
    [table.pages,table.memoirs].some(v=>!v||typeof v!=='object'||Array.isArray(v))||
    Object.entries(table.pages).some(([id,name])=>!exactPage(id)||typeof name!=='string'||!name)||
    Object.entries(table.memoirs).some(([id,name])=>!exactMemoir(id)||typeof name!=='string'||!name))fail('remote_read_response');
  return {page:id=>Object.hasOwn(table.pages,id)?table.pages[id]:undefined,memoir:id=>Object.hasOwn(table.memoirs,id)?table.memoirs[id]:undefined};
}
