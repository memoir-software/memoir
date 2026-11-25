import {fail, id, row, type RecordRow, type Store} from './store.ts';
import type {Batch} from './engine/batches.ts';
import type {Context,Task} from './engine/core.ts';

/** Raw report evidence and selected excerpts share the source-reading tools
 * inside the assigned task. Only committed evidence becomes a public source. */
export function stageReportSource(store:Store,batch:string,memoir:string,actor:string,description:string,content:string,captured:string,excerpt=false){
  const source=id('s');
  store.put(row('report-source',source,memoir,{description,content,captured,origin:actor,...(excerpt?{excerpt:true}:{})},actor,batch));
  return source;
}

export function mayReadReportSource(store:Store,s:RecordRow<Context>,record:{kind:string;parent:string;id:string;memoir:string}){
  if(record.kind!=='report-source'||!s.data.task||record.memoir!==s.memoir)return false;
  const task=store.get<Task>(s.data.task);
  if(task?.data.role==='report')return task.data.batch===record.parent;
  if(task?.data.role!=='reviewer'||!task.data.stage)return false;
  const stage=store.get(task.data.stage);
  return stage?.data.sources.includes(record.id)===true&&store.get(task.parent)?.data.batch===record.parent;
}

/** The selected bytes, title and provenance are all that an ordinary citation
 * can resolve. Keep the exact link back to the submission in restricted work. */
export function selectReportExcerpt(store:Store,s:RecordRow<Context>,source:string,title:string,excerpt:string){
  const raw=store.get(source);
  if(!raw||s.data.role!=='report'||!mayReadReportSource(store,s,raw))fail('unavailable');
  if(!title.trim()||!excerpt.trim()||!raw.data.content.includes(excerpt))
    fail('source_excerpt','Choose a safe title and one exact, nonempty passage of the submitted text, preserving the qualifications of the claim.');
  const description=title.trim()+' (exact excerpt)';
  const selected=stageReportSource(store,raw.parent,raw.memoir,raw.actor,description,excerpt,raw.data.captured,true);
  return {source:selected,description,excerpt,publication:'pending'};
}

export function publishReportSources(store:Store,task:RecordRow<Task>,sources:readonly string[],now:string){
  const staged=store.db.prepare("SELECT id FROM records WHERE id IN (SELECT value FROM json_each(?)) AND kind='report-source'").all(JSON.stringify(sources));
  for(const {id:source} of staged){
    const record=store.get(String(source))!;
    if(!task.data.batch||record.parent!==task.data.batch||record.memoir!==task.memoir)fail('unavailable');
    store.put({...record,kind:'source',parent:''});
    store.event(record.memoir,record.actor,'memoir',record.id,'source_admitted',{description:record.data.description,content:record.data.content},now);
  }
}

/** Public status carries counts and published destinations. Omission descriptions
 * belong to the sender's reply and may quote details that were declined. */
export function publicReportItems(batch:Batch){
  return batch.items.map(({item})=>{
    const confirmation=batch.confirmations?.[item];
    return {item,result:confirmation?.result,omissions:confirmation?.omitted?.length,
      ...(confirmation?.pages?.length?{pages:confirmation.pages}:{})};
  });
}

/** Handling information for readers of a report. Free text, work sessions,
 * and provider diagnostics belong to the restricted processing record. */
export function reportTaskStatus(task:RecordRow<Task>){
  const {role,batch,created,outcome,maintenanceWait,processingPause,failure}=task.data;
  return {id:task.id,state:task.state,parent:task.parent||null,role,batch,created,outcome,maintenanceWait,
    ...(processingPause?.next==='administrator_review'?{processingPause:{next:processingPause.next}}:{}),
    ...(failure?{failure:{kind:failure.kind,at:failure.at}}:{}),restrictedIntake:true as const};
}

// Callers supply authority for the target memoir, including its sealed archives.
// A reading connection can inspect published material without a report audience.
export interface ReportAudience { account?:string; owner?:boolean }
export function mayInspectBatch(audience:ReportAudience,batch:RecordRow) {
  return batch.kind==='batch'&&(audience.owner===true||audience.account===batch.actor);
}
export function reportWorkView(task:RecordRow,lookup:(id:string)=>RecordRow|undefined,audience:ReportAudience):'working'|'status'|'unavailable' {
  const parent=task.parent?lookup(task.parent):undefined;
  const origin=parent?.kind==='task'&&parent.memoir===task.memoir?parent:undefined;
  const id=task.data.batch??origin?.data.batch;
  if(!id&&!task.data.restrictedIntake&&!origin?.data.restrictedIntake)return 'working';
  const batch=id?lookup(id):undefined;
  return batch?.memoir===task.memoir&&mayInspectBatch(audience,batch)?'status':'unavailable';
}
export function submittedItems(batch:Batch){
  return publicReportItems(batch).map((result,index)=>({...result,text:batch.items[index].text}));
}

/** Editorial observations are intentionally readable even when their intake is private. */
export function observationData(issue:RecordRow,includeOrigin:boolean) {
  if(includeOrigin||!issue.data.batch)return issue.data;
  const {batch,task,context,items,...observation}=issue.data;
  return observation;
}
