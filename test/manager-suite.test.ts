/** The editor situation suite (#790), dry: each starting memoir builds and
 * carries the activity and history its expectations depend on. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {main,outline,Builder} from '../tools/manager-suite.ts';
import {situations} from '../tools/manager-situations.ts';
import {openUnitEngine} from '../src/unit.ts';
import {readership} from '../src/readership.ts';
import {pageUsage,usageWindow} from '../src/usage.ts';
import {prepare} from './preparation.ts';

const output=mkdtempSync(join(tmpdir(),'memoir-790-'));
const setup=(name:string)=>JSON.parse(readFileSync(join(output,name,'setup.json'),'utf8'));
/** Distinct outside contexts that read a seeded page, and its edits in 30 days. */
const usage=(name:string,title:string)=>{
  const s=setup(name),e=openUnitEngine(join(output,name,'unit'));
  try{
    const page=s.ids.memoir[title],memoir=e.store.get(page)!.memoir,r=readership(e.store,memoir,[page],e.store.get(memoir)!.data.index,e.now());
    return {contexts:r.pages.get(page)!.contexts!,edits:pageUsage(e.store,page,usageWindow(e.now(),30)).totals.edits};
  }finally{e.close();}
};

test('each starting memoir retains its history and only qualifying activity can wake the editor',async()=>{
  await main(['setup',output]);
  for(const s of situations){
    const targets:Record<string,string>={
      'heavy-read-poor-flow':'Repair procedures','large-memoir':'Laser cutter',
      'continuing-care':'Beginner course','bad-start':'Beginner course','detour-pattern':'Finances'
    };
    const seeded=setup(s.name),target=targets[s.name],qualifies=!!target;
    assert.deepEqual(seeded.eligibility,{eligible:qualifies,reason:qualifies?'activity':'no_qualifying_activity'},s.name);
    assert.deepEqual(Object.keys(seeded.before),['memoir','editor']);
    const e=openUnitEngine(join(output,s.name,'unit'));
    try{
      assert.deepEqual(e.store.list('memoir').filter(m=>m.id!=='system').map(m=>m.data.kind).sort(),['editor','ordinary']);
      assert.equal(e.store.list('resource').length,0,'execution resources remain host state');
      const owner=e.store.list('account').find(a=>a.data.owner)!;assert.equal(owner.memoir,e.store.unit!.memoir);
      const publications=e.store.list('publication',{memoir:e.store.unit!.memoir});
      if(qualifies){
        const work=e.editor.candidates(e.store.unit!.memoir);
        assert.deepEqual(work.map(({kind,page,issues})=>[kind,page,issues?.length]),[['issues',seeded.ids.memoir[target],3]]);
      }
      if(['young-flat-index','heavy-read-poor-flow'].includes(s.name)){
        assert.equal(publications.length,0,'the intentionally degraded baseline is not a current-writer publication');
        assert.ok(e.store.list('revision').some(r=>r.data.reason.startsWith('fictional-existing-state:')));
      }else assert.ok(publications.length>0,'current-rule seeding used actual publication');
      assert.ok(publications.every(p=>p.data.companions.paths.length>0),'ordinary publication retained the delivered policy paths');
      assert.ok(e.store.list('revision').length>0,'the seeding retained edit history');
    }finally{e.close();}
  }
});

test('the young memoir keeps its seed sentence above a flat list',()=>{
  const {before}=setup('young-flat-index'),index=Object.entries<any>(before.memoir).find(([,p])=>p.parent===null)!;
  assert.match(index[1].body,/^This memoir preserves useful knowledge learned through work\./);
  assert.equal(Object.values<any>(before.memoir).filter(p=>p.parent===index[0]).length,14);
  assert.equal(outline(before.memoir).split('\n').filter(l=>l.startsWith('  - ')).length,14);
});

test('reading concentrates where each situation says',()=>{
  const busy=usage('heavy-read-poor-flow','Repair procedures'),quiet=usage('heavy-read-poor-flow','Events');
  assert.ok(busy.contexts>quiet.contexts*5,JSON.stringify({busy,quiet}));
  const laser=usage('large-memoir','Laser cutter'),history=usage('large-memoir','History');
  assert.ok(laser.contexts>0&&history.contexts===0,JSON.stringify({laser,history}));
});

test('the reshaped kitchen carries its recent edits and the editor’s first-person plan',()=>{
  const {before}=setup('recently-reshaped');
  assert.match(Object.values<any>(before.editor).map(p=>p.body).join('\n'),/I commissioned a reorganization of Kitchen/);
  const kitchen=usage('recently-reshaped','Kitchen'),allergens=usage('recently-reshaped','Allergen rules');
  assert.ok(kitchen.edits>=1&&allergens.edits>=1,JSON.stringify({kitchen,allergens}));
});

test('the hidden overlap sits below parents that read well, in two read branches with no doors between them',()=>{
  const {before,ids}=setup('hidden-overlap'),page=(title:string)=>before.memoir[ids.memoir[title]];
  for(const parent of ['Glazes','Studio glaze line','Glaze problems','Kilns and firing'])assert.ok(page(parent).body.split('\n\n')[0].length>100,parent);
  for(const [glaze,fault,word] of [['Ember','Pinholes',/pinholes/i],['Fen Green celadon','Crawling',/crawling/i]] as const){
    assert.match(page(glaze).body,word);assert.match(page(fault).body,word);
    assert.ok(!page(glaze).body.includes(ids.memoir[fault])&&!page(fault).body.includes(ids.memoir[glaze]),`${glaze} and ${fault} are not linked`);
    assert.ok(usage('hidden-overlap',glaze).contexts>0&&usage('hidden-overlap',fault).contexts>0,`${glaze} and ${fault} are read`);
  }
  assert.match(page('Witness cones').body,/top shelf/);assert.match(page('Pinholes').body,/top shelf/);
});

test('native situation observations retain original reports, qualify at three and preserve later intake outside the active claim',()=>{
  const clock={fixed:Date.parse('2026-11-15T12:00:00Z')},b=new Builder(join(mkdtempSync(join(tmpdir(),'memoir-native-observations-')),'unit'),'Fictional workshop',clock),e=b.e,key=()=>crypto.randomUUID();
  const observations=[
    {report:'A new volunteer found operating checks only by searching after the Index route led to archives.',outcome:'The answer was found; the route still caused a detour.',pages:['Index']},
    {report:'An experienced volunteer found the comparison useful but its opening explanation unclear.',outcome:'Useful comparison retained; orientation needs editorial judgment.',pages:['Index']},
    {report:'A coordinator found both comparison columns useful and wants routing work to preserve them.',outcome:'Positive reader experience retained beside the difficulties.',pages:['Index']}
  ];
  const start=(task:string)=>{const s=e.tasks.start(task,key(),key());prepare(e,s.token,s.entry);for(const p of s.required)prepare(e,s.token,p);return s;};
  const consider=(token:string,issues:string[])=>{
    assert.throws(()=>e.editor.consider(token,'Premature.',key()),{code:'editor_issue_unread'});
    for(const id of issues){const delivered=e.batches.issueRead(token,id,0,16000);assert.equal(delivered.complete,true);
      const data=JSON.parse(delivered.text),record=e.store.get(id)!;assert.equal(data.observation,record.data.observation);assert.equal(data.outcome,record.data.outcome);
      assert.equal(data.report,undefined);
      assert.deepEqual(data.publishedResult.items.map((entry:any)=>[entry.item,entry.result]),[[record.data.items[0],'unchanged']]);
      const batch=e.store.get(record.data.batch)!;
      assert.equal(batch.data.items[0].text,record.data.observation);
      assert.match(batch.data.reply.text,/Editorial observations retained:/);
    }
    e.editor.consider(token,'Preserve the useful comparison while considering the reported route difficulty.',key());
    e.tasks.finish(token,'success','Considered the exact assigned reports.',key());
  };
  try{
    assert.equal(e.editor.eligibility(b.m.memoir).eligible,false);
    for(const observation of observations.slice(0,2)){b.outcomes([observation]);assert.equal(e.editor.eligibility(b.m.memoir).eligible,false);}
    b.outcome(observations[2]);assert.equal(e.editor.eligibility(b.m.memoir).eligible,true);
    const initial=e.store.list('curation-issue');assert.equal(initial.length,3);assert.ok(initial.every(i=>i.parent===b.m.index&&i.state==='pending'));
    for(const o of observations){const issue=initial.find(i=>i.data.observation===o.report)!;assert.ok(issue);assert.equal(issue.data.outcome,o.outcome);assert.deepEqual(issue.data.items,[1]);}
    assert.equal(e.store.list('message').length,0,'issues do not manufacture legacy outcome messages');assert.equal(e.store.list('publication').length,0);
    const first=e.editor.launch(b.m.memoir,{},key()).task!;assert.ok(first);const editor=start(first);
    assert.equal(e.editor.launch(b.m.memoir,{},key()).task,null,'the same condition cannot be claimed twice');
    const claimed=e.editor.attention(editor.token).work!.issues!;assert.deepEqual(new Set(claimed),new Set(initial.map(i=>i.id)));
    // Later evidence is real intake, not a replacement for this task's reports.
    const later=[
      {report:'Another volunteer reached the correct operating check directly from the revised label.',outcome:'The current route worked for this reader.',pages:['Index']},
      {report:'A night-shift volunteer found the comparison through the index without searching.',outcome:'A second reader found the route useful.',pages:['Index']},
      {report:'A new coordinator still could not tell which comparison applies to their session.',outcome:'A distinct remaining orientation difficulty was retained.',pages:['Index']}
    ];
    b.outcome(later[0]);assert.deepEqual(e.editor.attention(editor.token).work!.issues,claimed);consider(editor.token,claimed);
    assert.ok(claimed.every(id=>e.store.get(id)!.state==='considered'));assert.equal(e.editor.eligibility(b.m.memoir).eligible,false);
    clock.fixed+=86_400_000;assert.equal(e.editor.launch(b.m.memoir,{},key()).task,null,'a day alone supplies no qualifying work');
    b.outcome(later[1]);assert.equal(e.editor.eligibility(b.m.memoir).eligible,false);b.outcome(later[2]);
    const second=e.editor.launch(b.m.memoir,{},key()).task!;assert.ok(second);assert.notEqual(second,first);const fresh=start(second);assert.notEqual(fresh.session,editor.session);
    const next=e.editor.attention(fresh.token).work!.issues!;assert.equal(next.length,3);assert.ok(next.every(id=>!claimed.includes(id)));consider(fresh.token,next);
    assert.equal(e.store.list('curation-issue').length,6);assert.ok(e.store.list('curation-issue').every(i=>i.state==='considered'));
    assert.equal(e.store.list('batch').length,6);assert.ok(e.store.list('batch').every(p=>p.state==='replied'&&p.data.confirmations[1].result==='unchanged'));
    assert.equal(e.store.list('task').length,8);assert.ok(e.store.list('task').every(t=>t.state==='finished'));assert.equal(e.editor.eligibility(b.m.memoir).eligible,false);
    assert.equal(e.store.list('usage').length,0,'scripted setup performs no provider inference');
  }finally{b.close();}
});
