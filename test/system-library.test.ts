import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,rmSync} from 'node:fs';
import {loadSystem,validateSystemPages,systemReaders,readerContexts,systemBody,systemCorpus} from '../src/system.ts';
import {wikiLinks} from '../src/wiki-links.ts';
import {Check} from 'typebox/value';
import {MemoryBridge} from '../src/memory-bridge.ts';
import {workerTools,checkDelivery,contextNoticeData} from '../src/runner.ts';
import {unfinishedReminder} from '../src/durable-runner.ts';
import {ContextAdmission} from '../src/context.ts';
import {parsePage} from '../src/pages.ts';
import {accountCommands,accountCommandNames} from '../src/account-commands.ts';
import {commandTeaching} from '../src/memoir-tool.ts';
import {workerInstructionPlan,eventReading} from '../src/instruction-delivery.ts';
import {Engine} from '../src/engine/core.ts';
import {setupUnit} from './native-helpers.ts';
import {setup,worker,editor} from './helpers.ts';

const pages=loadSystem(), byName=new Map(pages.map(p=>[p.name,p]));
const manifest=JSON.parse(readFileSync(new URL('../instructions/manifest.json',import.meta.url),'utf8'));
function preparation(name:string,seen=new Set<string>(),active=new Set<string>()):string[]{
 assert.ok(byName.has(name),`missing preparation ${name}`);
 assert.ok(!active.has(name),`required cycle at ${name}`);
 if(seen.has(name))return [];
 active.add(name);
 const result=byName.get(name)!.requires.flatMap((r:string)=>preparation(r,seen,active));
 active.delete(name);seen.add(name);return [...result,name];
}
test('released instruction catalog covers every role and phase with an acyclic parentless library',()=>{
 assert.equal(manifest.index,'index');
 assert.deepEqual(Object.keys(manifest.roles),['external','report','editor','reviewer']);
 for(const name of [manifest.index,...Object.values(manifest.roles),manifest.testMode,...Object.values(manifest.phases)] as string[])preparation(name);
 for(const p of pages){
  assert.equal(p.parent,null,`${p.name} has canonical ancestry`);preparation(p.name);
  for(const link of wikiLinks(p.body)){
   assert.match(link[2],/^sys_/);assert.ok(byName.has(link[2].slice(4)),`${p.name} links missing ${link[2]}`);
   assert.ok(link[1],`${p.name} declares canonical child ${link[2]}`);
  }
  // Conservative authored/display count: YAML is excluded, while Markdown,
  // examples, whitespace and titles count. Both display forms must fit.
  const displayed=p.body.replace(/\[\[sys_([^\]]+)\]\]/g,'[[system:$1]]');
  assert.ok([...`# ${p.title}\n\n${p.body}\n`].length<=4000,`${p.name} authored text exceeds limit`);
  assert.ok([...`# system / ${p.name}\n\n${displayed}\n`].length<=4000,`${p.name} displayed text exceeds limit`);
 }
});
test('system index reaches all shipped help and capability variants without imposing itself on role startup',()=>{
 const visited=new Set<string>();
 function visit(name:string){
  if(visited.has(name))return;visited.add(name);const p=byName.get(name)!;
  for(const r of p.requires)visit(r);for(const link of wikiLinks(p.body))visit(link[2].slice(4));
 }
 visit(manifest.index);assert.deepEqual([...visited].sort(),[...byName.keys()].sort());
 for(const role of Object.values(manifest.roles) as string[])assert.ok(!preparation(role).includes('index'));
 assert.ok(preparation('editor').includes('editor-work'));
 assert.ok(byName.has('reorganization-work'));assert.ok(!byName.has('memory'));assert.ok(!byName.has('reorganization'));
 assert.ok(preparation('publish').includes('source-integrity'));assert.ok(!byName.has('publication-checks'));
 assert.ok(!preparation('external').includes('scribe-craft'));
});
test('released readers views: each role reads its own entry, and every page\'s readers can read its parent and preparation (#582)',()=>{
 validateSystemPages(pages);
 const readers=systemReaders(pages);
 for(const [role,entry] of Object.entries(manifest.roles) as [string,string][])assert.ok(readerContexts(readers.get(entry)).has(role),`${entry} is outside the ${role} view`);
 assert.ok(readerContexts(readers.get('owner')).has('owner'));
 assert.equal(readers.get(manifest.index),undefined);
});
test('pages code delivers or points to are in the view of each reader that receives them (#582)',()=>{
 const readers=systemReaders(pages),inView=(page:string,context:string)=>assert.ok(readerContexts(readers.get(page.replace(/^sys_/,''))).has(context),`${page} is outside the ${context} view`);
 const f=setupUnit(undefined,{systemPages:pages}),{e}=f;try{
  for(const role of ['report','editor','reviewer'] as const){
   const plan=workerInstructionPlan(e,role);
   for(const page of [...Object.values(plan.afterTool??{}).flat(),...plan.continuation??[],...plan.reminder??[]])inView(page,role);
  }
  // Help pointers: a command's teaching page is readable by every outside reader offered the command.
  const m=f.m,owner={account:f.owner.credential,token:f.owner.token},reader=e.createAccount(m.memoir,'Fictional reader');
  for(const [context,account] of [['owner',owner],['external',reader]] as const)
   for(const command of [...new MemoryBridge(e,account.token,true).list().map(t=>t.name),...accountCommandNames,'help'])inView(commandTeaching[command],context);
  // Fixed pointers in code, by the contexts that receive them.
  const internal=['report','editor','reviewer'];
  for(const [page,contexts] of [['task-work',internal],['resource-state',internal],['testing',[...internal,'external','owner']],['report',['report']],['dated-review',['report']],
   ['editor-alignment',['editor']],['editor-work',['editor']],['owner',['owner']],['onboarding',['owner']],['inbox',['external','owner']]] as [string,string[]][])
   for(const context of contexts)inView(page,context);
 }finally{e.close();}
});
test('worker runtime events name only teaching their recipient received at startup or is given as that event\'s required reads (#992)',()=>{
 const f=setupUnit(undefined,{systemPages:pages}),{e}=f;try{
  const roles=['report','editor','reviewer'] as const;
  const named=(value:unknown)=>[...new Set(JSON.stringify(value).match(/sys_[a-z0-9-]+/g))];
  // A size refusal as checkDelivery throws it.
  const refusal=(role:typeof roles[number],reason:string)=>{
   const messages=[{role:'user' as const,content:'Retained preparation.',timestamp:1}],admission=new ContextAdmission(100000,4096);
   admission.observe(messages,reason==='delivery_too_large'?1000:88000);
   const output={role:'toolResult' as const,toolName:'source_read',toolCallId:'fictional-call',content:[{type:'text' as const,text:'x'.repeat(reason==='delivery_too_large'?25000:4000)}],details:{},isError:false,timestamp:1};
   try{checkDelivery(admission,role,'source_read',messages,output,[],false);}catch(error:any){assert.equal(error.code,reason);return JSON.parse(error.message);}
   assert.fail(`${reason} was not refused`);
  };
  // Every page an event's own data names, by help or otherwise, must already be
  // the recipient's or be among the reads that event gives it.
  const violations:string[]=[];
  const startup=(role:typeof roles[number])=>new Set(preparation(manifest.roles[role]).map(p=>'sys_'+p));
  const given=(role:typeof roles[number],event:string)=>
   [...new Set(eventReading(workerInstructionPlan(e,role),event).flatMap(page=>preparation(page.replace(/^sys_/,''))).map(p=>'sys_'+p))].filter(page=>!startup(role).has(page));
  for(const role of roles){
   const events:[string,unknown][]=[
    ...['context_usage','context_warning','mandatory_closing'].map(event=>[event,contextNoticeData(event,1000,1100,100000)] as [string,unknown]),
    ['unfinished_task_reminder',unfinishedReminder('fictional-task')],
    ...['delivery_too_large','context_delivery_full'].map(reason=>[reason,refusal(role,reason)] as [string,unknown])];
   for(const [event,data] of events)for(const page of named(data))
    if(!startup(role).has(page)&&!given(role,event).includes(page))violations.push(`${role} ${event} names ${page}, which it neither received at startup nor is given to read`);
  }
  assert.deepEqual(violations,[]);
  // What a context holding only its startup preparation is asked to read.
  const expected={report:['task-work','continuation','resource-state'],editor:['resource-state'],reviewer:['resource-state']};
  for(const role of roles){
   for(const event of ['context_usage','delivery_too_large','context_delivery_full'])assert.deepEqual(given(role,event),[],`${role} ${event} names no reading`);
   for(const event of ['context_warning','mandatory_closing'])assert.deepEqual(given(role,event),expected[role].map(p=>'sys_'+p),`${role} ${event}`);
   assert.deepEqual(given(role,'unfinished_task_reminder'),expected[role].includes('task-work')?['sys_task-work']:[],`${role} reminder`);
  }
 }finally{e.close();}
});
test('the outside feedback example names every argument feedback requires in test mode (#264)',()=>{
 const testing=byName.get('testing')!.body;
 const example=/`feedback\(\{([^}]*)\}\)`/.exec(testing);
 assert.ok(example,'testing shows the feedback call');
 const supplied=Object.fromEntries(example![1].split(',').map(field=>{const [name,value]=field.split(':');return [name,value===undefined?'work':JSON.parse(value)];}));
 const external=new MemoryBridge(undefined as any,'fixture',true).list().find(t=>t.name==='feedback')!;
 assert.deepEqual(Object.keys(supplied).sort(),[...(external.inputSchema.required??[])].sort());
 assert.ok(Check(external.inputSchema,{...supplied,text:'x'}));
 // Outside the test mode the feedback command is not offered.
 assert.equal(new MemoryBridge(undefined as any,'fixture',false).list().some(t=>t.name==='feedback'),false);
 assert.equal(new MemoryBridge(undefined as any,'fixture',true).list().some(t=>t.name==='test_feedback'),false);
});
test('internal workers reflect through their unsent items, as the one testing page teaches',()=>{
 // One testing page, without host variants, reaches every role in test mode;
 // internal roles receive only their own call form (#701).
 assert.deepEqual(pages.filter(p=>/^testing/.test(p.name)).map(p=>p.name),['testing']);
 const testing=byName.get('testing')!;
 for(const role of ['report','editor','reviewer'])
  assert.match(systemBody(testing.body,testing.views,role),/ Use `feedback\(\{text\}\)` before handoff or finish\. Handoff and finish send your reflection\./);
 for(const role of ['report','editor'] as const){
  const tools=workerTools(undefined,'',role,undefined,undefined,true),add=tools.find(t=>t.name==='feedback')!;
  assert.ok(Check(add.parameters,{text:'x'}));assert.equal(tools.some(t=>t.name==='test_feedback'),false);
  // Outside test mode the engine refuses feedback, so the tool is not offered.
  assert.equal(workerTools(undefined,'',role).some(t=>t.name==='feedback'),false);
 }
});
// Each test-mode tool surface as {tool: {arguments, required}}: the owner's
// outside connection (a superset of other outside callers) with the memoir
// tool's account commands and own help, and every internal role.
function surfaces(){
 const {e,a,dir}=setup();
 try{
  const shape=(schema:any)=>({arguments:Object.keys(schema.properties??{}),required:(schema.required??[]) as string[]});
  const outside=new Map(new MemoryBridge(e,a.token,true).list().map((t:any)=>[t.name,shape(t.inputSchema)]));
  for(const t of accountCommands)outside.set(t.name,shape(t.inputSchema));
  outside.set('help',{arguments:['command'],required:[]});
  return {outside,...Object.fromEntries((['report','editor','reviewer'] as const).map(role=>[role,new Map(workerTools(undefined,'',role,undefined,undefined,true).map(t=>[t.name,shape(t.parameters)]))]))} as Record<string,Map<string,{arguments:string[];required:string[]}>>;
 }finally{e.close();rmSync(dir,{recursive:true,force:true});}
}
// Call forms a page shows, such as `send({memoir})` or `held({send?, discard?})`.
const calls=(text:string)=>[...text.matchAll(/`([a-z_]+)\(\{([^{}`]*)\}\)`/g)].map(m=>({form:m[0],name:m[1],arguments:m[2].split(',').map(x=>x.trim().split(':')[0].replace(/\?$/,'')).filter(Boolean)}));
test('every call form in the system teaching names a tool some surface offers, with arguments it accepts (#523)',()=>{
 const all=Object.values(surfaces());
 for(const p of pages)for(const call of calls(p.body))
  assert.ok(all.some(s=>s.get(call.name)&&call.arguments.every(x=>s.get(call.name)!.arguments.includes(x))),`${p.name}: ${call.form}`);
});
test('every reader-specific passage shows call forms some surface offers (#701)',()=>{
 const all=Object.values(surfaces());
 for(const p of pages)for(const view of p.views??[])for(const call of calls(view.with))
  assert.ok(all.some(s=>s.get(call.name)&&call.arguments.every(x=>s.get(call.name)!.arguments.includes(x))),`${p.name}: ${call.form}`);
});
test('the testing page, as delivered to each role, shows only call forms that role can make (#523, #701)',()=>{
 const all=surfaces(),internal=Object.keys(all).filter(r=>r!=='outside'),testing=byName.get('testing')!;
 // Outside assistants and owners receive the authored text unchanged.
 for(const context of ['external','owner'])assert.equal(systemBody(testing.body,testing.views,context),testing.body);
 assert.match(testing.body,/item number in `delivered` confirms receipt\. Use `wait` only for report batches\./);
 const delivered=(role:string)=>role==='outside'?testing.body:systemBody(testing.body,testing.views,role);
 for(const role of Object.keys(all)){
  const text=delivered(role),forms=calls(text);
  assert.ok(forms.length,`${role} sees no call form`);
  // Developers usually cannot read the sender's memoir, so every role is
  // asked for the exact call and result rather than a summary.
  assert.match(text,/self-contained: quote the exact call and what Memoir returned, with placeholders/,role);
  if(internal.includes(role)){
   assert.equal(text.includes('Internal workers'),false,role);
   assert.deepEqual(forms.filter(c=>c.name==='send'||c.arguments.includes('memoir')).map(c=>c.form),[],`${role} receives the outside call form`);
  }
  for(const call of forms){
   const tool=all[role].get(call.name);
   assert.ok(tool,`${role} has no ${call.form}`);
   assert.deepEqual(call.arguments.filter(x=>!tool.arguments.includes(x)),[],`${role}: ${call.form}`);
   assert.deepEqual(tool.required.filter(x=>!call.arguments.includes(x)),[],`${role}: ${call.form} omits required arguments`);
  }
 }
});

test('only outside readers are taught the sizes a withheld read shows, with no one-call command; workers keep the authored page and its revision',()=>{
 const reading=byName.get('reading')!,authored='Missing or changed preparation is listed without bodies; read those pages individually, then request the target again.';
 assert.ok(reading.body.includes(authored));assert.equal(reading.body.includes('read_with_preparation'),false);
 for(const context of ['external','owner']){
  const body=systemBody(reading.body,reading.views,context);
  // The sizes inform and do not invite skipping, and reading stays one page per call.
  assert.match(body,/Missing or changed preparation is listed without bodies, each page with its size, and with the total still to deliver; `find` shows the same total for each match\. The sizes say what is coming, not whether to go on\. Do not let a total turn you away from a page you set out to open: those pages are the context this memoir puts before the page, often what you did not know to look for, and even a long chain is usually small beside what the task itself will have you read\. Read them individually, in the order listed, then request the target again; after each page you can reconsider what to open next\./,context);
  assert.doesNotMatch(body,/read_with_preparation|before you commit|costs nothing/,context);
  assert.equal(body.includes(authored),false,context);
 }
 for(const role of ['report','editor','reviewer'])assert.equal(systemBody(reading.body,reading.views,role),reading.body,role);
 // A view is not part of the page: its revision, and so every reader's credit, is the one without it.
 const revision=(list:typeof pages)=>systemCorpus(list).pages.find(p=>p.id==='sys_reading')!.revision;
 const plain=pages.map(p=>p.name==='reading'?{...p,views:undefined}:p);
 assert.equal(revision(pages),revision(plain));assert.notEqual(systemCorpus(pages).fingerprint,systemCorpus(plain).fingerprint);
 // As delivered: an owner's and another account's outside context receive the passage, a scribe and an editor the authored text.
 const f=setup(undefined,{systemPages:pages}),{e,m}=f;
 try{
  for(const account of [f.a,e.createAccount(m.memoir,'Fictional reader')]){
   const started=new MemoryBridge(e,account.token).call('startup',{indexes:false},crypto.randomUUID(),crypto.randomUUID()).content[0].text;
   assert.match(started,/The sizes say what is coming, not whether to go on/);assert.equal(started.includes('read_with_preparation'),false);assert.equal(started.includes(authored),false);
  }
  for(const w of [worker(e,m.memoir),editor(e,m.memoir,f.s.token)]){
   const delivered=e.read(w.token,'sys_reading');assert.equal(delivered.status,'delivered');
   assert.ok(delivered.markdown!.includes(authored));assert.equal(delivered.markdown!.includes('read_with_preparation'),false);
   assert.equal(delivered.revision,revision(plain));
  }
 }finally{e.close();rmSync(f.dir,{recursive:true,force:true});}
});
test('ordinary teaching keeps the report coherent and records feedback without another writer',()=>{
 const report=byName.get('report')!.body,craft=byName.get('scribe-craft')!;
 assert.ok(preparation('report').includes('scribe-craft'));
 assert.match(report,/complete report before composing/);assert.match(report,/at most one coherent publication/);
 assert.match(report,/positive feedback/);assert.match(report,/curation_issue/);
 for(const role of ['report','editor'])assert.match(systemBody(craft.body,craft.views,role),/every page you actually read along your path/);
 assert.match(report,/Issues preserve evidence for the editor without launching another ordinary scribe/);
 assert.match(byName.get('batch')!.body,/Confirm every item with .item_confirm./);
 const tools=workerTools(undefined,'','report');assert.ok(tools.some(t=>t.name==='curation_issue'));
 assert.ok(!tools.some(t=>t.name==='editor_scribe_launch'));
});
test('editor teaching owns direct work, shared memory and verification without commissioned writers',()=>{
 const editor=byName.get('editor')!.body,work=byName.get('editor-work')!.body;
 assert.match(editor,/investigate and edit directly/);assert.match(editor,/no daily cadence/);
 assert.match(editor,/shared editor-memory index/);assert.match(editor,/genuinely new evidence/);
 assert.match(work,/Every editor publication receives broad independent verification/);
 assert.match(work,/reorganization_check\(\{checks:\{original,preservation,connections\}\}\)/);
 assert.match(work,/sizeTarget\.conditionSatisfied/);assert.match(work,/reread changed preparation/i);
 const size=byName.get('reorganization-work')!.body;
 assert.match(size,/closing save, require no repeat repair/);assert.match(size,/withdraws that credit/);
 assert.match(work,/at most two rounds/);assert.match(work,/private shared editor memory/);
 for(const page of pages)assert.doesNotMatch(page.body,/editor_scribe_launch|policy:true/,page.name);
 const tools=workerTools(undefined,'','editor');assert.ok(tools.some(t=>t.name==='reorganization_protect'));
 assert.ok(!tools.some(t=>t.name==='editor_scribe_launch'));
});
test('reviewers distinguish the frozen comparison from checks required by a rule',()=>{
 const reviewer=byName.get('reviewer')!.body;
 assert.match(reviewer,/Check other destinations and evidence/);assert.match(reviewer,/Follow frozen footnotes by source ID/);
 assert.doesNotMatch(reviewer,/no other page needs a call/);
 assert.match(reviewer,/review_page.*proposed.*absent from .*reads.*proposed/);
 assert.match(reviewer,/companions\.affected.*changed.*rules only/);
 assert.match(workerTools(undefined,'','reviewer').find(t=>t.name==='review_page')!.description,/local link.*same version/);
 assert.match(workerTools(undefined,'','reviewer').find(t=>t.name==='review_stage')!.description,/frozen comparison/);
});
test('teaching says what the citation check counts and names the save field; a new page\'s later saves and review need edit_prepare',()=>{
 const publish=byName.get('publish')!.body,format=byName.get('draft-format')!.body;
 assert.match(publish,/Include each source your drafts cite more often than the published pages, even by one marker/);
 assert.match(publish,/Follow `citedMoreOften.next` on saves for any beyond eight\. `commit_evidence` names omissions\./);
 assert.doesNotMatch(publish,/gains citations across edited pages/);
 assert.match(format,/A new page's first save needs no preparation\. Saving that draft again and its review both need `edit_prepare` for it, which is tied to its proposed path/);
 assert.match(format,/again if it was made before the link/);
});
test('publication teaching separates receipt identity, source selection and excerpt availability',()=>{
 const p=byName.get('publish')!;
 for(const role of ['editor','report'] as const){
  const body=systemBody(p.body,p.views,role);
  assert.match(body,/full title and text of every ID/);
  assert.match(body,/receipts only for IDs in `sources`/);
  assert.match(body,/full read needs no receipt/);
  const tools=workerTools(undefined,'',role);
  assert.match(tools.find(t=>t.name==='publication_review')!.description,/receipts for IDs in sources/);
  if(role==='editor')assert.doesNotMatch(body,/source_excerpt/);
  else assert.match(body,/If available.*source_excerpt.*new ID.*Omit the original’s receipts/);
 }
});
test('draft teaching explains the enforced narrative floor without padding or incidental-edit exemption',()=>{
 const format=byName.get('draft-format')!.body;
 assert.match(format,/at least 500 characters/);assert.match(format,/without padding or repeating/);
 assert.match(format,/parent changed only to repair a link/);
});

test('outside senders learn the scope of source numbers before contributing and can find fresh-context recovery',()=>{
  assert.ok(preparation('external').includes('save'));
  assert.match(byName.get('save')!.body,/only in this context and memoir.*same number can mean another source/);
  assert.match(byName.get('report-help')!.body,/\[\[sys_source-help\]\]/);
  assert.match(byName.get('source-help')!.body,/batch ID.*source number/);
  assert.match(byName.get('recovery-help')!.body,/unsent.*sent/);
});

test('outside senders can distinguish page hints from proposals before the first contribution',()=>{
  assert.ok(preparation('external').includes('save'));
  const save=byName.get('save')!.body;
  assert.match(save,/existing pages in `pages`.*likely parent/);
  assert.match(save,/Suggest new pages in `text`.*optional.*scribe chooses placement/);
  assert.match(byName.get('unsent')!.body,/memoir-name:page-name.*recipient cannot find is refused/);
  for(const role of ['report','editor','reviewer'])assert.ok(!preparation(manifest.roles[role]).includes('save'),role);
});
