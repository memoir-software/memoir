/** Rarely read history in the content store is compressed (src/content-packs.ts):
 * only text held by records of tasks that ended more than 14 days ago, every
 * row still reads back exactly, and an erasure leaves no erased byte in a
 * pack or the file. Fictional data only. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {copyFileSync,mkdtempSync,readFileSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {zstdDecompressSync} from 'node:zlib';
import {addressOf,contentUsage,eraseUnreferencedContent,inlineLimit,readText,resolveJson,rowAddresses,validateContent} from '../src/content.ts';
import {contentMaintenance,packColdContent} from '../src/content-packs.ts';
import {Store,row} from '../src/store.ts';
import {checkUnitDatabase} from '../src/unit-backup.ts';
import {backupDatabase} from '../src/local-update.ts';
import {fixtureScribe} from '../tools/fixture-scribe.ts';
import {instance,type Outside} from './e2e-fixture.ts';

const day=86400000,long=(seed:string)=>`${seed} `.repeat(Math.ceil(inlineLimit/seed.length)+1);
const codec=(db:DatabaseSync,text:string)=>Number(db.prepare('SELECT codec FROM content WHERE hash=?').get(Buffer.from(addressOf(text),'hex'))?.codec);
function logical(db:DatabaseSync) {
  const out:string[]=[];
  for(const [table,column] of [['records','data'],['events','data'],['receipts','input'],['receipts','output']] as const)
    for(const r of db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).iterate())out.push(JSON.stringify(resolveJson(db,r,column)));
  return out;
}

/** Exact exposed event JSON, including records larger than one delivery. */
async function eventText(reader:Outside,task:string,event:number) {
  let offset=0,text='';
  for(;;){const part=await reader.call('task_history_event',{task,event,offset,limit:16000});
    assert.equal(part.offset,offset);text+=part.text;
    if(part.nextOffset===null){assert.equal(text.length,part.totalCharacters);return text;}
    assert.ok(part.nextOffset>offset);offset=part.nextOffset;
  }
}

test('history of tasks ended over 14 days ago is packed; current pages, sources and teaching stay raw; rows read back exactly',async()=>{
  const x=await instance({choices:{saveItem:()=>true}});
  try{
    const owner=x.outside(),saved:{task:string;publication:string;source:string;excerpt:string;markdown:string}[]=[],events=new Map<number,{task:string;text:string}>();
    for(let round=1;round<=3;round++){
      await owner.startup();
      const excerpt=`Round ${round}: the fictional café bakery proofs rye overnight in the cold room. `.repeat(20);
      const title=`Fictional bakery log ${round}`,text=`Round ${round}: rye proofs overnight in the cold room and bakes at dawn. `.repeat(20).trim();
      let batch:string;
      if(round===1){
        // A pending report retained from before restricted intake. Its sources
        // keep their published audience after packing. Its working transcript stays private.
        const session=x.e.session(x.e.contexts.open(x.owner.token,(await x.serverContext(owner))!).token);
        const sources=[x.e.admitSource(x.m.memoir,session.actor,title,excerpt),x.e.admitSource(x.m.memoir,session.actor,'Sender testimony',text)];
        batch=x.e.batches.create(session,x.m.memoir,'report',[{kind:'report',item:1,text,pages:[]}],sources);
      }else{
        await owner.call('source',{memoir:'memoir',title,excerpt});
        await owner.call('contribute',{memoir:'memoir',text,pages:['index'],sources:[1]});
        batch=(await owner.call('send',{memoir:'memoir'})).batches[0].batch;
      }
      await x.settle();assert.deepEqual(x.errors,[]);
      const reply=await owner.call('wait',{batch});assert.equal(reply.progress,'completed');assert.match(reply.reply,/Item 1: saved/);
      const task=x.e.store.list('task').find(t=>t.data.batch===batch)!;assert.ok(task);
      const publications=x.e.store.list('publication',{parent:task.id});assert.equal(publications.length,1);
      const publication=await owner.call('publication_read',{memoir:'memoir',publication:publications[0].id});assert.equal(publication.sources.length,1);
      const source=await owner.call('source_read',{memoir:'memoir',source:publication.sources[0]});assert.equal(source.content,excerpt);assert.equal(source.contentSha256,addressOf(excerpt));
      const historical=await owner.raw('history_read',{memoir:'memoir',page:'index',snapshot:publication.changes[0].revision});assert.equal(historical.isError,false);
      saved.push({task:task.id,publication:publication.publication,source:source.id,excerpt,markdown:historical.text});
      assert.equal((await owner.raw('task_history',{task:task.id})).json.error,'unavailable');
      assert.deepEqual(await owner.call('wait',{batch}),reply);assert.equal(x.e.store.list('publication',{parent:task.id}).length,1);
    }
    const independent=fixtureScribe(x.e,x.m.memoir,{assignment:'Check the fictional public packing record.'}).task;
    const working=x.e.tasks.start(independent,'packing-writer','start');
    for(const page of [working.entry,...working.required])
      for(const requirement of x.e.preparationStatus(working.token,page))if(!requirement.delivered)x.e.read(working.token,requirement.id);
    x.e.event(x.m.memoir,independent,'memoir',independent,'tool_result',{
      name:'fictional_report',result:long('Independent retained bakery observation').repeat(20)
    });
    x.e.tasks.finish(working.token,'success','Checked the public record.','packing-done');
    const listed=await owner.call('task_history',{task:independent,type:'tool_result',limit:100});
    assert.equal(listed.next,null);assert.ok(listed.events.length>0);
    for(const event of listed.events)events.set(event.seq,{task:independent,text:await eventText(owner,independent,event.seq)});
    const currentBefore=await owner.raw('read',{memoir:'memoir',page:'index'});assert.equal(currentBefore.isError,false);
    const db=x.e.store.db,before=logical(db),now=()=>new Date(x.now());
    assert.equal(Number(db.prepare('PRAGMA auto_vacuum').get()!.auto_vacuum),2,'a new file returns freed pages');
    // Ended today: nothing is rarely read yet.
    const early=packColdContent(db,{now:now()}) as any;assert.deepEqual([early.state,early.packed.texts],['maintained',0]);
    x.advance(15*day);
    const pass=packColdContent(db,{now:now(),packBytes:16<<10}) as any,packed=pass.packed;
    assert.equal(pass.state,'maintained');assert.ok(pass.endedTasks>=3&&packed.packs>1&&packed.texts>0&&packed.storedBytes<packed.bytes,JSON.stringify(pass));
    assert.deepEqual(logical(db),before);
    // What current readers read stays raw.
    const index=x.e.store.get(x.m.index)!.data.body as string,teaching=x.e.store.get('sys_index')!.data.body as string;
    assert.ok(index.length>=inlineLimit&&teaching.length>=inlineLimit);
    assert.deepEqual([codec(db,index),codec(db,teaching)],[0,0]);
    // The older item and every admitted original stay raw; later unselected testimony remains restricted.
    assert.equal(x.e.store.list('source').length,4);
    assert.equal(x.e.store.list('report-source').length,2);
    for(const s of x.e.store.list('source'))assert.equal(codec(db,s.data.content),0,'a source stays raw');
    const usage=contentUsage(db);assert.ok(usage.packed.texts===packed.texts&&usage.packed.storedBytes<usage.packed.bytes);
    validateContent(db);
    const backup=backupDatabase(x.e.databasePath,join(realpathSync(x.dir),'kept-packs'),1),retained=readFileSync(backup.file),copy=join(realpathSync(x.dir),'packed-disposable.sqlite');
    copyFileSync(backup.file,copy);assert.equal(checkUnitDatabase(copy).integrity,'ok');assert.deepEqual(readFileSync(backup.file),retained);
    // The next day's pass, with no task newly past 14 days and no change, is one query.
    x.advance(day);assert.equal((packColdContent(db,{now:now(),changed:false}) as any).state,'unchanged');
    // A fresh non-owner reader uses the retained public record after compression.
    // Select an actually packed event, not merely one belonging to an old task.
    const packedEvent=[...events].find(([seq])=>{
      const r=db.prepare('SELECT data,refs FROM events WHERE seq=?').get(seq)!;
      return rowAddresses(r).some(a=>Number(db.prepare('SELECT codec FROM content WHERE hash=?').get(Buffer.from(a,'hex'))!.codec)===2);
    });
    assert.ok(packedEvent,'at least one complete exposed tool result is actually packed');
    const reader=x.outside(x.contributor.token);await reader.startup();
    const current=await reader.raw('read',{memoir:'memoir',page:'index'});assert.equal(current.isError,false);assert.equal(current.text,currentBefore.text);
    assert.equal(await eventText(reader,packedEvent[1].task,packedEvent[0]),packedEvent[1].text);
    for(const kept of saved){
      const publication=await reader.call('publication_read',{memoir:'memoir',publication:kept.publication});assert.deepEqual(publication.sources,[kept.source]);
      const historical=await reader.raw('history_read',{memoir:'memoir',page:'index',snapshot:publication.changes[0].revision});
      assert.equal(historical.isError,false);assert.equal(historical.text,kept.markdown);
      const source=await reader.call('source_read',{memoir:'memoir',source:kept.source});assert.equal(source.content,kept.excerpt);
      assert.equal(source.contentSha256,addressOf(kept.excerpt));assert.equal(source.contentUtf8Bytes,Buffer.byteLength(kept.excerpt));
    }
    assert.equal(x.e.store.list('publication').length,3,'evidence reading creates no extra publication');
    assert.deepEqual(readFileSync(backup.file),retained);
  }finally{await x.close();}
});

test('erasing a memoir rewrites its packs: no erased byte stays in a pack or the file, shared text stays',()=>{
  const dir=mkdtempSync(join(tmpdir(),'memoir-packs-')),path=join(dir,'test.sqlite'),s=new Store(path);
  try{
    const old='2026-09-01T00:00:00.000Z',shared=long('Fictional shared teaching'),gone=long('Fictional erased harbor ledger'),kept=long('Fictional kept harbor ledger');
    for(const [memoir,own] of [['m1',gone],['m2',kept]]){
      s.put(row('task',`t_${memoir}`,memoir,{role:'memory'},'','','finished'));
      s.event(memoir,'a','memoir',`t_${memoir}`,'tool_result',{text:own,teaching:shared},old);
    }
    const pass=packColdContent(s.db,{now:new Date('2026-10-24T00:00:00Z')}) as any;
    assert.deepEqual([pass.packed.packs,pass.packed.texts],[1,3]);
    const packed=Buffer.from(s.db.prepare('SELECT body FROM content_pack').get()!.body as Uint8Array);
    // Remove m1: its rows, then its text, in one transaction.
    s.transaction(()=>{
      s.db.prepare("DELETE FROM events WHERE memoir='m1'").run();s.db.prepare("DELETE FROM records WHERE memoir='m1'").run();
      assert.deepEqual(eraseUnreferencedContent(s.db),{texts:1,bytes:Buffer.byteLength(gone),packs:{rewritten:1,removed:0}});
    });
    assert.deepEqual([readText(s.db,addressOf(shared)),readText(s.db,addressOf(kept))],[shared,kept]);
    validateContent(s.db);
    const packs=s.db.prepare('SELECT body FROM content_pack').all().map(r=>zstdDecompressSync(r.body as Uint8Array).toString());
    assert.equal(packs.length,1);assert.ok(packs[0].includes(kept)&&!packs[0].includes(gone));
    s.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    const file=readFileSync(path);
    assert.equal(file.includes(Buffer.from(gone.slice(0,200))),false,'the erased text is nowhere in the file');
    assert.equal(file.includes(packed.subarray(packed.length>>1,(packed.length>>1)+64)),false,'nor is the pack that held it');
  }finally{s.close();}
});

test('the daily pass removes text a rewritten record no longer holds, retrying while others write, and shows a deferral (review 7, recheck N2)',t=>{
  const dir=mkdtempSync(join(tmpdir(),'memoir-sweep-')),path=join(dir,'test.sqlite'),s=new Store(path),other=new Store(path);
  try{
    const first=long('Fictional first draft of the harbor page'),second=long('Fictional second draft of the harbor page');
    s.put(row('draft','d','m',{body:first}));s.put(row('draft','d','m',{body:second}));
    assert.equal(codec(s.db,first),0,'the overwritten text is still stored');
    // Another connection commits between each scan and its removal: every try is held off.
    const exec=DatabaseSync.prototype.exec;let writes=0;
    t.mock.method(DatabaseSync.prototype,'exec',function(this:DatabaseSync,sql:string){
      if(this===s.db&&sql==='BEGIN IMMEDIATE'){writes++;other.event('m','a','private','d','fictional_write',{n:writes},'2026-10-24T00:00:00Z');}
      return exec.call(this,sql);
    });
    const deferred=packColdContent(s.db,{now:new Date('2026-10-24T00:00:00Z'),retryWaitsMs:[0,0,0]}) as any;
    t.mock.restoreAll();
    assert.deepEqual([deferred.swept.deferred,deferred.swept.attempts],['concurrent_writes',4]);assert.equal(codec(s.db,first),0);
    assert.deepEqual([contentMaintenance(s.db)!.sweep,contentMaintenance(s.db)!.deferredSince],['deferred',deferred.swept.deferredSince]);
    // The next day sweeps again even with no change since; a quiet try removes it, overwriting its bytes.
    const swept=packColdContent(s.db,{now:new Date('2026-10-25T00:00:00Z'),changed:false}) as any;
    assert.deepEqual([swept.swept.texts,swept.swept.bytes,swept.swept.attempts],[1,Buffer.byteLength(first),1]);
    assert.equal(contentMaintenance(s.db)!.sweep,'done');assert.equal(contentMaintenance(s.db)!.deferredSince,undefined);
    assert.ok(Number.isNaN(codec(s.db,first)));assert.deepEqual(s.get('d')!.data,{body:second});
    s.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    assert.equal(readFileSync(path).includes(Buffer.from(first.slice(0,300))),false,'the overwritten text is nowhere in the file');
    validateContent(s.db);
  }finally{other.close();s.close();}
});

test('a text stored again while the sweep runs is never removed under its new row (recheck N1)',t=>{
  const dir=mkdtempSync(join(tmpdir(),'memoir-sweep-race-')),path=join(dir,'test.sqlite'),sweeper=new Store(path),writer=new Store(path);
  try{
    const quoted=long('Fictional draft wording a transcript quotes again');
    sweeper.put(row('draft','d','m',{body:quoted}));sweeper.put(row('draft','d','m',{body:'Fictional short draft.'}));
    sweeper.db.exec('PRAGMA busy_timeout=50');
    // The reviewer's interleaving: the sweep runs after the writer stored the
    // (already present) text and before it inserts the row holding it.
    const prepare=DatabaseSync.prototype.prepare;let pass:any;
    t.mock.method(DatabaseSync.prototype,'prepare',function(this:DatabaseSync,sql:string){
      // Here the writer cannot commit until this returns, so the pass ends busy rather than waiting.
      if(this===writer.db&&sql.startsWith('INSERT INTO events(')&&!pass)
        try{pass=packColdContent(sweeper.db,{now:new Date('2026-10-24T00:00:00Z'),retryWaitsMs:[0,0]});}catch(error){pass={error};}
      return prepare.call(this,sql);
    });
    writer.event('m','scribe','private','task_fict','tool_result',{text:quoted},'2026-10-24T00:00:00Z');
    t.mock.restoreAll();
    // The writer's transaction held the write lock: the sweep could not remove the text under it.
    assert.ok(pass.swept?.deferred==='concurrent_writes'||(pass.error?.errcode&0xff)===5,JSON.stringify(pass));
    const e=writer.db.prepare("SELECT data,refs FROM events WHERE type='tool_result'").get()!;
    assert.equal(resolveJson(writer.db,e).text,quoted);
    // Afterwards the text is held again, so a quiet sweep keeps it.
    sweeper.db.exec('PRAGMA busy_timeout=5000');
    const later=packColdContent(sweeper.db,{now:new Date('2026-10-25T00:00:00Z'),retryWaitsMs:[]}) as any;
    assert.equal(later.swept.texts,0);assert.equal(codec(sweeper.db,quoted),0);validateContent(sweeper.db);
  }finally{writer.close();sweeper.close();}
});

test('a text erased while a pack is being built stays out of that pack (recheck N4)',t=>{
  const dir=mkdtempSync(join(tmpdir(),'memoir-pack-erase-')),path=join(dir,'test.sqlite'),s=new Store(path),eraser=new Store(path);
  try{
    const old='2026-09-01T00:00:00.000Z',kept=long('Fictional kept harbor ledger'),gone=long('Fictional harbor ledger erased meanwhile');
    for(const [memoir,text] of [['m1',gone],['m2',kept]]){
      s.put(row('task',`t_${memoir}`,memoir,{role:'memory'},'','','finished'));
      s.event(memoir,'a','memoir',`t_${memoir}`,'tool_result',{text},old);
    }
    // Another process erases m1 after the pass read the texts, before it commits their pack.
    const exec=DatabaseSync.prototype.exec;let begins=0;
    t.mock.method(DatabaseSync.prototype,'exec',function(this:DatabaseSync,sql:string){
      if(this===s.db&&sql==='BEGIN IMMEDIATE'&&++begins===2)eraser.transaction(()=>{
        eraser.db.prepare("DELETE FROM events WHERE memoir='m1'").run();eraser.db.prepare("DELETE FROM records WHERE memoir='m1'").run();eraseUnreferencedContent(eraser.db);
      });
      return exec.call(this,sql);
    });
    const pass=packColdContent(s.db,{now:new Date('2026-10-24T00:00:00Z'),retryWaitsMs:[]}) as any;
    t.mock.restoreAll();
    assert.equal(begins>=2,true);assert.deepEqual([pass.packed.packs,pass.packed.texts],[1,1]);
    const packs=s.db.prepare('SELECT body FROM content_pack').all().map(r=>zstdDecompressSync(r.body as Uint8Array).toString());
    assert.ok(packs.length===1&&packs[0].includes(kept)&&!packs[0].includes(gone));
    assert.equal(readText(s.db,addressOf(kept)),kept);validateContent(s.db);
  }finally{eraser.close();s.close();}
});
