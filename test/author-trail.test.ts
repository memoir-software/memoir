import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine} from '../src/engine/core.ts';
import {oldSavingSetting,setup,prepare,storedReadingGroup} from './helpers.ts';

/** Credential replacement ends interactive authority, not accepted author duties. */
for(const mode of ['auto','confirm'] as const)test('grouped '+mode+' input retains its original trail after credential replacement',()=>{
  let time='2026-11-02T10:00:00.000Z';const f=setup(()=>time);let e=f.e;
  const {m,a,s,path}=f;
  try{
    const q=e.contexts.open(a.token,'reader');prepare(e,q.token,q.entry);prepare(e,q.token,m.index);
    prepare(e,s.token,m.index);const privateRoot=e.store.get(m.editor)!.data.index;prepare(e,s.token,privateRoot);
    storedReadingGroup(e,[s.token,q.token]);
    oldSavingSetting(e,a.account,mode);
    e.unsent.source(s.token,m.memoir,{title:'Fictional witness',content:'Doors open at nine.'},'source');
    e.unsent.add(s.token,m.memoir,{kind:'report',text:'Doors open at nine.',pages:['index']},'item');
    const box=e.store.get(`unsent:${s.session}:${m.memoir}`)!,original=structuredClone(box);
    const expected=[s.session,q.session].flatMap(session=>e.store.db.prepare('SELECT page,revision,delivered AS at FROM credits WHERE session=?').all(session))
      .filter(r=>[m.index].includes(String(r.page))).filter((r,i,all)=>all.findIndex(p=>p.page===r.page&&p.revision===r.revision)===i).sort((x,y)=>String(x.at).localeCompare(String(y.at)));
    const replacement=e.replaceCredentialSecret(a.account,null);
    assert.throws(()=>e.session(s.token));assert.throws(()=>e.contexts.readingSessions(e.store.get(s.session)!));
    const fresh=e.contexts.open(replacement.token,'replacement-context');
    assert.equal(e.store.db.prepare('SELECT count(*) AS n FROM credits WHERE session=?').get(fresh.session)!.n,0);
    assert.throws(()=>e.read(fresh.token,m.index),(error:any)=>error.code==='system_preparation');
    time='2026-11-02T10:29:59.999Z';assert.deepEqual(e.unsent.idleDue([m.memoir]),[]);assert.deepEqual(e.store.get(box.id),original);
    e.close();e=new Engine(path,()=>time,{unit:e.store.unit});
    time='2026-11-02T10:30:00.000Z';assert.deepEqual(e.unsent.idleDue([m.memoir]),mode==='auto'?[box.id]:[]);
    if(mode==='confirm'){
      const held=e.store.list('held',{memoir:m.memoir})[0];assert.equal(held.actor,a.account);assert.equal(held.parent,s.session);
      assert.deepEqual(held.data.items,original.data.items);assert.deepEqual(held.data.sources,original.data.sources);
      assert.equal(e.store.list('batch',{memoir:m.memoir}).length,0);
      e.unsent.heldSend(replacement.token,held.id);e.unsent.heldSend(replacement.token,held.id);
    }
    assert.deepEqual(e.unsent.idleDue([m.memoir]),[]);
    const batches=e.store.list('batch',{memoir:m.memoir});assert.equal(batches.length,1);const batch=batches[0];
    assert.equal(batch.actor,a.account);assert.equal(batch.parent,s.session);assert.equal(batch.data.context,s.session);
    assert.deepEqual(batch.data.trail.map((r:any)=>({...r})).sort((x:any,y:any)=>x.page.localeCompare(y.page)),expected.map(r=>({...r})).sort((x,y)=>String(x.page).localeCompare(String(y.page))));
    assert.equal(batch.data.trail.some((r:any)=>r.page===privateRoot),false);
    assert.equal(e.store.get(box.id)!.data.lastCall,original.data.lastCall);
    assert.deepEqual(e.store.get(box.id)!.data.next,original.data.next);
    assert.throws(()=>e.session(s.token));assert.throws(()=>e.contexts.readingSessions(e.store.get(s.session)!));
  }finally{e.close();}
});

const corruptions:Record<string,(group:any)=>void>={
  'duplicate member':g=>g.data.sessions.push(g.data.sessions[0]),
  'missing member':g=>g.data.sessions.push('ctx_missing'),
  'non-array members':g=>g.data.sessions='unknown',
  'empty membership':g=>g.data.sessions=[],
  'different context':g=>g.data.context='another-context',
  'different custodian':g=>g.actor='someone-else',
};
for(const [name,corrupt] of Object.entries(corruptions))test('author trail refuses '+name+' without partial dispatch',()=>{
  let time='2026-11-02T10:00:00.000Z';const {e,m,a,s}=setup(()=>time);
  try{
    prepare(e,s.token,m.index);storedReadingGroup(e,[s.token]);
    e.unsent.add(s.token,m.memoir,{kind:'report',text:'Retained input.'},'input');
    const group=e.store.get(e.store.get(s.session)!.data.readingGroup)!;corrupt(group);e.store.put(group);
    const original=e.store.get(`unsent:${s.session}:${m.memoir}`)!;e.revokeCredential(a.account);time='2026-11-02T10:31:00.000Z';
    assert.throws(()=>e.unsent.idleDue([m.memoir]),(error:any)=>error.code==='unavailable');
    assert.deepEqual(e.store.get(original.id),original);assert.equal(e.store.list('batch').length,0);assert.equal(e.store.list('source').length,0);
  }finally{e.close();}
});
