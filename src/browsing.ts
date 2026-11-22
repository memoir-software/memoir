/** Bounded account inspection. Structure queries project metadata only; no
 * prose graph, page body, reading context, credit, or write transaction is created. */
import {fail,type Store} from './store.ts';
import type {Page} from './pages.ts';
import type {readingSample} from './reading-sample.ts';
import {wikiLinks} from './wiki-links.ts';
import {readership,type ReadingAudience,type ReadingScope} from './readership.ts';
import {logicalBytes,resolveJson} from './content.ts';

export interface StructureQuery {scope?:ReadingScope;reference?:string;root?:string;depth?:number;limit?:number;cursor?:string;}
export interface BrowseNode {id:string;name:string;title:string;parent:string|null;revision:string;updated:string;childCount:number;descendantCount:number;nameTruncated:boolean;titleTruncated:boolean;}
type Cursor={memoir:string;root:string;revision:number;depth:number;offset:number};
const fields=`p.id, substr(json_extract(p.data,'$.name'),1,1024) AS name,
  substr(json_extract(p.data,'$.title'),1,1024) AS title,
  length(json_extract(p.data,'$.name'))>1024 AS nameTruncated,
  length(json_extract(p.data,'$.title'))>1024 AS titleTruncated,
  json_extract(p.data,'$.parent') AS parent,json_extract(p.data,'$.revision') AS revision,
  json_extract(p.data,'$.updated') AS updated`;
/** The existing partial expression index contains exactly this topology. No
 * body or other page JSON crosses into JavaScript. Exact subtree counts cost
 * O(active pages) metadata per call; they are not a constant-work promise. */
export function topology(store:Store,memoir:string){
  const rows=store.db.prepare(`SELECT id,json_extract(data,'$.parent') AS parent FROM records INDEXED BY records_page_parent
    WHERE kind='page' AND state='active' AND memoir=? ORDER BY id`).all(memoir);
  const children=new Map<string,string[]>(),parents=new Map<string,string|null>(),counts=new Map<string,number>();
  for(const r of rows){const id=String(r.id),parent=r.parent===null?null:String(r.parent);parents.set(id,parent);counts.set(id,0);
    if(parent){if(!children.has(parent))children.set(parent,[]);children.get(parent)!.push(id);}}
  const remaining=new Map([...parents.keys()].map(id=>[id,children.get(id)?.length??0]));
  const ready=[...remaining].filter(([,n])=>n===0).map(([id])=>id);
  for(let i=0;i<ready.length;i++){const id=ready[i],parent=parents.get(id);if(parent&&counts.has(parent)){
    counts.set(parent,counts.get(parent)!+counts.get(id)!+1);remaining.set(parent,remaining.get(parent)!-1);
    if(remaining.get(parent)===0)ready.push(parent);}}
  if(ready.length!==parents.size)fail('unavailable');
  return {children,counts};
}
function metadata(store:Store,memoir:string,tree:ReturnType<typeof topology>){
  const byId=store.db.prepare(`SELECT ${fields} FROM records p WHERE p.id=? AND p.memoir=? AND p.kind='page' AND p.state='active'`);
  return {get:(id:string):BrowseNode|undefined=>{const r=byId.get(id,memoir);return r?{...r,
    nameTruncated:!!r.nameTruncated,titleTruncated:!!r.titleTruncated,
    childCount:tree.children.get(id)?.length??0,descendantCount:tree.counts.get(id)??0} as BrowseNode:undefined;}};
}
function base(store:Store,memoir:string,allowed:(memoir:string)=>boolean){
  if(!allowed(memoir))fail('unavailable');
  const memory=store.get(memoir);
  if(memory?.kind!=='memoir'||memory.state!=='active'||!['ordinary','editor'].includes(memory.data.kind))fail('unavailable');
  return {memoir:{id:memoir,name:String(memory.data.name).slice(0,1024),index:memory.data.index as string},
    contentRevision:Number(store.db.prepare('SELECT MAX(seq) AS revision FROM history_order WHERE memoir=?').get(memoir)!.revision??0)};
}
function breadcrumbs(meta:ReturnType<typeof metadata>,page:BrowseNode){
  const path:BrowseNode[]=[],seen=new Set([page.id]);let parent=page.parent;
  while(parent&&path.length<64){
    if(seen.has(parent))fail('unavailable');seen.add(parent);
    const node=meta.get(parent);if(!node)fail('unavailable');path.push(node);parent=node.parent;
  }
  return {breadcrumbs:path.reverse(),breadcrumbsTruncated:parent!==null};
}
function cursorValue(value:string):Cursor{
  try{
    const c=JSON.parse(Buffer.from(value,'base64url').toString());
    if(!c||typeof c.memoir!=='string'||typeof c.root!=='string'||!Number.isSafeInteger(c.revision)||!Number.isSafeInteger(c.depth)||c.depth<0||c.depth>8||
      !Number.isSafeInteger(c.offset)||c.offset<1)fail('invalid_cursor');
    return c;
  }catch{fail('invalid_cursor');}
}
/** A page argument: its stable ID, or its name in this memoir as an AI reads it. */
export function pageArgument(store:Store,memoir:string,page:string){
  if(store.db.prepare("SELECT 1 FROM records WHERE id=? AND kind='page' AND memoir=? AND state='active'").get(page,memoir))return page;
  const named=store.db.prepare("SELECT id FROM records WHERE kind='page' AND memoir=? AND state='active' AND json_extract(data,'$.name')=?").get(memoir,page);
  return named?String(named.id):page;
}
export function structure(store:Store,memoir:string,allowed:(memoir:string)=>boolean,q:StructureQuery){
  const info=base(store,memoir,allowed),depth=q.depth??2,limit=q.limit??120;
  if(!Number.isInteger(depth)||depth<0||depth>8||!Number.isInteger(limit)||limit<1||limit>200||
    (q.cursor!==undefined&&(typeof q.cursor!=='string'||q.cursor.length>16384)))fail('invalid_cursor');
  const rootId=q.root===undefined?info.memoir.index:pageArgument(store,memoir,q.root);
  let offset=0;
  if(q.cursor){
    const c=cursorValue(q.cursor);
    if(c.memoir!==memoir||c.root!==rootId||c.depth!==depth)fail('invalid_cursor');
    if(c.revision!==info.contentRevision)fail('stale_cursor');
    offset=c.offset;
  }
  const tree=topology(store,memoir),meta=metadata(store,memoir,tree);
  const root=meta.get(rootId);if(!root)fail('unavailable');
  // Breadth first: show the whole upper level before any deeper branch can
  // consume the budget. Siblings use stable ID order, independent of renames.
  const queue=[{id:root.id,depth:0}];
  const nodes:(BrowseNode&{depth:number})[]=[];
  let seen=0;
  for(;seen<queue.length&&nodes.length<limit;seen++){
    const entry=queue[seen];
    if(entry.depth<depth)for(const id of tree.children.get(entry.id)??[])queue.push({id,depth:entry.depth+1});
    if(seen>=offset){const node=meta.get(entry.id);if(!node)fail('unavailable');nodes.push({...node,depth:entry.depth});}
  }
  if(offset>=queue.length)fail('invalid_cursor');
  const more=seen<queue.length;
  return {...info,format:'memoir-structure-1' as const,root,...breadcrumbs(meta,root),nodes,
    truncated:{nodeBudget:more,depth:nodes.some(n=>n.depth===depth&&n.childCount>0)},
    next:more?Buffer.from(JSON.stringify({memoir,root:root.id,revision:info.contentRevision,depth,offset:seen} satisfies Cursor)).toString('base64url'):null};
}

export function pageView(store:Store,memoir:string,allowed:(memoir:string)=>boolean,requested:string){
  const id=pageArgument(store,memoir,requested),info=base(store,memoir,allowed),meta=metadata(store,memoir,topology(store,memoir)),page=meta.get(id);if(!page)fail('unavailable');
  // Check stored size in SQLite before materializing even this one page. The
  // full-copy route remains available for exceptional oversized pages.
  const raw=store.db.prepare(`SELECT data,refs FROM records WHERE id=? AND memoir=? AND kind='page' AND state='active'`).get(id,memoir)!;
  if(logicalBytes(store.db,raw)>2000000)fail('page_too_large');
  const p=resolveJson(store.db,raw) as Page,heading=`# ${p.title}\n\n`,markdown=heading+p.body+'\n';
  if(markdown.length>262144||p.links.length>1000)fail('page_too_large');
  // A page in another memoir is described only when this account may read that
  // memoir, exactly as its own structure call would; otherwise it stays null.
  const foreignPage=store.db.prepare(`SELECT p.id,p.memoir,substr(json_extract(p.data,'$.name'),1,1024) AS name,
    substr(json_extract(p.data,'$.title'),1,1024) AS title,substr(json_extract(m.data,'$.name'),1,1024) AS memoirName
    FROM records p JOIN records m ON m.id=p.memoir AND m.kind='memoir' AND m.state='active'
    WHERE p.id=? AND p.kind='page' AND p.state='active'`);
  type Target={id:string;name:string;title:string;memoir?:{id:string;name:string}}|null;
  const targets=new Map<string,Target>();
  const resolve=(id:string):Target=>{
    const local=meta.get(id);if(local)return {id:local.id,name:local.name,title:local.title};
    const r=foreignPage.get(id);
    return r&&r.memoir!==memoir&&allowed(String(r.memoir))?{id:String(r.id),name:String(r.name),title:String(r.title),
      memoir:{id:String(r.memoir),name:String(r.memoirName)}}:null;
  };
  const links=wikiLinks(p.body,p.links.length).map(m=>{
    const id=p.links[m.binding]?.target;
    if(id&&!targets.has(id))targets.set(id,resolve(id));
    return {start:heading.length+m.index,end:heading.length+m.index+m[0].length,text:m[0],door:!!m[1],target:id?targets.get(id)!:null};
  });
  if(links.length>1000)fail('page_too_large');
  return {...info,format:'memoir-page-view-1' as const,page,markdown,...breadcrumbs(meta,page),links,citations:citations(store,memoir,allowed,p.body)};
}
/** Each footnote definition's retained source as a reader would name it: its
 * description and capture time, never its content. Same audience rule as links. */
function citations(store:Store,memoir:string,allowed:(memoir:string)=>boolean,body:string){
  const source=store.db.prepare(`SELECT memoir,substr(json_extract(data,'$.description'),1,1024) AS title,
    json_extract(data,'$.captured') AS captured FROM records WHERE id=? AND kind='source' AND state='active'`);
  type Cited={id:string;title:string;captured:string|null}|null;
  const seen=new Map<string,Cited>(),result:{label:string;source:Cited}[]=[];
  for(const m of body.matchAll(/^\[\^([^\]]+)\]:[ \t]+(s_[a-zA-Z0-9_-]+)/gm)){
    const id=m[2];
    if(!seen.has(id)){const r=source.get(id);seen.set(id,r&&(r.memoir===memoir||allowed(String(r.memoir)))?
      {id,title:String(r.title??''),captured:r.captured==null?null:String(r.captured)}:null);}
    result.push({label:m[1],source:seen.get(id)!});
  }
  return result;
}

/** Aggregate for the authorized population. Never expose readers,
 * internal work, foreign interests, or raw events through the human browser. */
export function structureReadActivity(store:Store,memoir:string,view:ReturnType<typeof structure>,audience:ReadingAudience|null,now:string,reference=view.root.id){
  reference=pageArgument(store,memoir,reference);
  if(!store.db.prepare("SELECT 1 FROM records WHERE id=? AND kind='page' AND memoir=? AND state='active'").get(reference,memoir))fail('unavailable');
  const result=audience?readership(store,memoir,[view.root.id,...view.nodes.map(n=>n.id)],reference,now,audience):null;
  const attach=(node:BrowseNode)=>({...node,readership:result?.pages.get(node.id)??null});
  return {...view,root:attach(view.root),nodes:view.nodes.map(n=>({...attach(n),depth:n.depth})),readActivity:result&&audience?{...result.activity,scope:audience.scope}:null};
}

/** What an AI reads of these views: pages by name and memoirs by the names
 * its connection gives them (`label`), without the stable IDs and revisions a
 * custom UI navigates by (`ids:true` keeps them). */
export function named(store:Store,label:(memoir:string)=>string|null){
  const names=new Map<string,string|null>();
  const name=(id:string|null)=>{
    if(id===null)return null;
    if(!names.has(id)){const r=store.db.prepare("SELECT substr(json_extract(data,'$.name'),1,1024) AS name FROM records WHERE id=? AND kind='page'").get(id);names.set(id,r?String(r.name):null);}
    return names.get(id)!;
  };
  const node=<N extends BrowseNode>({id:_,revision:__,parent,...rest}:N)=>({...rest,parent:name(parent)});
  const memoir=(m:{id:string;index:string})=>({name:label(m.id),index:name(m.index)});
  return {
    // next names the last memoir listed, as after takes it; every memoir an
    // account reads has a connection name.
    memoirs:(v:{items:{id:string;name:string;kind:string;index:string;home:boolean;tree:boolean}[];next:string|null})=>({...v,items:v.items.map(({id,...item})=>({...item,name:label(id),index:name(item.index)})),next:v.next&&(label(v.next)??v.next)}),
    structure:(v:ReturnType<typeof structureReadActivity>)=>({...v,memoir:memoir(v.memoir),root:node(v.root),breadcrumbs:v.breadcrumbs.map(node),nodes:v.nodes.map(node),
      readActivity:v.readActivity&&{...v.readActivity,reference:name(v.readActivity.reference)}}),
    readingSample:(v:ReturnType<typeof readingSample>)=>({...v,
      nodes:v.nodes.map(n=>({page:name(n.id),title:n.title,parent:name(n.parent),delivered:n.delivered}))}),
    pageView:(v:ReturnType<typeof pageView>)=>({...v,memoir:memoir(v.memoir),page:node(v.page),breadcrumbs:v.breadcrumbs.map(node),
      links:v.links.map(l=>({...l,target:l.target&&{name:l.target.name,title:l.target.title,...(l.target.memoir?{memoir:label(l.target.memoir.id)}:{})}})),
      citations:v.citations.map(c=>({...c,source:c.source&&{title:c.source.title,captured:c.source.captured}}))}),
  };
}
