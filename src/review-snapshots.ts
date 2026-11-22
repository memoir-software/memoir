/** Frozen stage snapshots (#172). A structural stage review freezes every
 * authorized page twice, old and proposed, and its publication copies the
 * review's data. Inline, that stored the whole memory twice per review and
 * twice again per publication. New writes keep each distinct page once as a
 * content-addressed record and each version as a content-addressed list of
 * those pages; the review and its publication hold only the list's reference.
 * Historical evidence readers retain inline arrays; active stage review uses
 * references only. Offline compaction preserves older rows before conversion.
 * Resolve these private details only after the enclosing record's authorization. */
import type {DatabaseSync,StatementSync} from 'node:sqlite';
import {digest,fail} from './store.ts';
import {encodeJson,refsCell,resolveJson} from './content.ts';
import type {Page} from './pages.ts';

export interface SnapshotRef {format:'review-snapshot-1';snapshot:string;count:number;}
export type StoredSnapshot=Page[]|SnapshotRef;
const pagePrefix='review-snapshot-page:',listPrefix='review-snapshot:';
const bad=():never=>fail('review_snapshot_integrity','The retained review snapshot is incomplete or inconsistent; no complete stage can be supplied.');
const isRef=(value:unknown):value is SnapshotRef=>!!value&&typeof value==='object'&&!Array.isArray(value);

/** Stores one version's pages, reusing every page and list already kept. */
export function storeSnapshot(db:DatabaseSync,memoir:string,pages:Page[]):SnapshotRef {
  const exists=db.prepare('SELECT kind FROM records WHERE id=?'),insert=db.prepare("INSERT INTO records VALUES(?,?,?,'',?,'retained',?,?)"),hashes:string[]=[];
  const stored=(value:unknown)=>{const {json,refs}=encodeJson(db,value);return [json,refsCell(refs)] as const;};
  for(const p of pages){
    const hash=digest(JSON.stringify(p)),key=pagePrefix+hash,found=exists.get(key);
    if(!found)insert.run(key,'review-snapshot-page',memoir,p.id,...stored(p));else if(found.kind!=='review-snapshot-page')bad();
    hashes.push(hash);
  }
  const snapshot=listPrefix+digest(JSON.stringify(hashes)),found=exists.get(snapshot);
  if(!found)insert.run(snapshot,'review-snapshot',memoir,'',...stored({pages:hashes}));else if(found.kind!=='review-snapshot')bad();
  return {format:'review-snapshot-1',snapshot,count:hashes.length};
}
function list(db:DatabaseSync,ref:SnapshotRef):string[] {
  if(ref.format!=='review-snapshot-1'||typeof ref.snapshot!=='string'||!Number.isSafeInteger(ref.count))bad();
  const r=db.prepare("SELECT data,refs FROM records WHERE id=? AND kind='review-snapshot'").get(ref.snapshot);
  if(!r)bad();
  const hashes=resolveJson(db,r!).pages;
  if(!Array.isArray(hashes)||hashes.length!==ref.count||hashes.some(h=>typeof h!=='string')||listPrefix+digest(JSON.stringify(hashes))!==ref.snapshot)bad();
  return hashes;
}
function page(db:DatabaseSync,lookup:StatementSync,hash:string):string {
  const r=lookup.get(pagePrefix+hash);
  const text=r&&JSON.stringify(resolveJson(db,r));
  if(!r||r.kind!=='review-snapshot-page'||digest(text!)!==hash)bad();
  return text!;
}
/** One version's pages exactly as an inline row would hold them. */
export function snapshotPages(db:DatabaseSync,value:StoredSnapshot):Page[] {
  if(Array.isArray(value))return value;
  if(!isRef(value))return bad();
  const lookup=db.prepare('SELECT kind,data,refs FROM records WHERE id=?');
  return list(db,value).map(hash=>JSON.parse(page(db,lookup,hash)));
}
/** A page map that finds pages on demand. get and has reach one page;
 * iterating lists the whole map. Its pages are shared, so it is read-only. */
abstract class PageLookup extends Map<string,Page> {
  protected abstract reach(key:string):Page|undefined;
  protected abstract whole():Map<string,Page>;
  get(key:string) {return this.reach(key);}
  has(key:string) {return this.reach(key)!==undefined;}
  get size() {return this.whole().size;}
  keys() {return this.whole().keys();}
  values() {return this.whole().values();}
  entries() {return this.whole().entries();}
  [Symbol.iterator]() {return this.whole().entries();}
  forEach(fn:(p:Page,key:string,map:Map<string,Page>)=>void) {for(const [key,p] of this.whole())fn(p,key,this);}
  set():this {throw Error('read-only page lookup');}
  delete():boolean {throw Error('read-only page lookup');}
  clear() {throw Error('read-only page lookup');}
}
/** One frozen version as a lookup (#877). It reads the version's list of
 * page addresses once, then decodes and verifies a page only when a caller
 * reaches it by ID, through the kept pages' (kind,parent,id) index, so a
 * reviewer operation's cost follows the pages it delivers rather than the
 * memoir. Only iteration decodes the whole version, in its stored order.
 * `decoded` is told of every page decoded. */
export class StageVersion extends PageLookup {
  private readonly db:DatabaseSync;
  private readonly decoded:()=>void;
  private readonly hashes:string[]=[];
  private readonly listed=new Set<string>();
  private readonly found=new Map<string,Page|undefined>();
  private readonly byHash=new Map<string,Page>();
  private all?:Map<string,Page>;
  private lookup?:StatementSync;
  constructor(db:DatabaseSync,value:SnapshotRef,decoded:()=>void) {
    super();this.db=db;this.decoded=decoded;
    if(isRef(value)){this.hashes=list(db,value);this.listed=new Set(this.hashes);}
    else bad();
  }
  private decode(hash:string):Page {
    let p=this.byHash.get(hash);
    if(!p){this.lookup??=this.db.prepare('SELECT kind,data,refs FROM records WHERE id=?');this.decoded();p=JSON.parse(page(this.db,this.lookup,hash)) as Page;this.byHash.set(hash,p);}
    return p;
  }
  protected reach(key:string) {
    if(this.all)return this.all.get(key);
    if(typeof key!=='string')return undefined;
    if(!this.found.has(key)){
      const kept=this.db.prepare("SELECT id FROM records WHERE kind='review-snapshot-page' AND parent=?").all(key)
        .map(r=>String(r.id).slice(pagePrefix.length)).filter(hash=>this.listed.has(hash));
      if(kept.length>1)bad();
      const p=kept.length?this.decode(kept[0]):undefined;
      if(p&&p.id!==key)bad();
      this.found.set(key,p);
    }
    return this.found.get(key);
  }
  protected whole() {return this.all??=new Map(this.hashes.map(hash=>{const p=this.decode(hash);return [p.id,p];}));}
}
/** Two versions as one lookup, `first`'s pages taking precedence, in the
 * order new Map([...second,...first]) would give. */
export class StageUnion extends PageLookup {
  private readonly first:Map<string,Page>;
  private readonly second:Map<string,Page>;
  private all?:Map<string,Page>;
  constructor(first:Map<string,Page>,second:Map<string,Page>) {super();this.first=first;this.second=second;}
  protected reach(key:string) {return this.first.get(key)??this.second.get(key);}
  protected whole() {return this.all??=new Map([...this.second,...this.first]);}
}
/** Record data with inline snapshots, for whole-record host evidence. */
export function inlineSnapshots<T>(db:DatabaseSync,data:T):T {
  const s=(data as any)?.snapshots;
  if(!s||!isRef(s.old)&&!isRef(s.proposed))return data;
  return {...data,snapshots:{...s,old:snapshotPages(db,s.old),proposed:snapshotPages(db,s.proposed)}};
}
/** Explicit backup/restore check: every kept page and list matches its
 * address, and every referencing review or publication resolves whole. */
export function validateReviewSnapshots(db:DatabaseSync) {
  for(const r of db.prepare("SELECT id,state,data,refs FROM records WHERE kind='review-snapshot-page'").iterate())
    if(r.state!=='retained'||!String(r.id).startsWith(pagePrefix)||pagePrefix+digest(JSON.stringify(resolveJson(db,r)))!==r.id)bad();
  const pages=db.prepare("SELECT 1 FROM records WHERE id=? AND kind='review-snapshot-page'");
  for(const r of db.prepare("SELECT id,state,data,refs FROM records WHERE kind='review-snapshot'").iterate()){
    const hashes=resolveJson(db,r).pages;
    if(r.state!=='retained'||!Array.isArray(hashes)||listPrefix+digest(JSON.stringify(hashes))!==r.id)bad();
    for(const hash of hashes)if(typeof hash!=='string'||!pages.get(pagePrefix+hash))bad();
  }
  for(const r of db.prepare(`SELECT json_extract(data,'$.snapshots.old') AS old,json_extract(data,'$.snapshots.proposed') AS proposed FROM records
    WHERE kind IN ('review','publication') AND (json_type(data,'$.snapshots.old')='object' OR json_type(data,'$.snapshots.proposed')='object')`).iterate())
    for(const value of [r.old,r.proposed]){
      const ref=JSON.parse(String(value));
      if(isRef(ref))list(db,ref);
    }
}
