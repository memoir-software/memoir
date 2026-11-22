import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine} from '../src/engine/core.ts';
import {openUnitEngine} from '../src/unit-engine.ts';
import {contentRevision,type Page} from '../src/pages.ts';
import {digest,id,row} from '../src/store.ts';
import {prepare,setup,worker,sendMemory,storedReadingGroup} from './helpers.ts';
import {resolveHandle} from '../src/handles.ts';

const key=()=>crypto.randomUUID();
function fixture() {
  const f=setup(),shared=f.m,account=f.e.createAccount(shared.memoir,'Same participant');
  f.e.fund(shared.memoir,10000,key());
  const personalReader=f.e.contexts.open(f.a.token,'trusted-main'),sharedReader=f.e.contexts.open(account.token,'trusted-main');
  return {...f,shared,account,personalReader,sharedReader};
}
function savePage(e:Engine,p:Page) {
  p.revision=contentRevision(p);p.updated=e.now();e.store.put(row('page',p.id,p.memoir,p));
  const revision=id('rev');e.store.put(row('revision',revision,p.memoir,{page:p,reason:'fictional-reading-fixture'},'',p.id));return revision;
}
function child(e:Engine,memoir:string,index:string,title:string) {
  const page:Page={id:id('p'),memoir,parent:index,title,name:title.toLowerCase().replaceAll(' ','-'),
    body:`${title} contains fictional guidance.`,requires:[],links:[],revision:'',updated:e.now()};
  const root=e.store.get<Page>(index)!.data;root.body+=`\n\n[[${page.name}]] explains this work.`;root.links.push({target:page.id,door:false});
  savePage(e,root);const revision=savePage(e,page);return {page:page.id,revision};
}
function state(e:Engine,id:string,value:string) {const r=e.store.get(id)!;r.state=value;e.store.put(r);}

test('stored reading groups share live delivery credit, persist across engine reopen, and isolate helpers',()=>{
  const f=fixture();let e=f.e;
  try {
    storedReadingGroup(e,[f.personalReader.token,f.sharedReader.token]);
    assert.equal(e.preparationStatus(f.sharedReader.token,'sys_external').some(p=>p.delivered),false);
    prepare(e,f.personalReader.token,'sys_external');
    assert.equal(e.preparationStatus(f.sharedReader.token,'sys_external').every(p=>p.delivered),true);
    assert.equal(e.store.db.prepare('SELECT COUNT(*) AS n FROM credits WHERE session=?').get(f.sharedReader.session)!.n,0);
    assert.equal(e.read(f.sharedReader.token,f.shared.index).status,'delivered');

    assert.equal(e.preparationStatus(f.personalReader.token,f.shared.index).every(p=>p.delivered),true);
    const helper=e.contexts.open(f.a.token,'trusted-helper'),fresh=e.contexts.open(f.account.token,'other-native-main');
    assert.equal(e.preparationStatus(helper.token,'sys_external').every(p=>!p.delivered),true);
    assert.equal(e.preparationStatus(fresh.token,'sys_external').every(p=>!p.delivered),true);
    e.close();e=openUnitEngine(f.directory);
    assert.equal(e.preparationStatus(f.personalReader.token,f.shared.index).every(p=>p.delivered),true);
  }finally{e.close();}
});

test('sharing reading grants neither information flow nor credit for unseen and changed pages',()=>{
  const {e,m,shared,personalReader,sharedReader}=fixture();try {
    const seen=child(e,shared.memoir,shared.index,'Instructions'),unseen=child(e,shared.memoir,shared.index,'Unread details');
    storedReadingGroup(e,[personalReader.token,sharedReader.token]);prepare(e,personalReader.token,'sys_external');
    prepare(e,sharedReader.token,seen.page);
    const privatePage=child(e,m.editor,e.memoir(m.editor).data.index,'Private instructions');prepare(e,personalReader.token,privatePage.page);
    assert.throws(()=>e.contexts.hostExternalReadTarget(sharedReader.token,privatePage.page),/unavailable/);
    assert.throws(()=>e.contexts.hostExternalMemoir(sharedReader.token,m.editor),/unavailable/);

    assert.deepEqual(e.contexts.hostExternalMemoir(personalReader.token,shared.memoir),{memoir:shared.memoir,index:shared.index});
    assert.deepEqual(e.contexts.hostExternalReadTarget(personalReader.token,seen.page),{page:seen.page,memoir:shared.memoir,index:shared.index,title:'Instructions'});
    assert.equal(e.preparationStatus(personalReader.token,unseen.page).at(-1)!.delivered,false);
    const changed=e.store.get<Page>(seen.page)!.data;changed.body+=' The instruction has changed.';savePage(e,changed);
    assert.equal(e.preparationStatus(personalReader.token,seen.page).at(-1)!.delivered,false);
    assert.throws(()=>e.contexts.hostExternalReadTarget(personalReader.token,'a-name-not-delivered'),{code:'unavailable',message:/current name in the selected memoir/});

    assert.throws(()=>e.preparationStatus(sharedReader.token,privatePage.page),/unavailable/);
    assert.equal(e.read(sharedReader.token,seen.page).status,'delivered');
  }finally{e.close();}
});

test('shared historical deliveries satisfy only exact historical preparation and never alter current lookup',()=>{
  const {e,m,shared,personalReader,sharedReader}=fixture();try {
    const local=child(e,m.memoir,m.index,'Local instructions'),remote=child(e,shared.memoir,shared.index,'Instructions');
storedReadingGroup(e,[personalReader.token,sharedReader.token]);
    prepare(e,personalReader.token,'sys_external');
    assert.equal(e.historyRead(sharedReader.token,remote.page,remote.revision).status,'withheld');
    assert.equal(e.historyRead(sharedReader.token,shared.index,remote.revision).status,'delivered');
    assert.equal(e.historyRead(personalReader.token,remote.page,remote.revision).status,'delivered');
    assert.equal(e.preparationStatus(personalReader.token,remote.page).every(p=>!p.delivered),true);
    assert.equal(e.contexts.hostExternalReadTarget(personalReader.token,'local-instructions').page,local.page);
    prepare(e,personalReader.token,local.page);
    assert.equal(e.contexts.hostExternalReadTarget(personalReader.token,'local-instructions').page,local.page);

    assert.equal(e.contexts.hostExternalReadTarget(personalReader.token,'instructions').page,remote.page);
  }finally{e.close();}
});

test('a batch\'s reading trail holds only previously delivered pages in the destination scribe audience',()=>{
  const {e,m,a,shared,personalReader,sharedReader}=fixture();try {
    const local=child(e,m.editor,e.memoir(m.editor).data.index,'Private plans'),remote=child(e,shared.memoir,shared.index,'Shared instructions');
    const unread=child(e,shared.memoir,shared.index,'Unread shared plans');
    const editor=e.store.get(m.memoir)!.data.editor,editorIndex=e.store.get(editor)!.data.index;
    storedReadingGroup(e,[personalReader.token,sharedReader.token]);prepare(e,personalReader.token,'sys_external');
    prepare(e,personalReader.token,local.page);prepare(e,personalReader.token,editorIndex);prepare(e,sharedReader.token,remote.page);
    const send=(text:string)=>sendMemory(e,sharedReader.token,text,{source:{title:'Fictional shared update',content:'The workshop starts at noon.'}});
    const first=send('Retain the workshop time.'),sent=e.store.get(first.batch)!,context=sent.data.trail;
    assert.deepEqual(new Set(context.map((p:any)=>p.page)),new Set([shared.index,remote.page]));
    assert.equal(JSON.stringify(sent).includes('Private plans'),false);
    assert.equal(context.some((p:any)=>[unread.page,editorIndex,local.page].includes(p.page)),false);
    // Page, revision and time only: no content or session.
    for(const p of context)assert.deepEqual(Object.keys(p).sort(),['at','page','revision']);
    // Permission alone is insufficient: only pages actually read join the trail.

    prepare(e,sharedReader.token,unread.page);
    const expanded=e.store.get(send('Retain another workshop fact.').batch)!.data.trail;
    assert.deepEqual(sent.data.trail,context,'later reads do not rewrite earlier actual delivery evidence');
    assert.ok(expanded.some((p:any)=>p.page===unread.page));assert.equal(expanded.some((p:any)=>p.page===local.page),false);assert.equal(expanded.some((p:any)=>p.page===editorIndex),false);
    const fresh=e.contexts.open(a.token,'fresh-requester');prepare(e,fresh.token,'sys_external');
    assert.equal(e.preparationStatus(fresh.token,remote.page).at(-1)!.delivered,false);
    const w=worker(e,shared.memoir,first.batch);
    // The scribe reads the same trail, its pages by name.
    assert.deepEqual(JSON.parse(e.batches.read(w.token).text).trail.map(({page,revision,at}:any)=>({page,revision:resolveHandle(e.store,revision),at})),context.map((p:any)=>({...p,page:e.store.get(p.page)!.data.name})));
    assert.equal(e.preparationStatus(w.token,remote.page).at(-1)!.delivered,false);
  }finally{e.close();}
});

test('revoked peers retain actual delivery evidence and another account\'s same-label context stays independent',()=>{
  const {e,a,account,personalReader,sharedReader}=fixture();try {
    storedReadingGroup(e,[personalReader.token,sharedReader.token]);prepare(e,personalReader.token,'sys_external');
    assert.equal(e.preparationStatus(sharedReader.token,'sys_external').every(p=>p.delivered),true);
    state(e,digest(a.token),'revoked');
    assert.equal(e.preparationStatus(sharedReader.token,'sys_external').every(p=>p.delivered),true);
    assert.throws(()=>e.contexts.hostExternalMemoir(personalReader.token),/unavailable/);
    assert.throws(()=>e.preparationStatus(personalReader.token,'sys_external'),/unavailable/);
    state(e,personalReader.session,'ended');
    assert.equal(e.preparationStatus(sharedReader.token,'sys_external').every(p=>p.delivered),true);
    state(e,personalReader.session,'active');
    state(e,digest(a.token),'active');
    // The same account and label find the same session (D-524); another
    // account's session for that label stays independent.
    assert.equal(e.contexts.open(account.token,'trusted-main').session,sharedReader.session);
    const other=e.createAccount(e.store.unit!.memoir,'Other participant');
    const independent=e.contexts.open(other.token,'trusted-main');
    assert.equal(e.preparationStatus(independent.token,'sys_external').every(p=>!p.delivered),true);
  }finally{e.close();}
});

test('peer revocation never changes current local name lookup or supplies destination permissions',()=>{
  const {e,m,a,shared,personalReader,sharedReader}=fixture();try {
    const privatePage=child(e,m.editor,e.memoir(m.editor).data.index,'Instructions'),current=child(e,shared.memoir,shared.index,'Instructions');

    storedReadingGroup(e,[personalReader.token,sharedReader.token]);prepare(e,personalReader.token,'sys_external');
    prepare(e,personalReader.token,m.index);prepare(e,sharedReader.token,shared.index);
    assert.equal(e.contexts.hostExternalReadTarget(sharedReader.token,'instructions').page,current.page);
    state(e,digest(a.token),'revoked');
    assert.equal(e.contexts.hostExternalReadTarget(sharedReader.token,'instructions').page,current.page);
    state(e,a.account,'inactive');state(e,digest(personalReader.token),'revoked');state(e,personalReader.session,'ended');
    assert.equal(e.contexts.hostExternalReadTarget(sharedReader.token,'instructions').page,current.page);
    assert.equal(e.preparationStatus(sharedReader.token,m.index).every(p=>p.delivered),true);

    assert.throws(()=>e.contexts.hostExternalReadTarget(sharedReader.token,privatePage.page),error=>{
      assert.equal((error as any).code,'unavailable');assert.doesNotMatch(String(error),/Workshop|Instructions/);return true;
    });
    assert.throws(()=>e.contexts.hostExternalReadTarget(sharedReader.token,privatePage.page),/unavailable/);
  }finally{e.close();}
});

