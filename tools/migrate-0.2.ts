/** The 0.2 storage migration (#553; Manual, cutover: versions and updates).
 * Offline: it reads a stopped 0.1.68 instance's database (storage version 1)
 * and writes a NEW 0.2 database (version 2) beside it; the input is opened
 * read-only and never changed.
 *
 * Kept, byte for byte with their row order: page history (pages, revisions,
 * their history order, publications and retirements), the sources that kept
 * history cites, accounts, credentials, memoirs, grants, budgets (system pages
 * are pages of the system memoir), processing resources and their availability
 * (without the provider backoff of dropped work), and dated reminders: each dated tag with
 * the review generation it points to, an assigned one returned to pending.
 * Set: every ordinary memoir to automatic sending (idle --idle-minutes,
 * default 30), a fresh alignment baseline at the history tail, as released0.2 founding
 * sets one, and usage coverage from the migration time. Dropped: every other
 * record kind (tasks, messages, sessions, scribe transcripts, usage, ...),
 * events, effect receipts, reading credit and the 0.1 storage markers.
 *
 * Refuses unfinished work (tasks not ended, memory or issue requests drafted
 * or pending) unless --drop-pending, and a held or halted instance. --check
 * reports the census and that work without writing; --verify compares an
 * input with its output (history, sources, connections, resources, and every dated
 * reminder in current page text against its kept tag), without launching the historical database. Protected-memory conversion into
 * an admitted native unit is a separate operation (tools/legacy-unit-conversion.ts).
 *
 * Usage:
 *   node tools/migrate-0.2.ts --check INPUT
 *   node tools/migrate-0.2.ts INPUT OUTPUT [--idle-minutes N] [--drop-pending]
 *   node tools/migrate-0.2.ts --verify INPUT OUTPUT
 * MEMOIR is an ordinary memoir's ID or exact name; every ordinary memoir needs one. */
import {DatabaseSync} from 'node:sqlite';
import {closeSync,copyFileSync,chmodSync,existsSync,mkdtempSync,openSync,readFileSync,realpathSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Store,row,digest,id} from '../src/store.ts';
import {toVersion2} from '../src/content-migration.ts';

/** Record kinds kept; only a memoir's saving mode and a resource's provider
 * backoff change. */
export const keptKinds=['page','revision','publication','retirement','account','credential','memoir','grant','budget','resource'] as const;
const reminderKinds=['dated-tag','dated-review'];
const ended=['finished','failed','stopped'];
/** The storage markers of 0.1.68 (b01da52), the only input this reads. */
const inputMarkers={schema:'1','history-order':'1','request-handling':'1'};
const fail=(code:string,message:string):never=>{throw Object.assign(Error(message),{code});};
const open=(path:string)=>{if(!existsSync(path))fail('migration_input','No database at '+path);return new DatabaseSync(path,{readOnly:true});};
const all=(db:DatabaseSync,sql:string,...args:any[])=>db.prepare(sql).all(...args) as any[];
const fileSize=(path:string)=>['','-wal'].reduce((n,suffix)=>n+(existsSync(path+suffix)?statSync(path+suffix).size:0),0);
const countBy=(rows:{kind:string}[])=>rows.reduce<Record<string,number>>((c,r)=>(c[r.kind]=(c[r.kind]??0)+1,c),{});
/** Source IDs named anywhere in a kept record: citation definitions in page
 * bodies, and publications' evidence lists. */
const sourceIds=(text:string)=>text.match(/\bs_[a-zA-Z0-9_-]+/g)??[];
/** Every citation definition in a page body, as pages.ts reads them. */
const citedSources=(body:string)=>[...body.matchAll(/^\[\^([^\]]+)\]:[ \t]+(s_[a-zA-Z0-9_-]+)/gm)].map(m=>m[2]);

/** What the input holds and what the migration would keep, read-only. */
export function census(input:string) {
  const db=open(input);
  try{
    db.exec('BEGIN');
    const config=new Map(all(db,'SELECT key,value FROM config').map(r=>[String(r.key),String(r.value)]));
    const storage=Object.entries(inputMarkers).filter(([k,v])=>config.get(k)!==v).map(([k,v])=>`${k} is ${config.get(k)??'missing'}, expected ${v}`);
    const held=['restore-hold','integrity-halt'].filter(k=>config.has(k));
    const kinds=Object.fromEntries(all(db,'SELECT kind,count(*) AS n FROM records GROUP BY kind ORDER BY kind').map(r=>[r.kind,Number(r.n)]));
    const unfinishedTasks=all(db,`SELECT id,state,memoir,json_extract(data,'$.role') AS role FROM records WHERE kind='task' AND state NOT IN (${ended.map(()=>'?').join(',')}) ORDER BY rowid`,...ended);
    const pendingRequests=all(db,"SELECT id,state,memoir,json_extract(data,'$.kind') AS kind FROM records WHERE kind='message' AND json_extract(data,'$.kind') IN ('memory','issue') AND state IN ('draft','pending') ORDER BY rowid");
    const tables=Object.fromEntries(['events','receipts','credits','history_order'].map(t=>[t,Number(db.prepare(`SELECT count(*) AS n FROM ${t}`).get()!.n)]));
    const memoirs=all(db,"SELECT id,json_extract(data,'$.name') AS name,json_extract(data,'$.kind') AS kind FROM records WHERE kind='memoir' ORDER BY rowid");
    db.exec('COMMIT');
    return {input,bytes:fileSize(input),storage,held,kinds,tables,memoirs,unfinishedTasks,pendingRequests};
  }finally{db.close();}
}

export function migrate(input:string,output:string,options:{idleMinutes?:number;dropPending?:boolean;now?:string}) {
  const now=options.now??new Date().toISOString(),idleMinutes=options.idleMinutes??30;
  if(!Number.isSafeInteger(idleMinutes)||idleMinutes<1||idleMinutes>10080)fail('migration_mode','--idle-minutes takes 1 to 10080.');
  if(resolve(input)===resolve(output))fail('migration_output','The output must be a new file, never the input.');
  for(const suffix of ['','-wal','-shm','-journal'])if(existsSync(output+suffix))fail('migration_output',`${output+suffix} exists; the migration writes a new database only.`);
  const before=census(input);
  if(before.storage.length)fail('migration_input',`Not a 0.1.68 database: ${before.storage.join('; ')}.`);
  if(before.held.length)fail('migration_input',`The instance is held (${before.held.join(', ')}); resolve that before migrating.`);
  // Version 2 stored the idle time inside this historical object.
  const saving=new Map(before.memoirs.filter(m=>m.kind==='ordinary').map(m=>[m.id,{mode:'auto',idleMinutes}]));
  if(!options.dropPending&&(before.unfinishedTasks.length||before.pendingRequests.length))
    fail('migration_pending',`Work is not drained: ${before.unfinishedTasks.length} unfinished tasks, ${before.pendingRequests.length} unhandled memory or issue requests. Let processing finish, or pass --drop-pending to drop them.`);
  // Created exclusively and owner-only: it holds credentials and private memory.
  closeSync(openSync(output,'wx',0o600));
  const db=open(input);let store:Store|undefined,complete=false;
  try{
    const target=store=new Store(output),out=target.db,dropped:Record<string,number>={},kept:Record<string,number>={};
    db.exec('BEGIN');
    target.transaction(()=>{
      const insert=out.prepare('INSERT INTO records(rowid,id,kind,memoir,actor,parent,state,data) VALUES(?,?,?,?,?,?,?,?)');
      const copy=(r:any)=>{insert.run(r.rowid,r.id,r.kind,r.memoir,r.actor,r.parent,r.state,r.data);kept[r.kind]=(kept[r.kind]??0)+1;};
      const sources=new Set<string>();
      for(const r of db.prepare(`SELECT rowid,* FROM records WHERE kind IN (${keptKinds.map(()=>'?').join(',')}) ORDER BY rowid`).iterate(...keptKinds) as Iterable<any>){
        if(r.kind==='memoir'&&saving.has(r.id))r.data=JSON.stringify({...JSON.parse(r.data),saving:saving.get(r.id)});
        // The operator's availability setting stays; a provider backoff belongs to dropped tasks.
        if(r.kind==='resource'){const data=JSON.parse(r.data);if('providerRetry' in data){delete data.providerRetry;r.data=JSON.stringify(data);}}
        if(['page','revision','publication','retirement'].includes(r.kind))for(const s of sourceIds(r.data))sources.add(s);
        copy(r);
      }
      // A dated tag and the generation it points to; the tag's other
      // generations are history of dropped tasks.
      const generations=new Set<string>();
      for(const r of db.prepare("SELECT rowid,* FROM records WHERE kind='dated-tag' ORDER BY rowid").iterate() as Iterable<any>){
        const current=JSON.parse(r.data).current;if(typeof current==='string')generations.add(current);copy(r);
      }
      for(const r of db.prepare("SELECT rowid,* FROM records WHERE kind='dated-review' ORDER BY rowid").iterate() as Iterable<any>){
        if(!generations.has(r.id))continue;
        if(r.state==='assigned'){const data=JSON.parse(r.data);delete data.task;r.data=JSON.stringify(data);r.state='pending';}
        copy(r);
      }
      for(const r of db.prepare("SELECT rowid,* FROM records WHERE kind='source' ORDER BY rowid").iterate() as Iterable<any>)if(sources.has(r.id))copy(r);
      const history=out.prepare('INSERT INTO history_order(seq,revision,memoir,page,reason) VALUES(?,?,?,?,?)');
      for(const h of db.prepare('SELECT seq,revision,memoir,page,reason FROM history_order ORDER BY seq').iterate() as Iterable<any>)history.run(h.seq,h.revision,h.memoir,h.page,h.reason);
      for(const r of all(db,'SELECT kind,count(*) AS n FROM records GROUP BY kind'))if(Number(r.n)>(kept[r.kind]??0))dropped[r.kind]=Number(r.n)-(kept[r.kind]??0);
      // Reproduce the historical0.2 derived baseline for this retained history.
      for(const m of before.memoirs){
        if(m.kind==='ordinary'){
          // Required historical0.2 output only; native runtime has no collector.
          const reviewed=Number(target.db.prepare('SELECT coalesce(max(seq),0) AS seq FROM history_order').get()!.seq);
          target.put(row('alignment-state',`alignment:${m.id}`,m.id,{reviewed,checked:0,notBefore:new Date(Date.parse(now)+86400000).toISOString(),pending:null}));
        }
        out.prepare('INSERT INTO config(key,value) VALUES(?,?)').run(`usage-since:${m.id}`,now);
      }
      // The output is 0.2 storage (version 2), as 0.2 created it: its routine
      // update converts it to the content store and founds the copied
      // memoirs' writing guidance (#790), once.
      toVersion2(out);
      out.prepare("INSERT INTO config VALUES('report-names','1'),('page-names',?)").run(JSON.stringify({at:now,memoirs:{}}));
    });
    db.exec('COMMIT');
    out.exec('PRAGMA wal_checkpoint(TRUNCATE)');complete=true;
    return {state:'migrated',input,output,at:now,inputBytes:before.bytes,
      kept,derived:countBy(all(out,"SELECT kind FROM records WHERE kind='alignment-state'") as {kind:string}[]),dropped:{...dropped,...Object.fromEntries(Object.entries(before.tables).filter(([t])=>t!=='history_order'))},
      historyOrder:before.tables.history_order,
      saving:Object.fromEntries([...saving].map(([memoir,s])=>[memoir,{name:before.memoirs.find(m=>m.id===memoir)!.name,...s}])),
      droppedWork:{unfinishedTasks:before.unfinishedTasks.length,pendingRequests:before.pendingRequests.length}};
  }finally{
    db.close();store?.close();
    // A failed migration leaves no partial output behind.
    if(!complete)for(const suffix of ['','-wal','-shm','-journal'])rmSync(output+suffix,{force:true});
  }
}

interface Check {check:string;ok:boolean;detail?:string}
/** Compare an input with its migrated output, then connect to a scratch copy. */
export async function verify(input:string,output:string):Promise<{state:'verified'|'failed';checks:Check[]}> {
  const checks:Check[]=[],check=(name:string,ok:boolean,detail?:string)=>{checks.push({check:name,ok,...(detail&&!ok?{detail}:{})});};
  const a=open(input),b=open(output);
  try{
    a.exec('BEGIN');b.exec('BEGIN');
    const integrity=b.prepare('PRAGMA integrity_check').all();
    check('output is an intact version 2 database (integrity, foreign keys)',integrity.length===1&&integrity[0].integrity_check==='ok'&&!b.prepare('PRAGMA foreign_key_check').all().length);
    const same=(sql:string)=>{
      const left=new Map(all(a,sql).map(r=>[r.id,JSON.stringify(r)])),right=new Map(all(b,sql).map(r=>[r.id,JSON.stringify(r)]));
      const differ=[...left].filter(([k,v])=>right.get(k)!==v).map(([k])=>k),extra=[...right.keys()].filter(k=>!left.has(k));
      return {count:left.size,differ,extra};
    };
    // Rows are compared as stored text, with their row order.
    const rows=(kinds:string)=>`SELECT rowid,id,kind,memoir,actor,parent,state,data FROM records WHERE kind IN (${kinds}) ORDER BY rowid`;
    const history=same(rows("'page','revision','publication','retirement'"));
    check(`page history is byte-identical (${history.count} pages, revisions, publications, retirements)`,!history.differ.length&&!history.extra.length,`differ: ${history.differ.slice(0,5)}; extra: ${history.extra.slice(0,5)}`);
    const order=same('SELECT revision AS id,seq,memoir,page,reason FROM history_order ORDER BY seq');
    check(`history order is identical (${order.count} entries)`,!order.differ.length&&!order.extra.length,`differ: ${order.differ.slice(0,5)}`);
    const access=same(rows("'account','credential','grant','budget'"));
    check(`accounts, credentials, grants and budgets match (${access.count})`,!access.differ.length&&!access.extra.length,`differ: ${access.differ.slice(0,5)}`);
    // The processor refuses a configured resource that has no record (#596).
    const resources=(db:DatabaseSync)=>new Map(all(db,rows("'resource'")).map(r=>{const data=JSON.parse(r.data);delete data.providerRetry;return [r.id,JSON.stringify({...r,data:JSON.stringify(data)})];}));
    const ra=resources(a),rb=resources(b);
    check(`processing resources match apart from provider backoff (${ra.size})`,ra.size===rb.size&&[...ra].every(([k,r])=>rb.get(k)===r),`missing or changed: ${[...ra.keys()].filter(k=>rb.get(k)!==ra.get(k)).slice(0,5)}`);
    const memoirs=(db:DatabaseSync)=>new Map(all(db,rows("'memoir'")).map(r=>{const data=JSON.parse(r.data);const saving=data.saving;delete data.saving;return [r.id,{row:JSON.stringify({...r,data:JSON.stringify(data)}),saving}];}));
    const ma=memoirs(a),mb=memoirs(b),ordinary=[...mb].filter(([,m])=>JSON.parse(JSON.parse(m.row).data).kind==='ordinary');
    check(`memoirs match apart from the saving mode (${ma.size})`,ma.size===mb.size&&[...ma].every(([k,m])=>mb.get(k)?.row===m.row));
    check(`every ordinary memoir has a saving mode (${ordinary.length})`,ordinary.every(([,m])=>['auto','confirm'].includes(m.saving?.mode)&&Number.isSafeInteger(m.saving?.idleMinutes)));
    // Every citation of every kept page version resolves to a kept, unchanged source.
    const bodies=all(b,"SELECT kind,data FROM records WHERE kind IN ('page','revision','retirement')").flatMap(r=>{
      const d=JSON.parse(r.data);return r.kind==='page'?[d.body]:r.kind==='revision'?[d.page?.body]:[d.snapshot?.body];
    }).filter((body):body is string=>typeof body==='string');
    const cited=new Set(bodies.flatMap(citedSources)),sources=same(rows("'source'"));
    const keptSources=new Set(all(b,"SELECT id FROM records WHERE kind='source'").map(r=>r.id as string));
    const unresolved=[...cited].filter(s=>!keptSources.has(s)),missingInInput=unresolved.filter(s=>!a.prepare("SELECT 1 FROM records WHERE id=? AND kind='source'").get(s));
    // A citation the input could not resolve either (a teaching example's
    // fictional source) cannot be lost by the migration.
    const lost=unresolved.filter(s=>!missingInInput.includes(s));
    check(`every citation on every page version resolves to a kept source (${cited.size} cited, ${keptSources.size} kept${missingInInput.length?`, ${missingInInput.length} unresolved in the input too: ${missingInInput.slice(0,5)}`:''})`,!lost.length,
      `lost: ${lost.slice(0,5)}`);
    check('kept sources are byte-identical',!sources.extra.length&&sources.differ.filter(s=>keptSources.has(s)).length===0);
    // A reminder is part of what its page says: every marker in a current page
    // has its kept, active tag, whose current generation is kept and not assigned.
    const markers=all(b,"SELECT id,data FROM records WHERE kind='page' AND state='active'").flatMap(r=>
      [...String(JSON.parse(r.data).body).matchAll(/<!-- memoir-review:(dr_[a-f0-9]{32}) -->/g)].map(m=>m[1]));
    const orphaned=markers.filter(marker=>{
      const tag=b.prepare("SELECT state,data FROM records WHERE id=? AND kind='dated-tag'").get(marker) as any;
      const generation=tag&&b.prepare("SELECT state FROM records WHERE id=? AND kind='dated-review'").get(JSON.parse(tag.data).current) as any;
      return tag?.state!=='active'||!generation||generation.state==='assigned';
    });
    check(`every dated reminder in current page text has a kept tag and a live generation (${markers.length})`,!orphaned.length,`orphaned: ${orphaned.slice(0,5)}`);
    const outKinds=all(b,'SELECT DISTINCT kind FROM records').map(r=>r.kind as string),allowed=new Set<string>([...keptKinds,'source','alignment-state',...reminderKinds]);
    check('dropped kinds are absent',outKinds.every(k=>allowed.has(k)),`present: ${outKinds.filter(k=>!allowed.has(k))}`);
    const leftovers=['events','receipts','credits'].filter(t=>Number(b.prepare(`SELECT count(*) AS n FROM ${t}`).get()!.n));
    check('events, receipts and reading credit are empty',!leftovers.length,`not empty: ${leftovers}`);
    const config=all(b,'SELECT key FROM config').map(r=>r.key as string);
    check('storage marker is version 2 with fresh usage state',b.prepare("SELECT value FROM config WHERE key='schema'").get()?.value==='2'&&
      config.every(k=>['schema','report-names','page-names'].includes(k)||k.startsWith('usage-since:')),`config: ${config}`);
    a.exec('COMMIT');b.exec('COMMIT');
  }finally{a.close();b.close();}
  // This is a historical storage conversion, never a serving instance.
  // Native admission and protected-memory installation have separate owners.
  return {state:checks.every(c=>c.ok)?'verified':'failed',checks};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2);
  try{
    if(args[0]==='--check'&&args.length===2){
      const c=census(resolve(args[1]));
      console.log(JSON.stringify({...c,unfinishedTasks:c.unfinishedTasks.length,pendingRequests:c.pendingRequests.length,
        drained:!c.unfinishedTasks.length&&!c.pendingRequests.length,work:[...c.unfinishedTasks,...c.pendingRequests].slice(0,20)},null,2));
    }else if(args[0]==='--verify'&&args.length===3){
      const result=await verify(resolve(args[1]),resolve(args[2]));console.log(JSON.stringify(result,null,2));if(result.state!=='verified')process.exitCode=1;
    }else{
      const [input,output,...rest]=args;let idleMinutes:number|undefined,dropPending=false;
      if(!input||!output||input.startsWith('--')||output.startsWith('--'))fail('migration_usage','See the usage at the top of tools/migrate-0.2.ts.');
      for(let i=0;i<rest.length;i++){
        if(rest[i]==='--idle-minutes'&&/^\d+$/.test(rest[i+1]??''))idleMinutes=Number(rest[++i]);
        else if(rest[i]==='--drop-pending')dropPending=true;
        else fail('migration_usage',`Unknown argument ${rest[i]}.`);
      }
      const started=performance.now(),{inputBytes,...result}=migrate(resolve(input),resolve(output),{idleMinutes,dropPending});
      console.log(JSON.stringify({...result,bytes:{input:inputBytes,output:fileSize(resolve(output))},seconds:Math.round((performance.now()-started)/100)/10},null,2));
    }
  }catch(error){console.error(JSON.stringify({error:(error as any).code??'migration_failed',message:(error as Error).message}));process.exitCode=1;}
}
