import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveHandle} from '../src/handles.ts';
import {Engine} from '../src/engine/core.ts';
import {row, id,digest} from '../src/store.ts';
import {editorHealth,editorActivity,type HealthOptions} from '../src/editor-inspection.ts';
import {type Page,contentRevision} from '../src/pages.ts';
import {setup,prepare,worker,markdown} from './helpers.ts';
import {workerTools} from '../src/runner.ts';
import {loadSystem} from '../src/system.ts';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const key=()=>crypto.randomUUID();
// Private structural scanner retained for host integrity diagnosis, not a worker tool.
function scan(e:Engine,token:string,options:HealthOptions={}){const session=e.session(token,false);return e.store.snapshot(()=>editorHealth(e.store,options.memoir??session.memoir,options));}
function editor(e:Engine,memoir:string){
 // Host fixture supplies a qualifying attention original; normal intake gates still apply.
 const account=`editor:${memoir}`,message=id('msg');
 e.store.put(row('message',message,memoir,{recipient:account,replyRequired:true,kind:'message',information:'Investigate the retained graph.',revision:1},'fixture','','pending'));
 const task=e.editor.launch(memoir,{},key()).task!;
 const s=e.tasks.start(task,key(),key());prepare(e,s.token,s.entry);for(const p of s.required)prepare(e,s.token,p);return {...s,task};
}
function page(e:Engine,memoir:string,title:string,parent:string|null,body='A useful complete sentence. ',requires:string[]=[]){
 const p={id:id('p'),memoir,title,name:title.toLowerCase().replaceAll(' ','-'),parent,body,requires,links:[],updated:e.now(),revision:''} satisfies Page;
 p.revision=contentRevision(p);e.store.put(row('page',p.id,memoir,p));return p;
}
function connect(e:Engine,parent:string,child:string,door=false){const p=e.store.get<Page>(parent)!;p.data.links.push({target:child,door});p.data.body+=`\n\n${door?'→ ':''}[[${child}]]`;e.store.put(p);}
function publish(e:Engine,memoir:string,index:string,body:string){const w=worker(e,memoir);prepare(e,w.token,index);e.prepareEdit(w.token,index);e.draft(w.token,index,markdown('Index',body),key());const r=e.review(w.token,'Change','A fictional revision.',[],key());e.publish(w.token,r.token,key());e.tasks.finish(w.token,'success','Saved.',key());}

test('health sees current graph defects without normalizing pages, delivering bodies or granting credit',()=>{
 const {e,m}=setup();try{
 const a=page(e,m.memoir,'Misplaced',null,'Unfinished opening'),b=page(e,m.memoir,'Misplaced',null,'Useful prose. '.repeat(700));
 const mgr=editor(e,m.memoir),before=e.store.db.prepare('SELECT * FROM records ORDER BY rowid').all(),credits=e.store.db.prepare('SELECT * FROM credits ORDER BY session,page').all();
 const got=scan(e,mgr.token),codes=got.findings.map(x=>x.code);
 for(const code of ['narrative','oversized','duplicate_title','canonical_parent_count'])assert.ok(codes.includes(code),code);
 assert.equal(got.pages,3);assert.equal(got.semanticQuality,'not_assessed');assert.equal(got.readingCredit,false);
 assert.equal(JSON.stringify(got).includes('Unfinished opening'),false);
 assert.deepEqual(e.store.db.prepare('SELECT * FROM records ORDER BY rowid').all(),before);assert.deepEqual(e.store.db.prepare('SELECT * FROM credits ORDER BY session,page').all(),credits);
 assert.equal(e.store.get(a.id)!.data.parent,null);assert.equal(e.store.get(b.id)!.data.parent,null);
 }finally{e.close();}
});

test('health reports unavailable recommendations without exposing denied content or blocking local reads',()=>{
 const {e,m,s}=setup();try{
 const independent=setup(),secret=independent.m;const secretIndex=independent.e.store.get<Page>(secret.index)!;secretIndex.data.body='SECRET_NARRATIVE.';secretIndex.data.title='SECRET_TITLE';independent.e.store.put(secretIndex);independent.e.close();
 const p=page(e,m.memoir,'Recommended context',m.index,'This page recommends useful context.',[secret.index]);connect(e,m.index,p.id);
 const mgr=editor(e,m.memoir),out=scan(e,mgr.token);assert.ok(out.findings.some(f=>f.page===p.id&&f.code==='recommendation_unavailable'));
 for(const denied of ['SECRET_NARRATIVE','SECRET_TITLE',secret.index])assert.equal(JSON.stringify(out).includes(denied),false);
 assert.throws(()=>e.editor.explore(s.token,{page:secret.index}),{code:'unavailable'});assert.throws(()=>e.editor.explore(mgr.token,{page:secret.index}),{code:'unavailable'});
 prepare(e,mgr.token,m.index);assert.equal(e.read(mgr.token,p.id).status,'delivered');
 assert.ok(scan(e,mgr.token).findings.some(f=>f.code==='recommendation_unavailable'));
 assert.equal(scan(e,mgr.token,{memoir:m.editor}).findingCount,0);
 }finally{e.close();}
});

test('health detects canonical disagreement and parent cycles while recommendations and doors remain optional',()=>{
 const {e,m}=setup();try{
 const a=page(e,m.memoir,'A',m.index),b=page(e,m.memoir,'B',a.id);connect(e,m.index,a.id);connect(e,a.id,b.id);
 const ar=e.store.get<Page>(a.id)!;ar.data.requires=[b.id];e.store.put(ar);connect(e,m.index,'p_missing',true);
 const mgr=editor(e,m.memoir),out=scan(e,mgr.token);assert.equal(out.findings.some(f=>f.code==='preparation_cycle'),false);assert.ok(out.findings.some(f=>f.code==='door_unavailable'));
 assert.equal(out.findings.some(f=>f.page===m.index&&f.code==='unavailable_preparation'),false);
 ar.data.parent=b.id;e.store.put(ar);assert.ok(scan(e,mgr.token).findings.some(f=>f.code==='preparation_cycle'));
 ar.data.parent=m.index;e.store.put(ar);
 const br=e.store.get<Page>(b.id)!;br.data.parent=m.index;e.store.put(br);assert.ok(scan(e,mgr.token).findings.some(f=>f.code==='parent_mismatch'));
 }finally{e.close();}
});

test('health pagination binds the graph, survives reopening and rejects changes between slices',()=>{
 const f=setup();let e=f.e;try{
 for(let i=0;i<5;i++)page(e,f.m.memoir,`Unplaced ${i}`,null);
 const mgr=editor(e,f.m.memoir),first=scan(e,mgr.token,{limit:2});assert.ok(first.nextCursor);assert.equal(first.findings.length,2);
 e.close();e=new Engine(f.path,undefined,{unit:f.unit});let cursor:string|null=first.nextCursor;const found=[...first.findings];
 while(cursor){const part=scan(e,mgr.token,{limit:2,cursor});found.push(...part.findings);cursor=part.nextCursor;}
 assert.equal(found.length,5);assert.equal(new Set(found.map(f=>f.page)).size,5);
 page(e,f.m.memoir,'Late page',null);assert.throws(()=>scan(e,mgr.token,{cursor:first.nextCursor!}),{code:'stale_health_cursor'});
 for(const limit of [0,101,NaN])assert.throws(()=>scan(e,mgr.token,{limit}),{code:'inspection_limit'});
 for(const cursor of ['bad',Buffer.from('null').toString('base64url'),Buffer.from('[]').toString('base64url')])assert.throws(()=>scan(e,mgr.token,{cursor}),{code:'inspection_cursor'});
 }finally{e.close();}
});

test('activity pagination stays within the fixed interval across equal timestamps and late writes',()=>{
 const {e,m}=setup();try{
 for(let i=0;i<5;i++)publish(e,m.memoir,m.index,`Fictional publication number ${i}. `+ 'This fictional workshop guide describes printing, shipping and the handling of completed work. '.repeat(6));
 const mgr=editor(e,m.memoir),first=e.editor.activity(mgr.token,{limit:2});assert.equal(first.changes.length,2);assert.ok(first.next.changes);
 publish(e,m.memoir,m.index,'This late publication waits for a later task. '+ 'This fictional workshop guide describes printing, shipping and the handling of completed work. '.repeat(6));
 prepare(e,mgr.token,m.index);
 const all=[...first.changes];let after=first.next.changes;
 while(after!==null){const part=e.editor.activity(mgr.token,{section:'changes',after,limit:2});all.push(...part.changes);after=part.next.changes;}
 assert.equal(all.length,5);assert.equal(new Set(all.map(x=>x.seq)).size,5);assert.equal(all.some(x=>x.seq>e.store.get(`cycle:${mgr.task}`)!.data.cutoffSeq),false);
 assert.throws(()=>e.editor.activity(mgr.token,{after:1}),{code:'inspection_cursor'});
 assert.throws(()=>e.editor.activity(mgr.token,{section:'wrong' as any}),{code:'inspection_section'});
 }finally{e.close();}
});

test('maintenance pagination is scoped, read-only and has no retired result delivery',()=>{
 const {e,m}=setup();try{
 const triggered=e.now();
 for(let i=0;i<5;i++)e.store.put(row('maintenance',`size-${i}`,m.memoir,{reason:i%2?'rules':'size',page:m.index,triggered},'',m.index,'pending'));
 e.store.put(row('maintenance','private-size',m.editor,{reason:'size',page:e.memoir(m.editor).data.index,triggered}));
 const window={from:triggered,to:triggered,days:30},before=e.store.writes;
 const first=editorActivity(e.store,m.memoir,{window},{limit:2});
 const all=[...first.maintenance];let after=first.next.maintenance;
 while(after!==null){const next=editorActivity(e.store,m.memoir,{window},{section:'maintenance',after,limit:2});all.push(...next.maintenance);after=next.next.maintenance;}
 assert.equal(all.length,5);assert.equal(new Set(all.map(w=>w.id)).size,5);
 assert.equal(JSON.stringify(first).includes('private-size'),false);
 assert.equal('automaticResults' in first,false);assert.equal('automatic' in first,false);
 assert.equal(e.store.writes,before);
 const task=e.editor.launch(m.memoir,{trigger:'size-0'},key()).task!,s=e.tasks.start(task,key(),key());prepare(e,s.token,s.entry);for(const p of s.required)prepare(e,s.token,p);
 assert.deepEqual(e.editor.activity(s.token).maintenance.map(w=>w.id),['size-0']);
 assert.throws(()=>e.editor.activity(s.token,{section:'automaticResults' as any}),{code:'inspection_section'});
 assert.equal(e.store.get('size-0')!.state,'pending');
 }finally{e.close();}
});

test('earlier editor-run discovery keeps condition, audience and owner-window boundaries without delivery effects',()=>{
 let now='2026-09-01T12:00:00.000Z';const {e,m}=setup(()=>now);try{
  const launch=(name:string,scope:string,page:string,reason:string)=>{
   e.store.put(row('maintenance',name,scope,{reason,page,triggered:now},'',page,'pending'));
   const task=e.editor.launch(m.memoir,{trigger:name},key()).task!,s=e.tasks.start(task,key(),key());prepare(e,s.token,s.entry);for(const p of s.required)prepare(e,s.token,p);return {...s,task};
  };
  // Controlled maintenance inputs exercise actual native claims, tasks and results.
  const old=launch('old-size',m.memoir,m.index,'size');e.tasks.finish(old.token,'unable','Older public size attempt.',key());
  now='2026-10-31T12:00:00.000Z';const rules=launch('rules',m.memoir,m.index,'rules');e.tasks.finish(rules.token,'unable','Rule condition, not size history.',key());
  const privateRoot=e.store.unit.editor.root,privateOld=launch('private-size',m.editor,privateRoot,'size');e.tasks.finish(privateOld.token,'unable','PRIVATE_ATTEMPT_CANARY',key());
  const current=launch('current-size',m.memoir,m.index,'size'),before=e.store.db.prepare('SELECT * FROM records ORDER BY rowid').all(),credits=e.store.db.prepare('SELECT * FROM credits ORDER BY session,page').all();
  const activity=e.editor.activity(current.token,{section:'editorRuns',limit:1});assert.deepEqual(activity.editorRuns.map(t=>t.task),[old.task]);assert.equal(activity.next.editorRuns,null);assert.equal(JSON.stringify(activity).includes('PRIVATE_ATTEMPT_CANARY'),false);
  assert.deepEqual(e.store.db.prepare('SELECT * FROM records ORDER BY rowid').all(),before);assert.deepEqual(e.store.db.prepare('SELECT * FROM credits ORDER BY session,page').all(),credits);
  const privateNext=launch('private-next',m.editor,privateRoot,'size');assert.deepEqual(e.editor.activity(privateNext.token,{section:'editorRuns'}).editorRuns.map(t=>t.task),[privateOld.task]);
  const targetless=editor(e,m.memoir);assert.deepEqual(e.editor.activity(targetless.token,{section:'editorRuns'}).editorRuns,[]);assert.equal(e.editor.activity(targetless.token,{section:'editorRuns'}).next.editorRuns,null);
  const owner=editorActivity(e.store,m.memoir,{window:{from:'2026-10-01T00:00:00.000Z',to:now,days:30}},{section:'editorRuns'});assert.ok(!owner.editorRuns.some(t=>t.task===old.task));assert.ok(owner.editorRuns.some(t=>t.task===rules.task));assert.ok(owner.editorRuns.some(t=>t.task===privateOld.task));
 }finally{e.close();}
});

test('inspection takes no write reservation and status does not scan graph bodies',()=>{
 const {e,m,path}=setup();const other=new Engine(path,undefined,{unit:e.store.unit});try{
 const mgr=editor(e,m.memoir);other.store.db.exec('BEGIN IMMEDIATE');
 const writes=e.store.writes;scan(e,mgr.token);e.editor.activity(mgr.token);assert.equal(e.store.writes,writes);other.store.db.exec('ROLLBACK');
 const original=e.store.list.bind(e.store);let pageScans=0;e.store.list=((kind:any,filters:any)=>{if(kind==='page')pageScans++;return original(kind,filters);}) as typeof e.store.list;
 // Actor-facing status also checks current page/rule preparation. Its metadata summary does not scan page bodies.
 e.editor.opening(mgr.task);e.editor.eligibility(m.memoir);assert.equal(pageScans,0);
 }finally{other.close();e.close();}
});

test('released editor teaching and tools support a fictional structural investigation',async()=>{
 const fixture=setup(undefined,{systemPages:loadSystem(),title:'Print workshop'}),{e,m}=fixture,dir=fixture.root;
 try{
 const p=page(e,m.memoir,'Shipping',m.index,'The workshop ships prints on Fridays.');connect(e,m.index,p.id);
 const mgr=editor(e,m.memoir);for(const page of ['sys_editor-work','sys_editor-inspection','sys_editor-use'])prepare(e,mgr.token,page);const calls:any[]=[];
 const tools=workerTools(e,mgr.token,'editor');
 async function call(name:string,args:object){const tool=tools.find(t=>t.name===name)!,result=await tool.execute(key(),tool.prepareArguments!(args) as any);const out=JSON.parse((result.content[0] as any).text);calls.push({name,args,out});return out;}
 assert.equal(tools.some(t=>t.name==='editor_health'),false);const explored=await call('editor_explore',{});assert.ok(explored.pages.some((f:any)=>f.page==='shipping'));
 await call('editor_activity',{limit:1});await call('editor_inbox',{});
 assert.equal(tools.some(t=>t.name==='editor_scribe_launch'),false);
 const entry=e.store.get<Page>('sys_editor')!.data.body,help=e.store.get<Page>('sys_editor-inspection')!.data.body,use=e.store.get<Page>('sys_editor-use')!.data.body;
 assert.ok(help.includes('[[sys_editor-use]]'));assert.ok(help.includes('editor_activity'));assert.ok(help.includes('next'));
 assert.ok(use.includes('editor_explore'));assert.ok(use.includes('next'));assert.equal((help+use).includes('editor_health'),false);assert.ok(entry.includes('useful'));
 if(process.env.MEMOIR_INSPECTION_DRILL){writeFileSync(join(dir,'tool-calls.json'),JSON.stringify(calls,null,2));writeFileSync(join(dir,'teaching.txt'),entry+'\n\n'+help+'\n\n'+use);}
 }finally{e.close();}
});

test('health inspects a deep damaged parent chain without exhausting the JavaScript call stack',()=>{
 const {e,m}=setup();try{
 const mgr=editor(e,m.memoir);
 e.store.transaction(()=>{for(let i=0;i<12000;i++){
  const p={id:`deep-${i}`,memoir:m.memoir,title:`Deep ${i}`,name:`deep-${i}`,body:'A useful sentence.',parent:i<11999?`deep-${i+1}`:m.index,requires:[],links:[],revision:'fixture',updated:e.now()};
  e.store.put(row('page',p.id,m.memoir,p));
 }});
 const result=scan(e,mgr.token,{limit:1});assert.equal(result.pages,12001);assert.equal(result.findingCount,12000);assert.ok(result.nextCursor);
 }finally{e.close();}
});
