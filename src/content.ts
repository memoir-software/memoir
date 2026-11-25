/** The content store (storage version 3). Every string of at least
 * `inlineLimit` characters in a record, event or receipt is kept once, in the
 * `content` table, addressed by the SHA-256 of its exact UTF-8 text; the row
 * holds that 64-hex address in its place, and its `refs` column lists where
 * (JSON pointers). The logical value, what `resolveJson` returns, is
 * byte-identical to what was written, so digests, signatures and identities
 * computed over it keep their meaning. The same text in many rows, tables or
 * memoirs is stored once (D-516: "stored without duplication"). Content has no
 * owner: it is a private storage detail, read only through the enclosing row
 * after that row's ordinary authorization.
 *
 * Codecs, tagged per content row: 0 raw UTF-8 in `body`; 1 one zstd frame in
 * `body`; 2 bytes `start..start+size` of the decompressed `content_pack` named
 * by `pack`. New text is written raw; compressing rarely read history is a
 * separate maintenance step that changes only the codec, never an address.
 * Node's zstd must run on one thread (no ZSTD_c_nbWorkers, see
 * compressOlderBackups in local-update.ts) and ignores dictionaries. */
import type {DatabaseSync,StatementSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {zstdDecompressSync} from 'node:zlib';
import {fail} from './store.ts';
import {repackPacks} from './content-packs.ts';

/** Shorter strings stay inline: below 1 KB the address and its pointer would
 * save little, and 94% of the measured repeats are longer (storage-dedup-format.md). */
export const inlineLimit=1024;
/** Object keys whose string values stay inline at any length, because SQL
 * filters or indexes them with json_extract. test/content-store.test.ts keeps
 * this list equal to the keys SQL reads; text SQL never inspects is not here. */
/** The address of a text: SHA-256 of its exact UTF-8, as digest() in store.ts. */
export const addressOf=(text:string)=>createHash('sha256').update(text,'utf8').digest('hex');
export const sqlKeys=new Set(['account','activeSession','allocation','amount','at','attempts','available',
  'budget','call','calls','candidate','captured','child','closed','count','created','date','description',
  'durable','format','head','host','id','inferenceAttention','issue','kind','lastCall','memoir',
  'messagesRef','missingDurableContext','name','next','nextAttemptAt','nextRetryAt','old','owner','page','parent','previous',
  'proposed','providerRetry','readingGroup','reason','recipient','repository','requires','resolved',
  'resource','retired','review','revision','role','run','saving','sent','session','started','task','title',
  'target','tokenHash','triggered','updated','url']);
export type Column='data'|'input'|'output';
/** Receipts keep input and output in one row; their pointers carry the column. */
const prefix=(column:Column)=>column==='data'?'':'/'+column;
const pointer=(path:string,key:string|number)=>path+'/'+String(key).replaceAll('~','~0').replaceAll('/','~1');
const segments=(p:string)=>p.split('/').slice(1).map(s=>s.replaceAll('~1','/').replaceAll('~0','~'));
/** A lone surrogate has no UTF-8 form; such a string stays inline. */
const wellFormed=(v:string)=>(v as string&{isWellFormed():boolean}).isWellFormed();
const hexAddress=/^[0-9a-f]{64}$/;
const bad=(detail:string):never=>fail('content_integrity',`The content store is inconsistent (${detail}); no complete record can be supplied.`);

interface Statements {get:StatementSync;insert?:StatementSync;pack:StatementSync}
const prepared=new WeakMap<DatabaseSync,Statements>();
function statements(db:DatabaseSync):Statements {
  let s=prepared.get(db);
  if(!s){
    s={get:db.prepare('SELECT size,codec,body,pack,start FROM content WHERE hash=?'),
      pack:db.prepare('SELECT size,body FROM content_pack WHERE id=?')};
    prepared.set(db,s);
  }
  return s;
}
/** Decompressed packs per database, most recent last, up to 32 (about 32 MB):
 * a history read touches a few, a whole-database check reads them in order. */
const unpacked=new WeakMap<DatabaseSync,Map<number,Buffer>>();
function packBody(db:DatabaseSync,id:number):Buffer {
  let packs=unpacked.get(db);if(!packs)unpacked.set(db,packs=new Map());
  const cached=packs.get(id);
  if(cached){packs.delete(id);packs.set(id,cached);return cached;}
  const r=statements(db).pack.get(id) as {size:number;body:Uint8Array}|undefined;if(!r)return bad('missing pack');
  const body=zstdDecompressSync(r.body);if(body.length!==r.size)bad('pack size');
  packs.set(id,body);if(packs.size>32)packs.delete(packs.keys().next().value!);
  return body;
}
/** Drops this process's decompressed packs, after packs were rewritten. */
export function forgetPacks(db:DatabaseSync){unpacked.delete(db);}
/** Stores one text if absent and returns its address. Only inside the write
 * transaction that also writes the row holding it: a text already present
 * changes nothing, so only that transaction's lock keeps the daily sweep
 * (content-packs.ts) from removing it before the row commits. */
export function storeText(db:DatabaseSync,text:string):string {
  if(!db.isTransaction)fail('content_transaction','Store a text in the same transaction as the row that holds it.');
  const bytes=Buffer.from(text,'utf8'),hash=createHash('sha256').update(bytes).digest();
  const s=statements(db);
  s.insert??=db.prepare('INSERT OR IGNORE INTO content(hash,size,codec,body) VALUES(?,?,0,?)');
  s.insert.run(hash,bytes.length,bytes);
  return hash.toString('hex');
}
/** The exact text at an address, checked against it whatever its codec. */
export function readText(db:DatabaseSync,address:string,retried=false):string {
  if(!hexAddress.test(address))bad('address');
  const r=statements(db).get.get(Buffer.from(address,'hex')) as {size:number;codec:number;body:Uint8Array|null;pack:number|null;start:number|null}|undefined;
  if(!r)return bad('missing text');
  let bytes:Buffer;
  if(r.codec===0)bytes=Buffer.from(r.body!.buffer,r.body!.byteOffset,r.body!.byteLength);
  else if(r.codec===1)bytes=zstdDecompressSync(r.body!);
  else if(r.codec===2)bytes=packBody(db,r.pack!).subarray(r.start!,r.start!+r.size);
  else return bad('codec');
  if(bytes.length!==r.size||createHash('sha256').update(bytes).digest('hex')!==address){
    // Another process may have rewritten a pack this one still holds (an erasure).
    if(r.codec!==2||retried)return bad('text');
    forgetPacks(db);return readText(db,address,true);
  }
  return bytes.toString('utf8');
}
/** The stored form of one JSON value: its JSON with every long string replaced
 * by its address, and the pointers to those strings (column-prefixed for
 * receipts). Writes the texts. Shorter values are returned untouched. */
export function encodeJson(db:DatabaseSync,value:unknown,column:Column='data'):{json:string;refs:string[]} {
  const json=JSON.stringify(value),refs:string[]=[];
  // A string of inlineLimit characters serializes to more than inlineLimit.
  if(json===undefined||json.length<inlineLimit)return {json,refs};
  const visit=(v:any,path:string,key:string|null):any=>{
    if(typeof v==='string')return v.length>=inlineLimit&&wellFormed(v)&&!(key!==null&&sqlKeys.has(key))?(refs.push(path),storeText(db,v)):v;
    if(Array.isArray(v)){for(let i=0;i<v.length;i++)v[i]=visit(v[i],pointer(path,i),null);return v;}
    // JSON.parse made every key an own data property, "__proto__" included.
    if(v&&typeof v==='object')for(const k of Object.keys(v))v[k]=visit(v[k],pointer(path,k),k);
    return v;
  };
  const tree=visit(JSON.parse(json),prefix(column),null);
  return refs.length?{json:JSON.stringify(tree),refs}:{json,refs};
}
/** The `refs` cell for pointers: NULL when a row holds no address. */
export const refsCell=(refs:string[])=>refs.length?JSON.stringify(refs):null;
/** One column's logical value, exactly as written: the only way stored rows
 * are read (test/content-store.test.ts bans parsing content columns directly). */
export function resolveJson(db:DatabaseSync,row:{refs?:unknown}&{[column:string]:unknown},column:Column='data'):any {
  return resolveWith(address=>readText(db,address),row,column);
}
/** SQL audience filters need individual fields before deciding which complete
 * records may be read. Resolve only the requested top-level scalar so unrelated
 * packed assignments or evidence never need to be fetched to test membership. */
export function registerRecordScalar(db:DatabaseSync) {
  db.function('record_scalar',{directOnly:true},(data,refs,field)=>{
    if(typeof data!=='string'||typeof field!=='string')return bad('scalar column');
    const value=JSON.parse(data)[field];
    if(typeof refs==='string'&&(JSON.parse(refs) as string[]).includes(pointer('',field)))
      return readText(db,typeof value==='string'?value:bad('pointer'));
    if(value===undefined||value===null)return null;
    if(typeof value==='boolean')return Number(value);
    if(typeof value==='number'||typeof value==='string')return value;
    return bad('non-scalar field');
  });
}
/** The same, with texts from elsewhere, such as a backup archive's content table. */
export function resolveWith(read:(address:string)=>string,row:{refs?:unknown}&{[column:string]:unknown},column:Column='data'):any {
  const stored=row[column];if(typeof stored!=='string')return bad('column');
  const value=JSON.parse(stored);
  if(row.refs===undefined)return bad('refs not selected');
  if(row.refs===null)return value;
  const head=prefix(column);let root=value;
  for(const p of JSON.parse(String(row.refs)) as string[]){
    if(head&&p!==head&&!p.startsWith(head+'/'))continue;
    const path=segments(p.slice(head.length));
    if(!path.length){root=read(typeof root==='string'&&hexAddress.test(root)?root:bad('pointer'));continue;}
    let holder:any=value;
    for(const s of path.slice(0,-1))holder=holder?.[Array.isArray(holder)?Number(s):s];
    const last=path.at(-1)!,key=Array.isArray(holder)?Number(last):last;
    if(!holder||typeof holder!=='object'||typeof holder[key]!=='string'||!hexAddress.test(holder[key]))bad('pointer');
    holder[key]=read(holder[key]);
  }
  return root;
}
/** A stored record or event row with its `data` resolved and `refs` dropped. */
export function storedRow<T=any>(db:DatabaseSync,row:any):T {
  const {refs,...fields}=row;
  return {...fields,data:resolveJson(db,row)};
}
/** A `refs` cell without one pointer and those below it, for a projection
 * that removed that part of the JSON. */
export function withoutPointer(refs:unknown,removed:string):string|null {
  if(refs===null||refs===undefined)return null;
  return refsCell((JSON.parse(String(refs)) as string[]).filter(p=>p!==removed&&!p.startsWith(removed+'/')));
}
/** The UTF-8 size of a row's logical JSON, approximately (each address is
 * counted as its text, escaping aside), without reading that text. */
export function logicalBytes(db:DatabaseSync,row:{refs?:unknown}&{[column:string]:unknown},column:Column='data'):number {
  const size=db.prepare('SELECT size FROM content WHERE hash=?');
  return Buffer.byteLength(String(row[column]))+rowAddresses(row).reduce((n,a)=>n+Number(size.get(Buffer.from(a,'hex'))?.size??0)-64,0);
}
/** Every address one row holds: a record or event (`data`) or a receipt. */
export function rowAddresses(row:{refs?:unknown}&{[column:string]:unknown}):string[] {
  if(row.refs===null||row.refs===undefined)return [];
  const out:string[]=[],values=new Map<string,any>(),receipt=!('data' in row);
  for(const p of JSON.parse(String(row.refs)) as string[]){
    const column=!receipt?'data':p.split('/')[1],rest=receipt?p.slice(column.length+1):p;
    if(column!=='data'&&column!=='input'&&column!=='output')bad('pointer');
    if(!values.has(column))values.set(column,JSON.parse(String(row[column])));
    let v=values.get(column);
    for(const s of segments(rest))v=v?.[Array.isArray(v)?Number(s):s];
    if(typeof v!=='string'||!hexAddress.test(v))bad('pointer');
    out.push(v);
  }
  return out;
}
/** Validate stored pointers received from an external archive before using the
 * ordinary resolver. Internal writes construct these with encodeJson. Texts
 * may be shared, but only pointers to own JSON values grant access to them. */
export function validateContentReferences(row:{refs:unknown}&{[column:string]:unknown},read:(address:string)=>string):string[] {
  if(row.refs===null)return [];
  const refs=JSON.parse(String(row.refs)) as unknown;
  if(!Array.isArray(refs)||!refs.length||new Set(refs).size!==refs.length)bad('pointers');
  const receipt=!('data' in row),columns:Record<string,any>={};
  for(const column of receipt?['input','output']:['data'])columns[column]=JSON.parse(String(row[column]));
  const addresses:string[]=[];
  for(const p of refs as unknown[]){
    if(typeof p!=='string'||! /^(?:\/(?:[^~]|~[01])*)*$/.test(p))bad('pointer syntax');
    const path=segments(p as string),column=receipt?path.shift():'data';
    if(column===undefined||!Object.hasOwn(columns,column))bad('pointer column');
    let value=columns[column!];
    for(const [i,part] of path.entries()){
      if(value===null||typeof value!=='object'||!Object.hasOwn(value,part)||
        (Array.isArray(value)?! /^(0|[1-9][0-9]*)$/.test(part):i===path.length-1&&sqlKeys.has(part)))bad('pointer target');
      value=value[part];
    }
    if(typeof value!=='string'||!hexAddress.test(value))bad('pointer address');
    read(value);addresses.push(value);
  }
  // Refuse overlapping pointers that change a later pointer's target.
  if(receipt){resolveWith(read,row,'input');resolveWith(read,row,'output');}else resolveWith(read,row);
  return addresses;
}
export function contentRelations(db:DatabaseSync):[string,string][] {return [['records','data'],['events','data'],['receipts','input,output'],...['archive_records','archive_events'].filter(table=>db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)).map(table=>[table,'data'])] as [string,string][];}
/** Explicit backup/restore check: every text matches its address and size,
 * and every address a row holds is present. */
export function validateContent(db:DatabaseSync) {
  // Pack by pack, so each pack is decompressed once.
  for(const r of db.prepare('SELECT hash FROM content ORDER BY pack,start').iterate())readText(db,Buffer.from(r.hash as Uint8Array).toString('hex'));
  const present=db.prepare('SELECT 1 FROM content WHERE hash=?');
  for(const [table,columns] of contentRelations(db))
    for(const r of db.prepare(`SELECT ${columns},refs FROM ${table} WHERE refs IS NOT NULL`).iterate())
      for(const address of rowAddresses(r))if(!present.get(Buffer.from(address,'hex')))bad('missing text');
}
/** Every address any row holds. */
export function markedAddresses(db:DatabaseSync) {
  const marked=new Set<string>();
  for(const [table,columns] of contentRelations(db))
    for(const r of db.prepare(`SELECT ${columns},refs FROM ${table} WHERE refs IS NOT NULL`).iterate())for(const a of rowAddresses(r))marked.add(a);
  return marked;
}
/** Removes every text outside `marked`, and rewrites each pack that held one
 * without it, overwriting freed pages (secure_delete). In the caller's write
 * transaction, begun before `marked` was read or checked unchanged since. */
export function removeUnmarked(db:DatabaseSync,marked:Set<string>) {
  const secure=db.prepare('PRAGMA secure_delete').get()!.secure_delete;db.exec('PRAGMA secure_delete=ON');
  try{
    const remove=db.prepare('DELETE FROM content WHERE hash=?');let texts=0,bytes=0;
    const select=db.prepare('SELECT rowid AS k,hash,size FROM content WHERE rowid>? ORDER BY rowid LIMIT 1000');
    for(let last=0;;){const rows=select.all(last);if(!rows.length)break;
      for(const r of rows){last=Number(r.k);const hash=r.hash as Uint8Array;
        if(!marked.has(Buffer.from(hash).toString('hex'))){remove.run(hash);texts++;bytes+=Number(r.size);}
      }
    }
    return {texts,bytes,packs:repackPacks(db)};
  }finally{db.exec(`PRAGMA secure_delete=${Number(secure)}`);}
}
/** Mark and sweep: removes every text no row holds any longer, and rewrites
 * each pack that held one without it, so erased text lingers neither in a
 * pack nor in freed pages. Run it inside the write transaction that removed
 * the rows, such as a memoir's removal; it refuses outside one. The
 * write-ahead log keeps the old pages until its next checkpoint, and copies
 * already taken, such as backups, keep the text until they rotate. */
export function eraseUnreferencedContent(db:DatabaseSync) {
  // Hold the write lock from the mark on: a row another connection stores
  // meanwhile could otherwise address a text the sweep then removes.
  if(!db.isTransaction)fail('erasure_transaction','Erase content inside the write transaction that removed its rows.');
  db.prepare("UPDATE config SET value=value WHERE key='schema'").run();
  return removeUnmarked(db,markedAddresses(db));
}
/** Size of the content store per codec, for the owner monitor: texts, their
 * bytes and the bytes stored. Reads the small codec index, compressed rows'
 * lengths and pack lengths only, and only when the monitor is read. */
export function contentUsage(db:DatabaseSync) {
  const codecs=['raw','zstd','packed'] as const,usage:Record<string,{texts:number;bytes:number;storedBytes:number}>={};
  for(const r of db.prepare('SELECT codec,count(*) AS texts,sum(size) AS bytes FROM content INDEXED BY content_codec GROUP BY codec').all())
    usage[codecs[Number(r.codec)]]={texts:Number(r.texts),bytes:Number(r.bytes),storedBytes:Number(r.bytes)};
  if(usage.zstd)usage.zstd.storedBytes=Number(db.prepare('SELECT sum(length(body)) AS n FROM content WHERE codec=1').get()!.n);
  if(usage.packed)usage.packed.storedBytes=Number(db.prepare('SELECT coalesce(sum(length(body)),0) AS n FROM content_pack').get()!.n);
  return usage;
}
