import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {loadSystem} from '../src/system.ts';
import {modelInputEvent} from '../src/model-input.ts';
import {workerTools} from '../src/runner.ts';
import {setup,worker,prepare,workshopMarkdown,runWorker,sendMemory,source as sourceFixture,dispatcher,holding} from './helpers.ts';
import {scripted,model} from './e2e-fixture.ts';
import {action,assignedWork,publishCandidate,readPage,reviewCandidate,steps,type Story} from './manager-script.ts';

const key=()=>crypto.randomUUID();
const checks={original:'Checked fictional supplier testimony.',preservation:'Keep the whole supported instruction in Operations.',connections:'Replace the local parent link; the retired page has no children or other local references.'};

test('mock Pi editor retires through independent review and a later report scribe follows the old reference',async()=>{
  const {e,m}=setup(undefined,{systemPages:loadSystem()}),a=e.createAccount(m.memoir,'Contributor'),reader=e.contexts.open(a.token,key());
  prepare(e,reader.token,reader.entry);prepare(e,reader.token,m.index);
  const quote='The supplier says deliveries must end by 17:00.',source=sourceFixture(e,reader.token,'Fictional supplier instruction',quote);
  const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);
  const old=e.draft(seed.token,null,workshopMarkdown('Delivery',`Delivery instructions support setup.\n\n${quote}[^1]\n\n[^1]: ${source}`),key()).page;
  e.draft(seed.token,m.index,workshopMarkdown('Index','Workshop setup uses supplier guidance.\n\n[[delivery]] explains it.\n\n'+'Repeated introductory workshop context. '.repeat(240)),key());
  e.prepareEdit(seed.token,old);
  const initial=e.review(seed.token,'Seed','Fictional original.',[source],key());
  e.publish(seed.token,initial.token,key());e.tasks.finish(seed.token,'success','Saved.',key());
  const request=sendMemory(e,reader.token,quote,{source:{title:'Fictional supplier instruction',content:quote},pages:['delivery']}).batch;
  const errors:unknown[]=[],turns={count:0};
  let replacement='',writer='',reviewer='';

  function* retire(task:string):Story{
    const {work}=yield* assignedWork(e,task);
    assert.equal(work.kind,'size');assert.equal(work.page,'index');
    yield* readPage('delivery');
    const original=yield action('source_read',{source});
    assert.equal(original.content,quote);
    yield action('task_scratchpad',{text:'Shift planners need the supplier cutoff under Operations. Move the supported instruction and its source, repair the index link, and keep Delivery available through history. The resulting index must meet its size target.'});
    yield action('reorganization_check',{checks});
    yield action('reorganization_protect',{pages:['index','delivery'],subtree:false});
    yield action('edit_prepare',{page:'index'});
    yield action('edit_prepare',{page:'delivery'});
    const drafted=yield action('draft_write',{page:null,markdown:workshopMarkdown('Operations',`Operations retain supplier constraints.\n\n${quote}[^1]\n\n[^1]: ${source}`)});
    replacement=drafted.page;
    assert.equal(replacement,'operations');
    yield action('draft_write',{page:'index',markdown:workshopMarkdown('Index','Workshop setup follows retained supplier constraints.\n\n[[operations]] explains them.')});
    yield action('edit_prepare',{page:'delivery'});
    yield action('page_retire',{page:'delivery'});
    yield action('edit_prepare',{page:'delivery'});
    yield action('edit_prepare',{page:'operations'});
    yield action('reorganization_check',{checks});
    yield* publishCandidate('Consolidate supplier constraints','Give shift planners one route to the supported cutoff in Operations. Retire Delivery once its source and meaning are preserved, and shorten the index.',[source]);
    yield* readPage('index');
    const considered=yield action('editor_consider',{text:'The replacement preserves the sourced cutoff while removing the oversized introduction.'});
    assert.equal(considered.conditionSatisfied,true);
    yield action('task_finish',{outcome:'success',completion:'Published the independently reviewed consolidation and retirement.'});
  }

  const host=dispatcher(e,m.memoir,async task=>{
    const role=e.store.get(task)!.data.role;
    if(role==='editor')writer=task;else if(role==='reviewer')reviewer=task;else assert.fail(role);
    const result=await runWorker(e,task,{model,thinkingLevel:'medium',contextCeiling:100000,maxCalls:48,charge:()=>1,
      stream:scripted(e,task,{editor:()=>steps(retire(task)),reviewer:()=>steps(reviewCandidate(checks))},turns)});
    assert.ok(result.state==='finished'||role==='reviewer'&&result.state==='waiting_revision',JSON.stringify({result,incidents:e.store.list('incident')}));
  },(_,error)=>errors.push(error),{scheduler:holding('batch')});
  try{
    await host.reconcile();await host.idle();
    assert.deepEqual(errors,[]);assert.ok(writer);assert.ok(reviewer);
    assert.equal(e.tasks.status(writer).state,'finished');assert.equal(e.tasks.status(reviewer).state,'finished');
    assert.equal(e.store.get(old)!.state,'retired');

    const task=e.tasks.launchBatch(request,key()).task;
    function* followHistory():Story{
      const batch=yield action('batch_read',{limit:16000});
      assert.equal(batch.complete,true);
      const packet=JSON.parse(batch.text);
      assert.deepEqual(packet.items[0].pages.map((p:any)=>[p.page,p.state]),[['delivery','retired']]);
      const refusal=yield {...action('page_history',{page:'delivery'}),expectError:'history_preparation'};
      const next=refusal.nextRead;
      assert.equal(next.operation,'history_read');assert.equal(next.arguments.page,'delivery');
      const {snapshot}=next.arguments;
      const ancestor=yield action('history_read',{page:'index',snapshot});
      assert.equal(ancestor.status,'delivered');
      const oldPage=yield action('history_read',{page:'delivery',snapshot});
      assert.equal(oldPage.status,'delivered');assert.ok(oldPage.markdown.includes(quote));
      const current=yield* readPage(replacement);
      assert.ok(current.markdown.includes(quote));
      const original=yield action('source_read',{source});
      assert.equal(original.content,quote);
      yield action('item_confirm',{item:packet.items[0].item,result:'already_saved',pages:[replacement]});
      yield action('task_finish',{outcome:'success',completion:'The instruction is already represented in Operations. I checked the original Delivery history and current placement.'});
    }
    const stream=scripted(e,task,{},turns,steps(followHistory()));
    const run=await runWorker(e,task,{model,thinkingLevel:'medium',contextCeiling:100000,maxCalls:20,charge:()=>1,stream});
    assert.equal(run.state,'finished',JSON.stringify(e.store.list('incident')));
    assert.equal(e.store.get(request)!.state,'replied');
    assert.match(e.store.get(request)!.data.reply.text,/already saved/i);

    const tasks=[writer,reviewer,task],events=e.store.db.prepare('SELECT * FROM events ORDER BY seq').all();
    const failures=events.filter(ev=>tasks.includes(String(ev.subject))&&ev.type==='tool_result')
      .map(ev=>JSON.parse(String(ev.data))).filter(ev=>ev.isError).map(ev=>ev.name);
    assert.deepEqual(failures,['page_history']);
    const output=process.env.MEMOIR_RETIREMENT_RUNNER_EVIDENCE;
    if(output){
      mkdirSync(output,{recursive:true});e.store.db.exec("VACUUM INTO '"+join(output,'instance.sqlite').replaceAll("'","''")+"'");
      writeFileSync(join(output,'mock-retirement.json'),JSON.stringify({writer,reviewer,task,old,replacement,request,events,tasks:e.store.list('task')},null,2));
      for(const [name,id] of [['writer',writer],['reviewer',reviewer],['report',task]]){
        const path=events.filter(ev=>ev.subject===id),first=path.find(ev=>ev.type==='model_request')!;
        const startup=modelInputEvent(e.store.db,{...first,data:JSON.parse(String(first.data))} as any).messages;
        const delivered=path.filter(ev=>ev.type==='page_delivered').map(ev=>JSON.parse(String(ev.data))).filter(ev=>ev.page.startsWith('sys_'));
        writeFileSync(join(output,name+'-delivered.txt'),JSON.stringify(startup,null,2)+'\n\n'+delivered.map(ev=>`Delivered ${ev.page}:\n\n${ev.markdown}`).join('\n\n'));
        writeFileSync(join(output,name+'-tool-catalogue.json'),JSON.stringify(workerTools(undefined,'',e.store.get(id)!.data.role).map(({name,description,parameters})=>({name,description,parameters})),null,2));
      }
    }
  }finally{host.dispose();e.close();}
});
