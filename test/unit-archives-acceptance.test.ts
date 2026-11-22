import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,generateKeyPairSync} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {existsSync,realpathSync,readFileSync,writeFileSync} from 'node:fs';
import {reserveExport,writeReadableExport,exportReadable} from '../src/readable-export.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {loadSystem} from '../src/system.ts';
import {RemoteWorkerReads} from '../src/remote-worker-client.ts';
import {issueRemoteReadCredential,revokeRemoteReadCredential} from '../src/remote-worker-api.ts';
import {workerTools} from '../src/runner.ts';
import {publicSigningKey} from '../src/delegated-read-auth.ts';
import {bindUnitPlacementAuthority,reserveUnitHandoverDestination,prepareUnitHandover,answerUnitHandoverChallenge,stageUnitHandover,verifyStagedUnitHandover,activateUnitHandover,retireUnitHandoverSource} from '../src/unit-handover.ts';
import {Engine} from '../src/engine/core.ts';
import {row,digest} from '../src/store.ts';
import {archiveInput,type UnitArchiveSeed,type ArchiveHistoryRow} from '../src/archive-storage.ts';
import {storeSnapshot} from '../src/review-snapshots.ts';
import {ModelInputWriter} from '../src/model-input.ts';
import {setup,prepare,markdown,fixtureTeaching,fixtureScribe,worker} from './helpers.ts';
import {createUnitEngine,openUnitEngine} from '../src/unit.ts';
import {storedRow,eraseUnreferencedContent,readText,addressOf} from '../src/content.ts';
import {packColdContent} from '../src/content-packs.ts';
import {sharedCommands} from '../src/shared-commands.ts';
import {join} from 'node:path';
import {MemoryBridge} from '../src/memory-bridge.ts';
import {longIds,resolveArguments,handleFor} from '../src/handles.ts';
import {prepareDrafts} from './snapshot-fixture.ts';

const key=()=>randomUUID();
const PRIVATE_EDITOR='PRIVATE-EDITOR-ARCHIVE-CANARY';
const PRIVATE_UNSENT='PRIVATE-UNSENT-ARCHIVE-CANARY';
const policyLead='This policy guide explains how workshop records preserve testimony and help readers find the detail they need. A useful account distinguishes what someone reported from what a later writer concludes, keeping uncertainty visible rather than turning an incomplete observation into a settled fact. The index supplies the common purpose of that work and directs readers to narrower guidance when a particular qualification needs more attention. Revisions may improve the explanation without making the earlier account disappear. The policy statements below retain their own evidence so a reader can check both the current wording and the reasons for a change.';
const localPolicyLead="Local editorial policy preserves the fictional supplier's qualification. This detail concerns how a writer keeps the limits of a reported statement visible when preparing guidance that someone else will use. A qualification belongs with the claim it limits, so a reader should not need to guess whether a general statement applies to a narrower situation. The broader policy guide introduces the purpose of preserving testimony; this page explains why the particular limit remains attached to its subject. Changing a heading or improving a route can make the detail easier to find, but neither change establishes stronger evidence or makes an uncertainty disappear.";

/* Current ordinary writers create exact publications and settled work. The
 * sealed copy below classifies only memoir metadata as old public guidance;
 * page/revision/task/event/history payloads stay exact. Native-only edit-preparation and short-handle
 * observations are excluded from this synthetic pre-companion layout; they
 * remain exact in the actual producer and its recorded events. This is synthetic
 * historical input, not execution of a retired release or guidance authority. */
function legacyGuidanceFixture(rename=false){
  const f=setup(),{e,m,a,s}=f;
  const outsider=e.createCredential(m.memoir,'Ordinary archive reader','ordinary',[m.memoir]);
  const outsiderSession=e.contexts.open(outsider.token,key());prepare(e,outsiderSession.token,outsiderSession.entry);
  e.unsent.add(outsiderSession.token,m.memoir,{kind:'report',text:PRIVATE_UNSENT},key());
  const privateSource=e.admitSource(m.editor,a.account,'Private editor decision',PRIVATE_EDITOR);
  const archives=(['guidance','writing'] as const).map(kind=>{
    const producer=setup(),{e,a}=producer,scope=producer.m.memoir;
    const root=e.memoir(scope).data.index as string;
    const original=`The ${kind} policy preserves qualified testimony and useful navigation.`;
    const revised=`The ${kind} policy preserves qualified testimony, useful navigation, and explicit uncertainty.`;
    const longEvidence=`${original}\n${revised}\nLocal editorial policy preserves the fictional supplier's qualification.\n`+`Exact archived ${kind} evidence é 日本語. `.repeat(55);
    const source=e.admitSource(scope,a.account,`Fictional ${kind} policy testimony`,longEvidence);
    let child='';
    const publish=(body:string,first:boolean)=>{
      const assignment=`Retain the fictional ${kind} policy with its source and canonical local detail.`;
      const launch=fixtureScribe(e,scope,{assignment}),task=launch.task;
      const w=e.tasks.start(task,key(),key());prepare(e,w.token,w.entry);prepare(e,w.token,root);
      e.sourceRead(w.token,source);
      if(first)child=e.draft(w.token,null,markdown('Local policy',`${localPolicyLead}[^a]\n\n[^a]: ${source}`),key()).page;
      else prepare(e,w.token,child);
      e.prepareEdit(w.token,root);e.draft(w.token,root,markdown('Index',`${policyLead}\n\n${body}[^a]\n\n[[local-policy]] explains the narrower fictional policy.\n\n[^a]: ${source}`),key());
      prepareDrafts(e,w.token);const reviewed=e.review(w.token,first?'Initial guidance':'Qualified guidance','Preserve the testimony and its retained earlier version.',[source],key());
      const publication=e.publish(w.token,reviewed.token,key()).publication;
      const run='archive-acceptance-run-'+key(),actor=e.session(w.token).actor;
      e.store.put(row('runner',run,scope,{session:w.session},actor,task,'finished'));
      const messages=[{role:'user',content:longEvidence},{role:'assistant',content:'Scripted retained input; this is not real-model evidence.'}];
      new ModelInputWriter(e.store,{memoir:scope,actor,task,run,session:w.session}).event({call:`${run}:1`,messages},'memoir',e.now());
      e.tasks.finish(w.token,'success','Retained the fictional editorial policy.',key());
      return {task,session:w.session,publication,messages,run};
    };
    const first=publish(original,true),second=publish(revised,false);
    if(rename&&kind==='guidance'){
      // Ordinary writers may rename within the same canonical parent. Their
      // public work is valid archive input; a private editor task is not.
      const accepted=fixtureScribe(e,scope,{assignment:'Rename the fictional retained guidance child while preserving identity and wording.'});
      const w=e.tasks.start(accepted.task,key(),key());prepare(e,w.token,w.entry);for(const page of [...w.required,root,child])prepare(e,w.token,page);
      const before=structuredClone(e.page(child));assert.equal(before.name,'local-policy');
      assert.equal(e.store.get(accepted.task)!.data.role,'report');
      e.prepareEdit(w.token,root);e.prepareEdit(w.token,child);e.renamePage(w.token,child,'Policy detail',key());
      prepareDrafts(e,w.token);const review=e.review(w.token,'Rename retained guidance child','The identity, canonical parent and supported wording stay the same.',[],key());
      assert.equal(review.reviewers?.length??0,0,'ordinary rename uses its own publication review');
      const publication=e.publish(w.token,review.token,key()).publication;e.tasks.finish(w.token,'success','Renamed the fictional guidance child.',key());
      assert.equal(e.store.get(publication)!.data.task,accepted.task);
      assert.deepEqual([e.page(child).id,e.page(child).parent,e.page(child).body],[before.id,before.parent,before.body]);
      assert.equal(e.page(child).name,'policy-detail');assert.ok(e.page(root).links.some(l=>l.target===child&&!l.door));
    }
    const revisions=e.store.list('revision',{memoir:scope});
    const history=e.store.db.prepare('SELECT * FROM history_order WHERE memoir=? ORDER BY seq').all(scope);
    const events=e.store.db.prepare('SELECT * FROM events WHERE memoir=? ORDER BY seq').all(scope);
    return {engine:e,kind,scope,root,child,source,original,revised,longEvidence,first,second,revisions,history,events};
  });
  const close=e.close.bind(e);e.close=()=>{try{close();}finally{for(const a of archives)a.engine.close();}};
  return {...f,outsider,outsiderSession,privateSource,archives};
}

test('synthetic historical guidance starts from actual ordinary publications and settled scribe work',()=>{
  const f=legacyGuidanceFixture();try{
    const seed=seedOf(f);
    for(const a of f.archives){
      const archived=seed.archives.find(r=>r.scope===a.scope)!;
      const observed=Number(a.engine.store.db.prepare("SELECT count(*) n FROM records WHERE memoir=? AND kind IN ('edit-preparation','handle')").get(a.scope)!.n);
      const all=Number(a.engine.store.db.prepare('SELECT count(*) n FROM records WHERE memoir=?').get(a.scope)!.n);
      assert.equal(archived.records.length+observed,all,'exclude only named native edit/handle observations from synthetic historical input');
      for(const h of a.engine.store.list('handle',{memoir:a.scope})){assert.deepEqual(h.data,{});assert.ok(a.engine.store.get(h.parent),'synthetic exclusion removes only current presentation names, not their retained referents');}
      for(const r of archived.records)assert.deepEqual(r,{...a.engine.store.get(r.id)!,...(r.id===a.scope?{data:{...a.engine.memoir(a.scope).data,kind:a.kind,budget:f.m.memoir}}:{})},'Only copied home kind/budget change; every retained page/source/history/work record stays exact.');
      assert.deepEqual(archived.history,a.history);
      assert.deepEqual(archived.events,a.events.map(({refs,...r}:any)=>({...r,data:storedRow<any>(a.engine.store.db,{...r,refs}).data})));
      assert.equal(a.engine.memoir(a.scope).data.kind,'ordinary');
      assert.equal(a.engine.page(a.child).parent,a.root);
      assert.equal(a.engine.store.get(a.first.task)!.state,'finished');
      assert.equal(a.engine.store.get(a.second.task)!.state,'finished');
      assert.ok(a.revisions.some(r=>r.data.page.body.includes(a.original)));
      assert.ok(a.revisions.some(r=>r.data.page.body.includes(a.revised)));
      assert.ok(a.events.length>0);assert.ok(a.history.length>=4);
      assert.deepEqual(a.engine.store.get(a.first.publication)!.data.sources,[a.source]);
    }
    assert.match(f.e.store.get(f.privateSource)!.data.content,/PRIVATE-EDITOR/);
    assert.equal(f.e.store.list('task').filter(t=>!['finished','failed','stopped'].includes(t.state)).length,0);
  }finally{f.e.close();}
});


type LegacyFixture=ReturnType<typeof legacyGuidanceFixture>;
const selector=(a:LegacyFixture['archives'][number])=>a.kind==='guidance'?'report-guidance':'writing-guidance';
function seedOf(f:LegacyFixture):UnitArchiveSeed{
  const decode=(e:Engine,table:'records'|'events',scope:string)=>e.store.db.prepare(`SELECT * FROM ${table} WHERE memoir=? ORDER BY ${table==='records'?'id':'seq'}`).all(scope).map(raw=>{
    const {refs,...logical}=storedRow<any>(e.store.db,raw);return logical;
  });
  return {memoir:f.m.memoir,ordinaryRoot:f.m.index,editorScope:f.m.editor,editorRoot:f.e.memoir(f.m.editor).data.index,
    archives:f.archives.map(a=>({scope:a.scope,root:a.root,kind:a.kind,records:decode(a.engine,'records',a.scope).filter(r=>!['edit-preparation','handle'].includes(r.kind)).map(r=>r.id===a.scope?{...r,data:{...r.data,kind:a.kind,budget:f.m.memoir}}:r),
      history:a.history as unknown as ArchiveHistoryRow[],events:decode(a.engine,'events',a.scope)}))};
}
function archivedFixture(rename=false,fullTeaching=false){
  const legacy=legacyGuidanceFixture(rename),seed=seedOf(legacy),directory=join(realpathSync(legacy.dir),'archive-target');
  const {engine:e,unit}=createUnitEngine(directory,'Workshop archives',key(),{systemPages:fullTeaching?loadSystem():fixtureTeaching,archiveSeed:seed} as any);
  const owner=e.createCredential(unit.memoir,'New unit owner','owner'),reader=e.createCredential(unit.memoir,'New unit reader','ordinary');
  const s=e.contexts.open(reader.token,key()),o=e.contexts.open(owner.token,key());prepare(e,s.token,s.entry);prepare(e,o.token,o.entry);
  const privateSource=e.admitSource(unit.editor.scope,owner.credential,'Private editor target testimony',PRIVATE_EDITOR);
  return {legacy,seed,e,unit,directory,owner,reader,s,o,privateSource,close:()=>{e.close();legacy.e.close();}};
}
async function archiveCall(e:Engine,token:string,archive:string,name:string,args:Record<string,unknown>={}):Promise<any>{
  const command=sharedCommands(true).find(c=>c.name===name);assert.ok(command,`${name} is in shared canonical command catalog`);
  return longIds(e.store,await command.execute(e,token,resolveArguments(e.store,{...args,archive})));
}
async function historical(e:Engine,token:string,archive:string,page:string,snapshot:string):Promise<any>{
  let out=await archiveCall(e,token,archive,'history_read',{page,snapshot});
  if(out.status==='withheld'){
    for(const missing of out.missing)await historical(e,token,archive,missing.page,snapshot);
    out=await archiveCall(e,token,archive,'history_read',{page,snapshot});
  }
  return out;
}

test('original public guidance identities, exact historical text, sources and recorded scribe inputs survive sealing',async()=>{
  const f=archivedFixture();try{
    assert.equal(f.unit.memoir,f.legacy.m.memoir);assert.equal(f.unit.editor.scope,f.legacy.m.editor);
    assert.equal(f.unit.ordinary.root,f.legacy.m.index);
    for(const a of f.legacy.archives){
      const archive=selector(a),revision=a.revisions.find(r=>r.data.reason===a.first.publication&&r.parent===a.root)!.id;
      for(const id of [a.scope,a.root,a.child,a.source,a.first.task,a.first.publication])assert.equal(f.e.store.get(id),undefined,'archive rows never become live Store records');
      const before=f.e.store.db.prepare('SELECT * FROM credits ORDER BY session,page').all();
      const out=await historical(f.e,f.s.token,archive,'index',revision);
      assert.equal(out.status,'delivered');assert.match(out.markdown,new RegExp(a.original.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));assert.equal(out.currentReadingCredit,false);
      const source=await archiveCall(f.e,f.s.token,archive,'source_read',{source:a.source});
      assert.equal(source.content,a.longEvidence);assert.equal(source.citableHere,false);
      const latest=a.revisions.findLast(r=>r.parent===a.root)!.id;
      await historical(f.e,f.s.token,archive,'index',latest);
      const history=await archiveCall(f.e,f.s.token,archive,'page_history',{page:'index',snapshot:latest});
      assert.ok(history.revisions.some((r:any)=>r.revision===revision));
      const publication=await archiveCall(f.e,f.s.token,archive,'publication_read',{publication:a.first.publication});
      assert.deepEqual(publication.sources,[a.source]);assert.equal(publication.task,a.first.task);
      const events=await archiveCall(f.e,f.s.token,archive,'task_history',{task:a.first.task,type:'model_request'});
      assert.equal(events.events.length,1);
      const detail=await archiveCall(f.e,f.s.token,archive,'task_history_event',{task:a.first.task,event:events.events[0].seq,limit:16000});
      assert.equal(detail.nextOffset,null);const logical=JSON.parse(detail.text);
      assert.deepEqual(logical.data?.messages??logical.messages,a.first.messages,'retained model input resolves archive runner/session/node links');
      assert.deepEqual(f.e.store.db.prepare('SELECT * FROM credits ORDER BY session,page').all(),before,'historical delivery grants no current reading');
    }
  }finally{f.close();}
});

test('archive canonical history withholds unread ancestors and public evidence cannot cross archive or editor scopes',async()=>{
  const f=archivedFixture();try{
    const a=f.legacy.archives[0],archive=selector(a),revision=a.revisions.find(r=>r.parent===a.child)!.id;
    const withheld=await archiveCall(f.e,f.s.token,archive,'history_read',{page:'local-policy',snapshot:revision});
    assert.equal(withheld.status,'withheld');assert.ok(withheld.missing.some((r:any)=>r.page==='index'));
    await historical(f.e,f.s.token,archive,'index',revision);
    const delivered=await archiveCall(f.e,f.s.token,archive,'history_read',{page:'local-policy',snapshot:revision});assert.equal(delivered.status,'delivered');
    const refusal=async(source:string)=>{try{await archiveCall(f.e,f.s.token,archive,'source_read',{source});return 'accepted';}catch(error:any){return error.code;}};
    assert.equal(await refusal(f.privateSource),await refusal('s_unknown'));
    assert.notEqual(await refusal(f.privateSource),'accepted');
    assert.equal(await refusal(f.legacy.archives[1].source),await refusal('s_unknown'));
    await assert.rejects(()=>archiveCall(f.e,f.s.token,archive,'history_read',{page:f.unit.editor.root,snapshot:revision}));
  }finally{f.close();}
});

test('archive records are immutable through raw SQL including same-ID replace and leave live sources and write destinations unavailable',async()=>{
  const f=archivedFixture();try{
    for(const table of ['archive_records','archive_history_order','archive_events','archive_seals']){
      const first=f.e.store.db.prepare(`SELECT * FROM ${table} LIMIT 1`).get();assert.ok(first,table);
      const column=Object.keys(first)[0];
      assert.throws(()=>f.e.store.db.exec(`UPDATE ${table} SET ${column}=${column}`),table+' update');
      assert.throws(()=>f.e.store.db.exec(`DELETE FROM ${table}`),table+' delete');
      assert.throws(()=>f.e.store.db.exec(`INSERT OR REPLACE INTO ${table} SELECT * FROM ${table}`),table+' replace');
    }
    for(const a of f.legacy.archives){
      assert.throws(()=>f.e.read(f.s.token,a.root));
      assert.throws(()=>f.e.fund(a.scope,100,key()));
      assert.throws(()=>f.e.createCredential(a.scope,'Forbidden'));
      assert.throws(()=>f.e.unsent.add(f.o.token,a.scope,{kind:'report',text:'Do not modify sealed history.'},key()));
      assert.throws(()=>f.e.store.put(row('source',a.source,a.scope,{content:'replacement'})));
      assert.equal(f.e.store.get(a.source),undefined);
    }
    const catalog=f.e.memoirsForAccount(f.reader.token);assert.equal(catalog.items.filter(x=>x.kind==='guidance'||x.kind==='writing').length,0);
    const current=f.e.currentPagesForAccount(f.reader.token);assert.doesNotMatch(JSON.stringify(current),/qualified testimony|PRIVATE-EDITOR/);
  }finally{f.close();}
});

test('archive-only long text and model evidence survive the actual content pack sweep and reopen',async()=>{
  const f=archivedFixture();let reopened:Engine|undefined;try{
    const a=f.legacy.archives[0],archive=selector(a);
    assert.equal(readText(f.e.store.db,addressOf(a.longEvidence)),a.longEvidence);
    f.e.store.transaction(()=>eraseUnreferencedContent(f.e.store.db));
    packColdContent(f.e.store.db,{changed:true,now:new Date('2030-01-01T00:00:00Z'),days:0});
    assert.equal(readText(f.e.store.db,addressOf(a.longEvidence)),a.longEvidence);
    f.e.close();reopened=openUnitEngine(f.directory);
    const s=reopened.contexts.open(f.reader.token,key());prepare(reopened,s.token,s.entry);
    assert.equal((await archiveCall(reopened,s.token,archive,'source_read',{source:a.source})).content,a.longEvidence);
    const events=await archiveCall(reopened,s.token,archive,'task_history',{task:a.first.task,type:'model_request'});
    const detail=await archiveCall(reopened,s.token,archive,'task_history_event',{task:a.first.task,event:events.events[0].seq,limit:16000});
    const logical=JSON.parse(detail.text);assert.deepEqual(logical.data?.messages??logical.messages,a.first.messages);
  }finally{reopened?.close();try{f.e.close();}catch{}f.legacy.e.close();}
});

test('historical source delivery never grants ordinary publication evidence authority',async()=>{
  const f=archivedFixture();try{
    f.e.fund(f.unit.memoir,100000,key());
    const task=fixtureScribe(f.e,f.unit.memoir,{assignment:'Check local current prose.'}).task;
    const w=f.e.tasks.start(task,key(),key());prepare(f.e,w.token,w.entry);prepare(f.e,w.token,f.unit.ordinary.root);f.e.prepareEdit(w.token,f.unit.ordinary.root);
    const a=f.legacy.archives[0],archive=selector(a);
    const source=await archiveCall(f.e,w.token,archive,'source_read',{source:a.source});assert.equal(source.citableHere,false);
    const located=await archiveCall(f.e,w.token,archive,'source_locate',{source:a.source});
    const passage=await archiveCall(f.e,w.token,archive,'source_passage',{source:a.source,version:located.version,offset:0,limit:80});
    assert.equal(f.e.store.get(a.source),undefined);
    f.e.draft(w.token,f.unit.ordinary.root,markdown('Index','This is the current ordinary workshop introduction. It explains how readers should approach the account being developed here while keeping earlier guidance available for investigation. An old instruction can explain why someone once wrote a passage without establishing that the instruction still governs current work. Readers need to distinguish that historical explanation from the testimony supporting a new claim. The present memoir therefore keeps its own account intelligible, with useful context before detail and evidence attached to what it supports. Looking back should clarify the record without silently turning a former rule into a new obligation.'),key());
    assert.throws(()=>f.e.review(w.token,'Current prose','Historical reading grants no new source authority.',[a.source],key()));
    if(passage.receipt)assert.throws(()=>f.e.review(w.token,'Current prose','Historical passage is not ordinary publication evidence.',[],key(),[passage.receipt]));
    assert.equal(f.e.store.list('publication',{memoir:f.unit.memoir}).length,0);
  }finally{f.close();}
});


test('invalid archival ownership and ambiguous identities refuse before a destination is installed',()=>{
  const f=legacyGuidanceFixture();try{
    const seed=seedOf(f),otherScope='m_'+'f'.repeat(32);
    const mutations:[string,(s:any)=>void][]=[
      ['duplicate-scope',s=>s.archives.push(structuredClone(s.archives[0]))],
      ['editor-as-public',s=>s.archives[0].scope=s.editorScope],
      ['ordinary-as-public',s=>s.archives[0].scope=s.memoir],
      ['wrong-owner',s=>s.archives[0].records.find((r:any)=>r.kind==='memoir').data.budget=otherScope],
      ['missing-root',s=>s.archives[0].records=s.archives[0].records.filter((r:any)=>r.id!==s.archives[0].root)],
      ['private-kind',s=>s.archives[0].kind='editor'],
      ['unknown-field',s=>s.archives[0].surprise='Do not silently discard this input.'],
    ];
    for(const [name,mutate]of mutations){
      const changed=structuredClone(seed);mutate(changed);const destination=join(f.dir,name);
      assert.throws(()=>createUnitEngine(destination,'Invalid seed',key(),{systemPages:fixtureTeaching,archiveSeed:changed} as any),name);
      assert.equal(existsSync(destination),false,name+' installed no target');
    }
    assert.deepEqual(seedOf(f),seed,'refused target mutations do not alter the legacy source');
  }finally{f.e.close();}
});

test('real verified handover preserves sealed archives and fences the old reader',async()=>{
  const f=archivedFixture(),destination=join(realpathSync(f.legacy.dir),'archive-successor');
  const privateKey=()=>generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'jwk'});
  const retained=f.e.store.db.prepare('SELECT * FROM archive_seals ORDER BY archive').all();
  f.e.close();
  const predecessor=bindUnitPlacementAuthority(f.directory,{memoir:f.unit.memoir,generation:1,privateKey:privateKey()}),successorKey=privateKey();
  const server=createServer(async(req,res)=>{
    try{const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));
      const result=answerUnitHandoverChallenge(destination,JSON.parse(Buffer.concat(chunks).toString()));
      res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(result));
    }catch{res.writeHead(400);res.end('{}');}
  });server.listen(0,'127.0.0.1');await once(server,'listening');
  let successor:Engine|undefined;
  try{
    const endpoint=`http://127.0.0.1:${(server.address() as any).port}/m/handover/v1/commands`;
    const reservation=reserveUnitHandoverDestination(destination,{memoir:f.unit.memoir,operation:'archive-move',predecessor,
      successor:{generation:2,publicKey:publicSigningKey(successorKey),endpoint},privateKey:successorKey});
    const pkg=await prepareUnitHandover(f.directory,{memoir:f.unit.memoir,generation:1,operation:'archive-move',successor:reservation.successor,processesStopped:true});
    stageUnitHandover(destination,pkg);await verifyStagedUnitHandover(pkg);
    const active=await activateUnitHandover(destination,{memoir:f.unit.memoir,operation:'archive-move',commitment:pkg.signed.document.commitment,processesStopped:true});retireUnitHandoverSource(f.directory,active.receipt);
    assert.throws(()=>openUnitEngine(f.directory),{code:'unit_fenced'});
    successor=openUnitEngine(destination);
    assert.deepEqual(successor.store.db.prepare('SELECT * FROM archive_seals ORDER BY archive').all(),retained);
    const s=successor.contexts.open(f.reader.token,key());prepare(successor,s.token,s.entry);
    for(const a of f.legacy.archives){
      assert.equal((await archiveCall(successor,s.token,selector(a),'source_read',{source:a.source})).content,a.longEvidence);
      assert.equal(successor.store.get(a.source),undefined);
    }
  }finally{successor?.close();server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));f.legacy.e.close();}
});


test('canonical archive discovery and historical nextRead preserve old names after rename and a colliding live index',()=>{
  const f=archivedFixture(true);try{
    const bridge=new MemoryBridge(f.e,f.reader.token,false,Infinity,'workshop'),context=key(),reader=bridge.hostReader(context);
    prepare(f.e,reader.token,reader.entry);
    const call=(name:string,args:any={})=>{
      const result=bridge.call(name,{memoir:'workshop',...args},context,key());
      assert.ok(!result.isError,JSON.stringify(result));const text=result.content[0].text;
      const split=text.indexOf('\n\n');let data:any;
      try{data=JSON.parse(text);}catch{data=JSON.parse(text.slice(0,split));}
      return {data,text};
    };
    const directory=call('archives').data;assert.deepEqual(directory.archives.map((x:any)=>x.archive).sort(),['report-guidance','writing-guidance']);
    const listed=call('archives',{archive:'report-guidance'}).data;
    assert.ok(listed.pages.some((p:any)=>p.page==='policy-detail'));assert.ok(!listed.pages.some((p:any)=>p.page==='local-policy'));
    const a=f.legacy.archives[0],old=a.revisions.find(r=>r.parent===a.child&&r.data.reason===a.first.publication)!.id;
    const handle=call('archives',{archive:'report-guidance'}).data.pages.find((p:any)=>p.page==='index').snapshot;
    assert.match(handle,/^r-/);
    // Use the actual retained revision handle, as publication/history discovery returns.
    const oldHandle=handleFor(f.e.store,'r',old);
    const first=call('history_read',{archive:'report-guidance',page:'local-policy',snapshot:oldHandle}).data;
    assert.equal(first.status,'withheld');
    for(const missing of first.missing){
      assert.equal(missing.nextRead.arguments.archive,'report-guidance');assert.equal(missing.nextRead.arguments.page,'index');
      const prep=call(missing.nextRead.operation,missing.nextRead.arguments);
      assert.match(prep.text,/\[\[local-policy\]\]/);assert.doesNotMatch(prep.text,/\[\[policy-detail\]\]/);
    }
    const oldRead=call('history_read',{archive:'report-guidance',page:'local-policy',snapshot:oldHandle});assert.equal(oldRead.data.status,'delivered');
    assert.match(oldRead.text,/Local editorial policy preserves/);assert.doesNotMatch(oldRead.text,/[pr]_[a-f0-9]{32}/);
    const current=bridge.call('read',{memoir:'workshop',page:'index'},context,key());
    assert.match(current.content[0].text,/organization will grow/);assert.doesNotMatch(current.content[0].text,/qualified testimony/);
    const deny=bridge.call('source_read',{memoir:'workshop-editor-memory',archive:'report-guidance',source:'s-unknown'},context,key());assert.equal(deny.isError,true);
  }finally{f.close();}
});


test('ordinary complete export separates exact archives from current citable sources without observation effects',()=>{
  const f=archivedFixture();try{
    const before={credits:f.e.store.db.prepare('SELECT * FROM credits').all(),sessions:f.e.store.list('session'),events:f.e.store.db.prepare('SELECT count(*) n FROM events').get()};
    const snapshot=f.e.exportForAccount(f.reader.token);
    assert.equal(snapshot.archives!.length,2);assert.doesNotMatch(JSON.stringify(snapshot),/PRIVATE-EDITOR|PRIVATE-UNSENT/);
    for(const a of f.legacy.archives){
      const archive=snapshot.archives!.find(x=>x.scope===a.scope)!;
      assert.deepEqual([...archive.revisions].sort((a,b)=>a.id.localeCompare(b.id)),[...a.revisions].sort((a,b)=>a.id.localeCompare(b.id)));
      assert.deepEqual(archive.revisionOrder,a.history);
      assert.equal(archive.sources.find(x=>x.id===a.source)!.data.content,a.longEvidence);
      assert.ok(!snapshot.sources.some(x=>x.id===a.source));assert.ok(!snapshot.pages.some(x=>x.id===a.root));
      assert.ok(archive.events.some(x=>x.type==='model_request'&&x.data.messages[0].content===a.longEvidence));
    }
    assert.deepEqual({credits:f.e.store.db.prepare('SELECT * FROM credits').all(),sessions:f.e.store.list('session'),events:f.e.store.db.prepare('SELECT count(*) n FROM events').get()},before);
    const destination=join(realpathSync(f.legacy.dir),'rendered-export');writeReadableExport(reserveExport(destination),snapshot);
    assert.ok(existsSync(join(destination,'Complete.json')));
    assert.match(readFileSync(join(destination,'Start.md'),'utf8'),/Archives/);
    assert.equal(JSON.parse(readFileSync(join(destination,'Snapshot.json'),'utf8')).archives.length,2);
  }finally{f.close();}
});

test('actual account HTTP export package carries every retained archive file and completes at the receiver',async()=>{
  const f=archivedFixture(false,true),server=createMemoryService(f.e);server.listen(0,'127.0.0.1');await once(server,'listening');
  try{
    const connection=join(realpathSync(f.legacy.dir),'archive-connection.json');
    writeFileSync(connection,JSON.stringify({endpoint:`http://127.0.0.1:${(server.address() as any).port}/v1/commands`,credential:f.reader.token}),{mode:0o600});
    const destination=join(realpathSync(f.legacy.dir),'http-export');await exportReadable(connection,destination);
    assert.ok(existsSync(join(destination,'Complete.json')));
    const snapshot=JSON.parse(readFileSync(join(destination,'Snapshot.json'),'utf8'));assert.equal(snapshot.archives.length,2);
    for(const a of f.legacy.archives)assert.equal(snapshot.archives.find((x:any)=>x.scope===a.scope).sources.find((x:any)=>x.id===a.source).data.content,a.longEvidence);
  }finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));f.close();}
});


test('an actual child-before-parent atomic publication archives without rewriting history sequence',async()=>{
  const f=setup(),producer=setup();let target:Engine|undefined;try{
    const {m}=f,{e}=producer,scope=producer.m.memoir;
    const root=e.memoir(scope).data.index,w=worker(e,scope);prepare(e,w.token,root);
    const child=e.draft(w.token,null,markdown('Nested child','Fictional nested guidance explains a particular case. A reader reaches this detail through the broader subject page, which supplies the setting needed to understand why the case has its own treatment. The narrow page keeps the particular explanation together instead of asking the index to carry every distinction. Its place in the hierarchy should make that relationship visible even when later revisions change the surrounding wording. Investigating an earlier version still requires the context that introduced it at the time, so an old example is understood with its own parent rather than with a later replacement.'),key()).page;
    const parent=e.draft(w.token,null,markdown('New parent','Fictional parent guidance explains its child. This area introduces the common setting for a narrower case and tells a reader why that detail may be useful. It should carry enough context to make the route intelligible without reproducing the entire example or forcing every reader into it. The child develops the particular explanation, while this page keeps the subject and its boundaries clear. As the account evolves, the relationship between the two pages remains part of what a historical reader needs to understand. A later arrangement should not be substituted for the context that accompanied an earlier version.\n\n[[nested-child]] gives a particular case.'),key()).page;
    e.prepareEdit(w.token,root);e.draft(w.token,root,markdown('Index','Fictional guidance preserves an organized canonical tree. The index introduces the shared purpose of the record and gives readers a route into more detailed subjects. It does not need to repeat every explanation that belongs lower in the tree; its job is to make those areas recognizable and explain when following them would help. The subject introduced here has a narrower example under its own parent, allowing common context and particular detail to be read at the appropriate level. Earlier arrangements remain useful for understanding how the account developed, with the original relationships preserved alongside their wording.\n\n[[new-parent]] explains the area.'),key());
    prepareDrafts(e,w.token);const review=e.review(w.token,'Organize fictional guidance','Created a nested fictional guidance tree.',[],key());
    const publication=e.publish(w.token,review.token,key()).publication;e.tasks.finish(w.token,'success','Saved fictional hierarchy.',key());
    const records=e.store.db.prepare("SELECT * FROM records WHERE memoir=? AND kind NOT IN ('edit-preparation','handle') ORDER BY rowid").all(scope).map(raw=>{const {refs,...r}=storedRow<any>(e.store.db,raw);return r;});
    const history=e.store.db.prepare('SELECT seq,revision,memoir,page,reason FROM history_order WHERE memoir=? ORDER BY seq').all(scope);
    const events=e.store.db.prepare('SELECT * FROM events WHERE memoir=? ORDER BY seq').all(scope).map(raw=>{const {refs,...r}=storedRow<any>(e.store.db,raw);return r;});
    const group=history.filter(h=>h.reason===publication);assert.deepEqual(group.map(h=>h.page),[child,parent,root]);
    const seed={memoir:m.memoir,ordinaryRoot:m.index,editorScope:m.editor,editorRoot:f.e.memoir(m.editor).data.index,
      archives:[{scope,root,kind:'guidance',records:records.map(r=>r.id===scope?{...r,data:{...r.data,kind:'guidance',budget:m.memoir}}:r),history,events}]};
    const created=createUnitEngine(join(realpathSync(f.dir),'nested-archive'),'Nested historical guidance',key(),{systemPages:fixtureTeaching,archiveSeed:seed} as any);target=created.engine;
    assert.deepEqual(target.store.db.prepare('SELECT seq,revision,memoir,page,reason FROM archive_history_order WHERE archive=? ORDER BY seq').all(scope),history);
    const reader=target.createCredential(created.unit.memoir,'Reader','ordinary'),s=target.contexts.open(reader.token,key());prepare(target,s.token,s.entry);
    const revision=String(group[0].revision),out=await archiveCall(target,s.token,'report-guidance','history_read',{page:'nested-child',snapshot:revision});
    assert.equal(out.status,'withheld');assert.deepEqual(out.missing.map((x:any)=>x.page),['index','new-parent']);
    const read=await historical(target,s.token,'report-guidance','nested-child',revision);assert.equal(read.status,'delivered');assert.match(read.markdown,/particular case/);
  }finally{target?.close();producer.e.close();f.e.close();}
});


test('sealed remote worker reads archived public history using source namespaced handles but gains no private or task authority',async()=>{
  const f=archivedFixture(false,true),server=createMemoryService(f.e);server.listen(0,'127.0.0.1');await once(server,'listening');
  const receiver=createUnitEngine(join(realpathSync(f.legacy.dir),'archive-reader'),'Receiving workshop',key());
  try{
    const issued=issueRemoteReadCredential(f.e,f.unit.memoir,'Fictional archive reader');
    receiver.engine.fund(receiver.unit.memoir,100000,key());
    receiver.engine.remoteReads=new RemoteWorkerReads(receiver.engine,()=>[{from:receiver.unit.memoir,name:'upstream',target:f.unit.memoir,
      endpoint:`http://127.0.0.1:${(server.address() as any).port}/v1/commands`,token:issued.token}]);
    const w=worker(receiver.engine,receiver.unit.memoir),tools=workerTools(receiver.engine,w.token,'report');
    const call=async(name:string,args:any)=>{const tool=tools.find(t=>t.name===name)!;assert.ok(tool);const prepared=tool.prepareArguments?await tool.prepareArguments(args):args;return JSON.parse((await tool.execute(key(),prepared as any) as any).content[0].text);};
    const listed=(await call('archives',{memoir:'upstream',archive:'report-guidance'})).result;
    const index=listed.pages.find((p:any)=>p.page==='index');assert.ok(index);assert.match(index.snapshot,/^upstream\/[a-f0-9]{16}\/r-/);
    const page=(await call('history_read',{memoir:'upstream',archive:'report-guidance',page:'index',snapshot:index.snapshot})).result;
    assert.equal(page.status,'delivered');assert.match(page.markdown,/qualified testimony/);assert.doesNotMatch(page.markdown,/PRIVATE-EDITOR/);
    assert.match(page.references.a,/^upstream\/[a-f0-9]{16}\/s-/);
    const source=(await call('source_read',{memoir:'upstream',archive:'report-guidance',source:page.references.a})).result;
    assert.equal(source.content,f.legacy.archives[0].longEvidence);assert.equal(source.citableHere,false);
    const forbidden=await call('source_read',{memoir:'upstream',archive:'report-guidance',source:f.privateSource});assert.equal(forbidden.result.error,'unavailable');
    await assert.rejects(()=>call('task_history',{memoir:'upstream',archive:'report-guidance',task:f.legacy.archives[0].first.task}));
    assert.equal(receiver.engine.store.get(f.legacy.archives[0].root),undefined);
    revokeRemoteReadCredential(f.e,issued.credential);
    await assert.rejects(()=>call('archives',{memoir:'upstream',archive:'report-guidance'}));
  }finally{receiver.engine.close();server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));f.close();}
});

test('server-generated history page and snapshot pairs remain usable across an actual reviewed rename',()=>{
  const f=archivedFixture(true);try{
    const bridge=new MemoryBridge(f.e,f.reader.token,false,Infinity,'workshop'),context=key(),reader=bridge.hostReader(context);prepare(f.e,reader.token,reader.entry);
    const call=(name:string,args:any)=>{
      const result=bridge.call(name,{memoir:'workshop',archive:'report-guidance',...args},context,key());
      assert.ok(!result.isError,JSON.stringify(result));const text=result.content[0].text;
      try{return JSON.parse(text);}catch{return JSON.parse(text.slice(0,text.indexOf('\n\n')));}
    };
    const read=(args:any):any=>{let out=call('history_read',args);if(out.status==='withheld'){for(const p of out.missing)read(p.nextRead.arguments);out=call('history_read',args);}assert.equal(out.status,'delivered');return out;};
    const directory=call('archives',{}),selected=directory.pages.find((p:any)=>p.page==='policy-detail');assert.ok(selected);read(selected.nextRead.arguments);
    const history=call('page_history',{page:selected.page,snapshot:selected.snapshot});
    const old=history.revisions.find((r:any)=>r.title==='Local policy');assert.ok(old);
    assert.equal(old.page,'local-policy','each revision names its historical page, not the current archive name');
    const result=read({page:old.page,snapshot:old.revision});assert.equal(result.title,'Local policy');
  }finally{f.close();}
});


test('a hash-valid foreign private snapshot under a purported public archive review refuses before installation',()=>{
  const f=legacyGuidanceFixture();try{
    const seed=seedOf(f),archive=seed.archives[0],foreign='m_'+'9'.repeat(32);
    const page={...f.archives[0].engine.page(archive.root),id:'p_'+'9'.repeat(32),memoir:foreign,name:'private-editor',title:'Private editor',body:'PRIVATE_EDITOR_SNAPSHOT_CANARY',links:[]};
    const hash=digest(JSON.stringify(page)),hashes=[hash],snapshot='review-snapshot:'+digest(JSON.stringify(hashes)),ref={format:'review-snapshot-1',snapshot,count:1};
    archive.records.push(row('task','t_private_editor',archive.scope,{role:'editor',assignment:'PRIVATE_EDITOR_TASK_CANARY',activeSession:null,reserved:0},'a_editor','','finished'));
    archive.records.push(row('review','review_private',archive.scope,{task:'t_private_editor',snapshots:{old:ref,proposed:ref}},'editor_session','t_private_editor','reviewed'));
    archive.records.push(row('review-snapshot',snapshot,foreign,{pages:hashes},'','','retained'),row('review-snapshot-page','review-snapshot-page:'+hash,foreign,page,'',page.id,'retained'));
    const destination=join(realpathSync(f.dir),'private-snapshot-refusal');
    assert.throws(()=>{const result=createUnitEngine(destination,'Ambiguous archive',key(),{systemPages:fixtureTeaching,archiveSeed:seed} as any);result.engine.close();},{code:'archive_integrity'});
    assert.equal(existsSync(destination),false,'ambiguous audience must remain unstaged, not silently redacted');
  }finally{f.e.close();}
});

test('unfinished public guidance work stays exact inert archive evidence',()=>{
 const f=legacyGuidanceFixture();try{
  const a=f.archives[0],task=a.engine.store.get(a.second.task)!,session=a.engine.store.get(a.second.session)!;
  task.state='running';task.data.activeSession=session.id;task.data.reserved=25;session.state='active';a.engine.store.put(task);a.engine.store.put(session);
  const seed=seedOf(f),result=createUnitEngine(join(realpathSync(f.dir),'unfinished-archive'),'Inert archived work',key(),{archiveSeed:seed,systemPages:fixtureTeaching} as any);
  try{assert.equal(result.engine.store.get(task.id),undefined);assert.equal(result.engine.store.get(session.id),undefined);assert.equal(result.engine.store.list('task').length,0);assert.equal(result.engine.store.list('session').length,0);
   const retained=storedRow(result.engine.store.db,result.engine.store.db.prepare('SELECT id,kind,memoir,actor,parent,state,data,refs FROM archive_records WHERE archive=? AND id=?').get(a.scope,task.id)!);
   assert.deepEqual(retained,task);assert.equal(result.engine.store.db.prepare('SELECT state FROM archive_records WHERE archive=? AND id=?').get(a.scope,session.id)!.state,'active');
  }finally{result.engine.close();}
 }finally{f.e.close();}
});

test('valid public lineage must not admit a known private editor snapshot into ordinary archive export',()=>{
 const f=legacyGuidanceFixture();try{
  const seed=seedOf(f),archive=seed.archives[0],original=archive.records.find(r=>r.kind==='review')!;
  const session=archive.records.find(r=>r.id===original.data.session)!;
  const task=archive.records.find(r=>r.id===session.data.task)!;
  assert.equal(task.data.role,'report');assert.equal(session.data.role,'report');assert.equal(original.actor,session.id);
  const canary='PRIVATE_EDITOR_VALID_PUBLIC_LINEAGE_CANARY';
  const page={...f.e.page(seed.editorRoot),body:canary};assert.equal(page.memoir,seed.editorScope);
  const hash=digest(JSON.stringify(page)),hashes=[hash],snapshot='review-snapshot:'+digest(JSON.stringify(hashes)),ref={format:'review-snapshot-1',snapshot,count:1};
  archive.records.push({...structuredClone(original),id:'review_valid_public_lineage_private_snapshot',data:{...structuredClone(original.data),snapshots:{old:ref,proposed:ref}}});
  archive.records.push(row('review-snapshot',snapshot,archive.scope,{pages:hashes},'','','retained'),row('review-snapshot-page','review-snapshot-page:'+hash,archive.scope,page,'',page.id,'retained'));
  const destination=join(realpathSync(f.dir),'valid-public-lineage-private-snapshot-probe');
  assert.throws(()=>{
   const result=createUnitEngine(destination,'Fictional public archive probe',key(),{systemPages:fixtureTeaching,archiveSeed:seed} as any);
   try{const reader=result.engine.createCredential(result.unit.memoir,'Ordinary export reader','ordinary');const exported=result.engine.exportForAccount(reader.token);
    console.error('REVIEWER_PUBLIC_LINEAGE_PRIVATE_SNAPSHOT',JSON.stringify({installed:existsSync(destination),publicTaskRole:task.data.role,snapshotMemoir:page.memoir,knownPrivateEditorScope:result.unit.editor.scope,ordinaryExportContainsPrivateCanary:JSON.stringify(exported).includes(canary)}));
   }finally{result.engine.close();}
  },{code:'archive_integrity'});
  assert.equal(existsSync(destination),false,'known private input must refuse before installing a public destination');
 }finally{f.e.close();}
});

for(const version of ['old','proposed'] as const)test(`historical inline ${version} snapshot with known private payload refuses before installation`,()=>{
 const f=legacyGuidanceFixture();try{
  const seed=seedOf(f),archive=seed.archives[0],original=archive.records.find(r=>r.kind==='review')!;
  const session=archive.records.find(r=>r.id===original.data.session)!,task=archive.records.find(r=>r.id===session.data.task)!;
  assert.equal(task.data.role,'report');assert.equal(original.actor,session.id);
  const publicPage=f.archives[0].engine.page(archive.root),privatePage={...f.e.page(seed.editorRoot),body:'PRIVATE_INLINE_SNAPSHOT_CANARY'};
  assert.equal(privatePage.memoir,seed.editorScope);
  archive.records.push({...structuredClone(original),id:'review_inline_private_'+version,data:{...structuredClone(original.data),snapshots:{old:[publicPage],proposed:[publicPage],[version]:[privatePage]}}});
  const destination=join(realpathSync(f.dir),'inline-private-'+version);
  assert.throws(()=>{const installed=createUnitEngine(destination,'Historical inline refusal',key(),{systemPages:fixtureTeaching,archiveSeed:seed});installed.engine.close();},{code:'archive_integrity'});
  assert.equal(existsSync(destination),false,'refusal must precede destination reservation');
 }finally{f.e.close();}
});

for(const format of ['referenced','inline'] as const)test(`retained foreign public ${format} snapshots preserve exact evidence and first-creator sharing`,()=>{
 const f=legacyGuidanceFixture(),foreign=setup();try{
  const seed=seedOf(f),archive=seed.archives[0],original=archive.records.find(r=>r.kind==='review')!;
  const page=foreign.e.page(foreign.m.index);
  assert.equal(foreign.e.memoir(page.memoir).data.kind,'ordinary');
  assert.ok(![seed.memoir,seed.editorScope,...seed.archives.map(a=>a.scope)].includes(page.memoir),'independently produced foreign public origin');
  // Actual global deduplication: the private scope creates this PUBLIC page's
  // snapshot first, then an ordinary scope reuses those exact same rows.
  const first=storeSnapshot(f.e.store.db,seed.editorScope,[page]);
  const reused=storeSnapshot(f.e.store.db,seed.memoir,[page]);assert.deepEqual(reused,first);
  const list=f.e.store.get(first.snapshot)!,snapshotPage=f.e.store.get('review-snapshot-page:'+digest(JSON.stringify(page)))!;
  assert.equal(list.memoir,seed.editorScope);assert.equal(snapshotPage.memoir,seed.editorScope);assert.deepEqual(snapshotPage.data,page);
  const value=format==='referenced'?first:[page];
  const review={...structuredClone(original),id:'review_foreign_public_'+format,data:{...structuredClone(original.data),snapshots:{old:value,proposed:value}}};
  archive.records.push(review);if(format==='referenced')archive.records.push(list,snapshotPage);
  const destination=join(realpathSync(f.dir),'foreign-public-'+format),installed=createUnitEngine(destination,'Retained public evidence',key(),{systemPages:fixtureTeaching,archiveSeed:seed});
  const reader=installed.engine.createCredential(installed.unit.memoir,'Fresh ordinary reader','ordinary');
  const check=(e:Engine)=>{
   const retained=archiveInput(e.store.db,installed.unit.archivalScopes[0]);assert.deepEqual(retained,archive,'preserve every original byte, identity and ordering in logical JSON');
   const exported=e.exportForAccount(reader.token).archives!.find(a=>a.scope===archive.scope)!;
   if(format==='referenced')assert.deepEqual(exported.frozenSnapshots.find(r=>r.id===snapshotPage.id),snapshotPage,'export the exact legitimately retained foreign public page');
   else assert.deepEqual(retained.records.find(r=>r.id===review.id),review,'historical inline arrays remain exact');
  };
  try{check(installed.engine);}finally{installed.engine.close();}
  for(const readOnly of [false,true]){const reopened=openUnitEngine(destination,{readOnly});try{check(reopened);}finally{reopened.close();}}
 }finally{foreign.e.close();f.e.close();}
});
