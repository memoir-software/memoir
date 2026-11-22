import {storageSchema,unitRecordGuards,unitFixedGuards,unitPlacementGuards,unitConversionSchema} from './store-schema.ts';
import {archiveSchema,requireArchiveSeals,validateArchiveSnapshots} from './archive-storage.ts';
import { DatabaseSync } from 'node:sqlite';
import {validateUnit,unitOwnership,parseUnitPlacement,type UnitDescriptor} from './unit-descriptor.ts';
import { randomUUID, createHash } from 'node:crypto';
import { refusalText, type RefusalDetail } from './refusals.ts';
import { encodeJson, refsCell, resolveJson, storedRow } from './content.ts';
import {dirname,basename} from 'node:path';
import {requireUnitHostPlacement,unitHostCreationInProgress} from './unit-placement.ts';

export const id = (prefix: string) => `${prefix}_${randomUUID().replaceAll('-', '')}`;
export const effectTombstoneId=(actor:string,key:string)=>'effect-tombstone:'+digest(JSON.stringify([actor,key]));
export const digest = (text: string) => createHash('sha256').update(text).digest('hex');
/** Refuse with a code and what the caller needs next: exact wording, or
 * detail fields joined to the code's shared explanation (refusals.ts). */
export function fail(code: string, detail?: string | RefusalDetail): never { throw new MemoirError(code, refusalText(code, detail)); }
export class MemoirError extends Error {
  code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}
export interface PublishedPreparationFailure {
  page:string;code:'preparation_cycle'|'canonical_parent_unavailable'|'canonical_parent_mismatch';target?:string;
}
export class PublishedIntegrityError extends MemoirError {
  memoir:string;evidence:PublishedPreparationFailure;
  constructor(memoir:string,evidence:PublishedPreparationFailure){super('integrity_halt','A published preparation invariant failed. Memoir is halted for host investigation.');this.memoir=memoir;this.evidence=evidence;}
}
/** The incident that holds a memoir's work, for host records only (#470). */
export interface SeriousAlarmHold {incident:string;task:string|null;at:string|null;reason:string}
/** A memoir held by an active incident. The text stays the bare code every
 * caller, including AIs, has received; host code reads heldBy. */
export class SeriousAlarmError extends MemoirError {
  heldBy:SeriousAlarmHold;
  constructor(heldBy:SeriousAlarmHold){super('serious_alarm','serious_alarm');this.heldBy=heldBy;}
}
/** The storage format this release reads and creates. Version 3 keeps long
 * strings once in the content store (content.ts); the routine update converts
 * a version 2 database once (content-migration.ts). An instance from 0.1
 * (version 1) is converted to version 2 by tools/migrate-0.2.ts. */
export const schemaVersion='3';
export interface RecordRow<T = any> {
  id: string; kind: string; memoir: string; actor: string; parent: string;
  state: string; data: T;
}
export class Store {
  db: DatabaseSync;
  inTransaction = false;
  private savepoint = 0;
  /** Disposable feedback admission hints; rollback is harmless because readers
   * only consume committed queue rows after the synchronous transaction ends. */
  feedbackGeneration=0;
  private feedbackListeners=new Set<()=>void>();
  onFeedbackChange(listener:()=>void){this.feedbackListeners.add(listener);return ()=>{this.feedbackListeners.delete(listener);};}
  /** Page-write hints for this process, e.g. search indexing. A rolled-back write
   * still notifies; listeners reread committed pages before doing any work. */
  private pageListeners=new Set<(memoir:string,page:string)=>void>();
  onPageChange(listener:(memoir:string,page:string)=>void){this.pageListeners.add(listener);return ()=>{this.pageListeners.delete(listener);};}
  onTransactionError?: (error:unknown)=>void;
  /** A process that holds the write lock long enough to stop the other one
   * (#809) can log its slow write transactions; the caller logs no content. */
  slowTransaction?: {ms:number;log:(ms:number,callers:string[])=>void};
  reads = 0;
  /** Records those reads returned: what an operation visits (#877). */
  rowsRead = 0;
  writes = 0;
  /** Changes when a page, draft, retirement, grant or memoir row is written, a write is
   * rolled back or a transaction begins or ends: what a page graph read
   * inside one transaction depends on (#877). */
  generation = 0;
  /** Routing metadata changes do not invalidate page graphs. */
  bindingGeneration = 0;
  /** Initial activation claim; mutable authority is read from unit-placement. */
  readonly unit?:Readonly<UnitDescriptor>;
  private installingCorpus=false;
  private updatingCorpus=false;
  private unitDirectory?:string;
  /** Unit-local context/handle/proof metadata is explicitly owned by this unit. */
  get localScope(){return this.unit?.memoir??'';}
  constructor(path: string,options:{readOnly?:boolean;unit?:UnitDescriptor}={}) {
    if(options.unit)this.unit=Object.freeze({...validateUnit(options.unit),ordinary:Object.freeze({...options.unit.ordinary}),editor:Object.freeze({...options.unit.editor}),archivalScopes:Object.freeze(options.unit.archivalScopes.map(a=>Object.freeze({...a}))) as unknown as UnitDescriptor['archivalScopes']});
    if(this.unit){if(basename(path)!=='unit.sqlite')fail('unit_fenced');this.unitDirectory=dirname(path);requireUnitHostPlacement(this.unitDirectory,this.unit);}
    this.db = new DatabaseSync(path,{readOnly:options.readOnly??false});
    // Wait for another process's lock from the first read on, the version check included.
    this.db.exec('PRAGMA busy_timeout=5000');
    if(this.unit)this.db.function('unit_host_admitted',()=>{try{requireUnitHostPlacement(this.unitDirectory!,this.unit!);return 1;}catch{return 0;}});
    // Another storage version is converted by its migration, never opened here.
    const stored=()=>this.db.prepare("SELECT 1 FROM sqlite_master WHERE name='config'").get()&&this.db.prepare("SELECT value FROM config WHERE key='schema'").get()?.value;
    if(this.unit&&!unitHostCreationInProgress(this.unitDirectory!,this.unit)){
      const owner=stored()!==undefined&&this.db.prepare("SELECT value FROM config WHERE key='unit-descriptor'").get();
      if(!owner){this.db.close();fail('unit_fenced','This placement has no initialized unit schema and ownership. Preserve it for administrator reconciliation.');}
      try{if(JSON.stringify(unitOwnership(JSON.parse(String(owner.value))))!==JSON.stringify(unitOwnership(this.unit)))fail('unit_descriptor_mismatch');}
      catch(error){this.db.close();throw error;}
    }
    if(stored()!==undefined&&!this.unit&&this.db.prepare("SELECT 1 FROM config WHERE key='unit-descriptor'").get()){this.db.close();fail('unit_descriptor_required');}
    // Held units must refuse before schema initialization can attempt a write.
    if(stored()!==undefined&&this.unit)try{this.requireActiveUnit();}catch(error){this.db.close();throw error;}
    if(options.readOnly){
      // Foreground inspection never creates schema, indexes or WAL.
      this.db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=5000;');
      if(stored()!==schemaVersion){this.db.close();fail('schema_version');}
      this.bindUnit(true);return;
    }
    const existing=stored();if(existing!==undefined&&existing!==schemaVersion){this.db.close();fail('schema_version');}
    // A new file returns pages freed by compressing history (content-packs.ts);
    // on an existing file this setting waits for a VACUUM.
    this.db.exec(storageSchema(schemaVersion));
    this.bindUnit(false);
  }
  /** No legacy constructor may silently open a descriptor-bound database. */
  private bindUnit(readOnly:boolean) {
    const stored=this.db.prepare("SELECT value FROM config WHERE key='unit-descriptor'").get()?.value;
    if(!this.unit){if(stored){this.db.close();fail('unit_descriptor_required');}return;}
    const encoded=JSON.stringify(unitOwnership(this.unit));
    // Ownership never changes when placement is held.
    const ownership=stored===undefined?undefined:JSON.stringify(unitOwnership(JSON.parse(String(stored))));
    if(stored!==undefined&&ownership!==encoded){this.db.close();fail('unit_descriptor_mismatch');}
    if(readOnly){if(stored===undefined){this.db.close();fail('unit_descriptor_missing');}this.requireActiveUnit();this.verifyUnitArchives();this.verifyUnitConversion();return;}
    if(stored===undefined){
      if(this.db.prepare('SELECT 1 FROM records LIMIT 1').get())fail('unit_conversion_required');
      this.db.prepare("INSERT INTO config VALUES('unit-descriptor',?)").run(encoded);
    }
    this.db.function('unit_placement_change',(_before,_after)=>0);
    this.installUnitPlacement(stored===undefined);
    archiveSchema(this.db,this.unit,()=>unitHostCreationInProgress(this.unitDirectory!,this.unit!));
    if(!unitHostCreationInProgress(this.unitDirectory!,this.unit)){this.verifyUnitArchives();this.verifyUnitConversion();}
    if(this.unit.migrationManifest)this.db.exec(unitConversionSchema);
    this.db.function('unit_installing_corpus',()=>this.installingCorpus?1:0);
    this.db.function('unit_updating_corpus',()=>this.updatingCorpus?1:0);
    // Replace changed known guards in one transaction; identical guards stay put.
    const guards=unitRecordGuards(this.unit);
    const changed=Object.entries(guards).filter(([name,sql])=>this.db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?").get(name)?.sql!==sql);
    if(changed.length){this.db.exec('BEGIN IMMEDIATE');try{
      this.requireActiveUnit();
      for(const [name,sql] of changed)this.db.exec(`DROP TRIGGER IF EXISTS ${name}; ${sql}`);
      this.db.exec('COMMIT');
    }catch(error){this.db.exec('ROLLBACK');throw error;}}
    for(const sql of unitFixedGuards)this.db.exec(sql);
  }
  private verifyUnitArchives(){
    try{requireArchiveSeals(this.db,this.unit!);validateArchiveSnapshots(this.db,this.unit!);}
    catch(error){this.db.close();throw error;}
  }
  /** Converted units retain exact private mapping originals under their sealed
   * descriptor commitment. Ordinary clean units have no conversion provenance. */
  verifyUnitConversion(){
    if(!this.unit?.migrationManifest)return;
    const value=this.db.prepare("SELECT value FROM config WHERE key='legacy-conversion-provenance'").get()?.value;
    if(typeof value!=='string'||digest(value)!==this.unit.migrationManifest)fail('unit_conversion_provenance');
  }
  /** Recheck after taking the write lock. A held unit never becomes an incident. */
  requireActiveUnit() {
    if(!this.unit)return;
    requireUnitHostPlacement(this.unitDirectory!,this.unit);
    const raw=this.db.prepare("SELECT value FROM config WHERE key='unit-placement'").get();
    if(!raw)fail('unit_placement_missing');
    const placement=parseUnitPlacement(raw.value,this.unit.memoir);
    if(placement.lifecycle!=='active')fail('unit_fenced','This local source is administratively fenced. Preserve its state; ordinary service and processing are stopped.');
    if(placement.generation!==this.unit.generation)fail('unit_generation_mismatch');
  }
  private installUnitPlacement(newUnit:boolean) {
    const unit=this.unit!;
    this.db.exec('BEGIN IMMEDIATE');
    try{
      const raw=this.db.prepare("SELECT value FROM config WHERE key='unit-placement'").get();
      if(!raw&&!newUnit)fail('unit_placement_missing');
      if(!raw)this.db.prepare("INSERT INTO config VALUES('unit-placement',?)").run(JSON.stringify({memoir:unit.memoir,generation:unit.generation,lifecycle:'active'}));
      this.requireActiveUnit();
      // One exact private transition predicate serves fencing and verified
      // successor activation. Ordinary handles always return false. No other
      // config key/table gets a lifecycle exception.
      for(const sql of unitPlacementGuards())this.db.exec(sql);
      this.db.exec('COMMIT');
    }catch(error){this.db.exec('ROLLBACK');throw error;}
  }
  /** Initial release population only; the system record permanently seals it. */
  installCorpus<T>(fn:()=>T):T {
    if(!this.unit)return fn();
    if(this.get('system'))fail('unit_system_immutable');
    this.installingCorpus=true;try{return this.transaction(fn);}finally{this.installingCorpus=false;}
  }
  /** Private offline teaching administration only. Current teaching may change;
   * prior revisions, events and receipts stay sealed by the SQL guards. */
  updateCorpus<T>(fn:()=>T):T {
    if(!this.unit)return this.transaction(fn);
    if(!this.get('system')||this.installingCorpus||this.updatingCorpus)fail('unit_system_immutable');
    return this.transaction(()=>{
      this.requireActiveUnit();this.updatingCorpus=true;
      try{return fn();}finally{this.updatingCorpus=false;}
    });
  }
  get<T = any>(key: string): RecordRow<T> | undefined {
    this.reads++;
    const r = this.db.prepare('SELECT * FROM records WHERE id=?').get(key) as any;
    if(r)this.rowsRead++;
    return r && this.record(r);
  }
  /** A stored record row as the logical record it was written as. */
  record<T = any>(r: any): RecordRow<T> { return storedRow(this.db,r); }
  list<T = any>(kind: string, filters: Partial<Omit<RecordRow, 'data'|'kind'>> = {}): RecordRow<T>[] {
    this.reads++;
    const fields = Object.keys(filters);
    if (fields.some(f => !['id','memoir','actor','parent','state'].includes(f))) fail('invalid_filter');
    const rows = this.db.prepare(`SELECT * FROM records WHERE kind=?${fields.map(f => ` AND ${f}=?`).join('')} ORDER BY rowid`)
      .all(kind, ...Object.values(filters)) as any[];
    this.rowsRead += rows.length;
    return rows.map(r => this.record<T>(r));
  }
  /** Records of a kind whose ID ends with `suffix`, in stored order. */
  listEnding<T = any>(kind: string, suffix: string): RecordRow<T>[] {
    this.reads++;
    const rows = this.db.prepare('SELECT * FROM records WHERE kind=? AND substr(id,?)=? ORDER BY rowid').all(kind, -suffix.length, suffix) as any[];
    this.rowsRead += rows.length;
    return rows.map(r => this.record<T>(r));
  }
  /** Indexed reverse grant adjacency, including inactive retained grants. */
  grantsTo(target:string):RecordRow[] {
    this.reads++;
    const rows=this.db.prepare("SELECT * FROM records WHERE kind='grant' AND json_extract(data,'$.target')=? ORDER BY rowid").all(target) as any[];
    this.rowsRead+=rows.length;return rows.map(r=>this.record(r));
  }
  /** Records by ID, in stored order; absent IDs are skipped. */
  rows<T = any>(ids: string[]): RecordRow<T>[] {
    this.reads++;
    const rows = this.db.prepare('SELECT * FROM records WHERE id IN (SELECT value FROM json_each(?)) ORDER BY rowid').all(JSON.stringify(ids)) as any[];
    this.rowsRead += rows.length;
    return rows.map(r => this.record<T>(r));
  }
  put<T>(r: RecordRow<T>) {
    this.writes++;
    if(pageKinds.has(r.kind)||r.kind==='grant'||r.kind==='memoir'||r.kind==='incident')this.generation++;
    if(['reading-binding','foreign-reference','foreign-door-alias','reading-reservation'].includes(r.kind))this.bindingGeneration++;
    if(r.kind==='page'&&this.pageListeners.size)queueMicrotask(()=>{for(const listener of this.pageListeners)listener(r.memoir,r.id);});
    this.atomic(()=>{
      const {json,refs}=encodeJson(this.db,r.data);
      this.db.prepare(`INSERT INTO records VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
        kind=excluded.kind,memoir=excluded.memoir,actor=excluded.actor,parent=excluded.parent,state=excluded.state,data=excluded.data,refs=excluded.refs`)
        .run(r.id,r.kind,r.memoir,r.actor,r.parent,r.state,json,refsCell(refs));
      if(r.kind==='revision')this.db.prepare('INSERT OR IGNORE INTO history_order(revision,memoir,page,reason) VALUES(?,?,?,?)')
        .run(r.id,r.memoir,r.parent,(r.data as any).reason);
    });
  }
  event(memoir: string, actor: string, audience: string, subject: string, type: string, data: unknown, at: string) {
    this.writes++;
    if(type==='test_feedback'){
      this.feedbackGeneration++;
      queueMicrotask(()=>{for(const listener of this.feedbackListeners)listener();});
    }
    this.atomic(()=>{
      const {json,refs}=encodeJson(this.db,data);
      this.db.prepare('INSERT INTO events(memoir,actor,audience,subject,type,at,data,refs) VALUES(?,?,?,?,?,?,?,?)')
        .run(memoir,actor,audience,subject,type,at,json,refsCell(refs));
    });
  }
  /** One row and the texts it holds commit together (content.ts storeText).
   * Inside a caller's transaction they are part of it already. */
  private atomic(fn:()=>void) {
    if(this.inTransaction||this.db.isTransaction)return fn();
    this.begin();
    try{fn();this.db.exec('COMMIT');}catch(error){this.db.exec('ROLLBACK');throw unitWriteError(error);}
  }
  snapshot<T>(fn: () => T): T {
    if(this.inTransaction)return this.nested(fn);
    this.db.exec('BEGIN');this.inTransaction=true;this.generation++;
    try { const result=fn(); this.db.exec('COMMIT');this.inTransaction=false; return result; }
    catch(e) {
      this.db.exec('ROLLBACK');this.inTransaction=false;
      // Deferred reads can meet a writer when recording delivery credit.
      // Only a successful whole-operation rollback makes repetition safe.
      const sqlite=e as {code?:string;errcode?:number}|null;
      if(sqlite?.code==='ERR_SQLITE_ERROR'&&[5,6].includes((sqlite.errcode??0)&255))e=new MemoirError('memoir_busy',refusalText('memoir_busy'));
      e=unitWriteError(e);this.onTransactionError?.(e);throw e;
    }
    finally { this.generation++; }
  }
  transaction<T>(fn: () => T): T {
    if(this.inTransaction)return this.nested(fn);
    this.begin();this.inTransaction=true;this.generation++;
    const started=this.slowTransaction?performance.now():undefined;
    try { const result = fn(); this.db.exec('COMMIT');this.inTransaction=false; return result; }
    catch (e) { this.db.exec('ROLLBACK');this.inTransaction=false;e=unitWriteError(e);this.onTransactionError?.(e); throw e; }
    finally { this.generation++;const ms=started===undefined?0:performance.now()-started;if(this.slowTransaction&&ms>=this.slowTransaction.ms)this.slowTransaction.log(Math.round(ms),callers()); }
  }
  /** The reading service and the processor are separate processes on this
   * file. A write lock the other holds past busy_timeout stops this
   * transaction before it began, so it changed nothing (#809). */
  private begin() {
    try{this.db.exec('BEGIN IMMEDIATE');try{this.requireActiveUnit();}catch(error){this.db.exec('ROLLBACK');throw error;}}
    catch(error){if([5,6].includes(((error as {errcode?:number}).errcode??0)&0xff))fail('memoir_busy');throw error;}
  }
  /** Synchronous nesting only. An outer delivery check can roll back the whole
   * operation, including its receipt and reading credit, before returning it. */
  private nested<T>(fn:()=>T):T {
    const name=`memoir_${++this.savepoint}`;
    this.db.exec(`SAVEPOINT ${name}`);
    try{const result=fn();this.db.exec(`RELEASE ${name}`);return result;}
    catch(error){this.db.exec(`ROLLBACK TO ${name}; RELEASE ${name}`);this.generation++;throw error;}
  }
  delivery<T>(fn:()=>T,check:(result:T)=>void):T {
    return this.transaction(()=>{const result=fn();check(result);return result;});
  }
  effect<T>(actor: string, key: string, input: unknown, fn: () => T): T {
    if (!key) fail('operation_key_required');
    return this.transaction(() => {
      const prior = this.receipt(actor,key);
      if (prior) {
        if (prior.input !== JSON.stringify(input)) fail('operation_key_reused');
        return prior.output;
      }
      const output = fn();
      this.db.prepare('INSERT INTO receipts VALUES(?,?,?,?,?)').run(actor,key,...receiptCells(this.db,input,output));
      return output;
    });
  }
  /** A recorded effect: its input as the exact JSON text written, and its output. */
  receipt(actor: string, key: string): {input:string;output:any}|undefined {
    if(this.db.prepare("SELECT 1 FROM records WHERE id=? AND kind='effect-tombstone'").get(effectTombstoneId(actor,key)))fail('effect_result_removed','This effect result was retired by private memoir removal. The original operation will not run again.');
    const r = this.db.prepare('SELECT input,output,refs FROM receipts WHERE actor=? AND key=?').get(actor,key);
    return r && {input:JSON.stringify(resolveJson(this.db,r,'input')),output:resolveJson(this.db,r,'output')};
  }
  /** The most recent effect output recorded for an actor, if any. */
  latestEffect<T>(actor: string): T|undefined {
    const prior = this.db.prepare('SELECT output,refs FROM receipts WHERE actor=? ORDER BY rowid DESC LIMIT 1').get(actor);
    return prior ? resolveJson(this.db,prior,'output') : undefined;
  }
  close() { this.db.close(); }
}
/** The rows a page graph is built from. */
const pageKinds=new Set(['page','draft','retire-draft']);
/** Where a slow transaction was opened: function, source file and line. */
function callers(){
  return (new Error().stack??'').split('\n').slice(1).map(line=>line.trim().replace(/^at /,'').replace(/(?:file:\/\/)?\/\S*?\/src\//,''))
    .filter(frame=>!frame.includes('store.ts:')).slice(0,4);
}
/** The content store's tables (content.ts). Packs are written by maintenance. */
export {contentTables} from './store-schema.ts';
/** A receipt's stored input, output and refs cells. */
export function receiptCells(db:DatabaseSync,input:unknown,output:unknown):[string,string,string|null] {
  const i=encodeJson(db,input,'input'),o=encodeJson(db,output,'output');
  return [i.json,o.json,refsCell([...i.refs,...o.refs])];
}
export function row<T>(kind: string, key: string, memoir: string, data: T, actor = '', parent = '', state = 'active'): RecordRow<T> {
  return {id:key, kind, memoir, actor, parent, state, data};
}

/** Trigger refusals are expected placement outcomes, never generic corruption. */
export function unitWriteError(error:unknown):unknown {
  return error instanceof Error&&error.message==='unit_fenced'&&((error as any).errcode&255)===19
    ?new MemoirError('unit_fenced','This local source is administratively fenced. Ordinary service and processing are stopped.'):error;
}
