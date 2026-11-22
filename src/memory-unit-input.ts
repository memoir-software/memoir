/** Validated memory installation shared by the distinct offline input profiles.
 * It creates an observed baseline, never old credentials or fictional work. */
import {digest,fail,row,type RecordRow} from './store.ts';
import {encodeJson,refsCell} from './content.ts';
import {ruleDocument,parseRuleDocument,type EditorialRules} from './editorial-rule-document.ts';
import {contentRevision} from './pages.ts';
import {fields} from './removal-shapes.ts';
import {validateSystemPages,type SystemPage} from './system.ts';
import {unitOwnership,type UnitDescriptor} from './unit-descriptor.ts';
import type {Engine} from './engine/core.ts';
export interface MemoryUnitMapping {
  format:'memoir-memory-import-1';memoir:string;reviewedBy:string;reviewedAt:string;rationale:string;
  history:{mode:'preserve'|'current-state-only';rationale:string};
  guidanceDisposition:string;companions:{page:string;rules:Pick<EditorialRules,'thisPage'|'everythingBelow'>}[];
  owner:{name:string;endpoint:string};
}
export interface MemoryUnitSummary {
  format:'memoir-memory-import-result-1';profile:'memory-and-attribution-v1'|'account-current-state-v1';memoir:string;
  sourceSnapshotSha256:string;coverageDigest:string;records:number;history:number;
  historyMode:MemoryUnitMapping['history']['mode'];
  omitted:Record<string,number>;omissionDigest:string;conversionReady:false;limitations:string[];
  teaching:{mode:'fresh';targetFingerprint:string};
}
export interface VerifiedMemoryUnitInput {readonly digest:string;readonly name:string;}
export interface HistoryRow {seq:number;revision:string;memoir:string;page:string;reason:string;}
interface State {unit:UnitDescriptor;close?:()=>void;mapping:MemoryUnitMapping;provenance:string;summary:MemoryUnitSummary;records:RecordRow[];systemPages:SystemPage[];history:HistoryRow[];high:number;}
const verified=new WeakMap<VerifiedMemoryUnitInput,State>();
const json=(v:unknown)=>JSON.stringify(v),same=(a:unknown,b:unknown)=>json(a)===json(b);
export const importNeed=(ok:unknown,why:string)=>{if(!ok)fail('legacy_unit_profile',why);};
const need=importNeed;
export const importStamp=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const stamp=importStamp;
const strings=(v:unknown):v is string[]=>Array.isArray(v)&&v.every(x=>typeof x==='string');
function stateOf(token:VerifiedMemoryUnitInput){const s=verified.get(token);if(!s)fail('legacy_unit_profile','A closed verified conversion input is required.');return s!;}
export function reviewedMemoryMapping(input:unknown):MemoryUnitMapping {
  const mapping=JSON.parse(json(input)) as MemoryUnitMapping;
  need(fields(mapping,['format','memoir','reviewedBy','reviewedAt','rationale','history','guidanceDisposition','companions','owner'])&&mapping.format==='memoir-memory-import-1'&&
    ['reviewedBy','rationale','guidanceDisposition'].every(k=>typeof (mapping as any)[k]==='string'&&(mapping as any)[k].trim()&&(mapping as any)[k].length<=4000)&&stamp(mapping.reviewedAt)&&Array.isArray(mapping.companions)&&
    fields(mapping.history,['mode','rationale'])&&['preserve','current-state-only'].includes(mapping.history.mode)&&typeof mapping.history.rationale==='string'&&!!mapping.history.rationale.trim()&&mapping.history.rationale.length<=4000&&
    fields(mapping.owner,['name','endpoint'])&&typeof mapping.owner.name==='string'&&mapping.owner.name.trim()&&typeof mapping.owner.endpoint==='string','A reviewed memory import, guidance disposition and new owner are required.');
  return mapping;
}
export function validateRetainedPage(p:any,scope:string){
  need(fields(p,['id','memoir','title','name','body','parent','requires','links','revision','updated'])&&typeof p.id==='string'&&p.memoir===scope&&
    ['title','name','body'].every(k=>typeof p[k]==='string')&&(p.parent===null||typeof p.parent==='string')&&strings(p.requires)&&Array.isArray(p.links)&&
    p.links.every((l:any)=>fields(l,['target','door'])&&typeof l.target==='string'&&typeof l.door==='boolean')&&stamp(p.updated)&&contentRevision(p)===p.revision,'Invalid retained page representation.');
}
/** Check retained current state independently of old revision ancestry. Never
 * repair stored parentage by inferring a different tree from its links. */
export function validateCurrentTree(records:RecordRow[],scope:string,root:string){
  const pages=new Map<string,RecordRow>();
  for(const r of records.filter(r=>r.memoir===scope&&r.kind==='page')){need(['active','retired'].includes(r.state),'Invalid current page state.');if(r.state!=='active')continue;
    validateRetainedPage(r.data,scope);need(r.id===r.data.id,'Current page identity differs from its record.');pages.set(r.id,r);
  }
  need(pages.has(root),'Missing active current root.');
  for(const r of pages.values()){
    const p=r.data;need((p.id===root)===(p.parent===null),'Invalid current canonical root.');
    if(p.parent){const parent=pages.get(p.parent);need(parent&&parent.data.links.filter((l:any)=>!l.door&&l.target===p.id).length===1,'Missing current canonical parent link.');}
    for(const l of p.links)if(!l.door)need(pages.has(l.target)&&pages.get(l.target)!.data.parent===p.id,'Current canonical link disagrees with parentage.');
    const seen=new Set<string>();let ancestor:RecordRow|undefined=r;
    while(ancestor){need(!seen.has(ancestor.id),'Current canonical ancestry contains a cycle.');seen.add(ancestor.id);ancestor=pages.get(ancestor.data.parent);}
  }
}
export function validateImportCompanions(mapping:MemoryUnitMapping,records:RecordRow[]){
  const get=(id:string)=>records.find(r=>r.id===id),scopes=new Set(records.filter(r=>r.kind==='memoir').map(r=>r.id));
  const companionPages=new Set<string>();for(const c of mapping.companions){const p=get(c.page);need(fields(c,['page','rules'])&&p?.kind==='page'&&scopes.has(p.memoir)&&p.state==='active'&&!companionPages.has(c.page)&&fields(c.rules,['thisPage','everythingBelow'])&&[c.rules.thisPage,c.rules.everythingBelow].every(t=>typeof t==='string'&&t.trim()===t)&&!!(c.rules.thisPage||c.rules.everythingBelow)&&ruleDocument(c.rules).length<=4000,'Invalid companion mapping.');const parsed=parseRuleDocument(ruleDocument(c.rules));need(parsed.thisPage===c.rules.thisPage&&parsed.everythingBelow===c.rules.everythingBelow&&!parsed.exclusions?.length,'The reviewed mapping must preserve its exact two scopes without introducing exclusions.');companionPages.add(c.page);}
}
export function importedBaseline(records:RecordRow[],commitment:string):HistoryRow[] {
  const history:HistoryRow[]=[],reason='import-baseline:'+commitment;
  for(const r of records.filter(r=>r.kind==='page')){
    const revision='rev_'+digest(json([reason,r.id,r.data.revision])).slice(0,32);
    records.push(row('revision',revision,r.memoir,{page:r.data,reason},'',r.id));
    history.push({seq:history.length+1,revision,memoir:r.memoir,page:r.id,reason});
  }
  return history;
}
/** Only profile validators call this; the opaque token seals one immutable input. */
export function retainMemoryUnitInput(input:{mapping:MemoryUnitMapping;systemPages:SystemPage[];summary:MemoryUnitSummary;records:RecordRow[];history:HistoryRow[];name:string;ordinaryRoot:string;editor:string;editorRoot:string;close?:()=>void}):VerifiedMemoryUnitInput {
  const {close,...values}=input,copy=JSON.parse(json(values)) as typeof values;
  validateSystemPages(copy.systemPages);validateImportCompanions(copy.mapping,copy.records);
  const {mapping,systemPages,summary,records,history}=copy,high=history.reduce((n,h)=>Math.max(n,h.seq),0);
  const provenance=json({format:'memoir-memory-import-provenance-1',summary,mapping,historyHighWater:high,omissionRule:'Only reviewed ordinary/editor memory and sources are imported. Missing work supplies no current authority.'});
  const commitment=digest(provenance),unit:UnitDescriptor={format:'memoir-unit-2',memoir:mapping.memoir,ordinary:{scope:mapping.memoir,root:copy.ordinaryRoot},editor:{scope:copy.editor,root:copy.editorRoot},archivalScopes:[],generation:1,lifecycle:'active',migrationManifest:commitment};
  const token=Object.freeze({digest:commitment,name:copy.name});verified.set(token,{unit,close,mapping,provenance,summary,records,systemPages,history,high});return token;
}
export function memoryInputDescription(token:VerifiedMemoryUnitInput){const s=stateOf(token);return {unit:JSON.parse(json(s.unit)) as UnitDescriptor,name:token.name,digest:token.digest,owner:{...s.mapping.owner},teaching:s.summary.teaching.targetFingerprint,summary:JSON.parse(json(s.summary)) as MemoryUnitSummary};}
export function closeMemoryUnitInput(token:VerifiedMemoryUnitInput){const s=stateOf(token);verified.delete(token);s.close?.();}
export function installMemoryUnitInput(e:Engine,token:VerifiedMemoryUnitInput){
  const s=stateOf(token),db=e.store.db;
  need(e.store.inTransaction&&e.store.unit&&same(unitOwnership(e.store.unit),unitOwnership(s.unit)),'Import requires its exact installation transaction.');
  e.store.installCorpus(()=>{
    for(const r of s.records){const data=encodeJson(db,r.data);db.prepare('INSERT INTO records VALUES(?,?,?,?,?,?,?,?)').run(r.id,r.kind,r.memoir,r.actor,r.parent,r.state,data.json,refsCell(data.refs));}
    for(const h of s.history)db.prepare('INSERT INTO history_order VALUES(?,?,?,?,?)').run(h.seq,h.revision,h.memoir,h.page,h.reason);
  });
  db.prepare("UPDATE sqlite_sequence SET seq=? WHERE name='history_order'").run(s.high);
  e.store.put(row('grant',`${s.unit.editor.scope}:${s.unit.memoir}`,s.unit.editor.scope,{target:s.unit.memoir,available:true}));
  e.store.put(row('budget',`budget:${s.unit.memoir}`,s.unit.memoir,{balance:0}));
  e.installSystem(s.systemPages);db.prepare("INSERT INTO config VALUES('legacy-conversion-provenance',?)").run(s.provenance);
  for(const c of s.mapping.companions){const scope=s.records.find(r=>r.id===c.page)!.memoir,revision='rev_'+digest(json([token.digest,c])).slice(0,32),publication='conversion:'+token.digest,data={page:c.page,text:ruleDocument(c.rules),revision,publication,at:s.mapping.reviewedAt};e.store.put(row('companion-revision',revision,scope,{...data,previous:null,preparation:{format:'memoir-reviewed-conversion-1',manifest:token.digest}},'unit-conversion',c.page,'retained'));e.store.put(row('companion','companion:'+c.page,scope,data,'unit-conversion',c.page));}
  for(const r of s.records)need(same(e.store.get(r.id),r),'Installed memory differs from reviewed input.');
  e.validateStoredGraph();
}
