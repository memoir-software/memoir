/** A native direct-editor cycle for processing/admission tests. All actions,
 * including private saving and independent review, use the sealed worker tools.
 * Scripted judgments are mechanics evidence, not a curation-quality trial. */
import type {Engine} from '../../src/engine/core.ts';
import {citations} from '../../src/pages.ts';
import {preparation,scriptedExecutor,type ScriptAction} from './local-processing-script.ts';

export interface EditorCycle {
  index:string;message:string;privateIndex:string;
  // Retained across processor objects so a resumed script describes the same
  // candidate, even after that candidate has been published.
  body?:string;sources?:string[];
}
const call=(name:string,args:any):ScriptAction=>()=>({name,arguments:args});
const result=(c:any,name:string)=>JSON.parse(c.messages.findLast((m:any)=>m.role==='toolResult'&&m.toolName===name).content[0].text);
const lead='The editor keeps its reasoning about workshop guidance here so a later session can understand what was investigated and why the current arrangement was retained. These notes describe editorial choices, not new operating permissions. The ordinary workshop record remains the place for delivery instructions and their sources. A later editor should compare new reader experience with these reasons before changing that record, preserving uncertainty about reader usefulness until someone has actually used the revised guidance.';
const learned='I investigated the workshop orientation and clarified its purpose without changing the delivery deadline. The report was investigated; no reader trial was performed.';

export function editorCycleExecutor(f:EditorCycle,options:Pick<NonNullable<Parameters<typeof scriptedExecutor>[0]>,'beforeAnswer'|'delayMs'>={}){
 return scriptedExecutor({...options,buildActions:(e:Engine,task:string)=>{
  const t=e.store.get(task)!;
  if(t.data.role==='editor'){
   const body=f.body??=String(e.store.get(f.index)!.data.body);f.sources??=[...citations(body).values()];
   const memoir=e.store.get(f.privateIndex)!.memoir;
   const pages=preparation(e,['sys_editor',...t.data.required,'sys_editor-work',f.index,f.privateIndex]);
   return [...pages.map(page=>call('read',{page})),call('editor_attention',{}),call('editor_inbox',{}),call('editor_message_read',{message:f.message}),
    call('editor_consider',{text:'Clarify the workshop orientation while preserving its operating guidance.'}),
    ...f.sources.map(source=>call('source_read',{source})),
    call('task_scratchpad',{text:'Clarify the existing index purpose. Keep all source-backed delivery guidance; success is one independently reviewed publication, followed by a private record of the judgment.'}),
    call('reorganization_check',{checks:{original:'Read the current index and its sources.',preservation:'Retain the complete existing text and deadline.',connections:'No page or route moves.'}}),
    call('reorganization_protect',{pages:[f.index],subtree:false}),call('edit_prepare',{page:f.index}),
    call('draft_write',{page:f.index,markdown:`---\nrequires: []\n---\n# Index\n\n${f.body}\n\nThis record keeps delivery guidance with its evidence so later workshop planning can distinguish reported instructions from editorial decisions.`}),
    call('publication_review',{summary:'Clarify workshop orientation',explanation:'Explain why this record keeps guidance and evidence together, preserving all existing text and the delivery deadline. No structure or operating permission changes.',sources:f.sources}),
    c=>({name:'task_wait',arguments:{task:result(c,'publication_review').reviewers[0]}}),
    c=>({name:'publication_commit',arguments:{token:result(c,'publication_review').token}}),
    c=>({name:'task_inspect',arguments:{task:result(c,'publication_review').reviewers[0]}}),
    call('source',{memoir,title:'Fictional editor investigation',excerpt:learned}),call('contribute',{memoir,text:learned,pages:[f.privateIndex],sources:[1]}),call('send',{}),
    c=>({name:'wait',arguments:{batch:result(c,'send').batches[0].batch}}),
    call('read',{page:f.privateIndex}),
    call('task_finish',{outcome:'success',completion:'Clarified the index after independent review and saved the editorial judgment privately.'})];
  }
  if(t.data.role==='report'&&t.memoir===e.store.get(f.privateIndex)!.memoir){
   const batch=e.store.get(t.data.batch)!,sources=batch.data.sources as string[],pages=preparation(e,['sys_report',...t.data.required,f.privateIndex]);
   return [...pages.map(page=>call('read',{page})),call('batch_read',{}),...sources.map(source=>call('source_read',{source})),call('edit_prepare',{page:f.privateIndex}),
    call('draft_write',{page:f.privateIndex,markdown:`---\nrequires: []\n---\n# Index\n\n${lead}\n\n${learned}[^investigation]\n\n[^investigation]: ${sources[0]}`}),
    call('publication_review',{summary:'Keep the editorial judgment',explanation:'Retain the editor’s own investigation and its reader-evidence limit in the private memory.',sources}),
    c=>({name:'publication_commit',arguments:{token:result(c,'publication_review').token}}),
    ...batch.data.items.map((i:any)=>call('item_confirm',{item:i.item,result:'saved',pages:[f.privateIndex]})),
    call('task_finish',{outcome:'success',completion:'Saved the investigation and its limits.'})];
  }
 }});
}
