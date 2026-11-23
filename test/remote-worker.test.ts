import {ruleDocument} from '../src/editorial-rule-document.ts';
import {encodeJson,refsCell} from '../src/content.ts';
import {attachFixtureResources} from './helpers.ts';
import {createUnitEngine,openUnitEngine} from '../src/unit.ts';
import {frameDelegatedPacket} from '../src/delegated-read-client.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {rmSync,mkdtempSync,chmodSync,readFileSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {worker,prepare,markdown} from './helpers.ts';
import {Engine} from '../src/engine/core.ts';
import {loadSystem} from '../src/system.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {RemoteWorkerReads,type RemoteWorkerConnection} from '../src/remote-worker-client.ts';
import {issueRemoteReadCredential,revokeRemoteReadCredential} from '../src/remote-worker-api.ts';
import {workerTools} from '../src/runner.ts';
import {digest,row,MemoirError} from '../src/store.ts';
import {contentRevision} from '../src/pages.ts';
import {HttpCommandBackend} from '../src/memoir-client.ts';
import {validateRemotePreparation} from '../src/remote-preparation.ts';
/** Synthetic in-process teaching projection through native offline UPDATE guards. */
function writeFixtureTeaching(e:Engine,p:{id:string;state:string;data:any}) {
 e.store.updateCorpus(()=>{const {json,refs}=encodeJson(e.store.db,p.data);e.store.db.prepare('UPDATE records SET state=?,data=?,refs=? WHERE id=?').run(p.state,json,refsCell(refs),p.id);e.store.generation++;});
}
const id=()=>crypto.randomUUID();
const localNarrative='Local workshop knowledge supports the volunteers who prepare this workshop and records the limits of their arrangements. A connection to another workshop can provide useful background, but its observations belong to that source and may describe different conditions. Readers should distinguish the local account from a comparison before relying on either for practical planning. This index introduces the receiving workshop’s subjects and keeps its own responsibilities visible, so guidance found elsewhere does not silently become a local commitment or a claim that the same equipment is available here.';
const remoteNarrative='The upstream workshop records its own preparation knowledge for volunteers arranging its sessions. Its observations can help another workshop ask useful questions, but they do not confirm that the other workshop has the same equipment, participants or delivery conditions. This account preserves the source’s perspective so a connected reader can distinguish reported evidence from a local planning judgment. The statements below retain their attribution and wording; a reader comparing them with another record should check the supporting testimony before treating similar terminology as proof of identical circumstances.';
async function fixture(){
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'memoir-remote-worker-'))),{engine:e,unit}=createUnitEngine(join(dir,'unit'),'Workshop',id());
  const host=attachFixtureResources(e,join(dir,'host.sqlite'));e.attachFeedbackState(host);e.setResource('simulation',true);
  const m={memoir:unit.memoir,index:unit.ordinary.root,editor:unit.editor.scope},a=e.createAccount(m.memoir,'Owner',true);e.fund(m.memoir,100000,id());
  const f={e,m,a,dir};
  const server=createMemoryService(f.e);server.listen(0,'127.0.0.1');await once(server,'listening');
  const endpoint=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`;
  const issued=issueRemoteReadCredential(f.e,f.m.memoir,'Fictional remote workshop');
  return {...f,server,endpoint,issued,stop:async()=>{await new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});f.e.close();rmSync(f.dir,{recursive:true,force:true});}};
}
function page(f:Awaited<ReturnType<typeof fixture>>,name:string,body:string,requires:string[]=[],parent=f.m.index){
  const p={id:'p_'+id().replaceAll('-',''),memoir:f.m.memoir,name,title:name,parent,requires,links:[],body,revision:'',updated:f.e.now()};
  p.revision=contentRevision(p);f.e.store.put(row('page',p.id,f.m.memoir,p));
  // This raw transport fixture still represents a valid published local tree.
  const parentRow=f.e.store.get(parent)!;parentRow.data.links.push({target:p.id,door:false});
  parentRow.data.body+=`\n\n[[${p.id}]] introduces ${name}.`;parentRow.data.revision=contentRevision(parentRow.data);f.e.store.put(parentRow);
  return p.id;
}
function connect(a:Awaited<ReturnType<typeof fixture>>,b:Awaited<ReturnType<typeof fixture>>,extra:Partial<RemoteWorkerConnection>={}){
  const configs:RemoteWorkerConnection[]=[{from:a.m.memoir,name:'upstream',target:b.m.memoir,endpoint:b.endpoint,token:b.issued.token,...extra}];
  a.e.remoteReads=new RemoteWorkerReads(a.e,()=>configs);return configs;
}
function tools(f:Awaited<ReturnType<typeof fixture>>,w:ReturnType<typeof worker>,delivery?:any){
  const all=workerTools(f.e,w.token,'report',delivery);
  return async(name:string,args:any,call=id())=>{
    const t=all.find(t=>t.name===name)!;
    const prepared=t.prepareArguments?await t.prepareArguments(args):args;
    return JSON.parse((await t.execute(call,prepared as any) as any).content[0].text);
  };
}
/** Scripted explicit page choices through the sealed worker tool. */
async function readPages(call:ReturnType<typeof tools>,page:string){
  let out=await call('read',{memoir:'upstream',page});
  if(out.result.status==='withheld'){
    for(const missing of out.result.missing)await readPages(call,missing.page);
    out=await call('read',{memoir:'upstream',page});
  }
  return out;
}
test('remote preparation binds current identity, closure and admitted revisions without local reading credit',async()=>{
  const a=await fixture(),b=await fixture();try{
    const prerequisite=page(b,'principles','PRIVATE BODY NEVER IN MANIFEST'),target=page(b,'procedure','Procedure.',[],prerequisite);
    connect(a,b);const w=worker(a.e,a.m.memoir),call=tools(a,w);
    const before=await call('preparation',{memoir:'upstream',page:'procedure'});
    assert.ok(before.observedAt);assert.ok(before.result.every((p:any)=>!p.delivered));
    let observations=a.e.store.list('worker-remote-preparation');assert.equal(observations.length,1);
    const first=observations[0].data.observation;
    assert.deepEqual(first.target,{memoir:b.m.memoir,page:target});
    assert.deepEqual(first.pages.map((p:any)=>p.reference.page),[b.m.index,prerequisite,target]);
    assert.deepEqual(first.pages.at(-1).requires,[]);
    assert.deepEqual(first.pages.at(-1).parent,{memoir:b.m.memoir,page:prerequisite});
    assert.ok(first.pages.every((p:any)=>p.deliveredRevision===null));
    assert.doesNotMatch(JSON.stringify(first),/PRIVATE BODY/);
    await readPages(call,'procedure');
    const held=await call('preparation',{memoir:'upstream',page:'procedure'});assert.ok(held.result.every((p:any)=>p.delivered));
    observations=a.e.store.list('worker-remote-preparation');
    const admitted=observations.find(o=>o.data.observation.pages.every((p:any)=>p.deliveredRevision===p.revision))!.data.observation;
    assert.equal(admitted.graphRevision,first.graphRevision);
    const updated=b.e.store.get(prerequisite)!;updated.data.body+=' New qualification.';updated.data.revision=contentRevision(updated.data);b.e.store.put(updated);
    const changed=await call('preparation',{memoir:'upstream',page:'procedure'});
    assert.equal(changed.result.find((p:any)=>p.page==='principles').changed,true);
    const latest=a.e.store.list('worker-remote-preparation').find(o=>o.data.observation.graphRevision!==first.graphRevision)!.data.observation;
    const change=latest.pages.find((p:any)=>p.reference.page===prerequisite);
    assert.equal(change.revision,updated.data.revision);assert.notEqual(change.deliveredRevision,change.revision);
    assert.equal(a.e.store.db.prepare('SELECT count(*) n FROM credits WHERE page=?').get(target)!.n,0);
    assert.equal(a.e.store.get(target),undefined);
    assert.equal(b.e.store.list('remote-reader').length,1);
    const fresh=worker(a.e,a.m.memoir);
    assert.ok((await tools(a,fresh)('preparation',{memoir:'upstream',page:'procedure'})).result.every((p:any)=>!p.delivered));
  }finally{await a.stop();await b.stop();}
});
test('remote preparation retry observes current revisions after rejected local admission',async()=>{
  const a=await fixture(),b=await fixture();try{
    const target=page(b,'procedure','Fictional procedure.');connect(a,b);const w=worker(a.e,a.m.memoir);
    await tools(a,w)('read',{memoir:'upstream',page:'index'});
    let reject=true;const call=tools(a,w,()=>{if(reject)throw new MemoirError('delivery_too_large','fixture rejection');});
    await assert.rejects(()=>call('read',{memoir:'upstream',page:'procedure'}),/fixture rejection/);
    assert.equal(a.e.store.list('worker-remote-preparation').length,0);
    reject=false;
    const recovered=await call('preparation',{memoir:'upstream',page:'procedure'});
    assert.equal(recovered.result.status,'delivered');assert.match(recovered.recovered,/did not run/);
    assert.equal(a.e.store.list('worker-remote-preparation').length,0);
    // Reject the preflight's local admission, then change the source before recovery.
    reject=true;await assert.rejects(()=>call('preparation',{memoir:'upstream',page:'procedure'}),/fixture rejection/);
    assert.equal(a.e.store.list('worker-remote-preparation').length,0);
    const previousRevision=b.e.store.get(target)!.data.revision;
    assert.equal(a.e.store.list('worker-remote')[0].data.packet,undefined);
    const updated=b.e.store.get(target)!;updated.data.body+=' Updated after observation.';updated.data.revision=contentRevision(updated.data);b.e.store.put(updated);
    reject=false;const replay=await call('preparation',{memoir:'upstream',page:'procedure'});
    assert.equal(replay.result.find((p:any)=>p.page==='procedure').changed,true);
    const observed=a.e.store.list('worker-remote-preparation')[0].data.observation.pages.find((p:any)=>p.reference.page===target);
    assert.equal(observed.revision,updated.data.revision);
    assert.equal(observed.deliveredRevision,previousRevision);
    const current=await call('preparation',{memoir:'upstream',page:'procedure'});
    assert.equal(current.result.find((p:any)=>p.page==='procedure').changed,true);
    assert.equal(a.e.store.list('worker-remote-preparation').length,2);
  }finally{await a.stop();await b.stop();}
});
test('preparation metadata follows stable IDs across rename and checks actual target owner and full access',async()=>{
  const a=await fixture(),b=await fixture();try{
    connect(a,b);const w=worker(a.e,a.m.memoir),call=tools(a,w),target=page(b,'procedure','Procedure.');
    await call('preparation',{memoir:'upstream',page:'procedure'});
    const renamed=b.e.store.get(target)!;renamed.data.title='New name';renamed.data.name='new-name';renamed.data.revision=contentRevision(renamed.data);b.e.store.put(renamed);
    await call('preparation',{memoir:'upstream',page:'new-name'});
    assert.ok(a.e.store.list('worker-remote-preparation').some(o=>o.data.observation.pages.at(-1).name==='new-name'&&o.data.observation.target.page===target));
    const retiredGuidance=await call('preparation',{memoir:'upstream',page:'workshop-report-guidance:index'});assert.equal(retiredGuidance.result.error,'unavailable');
    assert.equal(a.e.store.list('worker-remote-preparation').some(o=>o.data.observation.target.memoir==='retired-guidance'),false);
    await call('preparation',{memoir:'upstream',page:'sys_reading'});
    assert.ok(a.e.store.list('worker-remote-preparation').some(o=>o.data.observation.target.memoir==='system'));
    const third={memoir:'m_unavailable_third',index:'p_unavailable_third'};
    const hidden=page(b,'blocked','NEVER EXPOSE THIS BODY',[third.index]);
    const count=a.e.store.list('worker-remote-preparation').length;
    const blocked=await call('preparation',{memoir:'upstream',page:'blocked'});assert.ok(Array.isArray(blocked.result));
    assert.equal(a.e.store.list('worker-remote-preparation').length,count+1);assert.doesNotMatch(JSON.stringify(blocked),new RegExp(third.index));
    renamed.state='retired';b.e.store.put(renamed);
    const retired=await call('preparation',{memoir:'upstream',page:'new-name'});assert.ok(retired.result.error);
    assert.equal(a.e.store.list('worker-remote-preparation').length,count+1);
  }finally{await a.stop();await b.stop();}
});
test('oversized preparation manifest refuses whole and credential replacement gets fresh preparation',async()=>{
  const a=await fixture(),b=await fixture();try{
    let parent=b.m.index;
    for(let i=0;i<8;i++)parent=page(b,'prerequisite-'+i,'Qualification.',[],parent);
    const target=page(b,'procedure','Procedure.',[],parent),configs=connect(a,b,{maxBytes:2000}),w=worker(a.e,a.m.memoir),call=tools(a,w);
    const out=await call('preparation',{memoir:'upstream',page:'procedure'});assert.equal(out.result.error,'remote_delivery_too_large');
    const reader=b.e.store.list('remote-reader')[0];
    assert.ok(Buffer.byteLength(JSON.stringify(b.e.preparationStatus(reader.data.token,target)))<2000,'metadata alone pushes this response over the bound');
    assert.equal(a.e.store.list('worker-remote-preparation').length,0);
    configs[0].maxBytes=65536;
    await readPages(call,'procedure');
    assert.ok((await call('preparation',{memoir:'upstream',page:'procedure'})).result.every((p:any)=>p.delivered));
    configs[0].token=issueRemoteReadCredential(b.e,b.m.memoir,'Replacement').token;
    assert.ok((await call('preparation',{memoir:'upstream',page:'procedure'})).result.every((p:any)=>!p.delivered));
    const observations=a.e.store.list('worker-remote-preparation');assert.equal(new Set(observations.map(o=>o.data.connection)).size,2);
    const latest=b.e.store.list('remote-read-credential').find(c=>c.data.label==='Replacement')!;
    revokeRemoteReadCredential(b.e,latest.id);
    await assert.rejects(()=>call('preparation',{memoir:'upstream',page:'procedure'}),/connection unavailable/);
    assert.equal(a.e.store.list('worker-remote-preparation').length,observations.length);
    prepare(a.e,w.token,a.m.index);assert.equal(a.e.read(w.token,a.m.index).status,'delivered');
    for(const f of [a,b]){assert.equal(f.e.store.list('incident').length,0);assert.equal(f.e.store.db.prepare("SELECT value FROM config WHERE key='integrity-halt'").get(),undefined);}
  }finally{await a.stop();await b.stop();}
});
test('receiving worker refuses malformed or mismatched preparation metadata before admission',async()=>{
  const a=await fixture(),b=await fixture();try{
    connect(a,b);const w=worker(a.e,a.m.memoir),call=tools(a,w),target=page(b,'procedure','Procedure.');
    const originalFetch=globalThis.fetch;let corrupt=true,packet:any;
    try{
      globalThis.fetch=async(...args:any[])=>{const response=await originalFetch(args[0],args[1]);
        const envelope=await response.json() as any;packet=structuredClone(envelope.result);
        if(!corrupt)return new Response(JSON.stringify(envelope),{status:response.status,headers:response.headers});
        if(envelope.result?.preparation)envelope.result.preparation.context='another-context';
        return new Response(JSON.stringify(envelope),{status:response.status,headers:response.headers});};
      await assert.rejects(()=>call('preparation',{memoir:'upstream',page:'procedure'}),/remote_read_response/);
      assert.equal(a.e.store.list('worker-remote-preparation').length,0);
      assert.equal(a.e.store.list('worker-remote')[0].data.acknowledge,undefined);
      corrupt=false;await call('preparation',{memoir:'upstream',page:'procedure'});
    }finally{globalThis.fetch=originalFetch;}
    assert.equal(b.e.store.list('remote-read-call').length,0);
    // Validate invariants with the source packet's context/request binding.
    const request={context:packet.preparation.context,requestId:packet.requestId} as any;
    for(const change of [
      (m:any)=>{m.pages[0].deliveredRevision=m.pages[0].revision;},
      (m:any)=>{m.pages[0].reference.memoir='wrong-owner';},
      (m:any)=>{m.target=m.pages[0].reference;},
      (m:any)=>{m.pages.reverse();},
      (m:any)=>{m.observedAt='not a date';}
    ]){const m=structuredClone(packet.preparation);change(m);assert.throws(()=>validateRemotePreparation(m,request,packet.result),/remote_read_response/);}
  }finally{await a.stop();await b.stop();}
});
test('directional remote read delivers source preparation, isolates contexts, and grants no reverse or local page credit',async()=>{
  const a=await fixture(),b=await fixture();try{
    const prerequisite=page(b,'principles','Fictional upstream qualification.'),target=page(b,'procedure','Fictional upstream procedure.',[],prerequisite);
    const w=worker(a.e,a.m.memoir),without=tools(a,w);
    await assert.rejects(()=>without('read',{memoir:'upstream',page:'procedure'}));
    connect(a,b);const call=tools(a,w),missing=await call('read',{memoir:'upstream',page:'procedure'});
    assert.equal(missing.result.status,'withheld');assert.deepEqual(missing.result.missing.map((p:any)=>p.page),['index','principles']);
    assert.doesNotMatch(JSON.stringify(missing),/Fictional upstream/);
    const out=await readPages(call,'procedure');
    assert.equal(out.memoir,'upstream');assert.equal(out.result.status,'delivered');assert.equal(out.result.page,'procedure');
    for(const response of [missing.result,out.result])assert.doesNotMatch(JSON.stringify(response),/openingCharacters|openingMinimumCharacters/);
    assert.equal(out.result.deliveredPreparation,undefined);
    assert.doesNotMatch(JSON.stringify(out),/Context ID:|You are an outside|Call startup/);
    assert.equal(a.e.store.db.prepare('SELECT count(*) n FROM credits WHERE page=?').get(target)!.n,0);
    assert.equal(a.e.store.get(target),undefined);
    const wb=worker(b.e,b.m.memoir);await assert.rejects(()=>tools(b,wb)('read',{memoir:'upstream',page:'index'}));
    const again=await call('read',{memoir:'upstream',page:'procedure'});assert.equal(again.result.deliveredPreparation,undefined);
    const fresh=worker(a.e,a.m.memoir),freshRead=await tools(a,fresh)('read',{memoir:'upstream',page:'procedure'});
    assert.equal(freshRead.result.status,'withheld');assert.equal(freshRead.result.missing.length,2);
    assert.equal(b.e.store.list('remote-reader').length,2);
    // A remote page never becomes a local link target or a local citation.
    prepare(a.e,w.token,a.m.index);
    a.e.prepareEdit(w.token,a.m.index);assert.throws(()=>a.e.draft(w.token,a.m.index,markdown('Index',localNarrative+'\n\n→ [[upstream:procedure]]'),id()),{code:'link_target'});
  }finally{await a.stop();await b.stop();}
});
test('remote capability cannot contribute, impersonate an owner, or traverse source grants',async()=>{
  const a=await fixture(),b=await fixture();try{
    connect(a,b);const w=worker(a.e,a.m.memoir),call=tools(a,w);
    const c={memoir:'m_unavailable_third',index:'p_unavailable_third'};
    page(b,'local-advice','Public local advice.',[c.index]);
    const local=await readPages(call,'local-advice');assert.equal(local.result.status,'delivered');
    assert.match(local.result.markdown,/Public local advice/);assert.doesNotMatch(JSON.stringify(local),new RegExp(c.index));
    const blocked=await call('read',{memoir:'upstream',page:'third-workshop:index'});assert.equal(blocked.result.error,'unavailable');
    assert.equal(b.e.store.db.prepare('SELECT count(*) n FROM credits WHERE page=?').get(c.index)!.n,0);
    const backend=new HttpCommandBackend(b.endpoint,b.issued.token);
    const base={contract:await backend.contract(),target:b.m.memoir,handleScope:'upstream/0123456789abcdef',context:id(),role:'editor',requestId:id(),received:[],maxBytes:65536};
    await assert.rejects(()=>backend.request({operation:'worker_read',...base,command:'report',arguments:{text:'No write'}}),/remote_read_only/);
    await assert.rejects(()=>backend.request({operation:'command',contract:base.contract,alias:'upstream',input:{command:'startup'}}));
    const hidden=b.e.memoir(b.m.editor).data.index;
    const raw=await backend.request({operation:'worker_read',...base,requestId:id(),command:'read',arguments:{page:hidden}});
    assert.equal(raw.result.error,'page_name_required');assert.deepEqual(raw.names,{pages:{},memoirs:{}});
    const ordinary=await backend.request({operation:'worker_read',...base,requestId:id(),command:'read',arguments:{page:b.m.index}});
    assert.equal(ordinary.result.error,'page_name_required');
    await assert.rejects(()=>call('read',{memoir:'upstream',page:b.m.index}),{code:'page_name_required'});
    await assert.rejects(()=>call('read',{memoir:b.m.memoir,page:'index'}),{code:'memoir_name_required'});
    assert.equal(b.e.store.list('unsent-item').length,0);
    // Ordinary outside credentials do not authorize this interface.
    await assert.rejects(()=>new HttpCommandBackend(b.endpoint,b.a.token).request({operation:'worker_read',...base,command:'read',arguments:{page:'index'}}));
  }finally{await a.stop();await b.stop();}
});
test('rejected local delivery retries current contents before another operation, survives client recreation and respects revocation',async()=>{
  const a=await fixture(),b=await fixture();try{
    const target=page(b,'procedure','RETAIN THIS EXACT OUTPUT'),next=page(b,'later','DO NOT DELIVER YET');
    const configs=connect(a,b),w=worker(a.e,a.m.memoir);let reject=true;
    await tools(a,w)('read',{memoir:'upstream',page:'index'});
    let call=tools(a,w,(_n:any,_c:any,r:any)=>{if(reject&&r.content[0].text.includes('RETAIN THIS'))throw new MemoirError('delivery_too_large','fixture full');});
    await assert.rejects(()=>call('read',{memoir:'upstream',page:'procedure'}),/fixture full/);
    const state=a.e.store.list('worker-remote')[0];assert.ok(state.data.pending);assert.equal(state.data.acknowledge,undefined);
    assert.equal(b.e.store.list('worker-page-delivery').filter(r=>r.data.page===target).length,0);
    const changed=b.e.store.get(target)!;changed.data.body='LATEST SENT PAGE';changed.data.revision=contentRevision(changed.data);b.e.store.put(changed);
    a.e.remoteReads=new RemoteWorkerReads(a.e,()=>configs);reject=false;call=tools(a,w);
    const recovered=await call('read',{memoir:'upstream',page:'later'});
    assert.equal(recovered.result.page,'procedure');assert.match(recovered.recovered,/did not run/);assert.match(recovered.result.markdown,/LATEST SENT PAGE/);
    assert.equal(b.e.store.list('remote-read-call').length,0);assert.equal(b.e.store.list('remote-reader')[0].data.pending,undefined);
    assert.equal(b.e.store.db.prepare('SELECT count(*) n FROM credits WHERE page=?').get(next)!.n,0);
    assert.equal(b.e.store.list('worker-page-delivery').filter(r=>r.data.page===target).length,0,'local acceptance alone does not yet acknowledge at the source');
    assert.equal((await call('read',{memoir:'upstream',page:'later'})).result.page,'later');
    assert.equal(b.e.store.list('worker-page-delivery').length,0);
    revokeRemoteReadCredential(b.e,b.issued.credential);
    await assert.rejects(()=>call('read',{memoir:'upstream',page:'procedure'}),/connection unavailable/);
  }finally{await a.stop();await b.stop();}
});
test('source-side size fallback withholds the target and permits one prerequisite at a time',async()=>{
  const a=await fixture(),b=await fixture();try{
    const p1=page(b,'one','a'.repeat(3000)),p2=page(b,'two','b'.repeat(3000),[],p1);
    const target=page(b,'target','Target.',[],p2);connect(a,b,{maxBytes:5000});
    const w=worker(a.e,a.m.memoir),call=tools(a,w),out=await call('read',{memoir:'upstream',page:'target'});
    assert.equal(out.result.status,'withheld');assert.doesNotMatch(JSON.stringify(out),/aaaaa|bbbbb/);
    assert.equal(b.e.store.db.prepare('SELECT count(*) n FROM credits WHERE page=?').get(target)!.n,0);
    for(const name of ['index','one','two','target'])assert.equal((await call('read',{memoir:'upstream',page:name})).result.status,'delivered');
  }finally{await a.stop();await b.stop();}
});
test('remote source handles resolve only in their source store, and local revocation during I/O withholds output',async()=>{
  const a=await fixture(),b=await fixture();try{
    const source=b.e.admitSource(b.m.memoir,b.a.account,'Fictional original','SOURCE FROM B');
    const sourceId=typeof source==='string'?source:(source as any).id;
    const configs=connect(a,b),w=worker(a.e,a.m.memoir),call=tools(a,w);
    const out=await call('source_read',{memoir:'upstream',source:sourceId});assert.match(JSON.stringify(out),/SOURCE FROM B/);
    const handle=out.result.id;
    // A deliberately colliding local handle must not redirect the read.
    assert.match(handle,/^upstream\/[a-f0-9]{16}\/s-/);const remoteHandle=b.e.store.get(handle.split('/').at(-1));
    assert.ok(remoteHandle);const local=a.e.admitSource(a.m.memoir,a.a.account,'Local original','WRONG LOCAL SOURCE');
    a.e.store.put({...remoteHandle,memoir:a.e.store.localScope,parent:local});
    assert.match(JSON.stringify(await call('source_read',{memoir:'upstream',source:handle})),/SOURCE FROM B/);
    await assert.rejects(()=>call('source_read',{source:handle}),/unavailable/);
    prepare(a.e,w.token,a.m.index);
    a.e.prepareEdit(w.token,a.m.index);a.e.draft(w.token,a.m.index,markdown('Index',localNarrative),id());
    await assert.rejects(()=>call('publication_review',{summary:'Local change',explanation:'Fictional source scope check.',sources:[handle]}),/source_audience/);
    assert.throws(()=>a.e.draft(w.token,a.m.index,markdown('Index',`${localNarrative}\n\nLocal knowledge.[^x]\n\n[^x]: ${handle}`),id()),{code:'missing_citation'});
    // Replacing the binding's credential cannot retarget an earlier handle.
    const originalToken=configs[0].token;configs[0].token=issueRemoteReadCredential(b.e,b.m.memoir,'Replacement').token;
    assert.equal((await call('source_read',{memoir:'upstream',source:handle})).result.error,'unavailable');configs[0].token=originalToken;
    // The configuration is consulted again after awaited work.
    const originalFetch=globalThis.fetch;
    try{
      globalThis.fetch=async(...args:any[])=>{const response=await originalFetch(args[0],args[1]);configs.splice(0);return response;};
      await assert.rejects(()=>call('read',{memoir:'upstream',page:'index'}),/unavailable/);
    }finally{globalThis.fetch=originalFetch;}
  }finally{await a.stop();await b.stop();}
});
test('definitive refusals allow correction and bounded evidence instead of trapping the pending request',async()=>{
  const a=await fixture(),b=await fixture();try{
    connect(a,b,{maxBytes:2000});const w=worker(a.e,a.m.memoir),call=tools(a,w);
    assert.equal((await call('read',{memoir:'upstream',page:'misspelled'})).result.error,'unavailable');
    assert.equal((await call('read',{memoir:'upstream',page:'index'})).result.status,'delivered');
    const source=b.e.admitSource(b.m.memoir,b.a.account,'Large fictional original','x'.repeat(4000));
    assert.equal((await call('source_read',{memoir:'upstream',source})).result.error,'remote_delivery_too_large');
    const part=await call('source_read_part',{memoir:'upstream',source,limit:500});assert.equal(typeof part.result.text,'string');
    assert.equal(part.result.complete,false);
  }finally{await a.stop();await b.stop();}
});
test('a committed remote result uses the durable runner receipt and replays without a connection',async()=>{
  const a=await fixture(),b=await fixture();try{
    connect(a,b);const w=worker(a.e,a.m.memoir),call=tools(a,w),key=id(),args={memoir:'upstream',page:'index'};
    const original=await call('read',args,key);
    const source=b.e.admitSource(b.m.memoir,b.a.account,'Fictional original','Retained exact source ☕. '.repeat(140)),sourceArgs={memoir:'upstream',source},sourceCall=id();
    const sourceOutput=await call('source_read',sourceArgs,sourceCall);
    const receipt=a.e.store.receipt('instruction-delivery:'+digest(w.token),key);
    assert.deepEqual(receipt!.output,original);
    const quote='Retained exact source ☕. '.repeat(50),locateArgs={memoir:'upstream',source,quote},locateCall=id();
    const located=await call('source_locate',locateArgs,locateCall);
    for(const k of [sourceCall,locateCall])assert.ok(a.e.store.db.prepare('SELECT refs FROM receipts WHERE actor=? AND key=?').get('instruction-delivery:'+digest(w.token),k)!.refs);
    // This is the operation/result-record boundary Pi can replay after a crash.
    // Changed teaching and removed configuration cannot replace that result.
    const teaching=a.e.store.get('sys_purpose')!;teaching.data.body+=' Fictional updated guidance.';teaching.data.revision=contentRevision(teaching.data);writeFixtureTeaching(a.e,teaching);
    a.e.remoteReads=undefined;revokeRemoteReadCredential(b.e,b.issued.credential);
    assert.deepEqual(await tools(a,w)('read',args,key),original);
    assert.deepEqual(await tools(a,w)('source_read',sourceArgs,sourceCall),sourceOutput);
    assert.deepEqual(await tools(a,w)('source_locate',locateArgs,locateCall),located);
    await assert.rejects(()=>tools(a,w)('source_locate',{...locateArgs,quote:quote+' changed'},locateCall),/operation_key_reused/);
    await assert.rejects(()=>tools(a,w)('read',{...args,page:'other'},key),/operation_key_reused/);
  }finally{await a.stop();await b.stop();}
});
test('optional private-editor doors reveal no fresh target label, and every worker role receives a usable read path',async()=>{
  const a=await fixture(),b=await fixture();try{
    const third={index:b.e.memoir(b.m.editor).data.index};const secret=b.e.store.get(third.index)!;secret.data.name='never-reveal-current-title';secret.data.title='Never reveal current title';secret.data.body='PRIVATE EDITOR CONTENT MUST NOT BE DELIVERED';secret.data.revision=contentRevision(secret.data);b.e.store.put(secret);
    const door=page(b,'optional',`Ordinary source knowledge.\n\n→ [[${third.index}]] is optional.`),record=b.e.store.get(door)!;
    record.data.links=[{target:third.index,door:true}];record.data.revision=contentRevision(record.data);b.e.store.put(record);
    const w=worker(a.e,a.m.memoir),backend=new HttpCommandBackend(b.endpoint,b.issued.token);
    for(const role of ['report','editor','reviewer']){
      const base={contract:await backend.contract(),target:b.m.memoir,handleScope:'upstream/0123456789abcdef',context:id(),role,received:a.e.systemReceipts(w.token),maxBytes:65536};
      const before=await backend.request({operation:'worker_read',...base,requestId:id(),command:'page_history',arguments:{page:'optional'}});
      assert.doesNotMatch(JSON.stringify(before),/base_read/);
      const index=await backend.request({operation:'worker_read',...base,requestId:id(),command:'read',arguments:{page:'index'}});
      const read=await backend.request({operation:'worker_read',...base,requestId:id(),command:'read',arguments:{page:'optional'}});
      assert.equal(read.result.status,'delivered');assert.match(read.result.markdown,/Unavailable page/);
      assert.doesNotMatch(read.result.markdown,/never-reveal-current-title|Never reveal current title/);
      const delivered=JSON.stringify([before,index,read]);
      for(const value of [secret.data.name,secret.data.title,secret.data.body,third.index,b.m.editor])assert.ok(!delivered.includes(value),`${role} must not receive private page content or identity`);
    }
    assert.equal(b.e.store.db.prepare('SELECT count(*) n FROM credits WHERE page=?').get(third.index)!.n,0);
    assert.deepEqual(b.e.store.get(third.index),secret);assert.equal(b.e.store.list('task').length,0);
  }finally{await a.stop();await b.stop();}
});
// Retired shared-Store workflow; native unit owners retain current protection assertions.

test('ordinary and system prerequisites remain readable after size fallback; retired guidance does not block',async()=>{
  const a=await fixture(),b=await fixture();try{
    const guidance='p_retired_report_guidance'; // Retained historical optional reference, never live guidance.
    const target=page(b,'large','z'.repeat(3000),[guidance,'sys_reading']);
    connect(a,b,{maxBytes:5000});const w=worker(a.e,a.m.memoir),call=tools(a,w);
    const result=await call('read',{memoir:'upstream',page:'large'});
    // Regardless of combined size, every allowed named prerequisite has a route.
    assert.ok(['withheld','delivered'].includes(result.result.status));
    for(const page of ['index','sys_reading'])assert.equal((await call('read',{memoir:'upstream',page})).result.status,'delivered');
    assert.equal((await call('read',{memoir:'upstream',page:'large'})).result.page,'large');
    assert.equal((await call('read',{memoir:'upstream',page:'workshop-report-guidance:index'})).result.error,'unavailable');
  }finally{await a.stop();await b.stop();}
});
test('contract mismatch, wrong target and outage never fall through to a different source',async()=>{
  const a=await fixture(),b=await fixture();try{
    const configs=connect(a,b),w=worker(a.e,a.m.memoir),call=tools(a,w);
    const system=b.e.store.get('system')!,original=system.data.fingerprint;system.data.fingerprint=digest('other teaching');writeFixtureTeaching(b.e,system);
    const purpose=b.e.store.get('sys_purpose')!;purpose.data.body='DIFFERENT SOURCE PURPOSE MUST NOT REPLACE LOCAL WORKER TEACHING.';purpose.data.revision=contentRevision(purpose.data);writeFixtureTeaching(b.e,purpose);
    const mixed=await call('read',{memoir:'upstream',page:'index'});assert.equal(mixed.result.status,'delivered');assert.doesNotMatch(JSON.stringify(mixed),/DIFFERENT SOURCE PURPOSE/);
    const proxy=b.e.store.list('session').find(s=>s.data.remoteCredentialHash);assert.ok(proxy?.data.workerTeaching.pages.some((p:any)=>p.page==='sys_purpose'));
    assert.notEqual(proxy?.data.workerTeaching.pages.find((p:any)=>p.page==='sys_purpose').revision,purpose.data.revision);
    system.data.fingerprint=original;writeFixtureTeaching(b.e,system);
    configs[0].target='wrong-target';await assert.rejects(()=>call('read',{memoir:'upstream',page:'index'}),/connection unavailable/);
    configs[0].target=b.m.memoir;
    const actual=globalThis.fetch;try{globalThis.fetch=async()=>{throw Error('fictional outage');};await assert.rejects(()=>call('read',{memoir:'upstream',page:'index'}),/connection unavailable/);}finally{globalThis.fetch=actual;}
    assert.equal(a.e.store.db.prepare('SELECT count(*) n FROM credits WHERE page=?').get(b.m.index)!.n,0);
    assert.equal((await call('read',{memoir:'upstream',page:'index'})).result.status,'delivered');
  }finally{await a.stop();await b.stop();}
});

test('remote generated citations and bounded identities stay scoped before serialization and replay',async()=>{
  const a=await fixture(),b=await fixture();try{
    const literal=`Original evidence mentions s-abc123 and upstream/0123456789abcdef/s-abc123 verbatim. ${b.m.index} ${b.m.memoir} ${'a'.repeat(64)} ctx_${'b'.repeat(32)} msg_${'c'.repeat(32)} ☕`;
    const remote=b.e.admitSource(b.m.memoir,b.a.account,'Remote evidence',literal),local=a.e.admitSource(a.m.memoir,a.a.account,'Local evidence','Unrelated local evidence.');
    for(const [e,source] of [[a.e,local],[b.e,remote]] as const)e.store.put(row('handle','s-abc123',e.store.localScope,{},'',source));
    const bw=worker(b.e,b.m.memoir);prepare(b.e,bw.token,b.m.index);b.e.sourceRead(bw.token,remote);
    b.e.prepareEdit(bw.token,b.m.index);b.e.draft(bw.token,b.m.index,markdown('Index',`${remoteNarrative}\n\nFictional remote knowledge.[^remote]\n\nLiteral s-abc123 remains prose.\n\n[^remote]: ${remote}`),id());
    const publication=b.e.publish(bw.token,b.e.review(bw.token,'Remote evidence','Fictional source.',[remote],id()).token,id()).publication;
    connect(a,b);const w=worker(a.e,a.m.memoir),call=tools(a,w),readKey=id();
    const read=await call('read',{memoir:'upstream',page:'index'},readKey),definition=read.result.markdown.trim().split('\n').at(-1);
    const scoped=/\[\^remote\]: (.+)/.exec(definition)![1];assert.match(scoped,/^upstream\/[a-f0-9]{16}\/s-abc123$/);
    assert.match(read.result.markdown,/Literal s-abc123 remains prose/);
    const original=await call('source_read',{memoir:'upstream',source:scoped});
    assert.equal(original.result.id,scoped);assert.equal(original.result.content,literal);assert.match(original.result.contentSha256,/^upstream\/[a-f0-9]{16}\/v-/);assert.equal(b.e.store.get(original.result.contentSha256.split('/').at(-1))!.parent,digest(literal));
    const located=await call('source_locate',{memoir:'upstream',source:scoped,quote:'s-abc123'});
    const excerpt=await call('source_passage',{memoir:'upstream',source:scoped,version:located.result.version,offset:literal.indexOf('s-abc123'),limit:8});
    assert.equal(excerpt.result.text,'s-abc123');assert.match(excerpt.result.receipt,/^upstream\/[a-f0-9]{16}\/p-/);
    // A different caller operation recovers the pending evidence operation.
    // Its exact text must not be projected again by the local runner.
    let reject=true;const interrupted=tools(a,w,()=>{if(reject)throw new MemoirError('delivery_too_large','evidence admission rejected');});
    const sourceArgs={memoir:'upstream',source:scoped,version:located.result.version,offset:0,limit:literal.length};
    await assert.rejects(()=>interrupted('source_passage',sourceArgs),/evidence admission rejected/);reject=false;
    const recovered=await interrupted('read',{memoir:'upstream',page:'index'});
    assert.equal(recovered.result.text,literal);assert.match(recovered.recovered,/did not run/);
    for(const operation of ['source_read','source_read_part']){
      reject=true;
      const args={memoir:'upstream',source:scoped,...(operation==='source_read_part'?{limit:23}:{})};
      await assert.rejects(()=>interrupted(operation,args),/evidence admission rejected/);
      reject=false;
      const replay=await interrupted('read',{memoir:'upstream',page:'index'});
      assert.match(replay.recovered,/did not run/);
      if(operation==='source_read')assert.equal(replay.result.content,literal);
      else assert.equal(replay.result.text,(await call('source_read_part',args)).result.text);
    }


    const history=await call('page_history',{memoir:'upstream',page:'index'}),snapshot=history.result.revisions[0].revision;
    const old=await call('history_read',{memoir:'upstream',page:'index',snapshot});
    assert.equal(old.result.markdown.trim().split('\n').at(-1),definition);
    const passage=await call('passage_history',{memoir:'upstream',page:'index',quote:definition});
    assert.equal(passage.result.error,undefined,JSON.stringify(passage));
    assert.equal(b.e.store.get(passage.result.publication.split('/').at(-1))!.parent,publication);
    const raw=await call('passage_history',{memoir:'upstream',page:'index',quote:'Literal s-abc123 remains prose.'});
    assert.equal(raw.result.error,undefined,JSON.stringify(raw));
    let part=await call('source_read_part',{memoir:'upstream',source:scoped,limit:23}),joined=part.result.text;
    assert.equal(part.result.complete,false);const version=part.result.version;
    while(part.result.nextOffset!==null){part=await call('source_read_part',{memoir:'upstream',source:scoped,version,offset:part.result.nextOffset,limit:23});joined+=part.result.text;}
    assert.equal(part.result.complete,true);assert.equal(part.result.totalCharacters,joined.length);
    assert.equal(b.e.store.get(version.split('/').at(-1))!.parent,digest(joined),'version hashes the exact scoped JSON assembled across handle boundaries');
    const decoded=JSON.parse(joined);assert.equal(decoded.id,scoped);assert.equal(decoded.content,literal);assert.equal(decoded.contentSha256,original.result.contentSha256);
    await assert.rejects(()=>call('source_read',{source:decoded.id}),/unavailable/);
    prepare(a.e,w.token,a.m.index);
    a.e.prepareEdit(w.token,a.m.index);assert.throws(()=>a.e.draft(w.token,a.m.index,markdown('Index',`${localNarrative}\n\nCopied remote claim.[^remote]\n\n${definition}`),id()),{code:'missing_citation'});
    const reader=b.e.store.list('remote-reader')[0];
    assert.equal(b.e.store.list('remote-read-call').length,0);
    const backend=new HttpCommandBackend(b.endpoint,b.issued.token),scope=scoped.slice(0,scoped.lastIndexOf('/'));
    const request={operation:'worker_read',contract:await backend.contract(),target:b.m.memoir,context:b.e.store.get(reader.data.session)!.data.context,role:'report',requestId:id(),received:a.e.systemReceipts(w.token),maxBytes:65536,command:'read',arguments:{page:'index'}};
    const valid=await fetch(b.endpoint,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${b.issued.token}`},body:JSON.stringify({...request,handleScope:scope})});
    assert.equal(valid.status,200);assert.equal((await valid.json() as any).result.result.id,b.m.index,'The current role and same scope reach the existing remote context.');
    const refused=async(body:unknown)=>{const response=await fetch(b.endpoint,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${b.issued.token}`},body:JSON.stringify(body)});assert.equal(response.status,400);return (await response.json() as any).error;};
    for(const handleScope of [undefined,'invalid','a'.repeat(65)+'/0123456789abcdef'])assert.equal(await refused({...request,handleScope}),'invalid_arguments');
    assert.equal(await refused({...request,handleScope:'other/0123456789abcdef'}),'remote_context_scope');
    assert.equal(await refused({...request,handleScope:scope,role:'editor'}),'remote_context_role');
    // A fresh worker can rediscover the same history, but receives its own
    // source passage and no full-source credit from the previous context.
    const fresh=worker(a.e,a.m.memoir),freshCall=tools(a,fresh);
    assert.equal((await freshCall('passage_history',{memoir:'upstream',page:'index',quote:definition})).result.error,'history_preparation');
    assert.equal((await freshCall('read',{memoir:'upstream',page:'index'})).result.markdown,read.result.markdown);
    const freshHistory=await freshCall('passage_history',{memoir:'upstream',page:'index',quote:definition});
    assert.equal(freshHistory.result.publication,passage.result.publication);
    const freshOld=await freshCall('history_read',{memoir:'upstream',page:'index',snapshot});
    assert.equal(freshOld.result.markdown,old.result.markdown);
    const freshLocation=await freshCall('source_locate',{memoir:'upstream',source:scoped,quote:'☕'});
    assert.equal(freshLocation.result.readingCredit,false);
    assert.equal(freshLocation.result.version,located.result.version);
    assert.deepEqual(freshLocation.result.matches.map(({offset,end}:any)=>({offset,end})),[{offset:literal.indexOf('☕'),end:literal.indexOf('☕')+1}]);
    const freshPassage=await freshCall('source_passage',{memoir:'upstream',source:scoped,version:freshLocation.result.version,offset:0,limit:literal.length});
    assert.equal(freshPassage.result.text,literal);assert.equal(freshPassage.result.fullSourceCredit,false);
    assert.equal(freshPassage.result.sourceDetails,undefined,'First passage repeats source details for the new context.');
    assert.equal(freshPassage.result.description,'Remote evidence');
    assert.notEqual(freshPassage.result.receipt,recovered.result.receipt);
    const receipt=(handle:string)=>b.e.store.get(b.e.store.get(handle.split('/').at(-1)!)!.parent)!;
    assert.notEqual(receipt(freshPassage.result.receipt).actor,receipt(recovered.result.receipt).actor);
    assert.equal(a.e.store.get(remote),undefined,'Foreign source reading never admits local citation authority.');
    a.e.remoteReads=undefined;revokeRemoteReadCredential(b.e,b.issued.credential);
    assert.deepEqual(await tools(a,w)('read',{memoir:'upstream',page:'index'},readKey),read,'accepted output replays unchanged after configuration and source revocation');
    await assert.rejects(()=>tools(a,w)('read',{memoir:'upstream',page:'index'},id()),/unavailable/,'An unused operation key cannot replay the earlier admission.');
  }finally{await a.stop();await b.stop();}
});


test('final named remote output is bounded after repeated long names expand private identities',()=>{
  const page='p_'+'a'.repeat(32),memoir='m_'+'b'.repeat(32),name='long-page-name-'.repeat(200);
  const request:any={command:'page_history',target:memoir,requestId:'bounded',maxBytes:7000};
  const packet:any={target:memoir,requestId:'bounded',teaching:[],handles:{},names:{pages:{[page]:name},memoirs:{[memoir]:'source'}},
    result:{revisions:Array.from({length:20},()=>({page,memoir}))}};
  assert.ok(Buffer.byteLength(JSON.stringify(packet))<request.maxBytes,'the raw authenticated packet fits');
  assert.throws(()=>frameDelegatedPacket(packet,request,'source'),/remote_delivery_too_large/);
});

test('remote raw revisions and source-issued handles stay separate before admission',async()=>{
  const a=await fixture(),b=await fixture();try{
    connect(a,b);const w=worker(a.e,a.m.memoir);
    let admitted:string|undefined;
    const call=tools(a,w,(_name:any,_key:any,result:any)=>{admitted=result.content[0].text;});
    const actual=globalThis.fetch;let packet:any,corrupt:(p:any)=>void=()=>{};
    try{
      globalThis.fetch=async(...args:any[])=>{
        const response=await actual(args[0],args[1]),body=await response.json() as any;
        if(body.result?.result){packet=structuredClone(body.result);corrupt(body.result);}
        return new Response(JSON.stringify(body),{status:response.status,headers:response.headers});
      };
      const read=await call('read',{memoir:'upstream',page:'index'});
      assert.equal(JSON.stringify(read),admitted,'capacity admission checks the exact delivered bytes');
      assert.equal(packet.result.id,b.m.index);
      assert.equal(packet.result.revision,b.e.store.get(b.m.index)!.data.revision);
      assert.match(packet.result.revision,/^[a-f0-9]{64}$/);
      assert.equal(read.result.revision,packet.handles[packet.result.revision]);
      assert.match(read.result.revision,/^upstream\/[a-f0-9]{16}\/v-/);
      assert.equal(a.e.store.list('handle',{parent:packet.result.revision}).length,0,'foreign revision has no local handle');
      const malformed=[
        (p:any)=>{p.result.revision=p.handles[p.result.revision];},
        (p:any)=>{p.handles={};},
        (p:any)=>{p.handles[p.result.revision]='other/0123456789abcdef/v-abc123';},
        (p:any)=>{p.handles[p.result.revision]=p.handles[p.result.revision].replace('/v-','/m-');},
        (p:any)=>{p.handles['b'.repeat(64)]=p.handles[p.result.revision];},
      ];
      for(const change of malformed){
        corrupt=change;admitted=undefined;
        const refusedCall=id();
        await assert.rejects(()=>call('read',{memoir:'upstream',page:'index'},refusedCall),/remote_read_response/);
        assert.equal(admitted,'remote_read_response','only the refusal is delivered');
        assert.equal(a.e.store.receipt('instruction-delivery:'+digest(w.token),refusedCall),undefined);
        assert.ok(a.e.store.list('worker-remote')[0].data.pending);
        corrupt=()=>{};
        const recovered=await call('read',{memoir:'upstream',page:'index'});
        assert.match(recovered.recovered,/did not run/);
        assert.equal(JSON.stringify(recovered),admitted);
      }
    }finally{globalThis.fetch=actual;}
  }finally{await a.stop();await b.stop();}
});

test('remote publication free text uses every source-scoped handle kind and never local collisions',async()=>{
  const a=await fixture(),b=await fixture();try{
    const ids=['msg','review','citation','launch','a','other'].map((kind,i)=>`${kind}_${String(i+1).repeat(32)}`);
    const explanation=`Recorded ${ids.join(' and ')} at ${'d'.repeat(64)}.`;
    const bw=worker(b.e,b.m.memoir);prepare(b.e,bw.token,b.m.index);
    b.e.prepareEdit(bw.token,b.m.index);b.e.draft(bw.token,b.m.index,markdown('Index',remoteNarrative),id());
    b.e.publish(bw.token,b.e.review(bw.token,'Fictional update',explanation,[],id()).token,id());
    const publication=b.e.store.list('publication').at(-1)!;
    connect(a,b);const w=worker(a.e,a.m.memoir),call=tools(a,w);
    const shown=await call('publication_read',{memoir:'upstream',publication:publication.id});
    const output=JSON.stringify(shown);
    for(const [i,letter] of ['m','w','n','l','a','i'].entries()){
      const handle=b.e.store.list('handle',{parent:ids[i]})[0];
      assert.ok(handle);assert.match(handle.id,new RegExp(`^${letter}-`));
      assert.match(output,new RegExp(`upstream/[a-f0-9]{16}/${handle.id}`));
      assert.equal(a.e.store.list('handle',{parent:ids[i]}).length,0);
      a.e.store.put(row('handle',handle.id,a.e.store.localScope,{},'','unrelated-local-record'));
    }
    assert.doesNotMatch(output,/\b(?:msg|review|citation|launch|a|other)_[a-f0-9]{32}\b|\b[a-f0-9]{64}\b/);
    assert.equal(b.e.store.get(publication.id)!.data.explanation,explanation);
    assert.deepEqual(await call('publication_read',{memoir:'upstream',publication:shown.result.publication}),shown);
  }finally{await a.stop();await b.stop();}
});

test('remote worker reads the rule document without local page credit or unscoped message handles',async()=>{
 const a=await fixture(),b=await fixture();try{
  const target=b.m.index,message='msg_'+'c'.repeat(32),rules={thisPage:'Keep a useful overview.',everythingBelow:'',exclusions:[{scope:'this-page' as const,text:'Fictional declared boundary.',message}]};
  b.e.store.put(row('companion',`companion:${target}`,b.m.memoir,{page:target,revision:'rev_'+'d'.repeat(32),text:ruleDocument(rules)},'',target));
  connect(a,b);const w=worker(a.e,a.m.memoir),call=tools(a,w);
  const out=await call('read',{memoir:'upstream',page:'index',document:'editorial-rules'});
  assert.match(out.result.markdown,/# This page/);assert.match(out.result.markdown,/owner message: upstream\/[^/]+\/m-/);assert.doesNotMatch(out.result.markdown,/msg_/);
  assert.equal(a.e.store.db.prepare('SELECT 1 FROM credits WHERE session=? AND page=?').get(w.session,target),undefined);
  assert.equal(out.reference,undefined);
 }finally{await a.stop();await b.stop();}
});
