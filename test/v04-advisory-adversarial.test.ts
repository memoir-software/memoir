import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,renameSync,rmSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import type {Server} from 'node:http';
import {generateKeyPair,exportJWK} from 'jose';
import {createUnitEngine,openUnitEngine} from '../src/unit.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {grantDelegatedReading,publicSigningKey,type DelegatedConfiguration} from '../src/delegated-read-auth.ts';
import {RemoteWorkerReads} from '../src/remote-worker-client.ts';
import {workerTools} from '../src/runner.ts';
import {worker,workshopMarkdown,prepare,scriptedRead,commissioned} from './helpers.ts';
import {editorHealth} from '../src/editor-inspection.ts';
import {exportSnapshot} from '../src/export-snapshot.ts';
import {retainForeignReference} from '../src/foreign-references.ts';
import {contentRevision,parsePage,type Page} from '../src/pages.ts';
import {id,row} from '../src/store.ts';

const key=()=>crypto.randomUUID();
const close=(server:Server)=>new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});
function calls(e:ReturnType<typeof openUnitEngine>){
  const w=worker(e,e.store.unit!.memoir),tools=workerTools(e,w.token,'report');
  const raw=async(name:string,args:any)=>{const tool=tools.find(t=>t.name===name)!;const input=tool.prepareArguments?await tool.prepareArguments(args):args;
    return JSON.parse((await tool.execute(key(),input as any) as any).content[0].text);};
  return {w,call:(name:string,args:any):Promise<any>=>name==='read'?scriptedRead(raw,args):raw(name,args)};
}
const review={summary:'Publish fictional navigation',explanation:'The assigned writer inspected the local page and current source before authoring optional context.',sources:[]};

test('authored advisory cycle remains readable and healthy without reading its recommended target',async()=>{
  const root=mkdtempSync(join(tmpdir(),'memoir-advisory-cycle-')),a=createUnitEngine(join(root,'alpha'),'Alpha',key()),e=a.engine;
  try{
    e.createCredential(a.unit.memoir,'Fictional owner','owner');const member=e.createCredential(a.unit.memoir,'Fictional reader');e.fund(a.unit.memoir,100000,key());
    const {call}=calls(e);await call('read',{page:'index'});await call('edit_prepare',{page:'index'});
    await call('draft_write',{page:null,markdown:workshopMarkdown('Topic','The topic describes useful fictional context.',['index'])});
    await call('draft_write',{page:'index',markdown:workshopMarkdown('Index','This memoir explains fictional workshop subjects.\n\n[[topic]] describes one useful subject.',['topic'])});
    await call('edit_prepare',{page:'topic'});await call('read',{page:'system:publish'});
    const reviewed=await call('publication_review',review);
    assert.deepEqual(reviewed.candidate.map((p:any)=>p.page).sort(),['index','topic']);
    for(const page of reviewed.candidate){
      const part=await call('publication_review_part',{token:reviewed.token,page:page.page});
      assert.equal(part.complete,true);
      if(page.page==='index')assert.deepEqual(parsePage(part.text).requires,['topic'],'review names the newly drafted recommendation target');
    }
    await call('publication_commit',{token:reviewed.token});
    const topic=e.store.list('page',{memoir:a.unit.memoir}).find(p=>p.data.name==='topic')!.id;
    const reader=e.contexts.open(member.token,key());prepare(e,reader.token,reader.entry);
    const withheld=e.read(reader.token,topic);assert.equal(withheld.status,'withheld','canonical parent still gates the child');
    const index=e.read(reader.token,a.unit.ordinary.root);assert.equal(index.status,'delivered');assert.match(index.markdown??'',/topic/);
    assert.equal(e.preparationStatus(reader.token,a.unit.ordinary.root).some(p=>p.id===topic),false);
    assert.equal(e.read(reader.token,topic).status,'delivered');
    assert.equal(editorHealth(e.store,a.unit.memoir).integrityFailureCount,0,'an advisory cycle is no graph integrity defect');
    assert.equal(e.store.list('alignment-batch').length,0,'Native advisory cycles create no historical catch-up producer.');
  }finally{e.close();rmSync(root,{recursive:true,force:true});}
});

test('reopened current and historical advisory reads retain identity with the source unit absent',async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-advisory-history-'))),aPath=join(root,'alpha'),bPath=join(root,'beta');
  const a=createUnitEngine(aPath,'Alpha',key()),b=createUnitEngine(bPath,'Beta',key());let e=a.engine,bOpen=true;
  const issuerKey=await exportJWK((await generateKeyPair('ES256',{extractable:true})).privateKey);
  a.engine.createCredential(a.unit.memoir,'Fictional owner','owner');const member=a.engine.createCredential(a.unit.memoir,'Fictional reader');b.engine.createCredential(b.unit.memoir,'Fictional owner','owner');
  const grant=grantDelegatedReading(b.engine,b.unit.memoir,a.unit.memoir,'alpha-key',publicSigningKey(issuerKey));
  const sourceConfig:DelegatedConfiguration={endpoint:'',issuers:[]};const server=createMemoryService(b.engine,{delegated:sourceConfig});server.listen(0,'127.0.0.1');await once(server,'listening');
  sourceConfig.endpoint=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`;
  const config:DelegatedConfiguration={endpoint:'https://fictional-alpha.invalid/v1/commands',issuers:[{memoir:a.unit.memoir,kid:'alpha-key',privateJwk:issuerKey,routes:[{target:b.unit.memoir,endpoint:sourceConfig.endpoint,grant}]}]};
  e.remoteReads=new RemoteWorkerReads(e,()=>[{from:a.unit.memoir,name:'beta',target:b.unit.memoir,endpoint:sourceConfig.endpoint,grant}],{privateStateRoot:root,configuration:()=>config});
  try{
    e.fund(a.unit.memoir,100000,key());const {call}=calls(e);
    await call('read',{memoir:'beta',page:'index'});await call('read',{page:'index'});await call('edit_prepare',{page:'index'});
    const authored='This memoir records an independent fictional workshop. Its optional background is maintained elsewhere.';
    await call('draft_write',{page:'index',markdown:workshopMarkdown('Index',authored,['beta:index'])});await call('read',{page:'system:publish'});
    const reviewed=await call('publication_review',review);await call('publication_commit',{token:reviewed.token});
    const historical=e.latestRevision(a.unit.ordinary.root),exact=e.page(a.unit.ordinary.root),ref=e.store.list('foreign-reference',{memoir:a.unit.memoir})[0];assert.ok(ref);
    // An adversarial source rename/reused-name fixture changes only B. The recommendation above was authored through real worker tools.
    const original=b.engine.store.get<Page>(b.unit.ordinary.root)!;
    original.data.title='Renamed';original.data.name='renamed';
    const replacement:Page={id:id('p'),memoir:b.unit.memoir,title:'Index',name:'index',body:'REPLACEMENT-SOURCE-SENTINEL is a different page.',parent:b.unit.ordinary.root,requires:[],links:[],revision:'',updated:b.engine.now()};
    replacement.revision=contentRevision(replacement);b.engine.store.put(row('page',replacement.id,b.unit.memoir,replacement));
    original.data.body+='\n\n[[index]] now describes a different source subject.';original.data.links.push({target:replacement.id,door:false});original.data.revision=contentRevision(original.data);b.engine.store.put(original);
    const followed=await call('read',{memoir:'beta',page:'index'});assert.match(followed.result.markdown,/REPLACEMENT-SOURCE-SENTINEL/);
    assert.equal(e.store.get(ref.id)!.data.page,b.unit.ordinary.root,'the published reference remains the original stable target after name reuse');
    assert.deepEqual(e.page(a.unit.ordinary.root).requires,[ref.id]);

    await close(server);b.engine.close();bOpen=false;renameSync(bPath,join(root,'beta-offline'));e.close();e=openUnitEngine(aPath);
    const reader=e.contexts.open(member.token,key());prepare(e,reader.token,reader.entry);
    const current=e.read(reader.token,a.unit.ordinary.root);assert.equal(current.status,'delivered');assert.match(current.markdown??'',/beta:renamed/);
    const old=e.historyRead(reader.token,a.unit.ordinary.root,historical);assert.equal(old.status,'delivered');assert.equal(old.currentReadingCredit,false);assert.match(old.markdown??'',/beta:renamed/);
    assert.deepEqual(e.store.get(historical)!.data.page,exact,'historical body, revision and identity remain exact');
    assert.equal(e.store.get(b.unit.ordinary.root),undefined);assert.equal(e.store.db.prepare('SELECT count(*) n FROM credits WHERE page=?').get(b.unit.ordinary.root)!.n,0);
    const copy=exportSnapshot(e.store,a.unit.memoir,()=>true);assert.ok(copy.foreignReferences.some(r=>r.id===ref.id));assert.equal(editorHealth(e.store,a.unit.memoir).integrityFailureCount,0);
    const independent=calls(e);await independent.call('read',{page:'index'});await independent.call('edit_prepare',{page:'index'});
    await independent.call('draft_write',{page:'index',markdown:workshopMarkdown('Index',authored+' A local observation has changed.',['beta:renamed'])});
    await independent.call('read',{page:'system:publish'});const localReview=await independent.call('publication_review',review);await independent.call('publication_commit',{token:localReview.token});
    assert.equal(e.store.list('publication').length,2,'unopened retained advice needs no foreign route for an independent edit');
  }finally{if(bOpen){await close(server);b.engine.close();}e.close();rmSync(root,{recursive:true,force:true});}
});

test('a reference record alone grants no recommendation authorship or private editor metadata',async()=>{
  const root=mkdtempSync(join(tmpdir(),'memoir-advisory-unobserved-')),a=createUnitEngine(join(root,'alpha'),'Alpha',key()),b=createUnitEngine(join(root,'beta'),'Beta',key()),e=a.engine;
  try{
    e.createCredential(a.unit.memoir,'Fictional owner','owner');e.fund(a.unit.memoir,100000,key());
    // Negative fixture only: a valid inert reference is not an authenticated delivery to this writer.
    const ref=retainForeignReference(e.store,a.unit.memoir,{memoir:b.unit.memoir,page:b.unit.editor.root,name:'private-sentinel',route:'beta'});
    const {call}=calls(e);await call('read',{page:'index'});await call('edit_prepare',{page:'index'});
    for(const spelling of ['beta:private-sentinel',ref.id]){
      await assert.rejects(()=>call('draft_write',{page:'index',markdown:workshopMarkdown('Index','This memoir explains local fictional work.',[spelling])}));
    }
    assert.equal(e.store.list('draft',{state:'active'}).length,0);assert.equal(e.store.list('publication').length,0);assert.equal(e.store.get(b.unit.editor.root),undefined);
  }finally{e.close();b.engine.close();rmSync(root,{recursive:true,force:true});}
});


test('independent bounded reviewer names new recommendation targets from its frozen proposed stage',()=>{
  const root=mkdtempSync(join(tmpdir(),'memoir-advisory-review-')),a=createUnitEngine(join(root,'alpha'),'Alpha',key()),e=a.engine;
  try{
    const owner=e.createCredential(a.unit.memoir,'Fictional owner','owner');e.fund(a.unit.memoir,100000,key());
    const context=e.contexts.open(owner.token,key());prepare(e,context.token,context.entry);
    const writer=commissioned(e,a.unit.memoir,context.token,[a.unit.ordinary.root]);e.prepareEdit(writer.token,a.unit.ordinary.root);
    const topic=e.draft(writer.token,null,workshopMarkdown('Topic','This newly drafted topic explains the fictional source.'),key()).page;
    e.draft(writer.token,a.unit.ordinary.root,workshopMarkdown('Index','This memoir explains fictional workshop subjects.\n\n[[topic]] describes one useful subject.',['topic']),key());
    e.prepareEdit(writer.token,topic);e.prepareEdit(writer.token,a.unit.ordinary.root);
    const reviewed=e.review(writer.token,review.summary,review.explanation,[],key());assert.ok(reviewed.reviewers?.length);
    const reviewer=e.tasks.start(reviewed.reviewers[0],key(),key());prepare(e,reviewer.token,reviewer.entry);for(const p of reviewer.required)prepare(e,reviewer.token,p);
    let part=e.reviewStagePart(reviewer.token,0,700),packet=part.text;
    while(part.nextOffset!==null){part=e.reviewStagePart(reviewer.token,part.nextOffset,700,part.version);packet+=part.text;}
    assert.ok(JSON.parse(packet).proposed.length>0);
    const shown=e.reviewPage(reviewer.token,'proposed',a.unit.ordinary.root);assert.equal(shown.status,'delivered');
    assert.deepEqual(parsePage(shown.markdown!).requires,['topic'],'the independent reviewer sees the frozen candidate target, not a missing live page');
    assert.equal(e.store.get(topic),undefined,'review does not materialize the proposed page as live');
  }finally{e.close();rmSync(root,{recursive:true,force:true});}
});
