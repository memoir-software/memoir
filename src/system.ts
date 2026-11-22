import {replaceWikiLinks,wikiLinks} from './wiki-links.ts';
import {renderPage,contentRevision,type Page} from './pages.ts';
import { readFileSync,readdirSync } from 'node:fs';
import { parse } from 'yaml';
import { fail,digest } from './store.ts';
/** A passage some readers receive differently: contexts its readers cover get
 * `with` in place of the exact `replace` passage; everyone else gets the
 * authored body (#701). */
export interface SystemView {readers:string[];replace:string;with:string}
export interface SystemPage {name:string;title:string;body:string;parent:string|null;requires?:string[];readers?:string[];views?:SystemView[]}
/** Who a system page is for. Each group names the reading contexts it covers;
 * an owner's outside context is also external. A page without readers has its
 * parent's, and a parentless page is for everyone. Views choose what find
 * offers; they are relevance, never secrecy (#582). */
export const readerGroups:Record<string,{name:string;contexts:string[]}>={
  external:{name:'outside assistants',contexts:['external','owner']},owner:{name:'memoir owners',contexts:['owner']},
  scribe:{name:'ordinary scribes',contexts:['report']},report:{name:'ordinary scribes',contexts:['report']},
  editor:{name:'editors',contexts:['editor']},reviewer:{name:'reviewers',contexts:['reviewer']}};
const contexts=[...new Set(Object.values(readerGroups).flatMap(g=>g.contexts))];
/** The reading-context kind of a role, and whether its account owns the memoir. */
export const readerContext=(role:string,owner:boolean)=>role==='external'&&owner?'owner':role;
/** Effective groups per page name; absent means everyone. */
export function systemReaders(pages:SystemPage[]) {
  const byName=new Map(pages.map(p=>[p.name,p])),result=new Map<string,string[]|undefined>();
  const resolve=(name:string,seen=new Set<string>()):string[]|undefined=>{
    if(result.has(name))return result.get(name);
    const p=byName.get(name);if(!p||seen.has(name))return undefined;seen.add(name);
    const readers=p.readers??(p.parent?resolve(p.parent,seen):undefined);
    result.set(name,readers);return readers;
  };
  for(const p of pages)resolve(p.name);
  return result;
}
/** The contexts a page's groups cover; undefined groups cover all. */
export const readerContexts=(groups?:string[])=>new Set(groups?groups.flatMap(g=>readerGroups[g]?.contexts??[]):contexts);
/** One plain line for an explicit read outside the reader's view. */
export const readersNote=(groups:string[])=>{
  const names=groups.map(g=>readerGroups[g].name);
  return `This page is for ${names.length>1?`${names.slice(0,-1).join(', ')} and ${names.at(-1)}`:names[0]}. You are not one of them, so their commands will be refused here.`;
};
/** An outside assistant can use several connections with different permission.
 * Keep applicability identical across its external and owner teaching views;
 * neither rendering selection nor reading the page supplies authority. */
export const ownerApplicability=(groups:string[])=>
  `Owner guidance applies on connections with owner permission.${groups.includes('editor')?' Editor instructions apply in an assigned editor task.':''}`;
/** A system page's body as one reading context receives it. */
export const systemBody=(body:string,views:SystemView[]|undefined,context:string)=>
  (views??[]).reduce((text,v)=>readerContexts(v.readers).has(context)?text.replace(v.replace,()=>v.with):text,body);
const validReaders=(readers:unknown)=>Array.isArray(readers)&&readers.length>0&&readers.every(g=>Object.hasOwn(readerGroups,g))&&new Set(readers).size===readers.length;
export const SYSTEM_PAGE_LIMIT=4000;
/** Count Unicode code points in the larger delivered Markdown presentation:
 * authored title/body (including citations and code) or qualified external
 * title/links. Whitespace and Markdown syntax count; YAML and result envelopes
 * are transport metadata. Ordinary-memory proseLength is deliberately separate. */
export function systemVisibleCharacters(p:Pick<Page,'name'|'title'|'body'>) {
  const authored=`# ${p.title}\n\n${p.body}\n`;
  const body=replaceWikiLinks(p.body,(text,arrow,raw)=>raw.startsWith('sys_')?`${arrow??''}[[system:${raw.slice(4)}]]`:text);
  const named=renderPage({...p,title:`system / ${p.name}`,body} as Page,true);
  return Math.max([...authored].length,[...named].length);
}
/** Validate author input before creating identities or any durable records. */
export function validateSystemPages(pages:SystemPage[]) {
  if(!Array.isArray(pages)||!pages.length)fail('system_metadata');
  const names=new Set<string>();
  for(const p of pages){
    if(!p||typeof p.name!=='string'||!/^[a-z][a-z0-9-]*$/.test(p.name)||
      typeof p.title!=='string'||!p.title.trim()||typeof p.body!=='string'||!p.body.trim()||
      (p.parent!==null&&(typeof p.parent!=='string'||!/^[a-z][a-z0-9-]*$/.test(p.parent)))||
      (p.requires!==undefined&&(!Array.isArray(p.requires)||p.requires.some(r=>typeof r!=='string'||!/^[a-z][a-z0-9-]*$/.test(r))||new Set(p.requires).size!==p.requires.length))||
      (p.readers!==undefined&&!validReaders(p.readers))||
      (p.views!==undefined&&(!Array.isArray(p.views)||p.views.some(v=>!v||!validReaders(v.readers)||typeof v.replace!=='string'||!v.replace.trim()||
        typeof v.with!=='string'||!v.with.trim()||p.body.split(v.replace).length!==2))))fail('system_metadata');
    if(names.has(p.name))fail('system_duplicate_name',p.name);names.add(p.name);
    for(const body of [p.body,...(p.views??[]).map(v=>p.body.replace(v.replace,()=>v.with))]){
      const characters=systemVisibleCharacters({...p,body});
      if(characters>SYSTEM_PAGE_LIMIT)fail('system_page_size',{page:`sys_${p.name}`,characters,limit:SYSTEM_PAGE_LIMIT});
    }
  }
  const index=pages.find(p=>p.name==='index');
  if(!index||index.parent!==null||index.readers)fail('system_index');
  for(const p of pages){
    for(const dependency of [p.parent,...(p.requires??[])])
      if(dependency&&!names.has(dependency))fail('requirement_target',{page:`sys_${p.name}`,target:`sys_${dependency}`});
    for(const link of wikiLinks([p.body,...(p.views??[]).map(v=>v.with)].join('\n\n')))
      if(!link[2].startsWith('sys_')||!names.has(link[2].slice(4)))fail('link_target',{page:`sys_${p.name}`,target:link[2]});
  }
  // Fixed preparation is a DAG. Check it before either native installation
  // or an offline update builds its candidate; no Engine or database is needed.
  const byName=new Map(pages.map(p=>[p.name,p])),done=new Set<string>(),active=new Set<string>();
  const visit=(name:string)=>{
    if(active.has(name))fail('preparation_cycle');
    if(done.has(name))return;
    active.add(name);const page=byName.get(name)!;
    for(const dependency of [page.parent,...page.requires??[]])if(dependency)visit(dependency);
    active.delete(name);done.add(name);
  };
  for(const page of pages)visit(page.name);
  // A child is for no one its parent is not for, and everyone who reads a
  // page must be able to read its preparation.
  const readers=systemReaders(pages),covers=(target:string,page:string)=>{
    const outer=readerContexts(readers.get(target));return [...readerContexts(readers.get(page))].every(c=>outer.has(c));};
  for(const p of pages){
    if(p.parent&&!covers(p.parent,p.name))fail('system_readers',{page:`sys_${p.name}`,parent:`sys_${p.parent}`});
    for(const r of p.requires??[])if(!covers(r,p.name))fail('system_readers',{page:`sys_${p.name}`,requires:`sys_${r}`});
  }
}
/** Pure release projection shared by native installation and offline update.
 * Timestamps and durable history belong to the operation that installs it. */
export function systemCorpus(pages:SystemPage[]) {
  validateSystemPages(pages);
  const fingerprint=digest(JSON.stringify(pages));
  return {fingerprint,system:{name:'System',index:'sys_index',kind:'system',budget:'system',epoch:0,fingerprint,readers:installedReaders(pages),views:installedViews(pages)},
    pages:pages.map(p=>{
      const page={id:`sys_${p.name}`,memoir:'system',title:p.title,name:p.name,body:p.body,parent:p.parent?`sys_${p.parent}`:null,requires:(p.requires??[]).map(x=>`sys_${x}`),links:wikiLinks(p.body).map(link=>({target:link[2],door:true}))};
      return {...page,revision:contentRevision(page)};
    })};
}
/** Effective readers and reader-specific passages retained by system identity. */
export const installedReaders=(pages:SystemPage[])=>Object.fromEntries([...systemReaders(pages)].filter(([,g])=>g).map(([name,g])=>[`sys_${name}`,g]));
export const installedViews=(pages:SystemPage[])=>Object.fromEntries(pages.filter(p=>p.views?.length).map(p=>[`sys_${p.name}`,p.views]));

export function loadSystem(directory=new URL('../instructions/',import.meta.url)) {
 return readdirSync(directory).filter(f=>f.endsWith('.md')).sort().map(file=>{
  const text=readFileSync(new URL(file,directory),'utf8');
  const match=/^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);if(!match)fail('system_format',file);
  const meta=parse(match[1]);if(!meta||typeof meta.name!=='string'||typeof meta.title!=='string')fail('system_metadata',file);
  const body=match[2].replace(/^# [^\n]+\n+/,'').trim();
  const links=(text:string)=>replaceWikiLinks(text,(text,arrow,raw)=>/^[a-z][a-z0-9-]*$/.test(raw)?`${arrow??''}[[sys_${raw}]]`:text);
  const views=Array.isArray(meta.views)?meta.views.map((v:any)=>({...v,replace:typeof v?.replace==='string'?links(v.replace):v?.replace,with:typeof v?.with==='string'?links(v.with):v?.with})):meta.views;
  return {name:meta.name,title:meta.title,parent:meta.parent??null,requires:meta.requires??[],...(meta.readers?{readers:meta.readers}:{}),...(views!==undefined?{views}:{}),body:links(body)};
 });
}
