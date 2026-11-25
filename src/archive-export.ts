/** Public archival evidence projection, never a migration/restore package. */
import type {Store,RecordRow} from './store.ts';
import {archiveInput,archiveSnapshotClosure} from './archive-storage.ts';
import type {ArchivalScope} from './unit-descriptor.ts';
import {History,HistoryRecords} from './history.ts';
import {publicTaskEvent,exportBatch} from './export-snapshot.ts';
import {mayInspectBatch,reportWorkView,reportTaskStatus,type ReportAudience} from './report-evidence.ts';
import {modelInputEvent} from './model-input.ts';
/** The frozen historical projection is independent of the native task DTO. */
function archivedTask(r:RecordRow,verdict?:unknown) {
  const d=r.data;
  return {id:r.id,state:r.state,parent:r.parent||null,assignment:d.assignment,role:d.role,required:d.required,batch:d.batch,
    delegation:d.delegation,allowance:d.allowance,spent:d.spent,reserved:d.reserved,activeSession:d.activeSession,scratchpad:d.scratchpad,
    handoff:d.handoff,outcome:d.outcome,completion:d.completion,lastSession:d.lastSession,owner:d.owner,resource:d.resource,estimate:d.estimate,
    created:d.created,assignmentSource:d.assignmentSource,maintenance:d.maintenance,maintenanceWait:d.maintenanceWait,stage:d.stage,
    failure:d.failure,datedReview:d.datedReview,processingPause:d.processingPause,reviewFeedback:verdict};
}
export function exportArchive(store:Store,a:ArchivalScope,evidenceBodies=true,audience:ReportAudience={}){
  const input=archiveInput(store.db,a),home=input.records.find(r=>r.id===a.scope)!,history=new History(store,'export',m=>m===a.scope,()=>false,()=>{},false,[],undefined,undefined,new HistoryRecords(store.db,a.scope));
  const tasks=input.records.filter(r=>r.kind==='task'&&['memory','report','reorganization','reviewer'].includes(r.data.role));
  const records=new Map(input.records.map(r=>[r.id,r]));
  const view=(t:RecordRow)=>reportWorkView(t,id=>records.get(id),audience);
  const closure=archiveSnapshotClosure(input.records,a.scope,store.unit!.editor.scope,t=>view(t)==='working'),taskIds=new Set(tasks.filter(t=>view(t)==='working').map(r=>r.id)),sources=input.records.filter(r=>r.kind==='source'),sourceIds=new Set(sources.map(r=>r.id));
  return {archive:a.kind==='guidance'?'report-guidance':'writing-guidance',historical:true,scope:a.scope,root:a.root,name:home.data.name,digest:a.digest,
    pages:input.records.filter(r=>r.kind==='page'),revisions:input.records.filter(r=>r.kind==='revision'),revisionOrder:input.history,
    sources:evidenceBodies?sources:sources.map(r=>({...r,data:{...r.data,content:undefined}})),
    publications:input.records.filter(r=>r.kind==='publication').map(r=>({...r,data:history.publication(r.id)})),
    tasks:tasks.filter(t=>view(t)!=='unavailable').map(t=>view(t)==='status'?reportTaskStatus(t):archivedTask(t,t.data.role==='reviewer'&&t.data.stage?input.records.find(r=>r.id===`verdict:${t.id}:${t.data.stage}`)?.data:undefined)),
    requests:input.records.filter(r=>r.kind==='batch'&&mayInspectBatch(audience,r)).map(exportBatch),
    events:evidenceBodies?input.events.filter(e=>taskIds.has(e.subject)||e.type==='source_admitted'&&sourceIds.has(e.subject)).map(e=>({...e,data:publicTaskEvent(e.type,modelInputEvent(store.db,e,undefined,a.scope))})):[],
    frozenSnapshots:input.records.filter(r=>closure.has(r.id))};
}
