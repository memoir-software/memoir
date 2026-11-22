import {modelInputEvent} from './model-input.ts';
import {inlineSnapshots} from './review-snapshots.ts';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fail, schemaVersion, type RecordRow } from './store.ts';
import {storedRow} from './content.ts';

// Private host interface. Opening an Engine would initialize/migrate storage;
// recovery inspection must work even while a restored instance is held.
export class RecoveryInspection {
  readonly db:DatabaseSync;
  constructor(database:string) {
    this.db=new DatabaseSync(database,{readOnly:true});
    try {
      if(this.db.prepare("SELECT value FROM config WHERE key='schema'").get()?.value!==schemaVersion)fail('recovery_schema');
    } catch(error) {this.db.close();throw error;}
  }
  close() {this.db.close();}
  private snapshot<T>(fn:()=>T):T {
    this.db.exec('BEGIN');
    try {const result=fn();this.db.exec('COMMIT');return result;}
    catch(error) {this.db.exec('ROLLBACK');throw error;}
  }
  private record(id:string,kind?:string):RecordRow {
    const r=this.db.prepare('SELECT * FROM records WHERE id=?').get(id) as any;
    if(!r||(kind&&r.kind!==kind))fail('recovery_record_unavailable');
    return storedRow(this.db,r);
  }
  private window(after:number,limit:number) {
    if(!Number.isSafeInteger(after)||after<0||!Number.isSafeInteger(limit)||limit<1||limit>100)fail('recovery_window');
  }
  private rows(where:string,args:SQLInputValue[],after:number,limit:number) {
    this.window(after,limit);
    // Project small fields in SQLite: never parse a runner transcript just to
    // list it. The rowid cursor retains insertion order without offset scans.
    const found=this.db.prepare(`SELECT rowid AS cursor,id,kind,memoir,actor,parent,state,
      json_extract(data,'$.role') AS role,json_extract(data,'$.task') AS task,
      json_extract(data,'$.reason') AS reason,json_extract(data,'$.page') AS page,
      json_extract(data,'$.session') AS session,
      json_extract(data,'$.at') AS at FROM records WHERE ${where} AND rowid>? ORDER BY rowid LIMIT ?`)
      .all(...args,after,limit+1);
    const items=found.slice(0,limit);
    return {items,next:found.length>limit?Number(items.at(-1)!.cursor):null};
  }
  /** Explicit scan of indexed active incidents/protections or uncertain tasks. */
  list(kind:'incidents'|'protections'|'tasks',after=0,limit=20) {
    const filters={incidents:"kind='incident' AND state='active'",protections:"kind='freeze' AND state='active'",
      tasks:"kind='task' AND state IN ('pending','running','waiting_revision','fault','failed','stop_requested','stopped')"};
    if(!Object.hasOwn(filters,kind))fail('recovery_kind');
    return this.snapshot(()=>({boundary:'private-host-inspection',kind,...this.rows(filters[kind],[],after,limit),
      observation:'Stored state only; running processes and outside effects have not been checked.'}));
  }
  /** One selected task, with bounded routes to its records rather than a dump. */
  task(task:string) {
    return this.snapshot(()=>{
      const t=this.record(task,'task');
      const hold=this.db.prepare("SELECT value FROM config WHERE key='restore-hold'").get();
      const requests=[t.data.batch].filter(Boolean).map((request:string)=>{
        const m=this.record(request);
        return {id:m.id,kind:m.kind,state:m.state,task:m.data.task??null,reply:m.data.reply??null,sources:m.data.sources};
      });
      return {boundary:'private-host-inspection',task:t,restoreHeld:!!hold,requests,
        allocations:this.allocations(task),
        sessions:this.rows("kind='session' AND parent=?",[task],0,20),
        runners:this.rows("kind='runner' AND parent=?",[task],0,20),
        children:this.rows("kind='task' AND parent=?",[task],0,20),
        incidents:this.rows("kind='incident' AND parent=?",[task],0,20),
        protections:this.rows("kind='freeze' AND actor=?",[task],0,20),
        publications:this.rows("kind='publication' AND parent=?",[task],0,20),
        drafts:this.taskRecords(task,'drafts',0,20),
        reviews:this.taskRecords(task,'reviews',0,20),
        hostRepairs:this.taskRecords(task,'host-repairs',0,20),
        taskStops:this.taskRecords(task,'task-stops',0,20),
        heldMessages:this.taskRecords(task,'held-messages',0,20),
        warning:'Inspection does not clear faults, release protection, send held messages, resume inference or prove that a process stopped.'};
    });
  }
  private allocations(task:string,after=0,limit=20) {
    this.window(after,limit);
    const rows=this.db.prepare("SELECT rowid AS cursor,id,state AS allocationState,json_extract(data,'$.call') AS call,json_extract(data,'$.amount') AS amount,json_extract(data,'$.allocation') AS policy FROM records WHERE kind='usage' AND parent=? AND rowid>? ORDER BY rowid LIMIT ?").all(task,after,limit+1);
    const items=rows.slice(0,limit).map(r=>({cursor:r.cursor,id:r.id,allocationState:r.allocationState,call:r.call,amount:r.amount,policy:r.policy?JSON.parse(String(r.policy)):null}));
    return {items,next:rows.length>limit?Number(items.at(-1)!.cursor):null};
  }
  private taskRecords(task:string,section:string,after:number,limit:number) {
    if(section==='allocations')return this.allocations(task,after,limit);
    // Ordinary drafts/reviews belong to sessions; structural ones to the task.
    const owner="(actor=? OR actor IN (SELECT id FROM records WHERE kind='session' AND parent=?))";
    const conditions:Record<string,[string,SQLInputValue[]]>={
      sessions:["kind='session' AND parent=?",[task]],runners:["kind='runner' AND parent=?",[task]],
      children:["kind='task' AND parent=?",[task]],incidents:["kind='incident' AND parent=?",[task]],
      protections:["kind='freeze' AND actor=?",[task]],publications:["kind='publication' AND parent=?",[task]],
      drafts:[`kind IN ('draft','retire-draft') AND ${owner}`,[task,task]],
      reviews:[`kind='review' AND ${owner}`,[task,task]],
      'host-repairs':["kind='host-repair' AND parent=?",[task]],
      'task-stops':["kind='task-stop' AND parent=?",[task]],
      'review-releases':["kind='review-release' AND parent=?",[task]],
      'held-messages':["kind='message' AND state='draft' AND json_extract(data,'$.session') IN (SELECT id FROM records WHERE kind='session' AND parent=?)",[task]]
    };
    if(!Object.hasOwn(conditions,section))fail('recovery_section');
    const [where,args]=conditions[section];return this.rows(where,args,after,limit);
  }
  records(task:string,section:string,after=0,limit=20) {
    return this.snapshot(()=>{this.record(task,'task');return {task,section,...this.taskRecords(task,section,after,limit)};});
  }
  events(task:string,after=0,limit=20) {
    this.window(after,limit);
    return this.snapshot(()=>{
      this.record(task,'task');
      const found=this.db.prepare('SELECT seq,type,at,actor,audience FROM events WHERE subject=? AND seq>? ORDER BY seq LIMIT ?').all(task,after,limit+1);
      const items=found.slice(0,limit);
      return {task,items,next:found.length>limit?Number(items.at(-1)!.seq):null};
    });
  }
  event(task:string,seq:number) {
    if(!Number.isSafeInteger(seq)||seq<1)fail('recovery_event');
    return this.snapshot(()=>{
      this.record(task,'task');
      const event=this.db.prepare('SELECT * FROM events WHERE subject=? AND seq=?').get(task,seq);
      if(!event)fail('recovery_record_unavailable');
      return {boundary:'private-host-evidence',event:{...event,data:modelInputEvent(this.db,storedRow(this.db,event) as any)}};
    });
  }
  /** Deliberate full evidence delivery; these records can be large and private. */
  evidence(record:string) {
    return this.snapshot(()=>{
      const r=this.record(record);
      if(!['task','incident','freeze','draft','retire-draft','review','publication','message','source','reorganization','maintenance','verdict','verdict-part','runner','failure','failure-settlement','host-repair','task-stop','review-release','availability-recovery','ownership-recovery','failure-allocation','connection-transition','model-transition','usage','teaching-update'].includes(r.kind))fail('recovery_evidence_kind');
      return {boundary:'private-host-evidence',record:{...r,data:inlineSnapshots(this.db,r.data)}};
    });
  }
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const [command,database,target,extra,a,b,...rest]=process.argv.slice(2);
  let inspector:RecoveryInspection|undefined;
  try {
    if(!database||rest.length)fail('recovery_usage');
    inspector=new RecoveryInspection(database);
    let result;
    if(command==='list'&&target&&!b)result=inspector.list(target as any,extra===undefined?0:Number(extra),a===undefined?20:Number(a));
    else if(command==='task'&&target&&!extra)result=inspector.task(target);
    else if(command==='records'&&target&&extra)result=inspector.records(target,extra,a===undefined?0:Number(a),b===undefined?20:Number(b));
    else if(command==='events'&&target&&!b)result=inspector.events(target,extra===undefined?0:Number(extra),a===undefined?20:Number(a));
    else if(command==='event'&&target&&extra&&!a)result=inspector.event(target,Number(extra));
    else if(command==='evidence'&&target&&!extra)result=inspector.evidence(target);
    else fail('recovery_usage');
    process.stdout.write(JSON.stringify(result,null,2)+'\n');
  } catch(error) {
    process.stderr.write((error instanceof Error?error.message:String(error))+'\n');process.exitCode=1;
  } finally {inspector?.close();}
}
