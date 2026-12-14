import {recordUnexpectedFailure,integrityFailure,unavailableMessage} from './availability.ts';
import type {HostSuspension} from './host-suspension.ts';
import type {DollarAccounting} from './dollar-accounting.ts';
/** Memoir's worker tools, and the checks the runner (durable-runner.ts)
 * applies to their calls and results. */
import type { AgentTool, ThinkingLevel } from '@earendil-works/pi-agent-core';
import {resolveArguments,longIds} from './handles.ts';
import {presentResult,readerNames,refuseIdArguments,refuseIdsInDraft} from './presentation.ts';
import { Type, type TSchema } from 'typebox';
import { Check } from 'typebox/value';
import type { Model, Api, AssistantMessage, Message } from '@earendil-works/pi-ai';
import {requireExecutableRole, type Engine, type Role, type Task } from './engine/core.ts';
import { fail, MemoirError,unitWriteError,digest } from './store.ts';
import {NEW_PAGE_RULE,EXISTING_PAGE_RULE} from './refusals.ts';
import { ContextAdmission,messageAllowance } from './context.ts';
import type {InferenceStream} from './inference-attempt.ts';
import {searchPreview} from './semantic-search.ts';
import {currentArguments,argumentFaults,boundedNames,retiredSentences} from './argument-names.ts';
import type {DurableHost} from './durable-runner.ts';
import {instructionReads,workerInstructionPlan,type InstructionDelivery} from './instruction-delivery.ts';
import {editorTools} from './editor-tools.ts';
import {contributionCommands} from './contribution-commands.ts';
import {sharedCommands,documentField} from './shared-commands.ts';
const str=()=>Type.String();const strings=()=>Type.Array(str());
// One self-contained refusal per blocked call; the provider requires a result
// for each. Every copy names the whole batch so it reads as one refusal.
export const multipleToolReason=(calls:number)=>JSON.stringify({error:'multiple_memoir_tools',maximum:1,callsInResponse:calls,
  message:`None of the ${calls} tool calls in this response ran: nothing changed and no page or source was read. Memoir runs one tool call per response, and calls grouped in a parallel wrapper count separately. Send the first of them alone now, then choose each next call from its result.`});
/** Ask the provider itself for at most one tool call per response. OpenAI's
 * default parallel mode gives the model a hidden multi_tool_use.parallel
 * wrapper that invites batching even when instructions ask for one call; the
 * refusal above remains the check for providers without such a setting. */
export function oneToolCallPayload(payload:unknown,api:string):unknown{
  const p=payload as Record<string,unknown>|null;
  if(!p||typeof p!=='object'||!Array.isArray(p.tools)||!p.tools.length)return payload;
  if(['openai-responses','openai-completions','azure-openai-responses','openai-codex-responses'].includes(api))return {...p,parallel_tool_calls:false};
  if(api==='anthropic-messages')return {...p,tool_choice:{...(p.tool_choice as object??{type:'auto'}),disable_parallel_tool_use:true}};
  return payload;
}
type DeliveryCheck=(name:string,call:string,result:{content:{type:'text';text:string}[];details:{}},finalReflection?:boolean)=>void;
/** A refusal's JSON detail object, if its message is one. */
const json=(message:string)=>{try{const detail=JSON.parse(message);return detail&&typeof detail==='object'?detail:undefined;}catch{return undefined;}};
/** Name the first malformed edit using schema field names and an array index. */
function draftEditFaultPath(edits:unknown,itemSchema:TSchema){
  if(!Array.isArray(edits))return;
  const index=edits.findIndex(edit=>!Check(itemSchema,edit));
  if(index<0)return;
  const edit=edits[index],itemPath=`edits[${index}]`;
  if(!edit||typeof edit!=='object'||Array.isArray(edit))return itemPath;
  const {missing,invalid}=argumentFaults(itemSchema,edit);
  const field=missing[0]??invalid[0];
  return field?`${itemPath}.${field}`:itemPath;
}
export function workerTools(engine:Engine|undefined,token:string,role:Role='report',delivery?:DeliveryCheck,instructions?:InstructionDelivery,testMode=false):AgentTool[] {
  // Undefined is permitted only for offline schema construction; executing any
  // tool still requires the real engine and its authenticated session.
  requireExecutableRole(role);
  const e=engine!;
  instructions??=engine?workerInstructionPlan(engine,role):undefined;
  const tool=(name:string,description:string,props:any,execute:(a:any,key:string)=>unknown):AgentTool=>({
    name,label:name,description,parameters:Type.Object(props,{additionalProperties:false}),executionMode:'sequential',
    // Pi's later validator repeats invalid arguments in full. Refuse them
    // before that diagnostic; the original call stays in the transcript.
    prepareArguments:given=>{
      const args=currentArguments(name,given),schema=Type.Object(props,{additionalProperties:false});
      if(!Check(schema,args)){
        const object=!!args&&typeof args==='object'&&!Array.isArray(args);
        // Describe the schema and faulty field names, never repeat argument
        // values. Unknown names can also be arbitrarily large: bound both
        // their count and length before returning them to the context.
        const {missing,invalid,unexpected}=argumentFaults(schema,args),named=boundedNames(unexpected);
        const invalidPath=name==='draft_edit'&&invalid.includes('edits')?draftEditFaultPath(args.edits,props.edits.items):undefined;
        fail('tool_arguments',JSON.stringify({error:'tool_arguments',tool:name,message:name==='task_finish'&&unexpected.includes('task')?'No operation ran. The current session identifies your task. Remove task; supply only outcome and completion.':'No operation ran. Correct the named fields using this tool’s schema.'+retiredSentences(unexpected),
          allowedFields:Object.keys(props),missingFields:missing,invalidFields:invalid,...(invalidPath?{invalidPath}:{}),
          unexpectedFields:named.shown,...(named.more?{moreUnexpectedFields:named.more}:{}),...(!object?{expected:'object'}:{})}));
      }
      // Pages and memoirs are named by name; an internal ID is refused with the name to use.
      if(engine)refuseIdArguments(args,readerNames(engine,token));
      // A short handle an outside AI saw, passed on in an assignment, names its target here too.
      // Resolve a remote handle in its source store, never against a colliding
      // short handle in the worker's local store.
      return (engine&&!Object.hasOwn(args as object,'memoir')?resolveArguments(engine.store,args):args) as any;
    },
    execute:async(call,a,signal)=>{
      // Workers read the short handles outside AIs read, plus passage receipt handles (#761).
      // Batch parts already present metadata before slicing; their text contains exact testimony.
      const verbatimText=name.startsWith('source_')||name==='batch_read'||name==='publication_review_part';
      const shown=(value:unknown)=>engine&&!(value&&typeof value==='object'&&(value as any).remote===true)?presentResult(engine.store,value,readerNames(engine,token),true,verbatimText):value;
      const encode=(value:unknown)=>({content:[{type:'text' as const,text:JSON.stringify(shown(value))}],details:{}});
      // A test-mode reflection may use the closing room it precedes.
      // A withheld result's new handles roll back with it: a refusal quoting
      // them keeps long IDs until the refusal is shortened after rollback.
      const check=(value:unknown)=>{try{delivery?.(name,call,encode(value),name==='feedback');}catch(error){
        const detail=engine&&error instanceof MemoirError?json(error.message):undefined;
        if(detail&&!(value&&typeof value==='object'&&(value as any).remote===true))(error as MemoirError).message=JSON.stringify(longIds(engine!.store,detail,verbatimText));
        throw error;}};
      const deliver=<T>(read:()=>T)=>{
        const compose=()=>{const value=read(),pages=[...(instructions?.afterTool?.[name]??[]),...(instructions?.additional?.(name,value)??[])];
          const requiredReads=instructionReads(e,token,pages);
          return requiredReads.length?{...value,requiredReads}:value;};
        // Retain the operation and its guidance together for effect recovery.
        const withTeaching=()=>instructions?e.store.effect('instruction-delivery:'+digest(token),call,[name,a],compose):compose();
        return delivery?e.store.delivery(withTeaching,check):withTeaching();
      };
      try{
        refuseIdArguments(a,readerNames(e,token));
        const retained=e.store.receipt('instruction-delivery:'+digest(token),call);
        if(retained){
          const value=retained.output;
          if(value?.remote===true){
            if(retained.input!==JSON.stringify([name,a]))fail('operation_key_reused');
            check(value);return {content:[{type:'text' as const,text:JSON.stringify(value)}],details:{}};
          }
        }
        if(name==='read'&&(a as any).changesSince!==undefined&&((a as any).memoir!==undefined||(a as any).revision!==undefined||((a as any).document??'page')!=='page'))
          fail('invalid_arguments','changesSince reads a current page in the memoir you are writing. Omit it for other reading.');
        if(e.remoteReads?.canRoute(token,a,name)){
          const value=await e.remoteReads.call(token,name,a,call,check);
          // Remote packets already contain source-scoped short handles.
          return {content:[{type:'text' as const,text:JSON.stringify(value)}],details:{}};
        }
        a=resolveArguments(e.store,a);
        // Never keep a database transaction open across asynchronous work.
        const review=()=>{try{return deliver(()=>execute(a,call));}catch(error){
          if(!(error instanceof MemoirError&&error.code==='delivery_too_large'))throw error;
          // The full result, review, reviewer tasks and teaching credit rolled
          // back together. Keep the inputs in this call; inspect before commit.
          return deliver(()=>e.publicationPrepare(token,(a as any).summary,(a as any).explanation,(a as any).sources,call,(a as any).evidencePassages,(a as any).comparePrevious,'pages'));}};
        const reviewPart=()=>{
          let limit=(a as any).limit??8000;
          for(;;){try{return deliver(()=>e.publicationReviewPart(token,(a as any).token,(a as any).offset,limit,(a as any).version,(a as any).page,(a as any).structure));}catch(error){
            // Size is measured after JSON escaping, UTF-8 encoding, framing
            // and progressive teaching. Refused attempts retain no coverage.
            if(!(error instanceof MemoirError&&error.code==='delivery_too_large')||limit<=1)throw error;
            limit=Math.max(1,Math.floor(limit/2));
          }}
        };
        let foreign:Awaited<ReturnType<NonNullable<typeof e.remoteReads>['validatePublication']>>|undefined;
        if(['publication_review','publication_commit'].includes(name)&&!retained&&e.foreignPlan(token).references.length){
          if(!e.remoteReads)fail('foreign_door_unavailable');
          foreign=await e.remoteReads.validatePublication(token,call,check);
          if(foreign.recovered)return encode(foreign.recovered);
        }
        const complete=()=>{foreign?.current?.();return name==='publication_review'?review():deliver(()=>execute(a,call));};
        if(name==='task_wait'&&e.store.get((a as any).task)?.kind==='batch')fail('invalid_arguments','Use wait with batch for a sent report.');
        if(name==='wait'&&e.store.get((a as any).batch)?.kind!=='batch')fail('invalid_arguments','wait requires a sent batch. Use task_wait for a task.');
        const value=name==='find'?searchPreview(await e.pageFind(token,(a as any).memoir,(a as any).query),a as any):
          name==='task_wait'||name==='wait'?await e.tasks.childWait(token,(a as any)[name==='wait'?'batch':'task'],deliver,signal):
          name==='publication_review_part'?reviewPart():foreign?.plan?e.withForeignValidation(token,foreign.plan,foreign.observations!,foreign.current!,complete):complete();
        if(name==='find'||name==='task_wait'||name==='wait')check(value);
        return encode(value);
      }catch(error){
        error=unitWriteError(error);
        if(signal?.aborted)throw error;
        // The attempted write rolled back. Deliver missing policy as a normal
        // refusal result, so its preparation credit commits only if the whole
        // result fits. The next call can then retry without another read.
        if(engine&&error instanceof MemoirError&&error.code==='edit_preparation_required'){
          const missing=json(error.message);
          if(typeof missing?.page==='string')return encode(deliver(()=>({
            error:'edit_preparation_required',status:'not_written',preparation:e.companions.preparationDelivery(e.session(token),e.prepareEdit(token,missing.page)),
            message:'No change was saved. The applicable rules are supplied here; consider them and repeat the operation.'
          })));
        }
        if(engine&&(!(error instanceof MemoirError)||integrityFailure(error))){recordUnexpectedFailure(engine.store,'worker_tool',engine.now());throw new MemoirError('memoir_unavailable',unavailableMessage);}
        // The synchronous operation (including credit/receipt) rolled back.
        // Keep refusals bounded too; engine errors can contain whole candidates.
        let message=error instanceof Error?error.message:String(error);
        const detail=engine&&error instanceof MemoirError?json(message):undefined;
        if(engine&&error instanceof MemoirError)(error as MemoirError).message=message=detail?JSON.stringify(shown(detail)):shown(message);
        if(!delivery||error instanceof MemoirError&&['delivery_too_large','context_delivery_full'].includes(error.code))throw error;
        delivery(name,call,{content:[{type:'text',text:message}],details:{}});
        throw error;
      }
    }
  });
  // The editor's unsent items may also address private editor memory, by name.
  const destination=(memoir?:string,message=false)=>memoir===undefined?(message&&role==='editor'?e.editor.authority(e.session(token)).memoir:e.session(token).memoir):e.editor.destination(token,e.memoirReference(e.session(token),memoir));
  const reportTaskId=role==='report'&&engine?engine.session(token,false).data.task:undefined;
  const reportTask=reportTaskId?e.store.get<Task>(reportTaskId)?.data:undefined;
  const sessionReport=role==='report'&&(!engine||!!reportTask?.batch);
  const restrictedReport=sessionReport&&(!engine||reportTask?.restrictedIntake);
  const credential=engine?.store.get(digest(token)),reader=credential?.kind==='session_credential'?credential.data.session:undefined;
  const remoteNames=reader?engine?.remoteReads?.names(token)??[]:[];
  // An intact resumed session may still owe a committed remote response after
  // its configuration was removed. Keep its argument schema for that replay.
  const remoteSchema=!!remoteNames.length||!!(reader&&engine?.store.list('worker-remote',{actor:reader}).length);
  // Local archives are immutable installation capabilities. A configured or
  // retained remote route can discover one later; offline catalogs stay maximal.
  const archiveCapability=!engine||!!engine.store.unit?.archivalScopes.length||!!engine.remoteReads||remoteSchema;
  const writableDocument=role==='editor'?{document:documentField()}:{};
  const common=[
    tool('session_alarm','Halt for a serious engine fault or lost required context. Large originals use focused passages or staged processing; size alone is not context loss.',{reason:Type.String({minLength:1,maxLength:4000})},(a,k)=>e.tasks.sessionAlarm(token,a.reason,k)),
    // Commands outside AIs also have. A named memoir resolves the page as outside.
    ...sharedCommands(true,remoteSchema,archiveCapability,role==='report').map(c=>tool(c.name,c.description+(c.name==='read'&&remoteNames.length?` Remote memoirs: ${remoteNames.join(', ')}. Keep memoir explicit for every remote page or evidence call; remote reading grants no local page or citation credit.`:''),c.fields,a=>{
      if(a.memoir!==undefined&&!c.page&&!a.archive){
        const s=e.session(token),scope=e.memoirReference(s,a.memoir);if(!e.allowed(s,scope))fail('unavailable');
        for(const field of ['source','publication','task'])if(a[field]&&e.store.get(a[field])?.memoir!==scope)fail('unavailable');
      }
      return c.execute(e,token,c.page&&!a.archive&&(a.memoir!==undefined||c.page.retired&&c.name!=='read')?{...a,page:e.memoirPage(token,a.memoir??e.session(token).memoir,a.page,c.page.retired,c.page.snapshot?.(a))}:a);
    })),
    ...(restrictedReport?[tool('source_excerpt','Stage an exact passage from this batch under a safe title. Cite the new ID. No read credit.',{source:str(),title:str(),excerpt:str()},(a,k)=>e.sourceExcerpt(token,a.source,a.title,a.excerpt,k))]:[]),
    ...(role==='report'?[
      tool('batch_read','Read your batch in parts: pass version and nextOffset until complete.',{offset:Type.Optional(Type.Integer({minimum:0})),limit:Type.Optional(Type.Integer({minimum:1,maximum:16000})),version:Type.Optional(str())},a=>e.batches.read(token,a.offset,a.limit,a.version)),
      tool('item_confirm','Confirm each item. For saved, name pages this task published; for already_saved, current pages holding it. Explain unchanged or not_saved. Give each omitted claim and reason; describe exclusions by category.',{item:Type.Integer({minimum:1}),result:Type.Union(['saved','already_saved','not_saved','unchanged'].map(v=>Type.Literal(v))),pages:Type.Optional(strings()),reason:Type.Optional(str()),omitted:Type.Optional(Type.Array(Type.Object({claim:Type.String({minLength:1}),reason:Type.String({minLength:1})},{additionalProperties:false})))},(a,k)=>e.batches.confirm(token,a,k)),
    ]:[]),
    ...(sessionReport||reportTask?.datedReview?[tool('curation_issue','Record one observation for the editor. Name the affected page. For a rule problem, copy ruleRevision from edit_prepare. Dated reviews can report only rule problems. Use items for related contributions.',{page:str(),observation:str(),outcome:str(),items:Type.Optional(Type.Array(Type.Integer({minimum:1}))),ruleRevision:Type.Optional(str())},(a,k)=>e.batches.issue(token,a,k))]:[]),
    tool('curation_issues','List observations for one page; open each needed record with curation_issue_read.',{page:str(),after:Type.Optional(str()),limit:Type.Optional(Type.Integer({minimum:1,maximum:100}))},a=>e.batches.issueList(token,a.page,a.after,a.limit)),
    tool('curation_issue_read','Read an observation, its rule reference and available report evidence. Follow nextOffset and version until complete.',{issue:str(),offset:Type.Optional(Type.Integer({minimum:0})),limit:Type.Optional(Type.Integer({minimum:1,maximum:16000})),version:Type.Optional(str())},a=>e.batches.issueRead(token,a.issue,a.offset,a.limit,a.version)),
    tool('edit_prepare','Prepare applicable editorial rules on the old and proposed paths. Applies to page prose and editorial-rules documents; unchanged rule text already delivered in this context is omitted.',{page:str(),document:documentField()},a=>e.companions.preparationDelivery(e.session(token),e.prepareEdit(token,a.page))),
    tool('draft_write',`Save a page draft; null page creates one. Publication requires review. ${NEW_PAGE_RULE}${role==='report'?' '+EXISTING_PAGE_RULE:''}${role==='editor'?' Use document:editorial-rules for the page’s two-scope Markdown rules; both scopes empty removes them. Rules have no narrative minimum.':''}`,{page:Type.Union([str(),Type.Null()]),markdown:str(),...writableDocument},(a,k)=>{refuseIdsInDraft(a.markdown,readerNames(e,token));return e.draft(token,a.page,a.markdown,k,a.document);}),
    tool('draft_edit','Replace exact passages as last read or drafted. Each old must occur once. draft_write checks apply to the whole result.',{page:str(),...writableDocument,revision:Type.Optional(str()),edits:Type.Array(Type.Object({old:str(),new:str()},{additionalProperties:false}),{minItems:1})},(a,k)=>{for(const edit of a.edits)refuseIdsInDraft(edit.new,readerNames(e,token));return e.draftEdit(token,a.page,a.revision,a.edits,k,a.document);}),
    tool('draft_list','Task drafts and closing steps (next as after), or citedMoreOften:0 for citation gains. No read credit.',{after:Type.Optional(str()),limit:Type.Optional(Type.Integer({minimum:1,maximum:100})),citedMoreOften:Type.Optional(Type.Integer({minimum:0})),version:Type.Optional(str())},a=>{
      if(a.citedMoreOften===undefined&&a.version===undefined)return e.tasks.draftList(token,a.after,a.limit);
      if(a.after!==undefined||a.citedMoreOften===undefined)fail('invalid_arguments','Use after for drafts, or citedMoreOften for sources. Start at 0 and follow next with its version.');
      return e.draftCitations(token,a.citedMoreOften,a.version,a.limit);
    }),
    tool('draft_read','Read retained drafts here before revision or review. diff adds a comparison. No published-page read credit. proseCharacters counts page body prose.',{page:str(),...writableDocument,diff:Type.Optional(Type.Boolean())},a=>e.draftReadCompared(token,a.page,a.diff,a.document)),
    tool('draft_revert','Revert one draft, keeping its history.',{page:str(),...writableDocument},(a,k)=>e.revertDraft(token,a.page,k,a.document)),
    tool('page_rename','Rename with identity and history intact. Read and prepare affected pages and drafts; editors protect them. Repair the short opening named in a refusal. Inspect updatedLinks with draft_read; fix misleading introductions.',{page:str(),title:str()},(a,k)=>e.renamePage(token,a.page,a.title,k)),
    tool('publication_review','Read sys_publish first. Give public intent. Use receipts for IDs in sources only. Check changes and open inspectionRequired pages. bounded splits the overview. comparePrevious adds an advisory diff.',{summary:str(),explanation:str(),sources:strings(),evidencePassages:Type.Optional(strings()),bounded:Type.Optional(Type.Boolean()),comparePrevious:Type.Optional(Type.Boolean())},(a,k)=>a.bounded?e.publicationPrepare(token,a.summary,a.explanation,a.sources,k,a.evidencePassages,a.comparePrevious,'pages'):e.review(token,a.summary,a.explanation,a.sources,k,a.evidencePassages,a.comparePrevious,'pages')),
    tool('publication_review_part','Open a full candidate page, structure:true for the map, or neither for the overview. Follow next.',{token:str(),page:Type.Optional(str()),structure:Type.Optional(Type.Boolean()),offset:Type.Optional(Type.Integer({minimum:0})),limit:Type.Optional(Type.Integer({minimum:1,maximum:16000})),version:Type.Optional(str())},a=>e.publicationReviewPart(token,a.token,a.offset,a.limit,a.version,a.page,a.structure)),
    tool('publication_commit','Publish reviewed work; intentionalCitationRemovals confirms current warning IDs.',{token:str(),intentionalCitationRemovals:Type.Optional(strings())},(a,k)=>e.publish(token,a.token,k,a.intentionalCitationRemovals)),
    // One command per kind of unsent item, over one mechanism. Feedback
    // exists only in test mode; the engine refuses it elsewhere.
    ...(([['report',''],['message','Add a message for the owner, or with to for another account, to your unsent items.'],['feedback','']] as const)
      .filter(([kind])=>!(sessionReport&&kind==='report')&&(kind!=='feedback'||testMode)&&(role==='editor'?['report','message','feedback']:['report','feedback']).includes(kind))
      .map(([kind,description])=>tool(kind==='report'?'contribute':kind,kind==='report'?contributionCommands.contribute.description+(!['editor','reviewer'].includes(role)?' pages may name your unpublished draft.':''):kind==='feedback'?contributionCommands.feedback.description:description,{...contributionCommands.contribute.fields,...(role==='editor'?{...(kind==='message'?{to:Type.Optional(str())}:{}),...(kind==='report'?{sources:Type.Optional(contributionCommands.contribute.sources()),memoir:Type.Optional(str())}:{})}:{})},({memoir,...a},k)=>kind==='report'&&role==='editor'?e.unsent.contribute(token,destination(memoir,false),a,k):e.unsent.add(token,destination(memoir,kind==='message'),{...a,kind},k)))),
    ...(role==='editor'?[tool('source',contributionCommands.source.description,{...contributionCommands.source.fields,memoir:Type.Optional(str())},(a,k)=>e.unsent.source(token,destination(a.memoir),{title:a.title,content:a.excerpt},k))]:[]),
    tool('unsent',contributionCommands.unsent.description,{...contributionCommands.unsent.fields,...(role==='editor'?{memoir:Type.Optional(str())}:{})},(a,k)=>a.remove?e.unsent.remove(token,destination(a.memoir),a.remove,k):e.unsent.list(token,destination(a.memoir))),
    tool('task_inspect','Receive task state, complete result and publication IDs. Use full for the assignment, scratchpad and handoff.',{task:str(),full:Type.Optional(Type.Boolean()),...(archiveCapability?{memoir:Type.Optional(str()),archive:Type.Optional(Type.Union([Type.Literal('report-guidance'),Type.Literal('writing-guidance')]))}:{})},a=>a.archive?e.archiveCommand(token,a.memoir,a.archive,'task_inspect',a):e.store.get(a.task)?.kind==='batch'?e.tasks.batchHandling(token,a.task):e.tasks.inspectResult(token,a.task,a.full)),
    ...(role==='report'&&(!engine||reportTask?.datedReview)?[tool('dated_review','Inspect the assigned dated review and its current tag location. Metadata grants no page reading credit.',{},()=>e.tasks.datedReviewRead(token))]:[]),
    tool('task_scratchpad','Save working state for this task, up to 16,000 characters. It is not copied into publication or reviewer intent; supply that explicitly in publication_review.explanation.',{text:str()},(a,k)=>e.tasks.scratchpad(token,a.text,k)),
    tool('session_handoff',role==='report'?'Close this context, retaining drafts and sending your unsent items.':'Close this context, sending your unsent items, and supply direction to its successor.',{text:str(),...(['report','editor'].includes(role)?{waitForMaintenance:Type.Optional(Type.Array(Type.Object({page:str(),task:str(),revision:str()},{additionalProperties:false})))}:{})},(a,k)=>e.tasks.handoff(token,a.text,k,a.waitForMaintenance)),
    tool('task_finish',`Explicitly conclude the task against its original assignment, sending your unsent items.${role==='reviewer'?' First report what would hinder an AI this memoir serves, or say in completion that nothing would.':''}`,{outcome:Type.Union([Type.Literal('success'),Type.Literal('partial'),Type.Literal('unable')]),completion:str()},(a,k)=>e.tasks.finish(token,a.outcome,a.completion,k))
  ];
  const findings={original:str(),preservation:str(),connections:str()};
  if(role==='reviewer')return [
    ...common.filter(t=>['session_alarm','archives','read','preparation','find','source_read','source_read_part','source_locate','source_passage','source_reference','page_history','history_read','passage_history','publication_read','task_history','task_history_event','contribute','feedback','task_scratchpad','session_handoff','task_finish'].includes(t.name)),
    tool('review_stage','Identify the exact stage and its old/proposed comparison pages. Pass each entry of reads to review_page in order: it is every page read still owed, and none is withheld.',{},()=>e.reviewStage(token)),
    tool('review_stage_part','Read exact review-stage JSON in bounded parts when review_stage is too large. Start at offset 0, then pass version and nextOffset until complete before reading pages. Page reads change reads and invalidate unfinished part coverage.',{offset:Type.Optional(Type.Integer({minimum:0})),limit:Type.Optional(Type.Integer({minimum:1,maximum:16000})),version:Type.Optional(str())},a=>e.reviewStagePart(token,a.offset,a.limit,a.version)),
    tool('review_page','Request one whole old or proposed snapshot page. A page already read at the same revision is credited across versions without a call. If withheld, read the missing pages in order, then retry the target; nextRead names the first. proseCharacters counts the frozen body.',{version:Type.Union([Type.Literal('old'),Type.Literal('proposed')]),page:str(),diff:Type.Optional(Type.Boolean())},a=>e.reviewPage(token,a.version,a.page,a.diff)),
    tool('review_verdict','Assess the review ID returned by review_stage. Quote each unsupported or weakened statement beside the source wording it changes. Follow reviewScope: rules means only applicable rule compliance; structural also checks preservation, reader experience and rule adaptations. After a first rejection wait for correction. On lastReview finish with task_finish even if corrections remain; the writer has final judgment.',{review:str(),approved:Type.Boolean(),findings:Type.Object(findings)},(a,k)=>e.reviewVerdict(token,a.review,a.approved,a.findings,k))
  ];
  const structural=[
    tool('base_read','Read the current published version of a page that read marks draft or derived (changed by your other drafts), after its published preparation; unchanged pages you already read count. Opens page_history and passage_history for the page; grants no writing credit.',{page:str(),...writableDocument},a=>e.baseRead(token,a.page,a.document)),
    tool('page_retire','Stage retirement of a protected, read page. Preserve useful knowledge and repair local links and requirements before review. Revert with draft_revert.',{page:str()},(a,k)=>e.retirePage(token,a.page,k)),
    tool('reorganization_check','Record source investigation and current preservation/connection checks.',{checks:Type.Object(findings)},(a,k)=>e.reorganizationCheck(token,a.checks,k)),
    tool('reorganization_protect','Protect read pages, optionally with their descendants, before editing their replacement.',{pages:strings(),subtree:Type.Boolean()},(a,k)=>e.reorganizationProtect(token,a.pages,a.subtree,k)),
    tool('reorganization_abandon','Abandon an unpublished stage, retaining its drafts, and release its protection.',{reason:str()},(a,k)=>e.reorganizationAbandon(token,a.reason,k)),
    tool('task_wait','Wait for your reviewer, or a task whose protection refused you, to finish or need attention.',{task:str()},a=>e.tasks.childWait(token,a.task)),
  ];
  if(role!=='editor')return [...common,tool('task_wait','Wait for your publication reviewer and receive its findings.',{task:str()},a=>e.tasks.childWait(token,a.task))];
  return [...common,...structural.filter(t=>t.name!=='task_wait'),
    tool('editor_attention','Read this task’s claimed editorial condition after both required indexes. Claims prevent duplicate work; other tasks may own different conditions.',{},()=>e.editor.attention(token)),
    tool('editor_consider','Record consideration after reading the page and all assigned issues with their available evidence. This does not clear an unmet size target.',{text:str()},(a,k)=>e.editor.consider(token,a.text,k)),
    // Pages are named as the task names them (#742).
    ...editorTools(true).map(t=>tool(t.name,t.description,t.fields,(a,k)=>{
      const named=(page:string)=>e.readTarget(e.session(token),page);
      return t.execute(e,token,{...a,...(a.memoir!==undefined?{memoir:e.memoirReference(e.session(token),a.memoir)}:{}),...(a.page?{page:named(a.page)}:{}),...(a.reference?{reference:named(a.reference)}:{}),...(a.required?{required:a.required.map(named)}:{})},k);
    })),
    tool('send',contributionCommands.send.description+' Omit memoir to send all your destinations.',{memoir:Type.Optional(str())},(a,k)=>e.unsent.sendNow(token,k,a.memoir===undefined?undefined:destination(a.memoir))),
    tool('wait',contributionCommands.wait.description,{...contributionCommands.wait.fields},a=>e.tasks.childWait(token,a.batch)),
    tool('omissions_accept','After wait returned a saved memory batch whose scribe left claims out on purpose, record that later editors do not need them and why. For a claim they do need, add it again with its support and send instead. Never for a batch that was not saved.',{batch:str(),reason:str()},(a,k)=>e.batches.acceptOmissions(token,a.batch,a.reason,k)),
    tool('task_wait','Wait for your reviewer or another task you may inspect to finish or need attention, then receive its result. For a sent batch use wait. Waiting does not launch it again.',{task:str()},a=>e.tasks.childWait(token,a.task))
  ];
}
/** A context notice's own data. The runner adds the required reads its event
 * names (eventReading); it names no other teaching (#992). */
export const contextNoticeData=(event:string,usedTokens:number,inputAllowance:number,ceiling:number)=>
  ({event,usedTokens,inputAllowance,ceiling,measurement:'provider total plus new UTF-8 allowance'});
/** Refuse a tool result that cannot fit the context, inside the tool's own
 * transaction, with the refusal the worker should act on. The control
 * allowance keeps room for this refusal and a closing notice after it. */
export function checkDelivery(admission:ContextAdmission,role:Role,name:string,messages:Message[],message:Message,notices:Message[],endsSession:boolean,finalReflection=false){
  const part=['source_read_part','source_passage','publication_review_part','review_stage_part'].includes(name);
  const route=name==='publication_review'
    ?'Use publication_review with bounded:true, then publication_review_part until complete before publication_commit. No review was created by this refused call.'
    :name==='source_read'?'For focused claims use source_locate and source_passage. For whole-source consultation use source_read_part from offset 0 through complete coverage.'
    :name==='source_reference'?'Retry source_reference with locate:true to obtain source identity/version, then read relevant original text with source_passage.'
    :name==='source_passage'?'Retry the original-content passage at the same offset/version with a smaller limit; inspect enough surrounding text to support the claim.'
    :name==='review_stage'?'Use review_stage_part until complete before reading the old and proposed pages.'
    :part?'Use the same bounded reader. A smaller limit reduces the encoded result; complete inspection still needs context room.'
    :'Use a narrower supported inspection if available. Whole pages still require complete delivery.';
  const successorRoute=name==='publication_review_part'
    ?role==='editor'?'For a current retained stage, read its overview with publication_review_part and the same token from offset 0 without a version. Inspect the named pages in your new context.':
      'Use publication_review with bounded:true to create a fresh review, then publication_review_part with its new token from offset 0. The prior session’s publication token cannot be reused.'
    :['source_read_part','review_stage_part'].includes(name)
      ?`Restart ${name} at offset 0 without the earlier version, then follow version and nextOffset until complete.`+(name==='source_read_part'?' For focused claims source_passage can instead reread supporting ranges with fresh receipts.':'')
      :route;
  const handoff=role==='report'
    ?'If a fresh session can make progress, use session_handoff with remaining work and next steps; drafts stay with this task and your unsent items are sent. The successor must read current memory, drafts and evidence before fresh review. Inspect relevant original passages for changed claims; carry locators, not reading credit, across handoff. If the actual required inspection cannot be staged, complete the closing steps and name the remaining limitation in task_finish. This size refusal is not lost context.'
    :'Finish required saving and hand off before retrying in a fresh session.';
  // An oversized whole source names its first staged part; sourceRead's result opens with its ID.
  const source=name==='source_read'?/^\{"id":"([^"\\]+)"/.exec((message.content as {text?:string}[])[0]?.text??'')?.[1]:undefined;
  const nextRead=source?{nextRead:{operation:'source_read_part',arguments:{source,offset:0}}}:{};
  // Reserve for the longest numeric value before computing the actual room.
  const refusal=(reason:string,availableResultAllowance=Number.MAX_SAFE_INTEGER)=>JSON.stringify({error:reason,status:'withheld',
    effects:'No operation effects or reading credit were committed.',resultAllowance:messageAllowance(message),deliveryLimit:admission.deliveryLimit,
    availableResultAllowance,
    message:reason==='delivery_too_large'
      ?'This encoded result exceeds the per-delivery allowance even in a fresh session. '+route+(part?' Retry the same offset and version with a smaller limit.':'')+' Smaller results do not guarantee the complete inspection fits this context.'+(['source_read','source_read_part'].includes(name)?' For focused claims inspect relevant original passages; an exhaustive assignment can progress in stages through same-task handoff. No context was lost.':'')
      :'This result does not fit the remaining allowance without consuming closing headroom. '+handoff+' For the successor: '+successorRoute+' Reading credit does not carry across contexts.',
    ...reason==='delivery_too_large'?nextRead:{},
    allowance:'availableResultAllowance is the maximum allowance for this result, including encoded content and framing, after preserving closing room. It is not remaining tokens or a part limit.'});
  const refusalAllowance=Math.max(...['delivery_too_large','context_delivery_full'].map(reason=>messageAllowance({...message,content:[{type:'text',text:refusal(reason)}]})));
  const noticeAllowance=messageAllowance({role:'user',content:JSON.stringify(contextNoticeData('mandatory_closing',Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER,admission.ceiling)),timestamp:Number.MAX_SAFE_INTEGER});
  const decision=admission.delivery(messages,message,notices,endsSession,refusalAllowance+noticeAllowance,finalReflection&&role==='report'?1:2);
  if(decision.reason){
    const available=Math.max(0,Math.min(decision.deliveryLimit,decision.ceiling-(decision.inputAllowance-decision.resultAllowance)-decision.closingReserve-1));
    fail(decision.reason,refusal(decision.reason,available));
  }
}
export interface RunnerOptions {
  model:Model<Api>;stream:InferenceStream;maxCalls:number|null;contextCeiling:number;
  responseReserve?:number;
  testMode?:boolean;
  /** Override phase selection in isolated fixtures; production uses the shipped role plan. */
  instructionDelivery?:InstructionDelivery;
  thinkingLevel:ThinkingLevel;
  connection?:string;
  resumeRun?:string;
  dollarAccounting?:DollarAccounting;
  charge:(message:AssistantMessage)=>number|null;
  /** Host capacity covers one model/tool turn, but releases before a child
   * wait. Another in-flight unknown charge must not block this turn's writes. */
  acquireCall?:()=>Promise<()=>void>;
  /** Trusted host upper bound for this call’s internal allocation, not billing. */
  callAllocationBound?:number;
  /** Share the host's turn capacity for atomic session admission after provider
   * resolution. This is not a model call; release even if startTask refuses. */
  acquireStartup?:()=>Promise<()=>void>;
  /** Where Pi Durable keeps each session's conversation, and the charge for a
   * request lost in a crash. */
  durable:DurableHost;
  /** Aborted by a stopping processor: the session's in-flight request is cut
   * off and settled as a failed request, and the session is left as a crash
   * leaves it, to resume at the next start. */
  interrupt?:AbortSignal;
  /** The processor's observation of its own host being suspended. A failed
   * request that overlapped a suspension is retried, and suspended time does
   * not count against its recovery window. Absent: today's elapsed-time rule. */
  suspension?:HostSuspension;
}
