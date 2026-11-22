import {MemoirError} from '../src/store.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import type {Message} from '@earendil-works/pi-ai';
import {ContextAdmission} from '../src/context.ts';
import {searchPreview,type SearchResult} from '../src/semantic-search.ts';
import {workerTools,checkDelivery} from '../src/runner.ts';
import {PublishedIntegrityError,row} from '../src/store.ts';
import {worker,markdown,prepare} from './helpers.ts';
import {setupUnit as setup} from './native-helpers.ts';

const user=(content:string):Message=>({role:'user',content,timestamp:1});
const result=(text:string):Extract<Message,{role:'toolResult'}>=>({role:'toolResult',toolName:'source_read',toolCallId:'fictional-call',content:[{type:'text',text}],details:{},isError:false,timestamp:1});
const lead='The workshop preserves practical observations so volunteers can prepare a shared session from a common understanding. This record separates the purpose of the guidance from the specific details supplied below, allowing later readers to distinguish established instructions from a fictional example. Each contribution should keep its source and uncertainty intact while improving how the subject is explained. Related pages provide more detail when it helps a particular task; following those routes remains a choice, and the present page supplies the context needed to decide which detail is useful.';
const key=()=>crypto.randomUUID();

test('size refusals name the bounded route and distinguish a per-result cap from closing room',()=>{
  const routes={source_read:'source_read_part',publication_review:'publication_review with bounded:true',review_stage:'review_stage_part'};
  for(const [name,route] of Object.entries(routes))for(const reason of ['delivery_too_large','context_delivery_full']){
    const messages=[user('Retained preparation.')],admission=new ContextAdmission(100000,4096);
    admission.observe(messages,reason==='delivery_too_large'?1000:88000);
    const output={...result('x'.repeat(reason==='delivery_too_large'?25000:4000)),toolName:name};
    assert.throws(()=>checkDelivery(admission,'report',name,messages,output,[],false),(error:any)=>{
      assert.equal(error.code,reason);const detail=JSON.parse(error.message);
      assert.match(detail.message,new RegExp(route));assert.equal(detail.status,'withheld');
      assert.ok(Number.isInteger(detail.availableResultAllowance)&&detail.availableResultAllowance>=0);
      assert.ok(detail.availableResultAllowance<=detail.deliveryLimit&&detail.availableResultAllowance<detail.resultAllowance);
      assert.match(detail.allowance,/not remaining tokens or a part limit/);
      if(reason==='context_delivery_full'){
        assert.match(detail.message,/session_handoff/);assert.match(detail.message,/For the successor/);
        assert.match(detail.message,/If a fresh session can make progress/);
        assert.match(detail.message,/name the remaining limitation in task_finish/);
        if(name==='source_read')assert.match(detail.message,/offset 0/);
      }else assert.match(detail.message,/do not guarantee the complete inspection fits/);
      if(name==='source_read'){assert.match(detail.message,/focused/i);assert.match(detail.message,/No context was lost|not lost context/i);}
      return true;
    });
  }
});

test('a remaining-context refusal directs a fresh publication review instead of reusing a session-owned token',()=>{
  const editor=new ContextAdmission(100000,4096);editor.observe([],88000);
  assert.throws(()=>checkDelivery(editor,'editor','publication_review_part',[],result('x'.repeat(4000)),[],false),/same token from offset 0 without a version/);
  for(const name of ['publication_review_part','source_read_part','review_stage_part']){
    const admission=new ContextAdmission(100000,4096);admission.observe([],88000);
    assert.throws(()=>checkDelivery(admission,'report',name,[],{...result('x'.repeat(4000)),toolName:name},[],false),(error:any)=>{
      assert.equal(error.code,'context_delivery_full');const detail=JSON.parse(error.message);
      assert.match(detail.message,/session_handoff/);assert.match(detail.message,/offset 0/);
      if(name==='publication_review_part'){
        assert.match(detail.message,/publication_review with bounded:true.*new token/);
        assert.match(detail.message,/prior session.*cannot be reused/);
      }else assert.match(detail.message,/without the earlier version/);
      assert.doesNotMatch(detail.message,/Retry the same offset and version/);
      return true;
    });
  }
});

test('part refusals keep offsets only in the same context; whole-page reads get no fake chunk route',()=>{
  for(const name of ['source_read_part','publication_review_part','review_stage_part','read']){
    const admission=new ContextAdmission(100000,4096);admission.observe([],1000);
    assert.throws(()=>checkDelivery(admission,'reviewer',name,[],{...result('x'.repeat(25000)),toolName:name},[],false),(error:any)=>{
      const detail=JSON.parse(error.message);
      if(name==='read'){
        assert.match(detail.message,/Whole pages still require complete delivery/);
        assert.doesNotMatch(detail.message,/source_read_part|page_read_part/);
      }else assert.match(detail.message,/same offset and version with a smaller limit/);
      return true;
    });
  }
});

test('59 semantic candidates become bounded ranked previews instead of consuming the closing runway',()=>{
  const search:SearchResult={coverage:'All current scoped pages covered.',semantic:{status:'complete',indexed:59,missing:0,oversized:0,total:59},
    matches:Array.from({length:59},(_,i)=>({id:`page-${i}`,title:`Subject ${i}`,preview:'Fictional narrative. '.repeat(i===0?500:30),revision:'fictional',score:1/(i+1),lexical:0,semantic:1/(i+1),matchedTerms:[],matchedBy:'semantic' as const}))};
  const admission=new ContextAdmission(100000,4096),messages=[user('Already delivered context.')];admission.observe(messages,64622);
  assert.equal(admission.inspect([...messages,result(JSON.stringify(search))]).admitted,false);
  const bounded=searchPreview(search),delivered=result(JSON.stringify(bounded));
  assert.equal(bounded.totalMatches,59);assert.equal(bounded.returned,10);
  assert.deepEqual(bounded.matches.map(m=>m.id),search.matches.slice(0,10).map(m=>m.id));
  assert.equal(bounded.matches[0].previewShortened,true);assert.ok(bounded.matches.every(m=>m.preview.length<=1000));
  assert.match(bounded.more!,/offset 10, or refine the query/);assert.equal(bounded.nextOffset,10);assert.equal(search.matches[0].preview.length,10500);
  assert.equal(admission.delivery(messages,delivered).reason,null);
  assert.equal(admission.inspect([...messages,delivered,user('Mandatory closing.')]).admitted,true);
});

test('delivery allowance counts escaped Unicode, previous outputs and notices; terminal close can use its remaining context',()=>{
  const admission=new ContextAdmission(100000,4096),messages=[user('Original complete context.')];admission.observe(messages,74000);
  const a=result('"\\漢'.repeat(1000)),b=result('Fictional evidence. '.repeat(600));
  assert.equal(admission.delivery(messages,a).reason,null);
  const first=admission.delivery(messages,b),second=admission.delivery([...messages,a],b,[user('Close this session.')]);
  assert.equal(first.reason,null);assert.equal(second.reason,'context_delivery_full');
  assert.ok(second.resultAllowance>Buffer.byteLength('Fictional evidence. '.repeat(600),'utf8'));
  assert.equal(admission.delivery(messages,result('x'.repeat(20000))).reason,'delivery_too_large');
  admission.observe(messages,95000);
  assert.equal(admission.delivery(messages,result('Finished.')).reason,'context_delivery_full');
  assert.equal(admission.delivery(messages,result('Finished.'),[],true).reason,null);
});

test('withheld whole page rolls back all credit, links, usage and delivery records',async()=>{
  const {e,m}=setup();try{
    const w=worker(e,m.memoir),before=e.store.get(m.index)!;
    // Fixture-only published input: the guard must not partially deliver it.
    before.data.body='A large fictional page. '+'漢字'.repeat(5000);e.store.put(before);
    const admission=new ContextAdmission(100000,4096);admission.observe([],1000);
    const tools=workerTools(e,w.token,'report',(name,call,value)=>{
      const check=admission.delivery([],{role:'toolResult',toolName:name,toolCallId:call,...value,isError:false,timestamp:1});
      if(check.reason)throw new MemoirError(check.reason,check.reason);
    });
    const snapshot=()=>JSON.stringify({credits:e.store.db.prepare('SELECT * FROM credits WHERE session=?').all(w.session),
      links:e.store.list('read-links',{actor:w.session}),events:e.store.db.prepare('SELECT * FROM events WHERE subject=?').all(w.task),
      usage:e.store.db.prepare("SELECT * FROM records WHERE kind LIKE '%usage%'").all()});
    const initial=snapshot();
    await assert.rejects(tools.find(t=>t.name==='read')!.execute('read-huge',{page:'index'}),/delivery_too_large/);
    assert.equal(snapshot(),initial);assert.equal(e.store.get(m.index)!.data.body,before.data.body);
  }finally{e.close();}
});

test('refused tool mutation leaves neither draft nor successful operation receipt, and retry can succeed',async()=>{
  const {e,m}=setup();try{
    const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
    const input={page:'index',markdown:markdown('Index',lead+'\n\nA fictional revision.')};
    const blocked=workerTools(e,w.token,'report',()=>{throw new MemoirError('context_delivery_full','context_delivery_full');});
    await assert.rejects(blocked.find(t=>t.name==='draft_write')!.execute('same-write',input),/context_delivery_full/);
    assert.equal(e.store.list('draft',{actor:w.session}).length,0);
    assert.equal(e.store.db.prepare('SELECT * FROM receipts WHERE actor=? AND key=?').get(w.session,'same-write'),undefined);
    const accepted=workerTools(e,w.token,'report');
    const saved=await accepted.find(t=>t.name==='draft_write')!.execute('same-write',input);
    assert.equal(JSON.parse((saved.content[0] as any).text).status,'draft');
    assert.ok(e.store.db.prepare('SELECT * FROM receipts WHERE actor=? AND key=?').get(w.session,'same-write'));
  }finally{e.close();}
});

test('nested delivery rollback calls the integrity handler after the whole transaction ends',()=>{
  const {e}=setup();try{
    let handled=0;e.store.onTransactionError=error=>{assert.ok(error instanceof PublishedIntegrityError);assert.equal(e.store.inTransaction,false);handled++;};
    assert.throws(()=>e.store.delivery(()=>e.store.snapshot(()=>e.store.transaction(()=>{throw new PublishedIntegrityError('fictional',{page:'page',code:'preparation_cycle'});})),()=>{}),/published preparation invariant/);
    assert.equal(handled,1);assert.equal(e.store.inTransaction,false);
    assert.equal(e.store.delivery(()=>42,value=>assert.equal(value,42)),42);
  }finally{e.close();}
});

test('a withheld finished child result remains pending, and asynchronous waiting holds no transaction',async()=>{
  const {e,m}=setup();try{
    const parent=worker(e,m.memoir),child=worker(e,m.memoir);
    // Fixture relationship; normal tool authority still verifies this parent.
    const childRecord=e.store.get(child.task)!;childRecord.parent=parent.task;e.store.put(childRecord);
    const wait=e.tasks.childWait(parent.token,child.task,read=>e.store.delivery(read,()=>{throw new MemoirError('context_delivery_full','context_delivery_full');}));
    assert.equal(e.store.inTransaction,false);
    e.tasks.finish(child.token,'success','A retained child result.',key());
    // Finishing emits a work hint; explicit check is the existing no-poll route.
    e.recheckTaskResults();await assert.rejects(wait,/context_delivery_full/);
    const pending=e.store.list('child-result',{parent:parent.task,state:'pending'});assert.equal(pending.length,1);
    const received=await e.tasks.childWait(parent.token,child.task,read=>e.store.delivery(read,()=>{}));
    assert.equal(received.completion,'A retained child result.');assert.equal(e.store.get(pending[0].id)!.state,'delivered');
  }finally{e.close();}
});
