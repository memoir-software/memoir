import {validForeignReference,validForeignDoorAlias,validRouteReservation} from './foreign-references.ts';
import {type Store,type RecordRow,row} from './store.ts';

export interface ReadingReach {memoirs:Set<string>;grants:RecordRow[];}
interface BindingDirectory {names:Map<string,string>;reserved:Map<string,string>;}
const bindingCaches=new WeakMap<Store,{generation:number;bindingGeneration:number;names:Map<string,BindingDirectory>}>();
const caches=new WeakMap<Store,{generation:number;reaches:Map<string,ReadingReach>}>();
/** Stored grants point receiver → source, opposite the information-flow arrow.
 * Only ordinary memoirs propagate. A private editor's own assignment can be
 * the origin; editor memory and retired guidance are never traversal steps.
 * Cache only inside a synchronous database operation; transaction boundaries,
 * grant/memoir writes and rollback invalidate it before authority is reused. */
export function readingReach(store:Store,origin:string,available=true):ReadingReach {
  let cache=store.inTransaction?caches.get(store):undefined;
  if(store.inTransaction&&cache?.generation!==store.generation){cache={generation:store.generation,reaches:new Map()};caches.set(store,cache);}
  const key=JSON.stringify([origin,available]),prior=cache?.reaches.get(key);if(prior)return prior;
  const result=traverse(store,[origin],available);cache?.reaches.set(key,result);return result;
}
/** Union of current path evidence for a review's originating and dependent
 * memoirs. One traversal for all roots avoids rebuilding overlapping closures. */
export function readingGrantEvidence(store:Store,origins:Iterable<string>):RecordRow[] {return traverse(store,origins,false).grants;}
function traverse(store:Store,origins:Iterable<string>,available:boolean):ReadingReach {
  const memoirs=new Set([...origins,'system']),grants:RecordRow[]=[],queue=[...memoirs].filter(m=>m!=='system');
  for(let i=0;i<queue.length;i++)for(const grant of store.list('grant',{memoir:queue[i]})){
    grants.push(grant);
    if(grant.state!=='active'||available&&!grant.data.available)continue;
    const target=grant.data.target;
    if(typeof target!=='string'||memoirs.has(target))continue;
    const m=store.get(target);if(m?.kind!=='memoir'||m.state!=='active'||m.data.kind!=='ordinary')continue;
    memoirs.add(target);queue.push(target);
  }
  return {memoirs,grants};
}
/** Conservative publication neighborhood, never an authorization result.
 * Retained revoked edges can still lead to published incoming references. */
export function readingReferrers(store:Store,target:string):Set<string> {
  const seen=new Set([target]),queue=[target];
  for(let i=0;i<queue.length;i++)for(const grant of store.grantsTo(queue[i]))if(!seen.has(grant.memoir)){seen.add(grant.memoir);queue.push(grant.memoir);}
  return seen;
}
/** Names are retained routing metadata, never grants. Direct authored names
 * stay first. An inherited name survives title/path changes and revocation;
 * future direct names must reserve it, even when its target is unavailable. */
export function readingBindings(store:Store,origin:string):Map<string,string> {return new Map(bindingDirectory(store,origin).names);}
/** Human inspection projects the same names without retaining new bindings. */
export function readingBindingView(store:Store,origin:string):Map<string,string> {return new Map(bindingDirectory(store,origin,false).names);}
/** Identity reservations outlive access and never make an unavailable route usable. */
export function reservedReadingNames(store:Store,origin:string):ReadonlyMap<string,string> {return bindingDirectory(store,origin).reserved;}
function bindingDirectory(store:Store,origin:string,retain=true):BindingDirectory {
  let cache=retain&&store.inTransaction?bindingCaches.get(store):undefined;
  if(retain&&store.inTransaction&&(cache?.generation!==store.generation||cache.bindingGeneration!==store.bindingGeneration)){
    cache={generation:store.generation,bindingGeneration:store.bindingGeneration,names:new Map()};bindingCaches.set(store,cache);
  }
  const prior=cache?.names.get(origin);if(prior)return prior;
  const reach=readingReach(store,origin,false),direct=store.list('grant',{memoir:origin}),retained=store.list('reading-binding',{memoir:origin}),reservations=store.list('reading-reservation',{memoir:origin}).filter(validRouteReservation);
  const names=new Map<string,string>([['system','system']]);
  for(const g of direct)if(typeof g.data.name==='string'&&reach.memoirs.has(g.data.target))names.set(g.data.name,g.data.target);
  const bound=new Set([...direct.map(g=>g.data.target),...retained.map(b=>b.data.target),origin,'system']);
  const pending=[...reach.memoirs].filter(target=>!bound.has(target)).sort(),hints=new Map<string,string>();
  for(const grant of reach.grants)if(typeof grant.data.name==='string'&&!hints.has(grant.data.target))hints.set(grant.data.target,grant.data.name);
  const allocate=()=>{
    // A retaining caller rechecks under its write transaction. Inspection uses
    // this same allocator in its existing snapshot, without storing the result.
    const current=store.list('reading-binding',{memoir:origin}),targets=new Set(current.map(b=>b.data.target));
    const claimed=new Set(['system',...store.list('foreign-reference',{memoir:origin}).filter(r=>validForeignReference(r,origin)).map(r=>r.data.route),...store.list('grant',{memoir:origin}).map(g=>g.data.name),...current.map(b=>b.data.name),...reservations.map(b=>b.data.name),...store.list('foreign-door-alias',{memoir:origin}).filter(r=>validForeignDoorAlias(r,origin)).map(r=>r.data.route)]);
    const home=store.get(origin)?.data;
    for(const id of [origin,home?.editor])if(id){const name=store.get(id)?.data.name;if(typeof name==='string')claimed.add(slug(name));}
    for(const target of pending){
      if(targets.has(target)||!readingReach(store,origin,false).memoirs.has(target))continue;
      const hint=hints.get(target)??'linked';
      const base=`${slug(hint).slice(0,43)||'linked'}-${target.slice(-12)}`;let name=base,n=2;
      while(claimed.has(name))name=`${base}-${n++}`;
      const binding=row('reading-binding',`${origin}:reading:${target}`,origin,{target,name});if(retain)store.put(binding);retained.push(binding);claimed.add(name);
    }
    const ids=new Set(retained.map(b=>b.id));for(const binding of current)if(!ids.has(binding.id))retained.push(binding);
  };
  if(pending.length){if(retain)store.transaction(allocate);else allocate();}
  for(const b of retained)if(reach.memoirs.has(b.data.target)&&!names.has(b.data.name))names.set(b.data.name,b.data.target);
  const foreign=[...store.list('foreign-reference',{memoir:origin}).filter(r=>validForeignReference(r,origin)),...store.list('foreign-door-alias',{memoir:origin}).filter(r=>validForeignDoorAlias(r,origin))];
  const reserved=new Map<string,string>([['system','system'],...foreign.map(r=>[r.data.route,r.data.memoir] as [string,string]),...[...direct,...retained,...reservations].filter(r=>typeof r.data.name==='string').map(r=>[r.data.name,r.data.target] as [string,string])]),directory={names,reserved};
  if(retain&&store.inTransaction){if(!cache||cache.generation!==store.generation||cache.bindingGeneration!==store.bindingGeneration){cache={generation:store.generation,bindingGeneration:store.bindingGeneration,names:new Map()};bindingCaches.set(store,cache);}cache.names.set(origin,directory);}
  return directory;
}
const slug=(name:string)=>name.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');
