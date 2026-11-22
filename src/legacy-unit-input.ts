/** One-way v0.3 memory import. Historical identities are evidence, never access,
 * funds, runnable tasks or spent-operation authority in the new installation. */
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {fileDigest} from './snapshot-files.ts';
import {openLegacyConversionSnapshot} from './legacy-snapshot.ts';
import {digest,fail,row,type RecordRow} from './store.ts';
import {storedRow,resolveJson} from './content.ts';
import {citations} from './pages.ts';
import {atomicHistoryReason} from './history-boundary.ts';
import {fields} from './removal-shapes.ts';
import {loadSystem,validateSystemPages,type SystemPage} from './system.ts';

export type {MemoryUnitMapping as LegacyUnitMapping,MemoryUnitSummary as LegacyUnitConversionSummary,VerifiedMemoryUnitInput as VerifiedLegacyUnitConversion} from './memory-unit-input.ts';
export {memoryInputDescription as legacyConversionDescription,closeMemoryUnitInput as closeLegacyUnitConversion} from './memory-unit-input.ts';
import {reviewedMemoryMapping,validateRetainedPage as page,validateCurrentTree,importedBaseline,retainMemoryUnitInput,importNeed as need,importStamp as stamp,type HistoryRow,type MemoryUnitSummary as LegacyUnitConversionSummary,type VerifiedMemoryUnitInput as VerifiedLegacyUnitConversion} from './memory-unit-input.ts';
const json=(v:unknown)=>JSON.stringify(v),same=(a:unknown,b:unknown)=>json(a)===json(b);
const no=(reason:string):never=>fail('legacy_unit_profile',reason);
const strings=(v:unknown):v is string[]=>Array.isArray(v)&&v.every(x=>typeof x==='string');
const memoryKinds=new Set(['page','revision','retirement','source']);
/** Revisions are self-contained memory. Atomic old reason IDs retain grouping;
 * omitted publication packets and worker logs are not required to read them. */
function history(db:DatabaseSync,get:(id:string)=>RecordRow|undefined,scope:string,root:string){
  const rows=db.prepare('SELECT * FROM history_order WHERE memoir=? ORDER BY seq').all(scope),seen=new Set<string>();
  const at=(id:string,cutoff:number)=>{const h=rows.findLast(h=>h.page===id&&Number(h.seq)<=cutoff);return h&&get(String(h.revision));};
  for(const h of rows){
    const r=get(String(h.revision));need(Number.isSafeInteger(h.seq)&&Number(h.seq)>0&&!seen.has(String(h.revision))&&r?.kind==='revision'&&r.memoir===scope&&r.parent===h.page&&r.data.reason===h.reason,'Invalid retained history binding.');seen.add(String(h.revision));
    const revision=r!;need(/^rev_[a-f0-9]{32}$/.test(revision.id)&&fields(revision.data,['page','reason'],['retired','reconciliation'])&&revision.data.page.id===h.page&&(revision.data.retired===undefined||typeof revision.data.retired==='boolean'),'Invalid immutable revision identity.');page(revision.data.page,scope);
    const group=rows.filter(x=>x.reason===h.reason).map(x=>Number(x.seq));
    const cutoff=revision.data.retired?Math.min(...group)-1:atomicHistoryReason(String(h.reason))?Math.max(...group):Number(h.seq);
    const chain=new Set<string>();let current:RecordRow|undefined=revision;
    while(current){const p=current.data.page;need(!chain.has(p.id)&&(p.id===root)===(p.parent===null),'Invalid historical canonical ancestry.');chain.add(p.id);if(!p.parent)break;current=at(p.parent,cutoff);need(current&&!current.data.retired,'Missing historical canonical ancestor.');need(current!.data.page.links.some((l:any)=>l.target===p.id&&!l.door),'Historical canonical parent has no matching child link.');}
  }
  for(const raw of db.prepare("SELECT * FROM records WHERE memoir=? AND kind IN ('page','revision','retirement')").iterate(scope)){
    const r=storedRow<RecordRow>(db,raw);
    if(r.kind==='revision')need(seen.has(r.id),'Revision has no history row.');
    else if(r.kind==='page'){page(r.data,scope);const last=at(r.id,Number.MAX_SAFE_INTEGER);need(r.id===r.data.id&&['active','retired'].includes(r.state)&&last&&same(last.data.page,r.data)&&(r.state==='retired')===!!last.data.retired,'Current page differs from its final history.');}
    else {const p=get(r.parent),snapshot=get(r.data.snapshot),last=at(r.parent,Number.MAX_SAFE_INTEGER);need(fields(r.data,['snapshot','publication','at'])&&stamp(r.data.at)&&last?.data.retired===true&&last.data.reason===r.data.publication&&r.id==='retirement:'+r.parent&&p?.kind==='page'&&p.memoir===scope&&p.state==='retired'&&snapshot?.kind==='revision'&&snapshot.memoir===scope&&snapshot.parent===r.parent,'Invalid retirement history.');}
  }
  need(rows.length&&at(root,Number.MAX_SAFE_INTEGER),'Missing retained root history.');
}
export function prepareLegacyUnitConversion(snapshot:string,snapshotSha256:string,input:unknown,systemPages:SystemPage[]=loadSystem()):VerifiedLegacyUnitConversion {
  const mapping=reviewedMemoryMapping(input);systemPages=JSON.parse(json(systemPages));validateSystemPages(systemPages);
  const db=openLegacyConversionSnapshot(snapshot);
  try{
    need(/^[a-f0-9]{64}$/.test(snapshotSha256)&&fileDigest(snapshot)===snapshotSha256,'The snapshot differs from its reviewed SHA-256.');
    const get=(id:string)=>{const raw=db.prepare('SELECT * FROM records WHERE id=?').get(id);return raw&&storedRow<RecordRow>(db,raw);};
    const home=get(mapping.memoir),manager=home?.data.manager,care=typeof manager==='string'?get(manager):undefined;
    need(home?.kind==='memoir'&&home.memoir===home.id&&home.state==='active'&&home.data.kind==='ordinary'&&home.data.budget===home.id&&care?.kind==='memoir'&&care.memoir===care.id&&care.state==='active'&&care.data.kind==='manager'&&care.data.budget===home.id&&care.data.manager===care.id,'The selected ordinary and editor memories have ambiguous ownership.');
    const ordinary=home!.id,scopes=new Set<string>([ordinary,manager]);
    need(!db.prepare("SELECT 1 FROM config WHERE key IN ('restore-hold','integrity-halt','development-pause') LIMIT 1").get(),'Current operational hold requires separate review.');
    for(const raw of db.prepare("SELECT * FROM records WHERE (kind='incident' AND state='active') OR kind='task'").iterate()){
      const r=storedRow<RecordRow>(db,raw);
      if(r.kind==='incident'&&(r.data?.scope==='instance'||scopes.has(r.memoir)))no('Current availability restriction requires separate review.');
      if(scopes.has(r.memoir)&&r.kind==='task'&&!['finished','failed','stopped'].includes(r.state)&&r.data?.processingPause?.next==='administrator_review')no('Current task recovery restriction requires separate review.');
    }
    const preserveHistory=mapping.history.mode==='preserve';
    for(const m of [home!,care!]){validateCurrentTree(db.prepare("SELECT * FROM records WHERE memoir=? AND kind='page'").all(m.id).map(r=>storedRow<RecordRow>(db,r)),m.id,m.data.index);if(preserveHistory)history(db,get,m.id,m.data.index);}
    const records:RecordRow[]=[];
    for(const m of [home!,care!])records.push(row('memoir',m.id,m.id,{name:m.data.name,index:m.data.index,kind:m.id===ordinary?'ordinary':'editor',budget:ordinary,editor:manager,epoch:m.data.epoch,created:m.data.created}));
    for(const raw of db.prepare('SELECT * FROM records ORDER BY rowid').iterate()){
      const r=storedRow<RecordRow>(db,raw);if(!scopes.has(r.memoir)||!memoryKinds.has(r.kind))continue;
      if(!preserveHistory&&r.kind!=='source'&&!(r.kind==='page'&&r.state==='active'))continue;
      if(r.kind==='source'){
        need(/^s_[a-f0-9]{32}$/.test(r.id)&&r.state==='active'&&r.actor&&fields(r.data,['description','content','captured','origin'])&&['description','content','origin'].every(k=>typeof r.data[k]==='string')&&stamp(r.data.captured),'Invalid retained source attribution.');
        const author=get(r.actor);
        need(!author||author.kind==='account'&&[ordinary,manager].includes(author.memoir)&&typeof author.data.name==='string','Source submitter has conflicting ownership.');
        // The capture preserves the original sender, not proof of excerpt authorship.
        // No account, owner flag, credential, task or session is installed for it.
        records.push({...r,data:{...r.data,importedAttribution:{submittedBy:r.actor,submitterName:author?.data.name??null,origin:r.data.origin,recordDigest:digest(json(r))}}});
      }else {
        if(r.kind==='page'||r.kind==='revision')for(const id of citations((r.kind==='page'?r.data:r.data.page).body).values()){const source=get(id);need(source?.kind==='source'&&source.memoir===r.memoir,'Citation source is missing or crosses its audience.');}
        records.push(r);
      }
    }
    // Existing admission evidence can contradict a source's audience or sender.
    // Missing old work is an omission, never a reason to reconstruct its lineage.
    const sources=new Map(records.filter(r=>r.kind==='source').map(r=>[r.id,r]));
    for(const raw of db.prepare("SELECT * FROM records WHERE kind IN ('batch','task')").iterate()){
      const r=storedRow<RecordRow>(db,raw),ids=r.kind==='batch'&&strings(r.data?.sources)?r.data.sources:r.kind==='task'&&typeof r.data?.assignmentSource==='string'?[r.data.assignmentSource]:[];
      for(const id of ids){const source=sources.get(id);if(!source)continue;need(source.memoir===r.memoir,'Retained source conflicts with its recorded admission audience.');if(r.kind==='batch')need(source.actor===r.actor,'Retained source conflicts with its recorded sender.');}
    }
    const kept=new Set(records.map(r=>r.id)),omitted:Record<string,number>={},omission=createHash('sha256'),coverage=createHash('sha256');
    const omit=(category:string,key:unknown,value:unknown)=>{omitted[category]=(omitted[category]??0)+1;omission.update(json([category,key,digest(json(value))])+'\n');};
    for(const raw of db.prepare('SELECT * FROM records ORDER BY rowid').iterate()){const r=storedRow<RecordRow>(db,raw);if(kept.has(r.id))coverage.update(json([r.id,digest(json(r))])+'\n');else omit('records:'+r.kind,r.id,r);}
    const retainedHistory:HistoryRow[]=[];
    for(const h of db.prepare('SELECT * FROM history_order ORDER BY seq').iterate())if(preserveHistory&&scopes.has(String(h.memoir))){coverage.update(json(h)+'\n');retainedHistory.push(h as unknown as HistoryRow);}else omit('history_order',h.seq,h);
    if(!preserveHistory){
      retainedHistory.push(...importedBaseline(records,digest(json([snapshotSha256,mapping.history]))));
    }
    const high=retainedHistory.reduce((high,h)=>Math.max(high,Number(h.seq)),0);
    for(const table of ['events','receipts','credits','config'])for(const raw of db.prepare(`SELECT * FROM ${table} ORDER BY ${table==='events'?'seq':table==='receipts'?'actor,key':table==='credits'?'session,page':'key'}`).iterate()){
      const value=table==='events'?storedRow(db,raw):table==='receipts'?{actor:raw.actor,key:raw.key,input:resolveJson(db,raw,'input'),output:resolveJson(db,raw,'output')}:raw;omit(table,table==='receipts'?[raw.actor,raw.key]:table==='credits'?[raw.session,raw.page]:raw.seq??raw.key,value);
    }
    const summary:LegacyUnitConversionSummary={format:'memoir-memory-import-result-1',profile:'memory-and-attribution-v1',memoir:ordinary,sourceSnapshotSha256:snapshotSha256,coverageDigest:coverage.digest('hex'),records:records.length,history:retainedHistory.length,historyMode:mapping.history.mode,omitted,omissionDigest:omission.digest('hex'),conversionReady:false,teaching:{mode:'fresh',targetFingerprint:digest(json(systemPages))},limitations:[...(!preserveHistory?['prior-page-revisions-retirements-and-retired-only-memory-omitted']:[]),'old-publication-packets-and-work-history-omitted','retired-guidance-omitted-per-reviewed-disposition','old-access-funding-and-administrative-receipts-not-imported','old-fixed-teaching-and-host-client-state-not-imported','no-live-cutover-or-service-provider-activation']};
    need(fileDigest(snapshot)===snapshotSha256,'The snapshot changed during preparation.');
    return retainMemoryUnitInput({mapping,systemPages,summary,records,history:retainedHistory,name:home!.data.name,ordinaryRoot:home!.data.index,editor:manager,editorRoot:care!.data.index,close:()=>db.close()});
  }catch(error){db.close();throw error;}
}
