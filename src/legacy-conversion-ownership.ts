/** One-time legacy ownership analysis. A destination is not install permission.
 * Deliberately incomplete producer coverage stays a named blocker. */
import type {DatabaseSync} from 'node:sqlite';
import {digest,type RecordRow} from './store.ts';
import {storedRow} from './content.ts';
import {fields,validateRemovalRow} from './removal-shapes.ts';
import {removalKinds,unitOnlyKinds} from './removal-selection.ts';
import {contentRevision} from './pages.ts';

export interface ConversionClassification {owner:string|null;audience:string;disposition:string;blockers:string[];reason:string;}
export interface ConversionDestination {owner:string;scope:string;audience:string;root:string;}
export const classification=(owner:string|null,audience:string,disposition:string,reason:string,blockers:string[]=[]):ConversionClassification=>({owner,audience,disposition,blockers,reason});
const strings=(v:any):v is string[]=>Array.isArray(v)&&v.every(x=>typeof x==='string');
const object=(v:any)=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const hostKinds=new Set('context-id external-reading-group dogfood-session dogfood-context developer-feedback feedback-delivery resource ownership-recovery teaching-update accounting-cutover client-call client-pending'.split(' '));
const privateKinds=new Set('account credential session_credential remote-read-credential remote-reader grant reading-binding reading-reservation delegated-read-grant'.split(' '));
const knownValidated=new Set('memoir page revision budget account credential session session_credential source grant reading-binding resource'.split(' '));
const scribeRoles=new Set(['memory','report','reorganization','reviewer']);

export class LegacyOwnership {
  private lookup;
  private scopes=new Map<string,{owner:string;kind:string;root:string}>();
  readonly db:DatabaseSync;
  constructor(db:DatabaseSync){this.db=db;this.lookup=db.prepare('SELECT * FROM records WHERE id=?');}
  get=(id:unknown):RecordRow|undefined=>{if(typeof id!=='string')return;const r=this.lookup.get(id);return r&&storedRow(this.db,r);};
  private hasContext=(actor:string,context:string)=>{
    for(const r of this.db.prepare("SELECT * FROM records WHERE kind='session' AND actor=?").iterate(actor))
      if(storedRow(this.db,r).data?.context===context)return true;
    return false;
  };
  /** Validate both directions of the legacy four-scope relation. No inferred owner. */
  scope(id:string):{owner:string;kind:string;root:string}|undefined {
    const cached=this.scopes.get(id);if(cached)return cached;
    const r=this.get(id);if(r?.kind!=='memoir'||r.memoir!==r.id||!object(r.data))return;
    try{validateRemovalRow(r,{get:this.get,hasContext:this.hasContext});}catch{return;}
    if(id==='system')return r.data.kind==='system'?{owner:'system',kind:'system',root:r.data.index}:undefined;
    const home=this.get(r.data.budget);
    if(home?.kind!=='memoir'||home.memoir!==home.id||!object(home.data)||home.data.kind!=='ordinary'||home.data.budget!==home.id)return;
    const ids=[home.id,home.data.manager,home.data.guidance,home.data.writing];
    if(new Set(ids).size!==4||ids.some(x=>typeof x!=='string'||!/^m_[a-f0-9]{32}$/.test(x)))return;
    for(const [i,kind] of ['ordinary','manager','guidance','writing'].entries()){
      const m=this.get(ids[i]);if(m?.kind!=='memoir'||m.id!==m.memoir||!object(m.data)||m.data.kind!==kind||m.data.budget!==home.id||
        m.data.manager!==home.data.manager||m.data.guidance!==home.data.guidance||m.data.writing!==home.data.writing)return;
      const root=this.get(m.data.index);if(root?.kind!=='page'||root.memoir!==m.id||!object(root.data)||root.data.id!==root.id||root.data.memoir!==m.id||root.data.parent!==null)return;
    }
    for(const scope of ids){const m=this.get(scope)!;this.scopes.set(scope,{owner:home.id,kind:m.data.kind,root:m.data.index});}
    return this.scopes.get(id);
  }
  private scoped(r:RecordRow,reason:string,blockers:string[]=[]):ConversionClassification {
    const s=this.scope(r.memoir);if(!s)return classification(null,'unknown','blocked',reason,['scope-ownership-unresolved',...blockers]);
    return classification(s.owner,s.kind==='manager'?'manager-private':s.kind==='system'?'system':'ordinary',
      s.kind==='guidance'||s.kind==='writing'?'sealed-guidance-archive':s.kind==='system'?'fixed-teaching-history':'unit-record',reason,blockers);
  }
  private session(r:RecordRow):RecordRow|undefined {
    if(r.kind!=='session'||!object(r.data)||r.data.account!==r.actor||r.data.memoir!==r.memoir||r.parent!==(r.data.task??''))return;
    const a=this.get(r.actor);if(a?.kind!=='account'||this.scope(a.memoir)?.owner!==this.scope(r.memoir)?.owner)return;
    if(r.data.task){const t=this.get(r.data.task);if(t?.kind!=='task'||!object(t.data)||t.memoir!==r.memoir||t.actor!==r.actor||t.data.role!==r.data.role)return;}
    else if(r.data.role!=='external'||a.memoir!==r.memoir)return;
    return r;
  }
  private privateInput(r:RecordRow):ConversionClassification {
    const d=r.data,s=this.get(r.parent),result=this.scoped(r,'Retain exact author-owned input; do not send or carry reading credit.');
    if(!s||!this.session(s)||r.actor!==s.actor||d.context!==s.id||!fields(d,['context','items','sources','next','lastCall',...(r.kind==='held'?['frozen']:[])],['notice',...(r.kind==='held'?['refusal','result','resolved']:[])])||
      !result.owner||this.scope(s.memoir)?.owner!==result.owner||
      !Array.isArray(d.items)||!Array.isArray(d.sources)||!fields(d.next,['item','source'])||!Number.isSafeInteger(d.next.item)||!Number.isSafeInteger(d.next.source)||typeof d.lastCall!=='string'||
      !d.items.every((m:any)=>fields(m,['item','kind','text','pages','added'],['report','disposition','to'])&&Number.isSafeInteger(m.item)&&typeof m.text==='string'&&['memory','report','message','outcome','feedback'].includes(m.kind)&&Array.isArray(m.pages)&&typeof m.added==='string')||
      !d.sources.every((v:any)=>fields(v,['source','title','content','added'])&&Number.isSafeInteger(v.source)&&['title','content','added'].every(k=>typeof v[k]==='string'))){
      result.owner=null;result.audience='unknown';result.disposition='blocked';result.blockers.push('input-author-or-shape-unresolved');return result;
    }
    if(s.data.role==='external'){result.audience='account:'+s.actor;result.disposition='author-private-input';}
    else if(s.data.role==='manager'){result.audience='manager-private';result.disposition='author-private-input';}
    else if(!scribeRoles.has(s.data.role)){result.audience='unknown';result.blockers.push('input-role-unresolved');}
    // Owners/managers legitimately target auxiliary scopes. Historical authority
    // cannot be reconstructed from today's account flags or grant/revocation.
    if(r.memoir!==s.memoir){result.disposition='blocked';result.blockers.push('input-cross-scope-authority-mapping-required');result.reason='Preserve exact author-owned input; its historical cross-scope destination authority needs explicit mapping.';}
    if(d.items.length||d.sources.length)result.blockers.push(r.kind==='held'?'held-input-preservation-required':'unsent-input-fresh-context-mapping-required');
    return result;
  }
  record(r:RecordRow):ConversionClassification {
    if(!removalKinds.has(r.kind)||unitOnlyKinds.has(r.kind))return classification(null,'unknown','blocked','No supported legacy producer contract.',['record-kind-unmapped']);
    if(!object(r.data))return classification(null,'unknown','blocked','Known record producer requires an object payload.',['record-payload-not-object']);
    if(r.kind==='review-snapshot'||r.kind==='review-snapshot-page')return classification(null,'retained-original','receiver-evidence','Ownership comes only from validated receiver roots, never this row\'s memoir tag.');
    if(r.kind==='unsent_items'||r.kind==='held')return this.privateInput(r);
    if(hostKinds.has(r.kind))return classification(null,r.kind==='developer-feedback'||r.kind==='feedback-delivery'?'developer':'host-private','host-private-retain','Preserve exact host/client evidence outside content units; producer semantics require separate mapping.',['host-record-mapping-required']);
    let result=this.scoped(r,'Retain exact logical record in its validated owning scope.');
    try{validateRemovalRow(r,{get:this.get,hasContext:this.hasContext});}catch{result.blockers.push('record-shape-or-lineage-invalid');result.disposition='blocked';result.owner=null;result.audience='unknown';return result;}
    if(!knownValidated.has(r.kind))result.blockers.push('record-producer-semantics-unverified');
    // These checks establish a candidate owner, not complete preservation of
    // page history, source provenance, participant policy or accounting meaning.
    if(['page','revision','source','account','budget','grant','reading-binding'].includes(r.kind))result.blockers.push('record-preservation-validation-required');
    if(privateKinds.has(r.kind))result.audience='unit-private';
    if(r.kind==='page'||r.kind==='revision'){
      const p=r.kind==='page'?r.data:r.data.page;
      if(!p||typeof p.body!=='string'||typeof p.revision!=='string'||p.parent!==null&&this.get(p.parent)?.memoir!==r.memoir)result.blockers.push('page-parent-or-payload-invalid');
      if(r.kind==='revision'&&!this.db.prepare('SELECT 1 FROM history_order WHERE revision=? AND memoir=? AND page=? AND reason=?').get(r.id,r.memoir,r.parent,r.data.reason))result.blockers.push('revision-order-missing');
    }
    if(r.kind==='account'){
      if(typeof r.data.name!=='string'||typeof r.data.owner!=='boolean')result.blockers.push('account-shape-invalid');
      if(r.data.owner){const owners=this.db.prepare("SELECT count(*) AS n FROM records WHERE kind='account' AND memoir=? AND json_extract(data,'$.owner')=1 AND state='active'").get(r.memoir);if(r.state!=='active'||owners?.n!==1)result.blockers.push('designated-owner-unresolved');}
      if(r.data.credentialModel!==1)result.blockers.push('legacy-participant-adoption-required');
      if(Number(this.db.prepare("SELECT count(*) AS n FROM records WHERE kind='credential' AND memoir=? AND state='active' AND json_extract(data,'$.account')=?").get(r.memoir,r.id)?.n)>1)result.blockers.push('multiple-active-secrets');
    }
    if(r.kind==='credential'){
      if(!/^[a-f0-9]{64}$/.test(r.id)||!['active','revoked'].includes(r.state))result.blockers.push('credential-state-invalid');
      if(r.data.memoirs!==undefined){
        if(!strings(r.data.memoirs)||!r.data.memoirs.includes(r.memoir)||new Set(r.data.memoirs).size!==r.data.memoirs.length)result.blockers.push('credential-restriction-invalid');
        result.blockers.push('credential-restriction-mapping-required');
      }
    }
    if(r.kind==='session'){
      if(!this.session(r)){result.owner=null;result.audience='unknown';result.blockers.push('session-lineage-invalid');}
      else if(r.data.role==='external')result.audience='account:'+r.actor;
      else if(r.data.role==='manager')result.audience='manager-private';
      result.disposition='historical-context';result.blockers.push('fresh-context-retirement-required');
    }
    if(r.kind==='session_credential'){result.disposition='historical-context';result.blockers.push('session-secret-retirement-required');}
    if(r.kind==='task'){
      if(!['finished','failed','stopped'].includes(r.state)||r.data.activeSession||r.data.reserved)result.blockers.push('task-not-drained');
      if(r.data.role==='manager')result.audience='manager-private';
    }
    if(r.kind==='child-result'){const parent=this.get(r.parent);if(parent?.kind==='task'&&parent.data.role==='manager'&&parent.memoir===r.memoir&&parent.actor===r.actor)result.audience='manager-private';}
    if(['manager-cycle','manager-state'].includes(r.kind))result.audience='manager-private';
    if(r.kind==='history-read'){
      const context=this.get(r.actor),owner=context&&this.session(context),scope=owner&&this.scope(owner.memoir);
      if(!scope)return classification(null,'unknown','blocked','Historical credit has no validated context owner.',['history-context-owner-unresolved']);
      result.owner=scope.owner;result.audience='context-private';result.disposition='retired-context-credit';result.reason='Retain exact original historical preparation under its context owner; never copy it through target scope or grant fresh reading.';
    }
    if(['source-passage','source-credit','inspection-credit'].includes(r.kind)){
      const context=this.get(r.actor),session=context&&this.session(context);
      if(session?.data.role==='manager')result.audience='manager-private';
      else if(session?.data.role==='external')result.audience='account:'+session.actor;
    }
    if(r.kind==='read-links'){const context=this.get(r.actor);if(context&&this.session(context)?.data.role==='manager')result.audience='manager-private';}
    if(r.kind==='read-day'){const prefix=`read-day:${r.parent}:`,suffix=':'+r.state;
      if(r.id.startsWith(prefix)&&r.id.endsWith(suffix)){const context=this.get(r.id.slice(prefix.length,-suffix.length));if(context&&this.session(context)?.data.role==='manager')result.audience='manager-private';}}
    if(r.kind==='runner')result.blockers.push('runtime-artifact-verification-required');
    if(r.kind==='grant')result.blockers.push('grant-authority-mapping-required');
    if(r.kind==='message'){
      const recipient=this.get(r.data?.recipient);
      if(recipient?.kind==='account'&&this.scope(recipient.memoir)?.owner===result.owner){result.audience=r.data.recipient===`manager:${result.owner}`?'manager-private':'account:'+recipient.id;result.reason='Retain exact recipient-owned correspondence and pending intake.';}
      else {result.audience='unknown';result.blockers.push('message-recipient-unresolved');}
      if(r.state==='pending')result.blockers.push('pending-intake-preservation-required');
    }
    if(['incident','availability-recovery','effect-tombstone','memoir-removal','delegated-binding','delegated-proof','handle'].includes(r.kind)){
      result.owner=null;result.audience='host-private';result.disposition='blocked';result.blockers.push('mixed-authority-mapping-required');
    }
    return result;
  }
  /** Exact task/session/actor lineage proves a receiver, not payload validity. */
  snapshotRoot(r:RecordRow):ConversionDestination|undefined {
    const s=this.get(r.data?.session),t=s&&this.get(s.data?.task),scope=this.scope(r.memoir);
    if(!scope||!s||!this.session(s)||!t||s.memoir!==r.memoir||t.memoir!==r.memoir||!scribeRoles.has(t.data.role)||s.data.role!==t.data.role||
      (r.kind==='publication'?(r.data.task!==t.id||r.parent!==t.id||r.actor!==t.actor):r.actor!==(t.data.role==='reorganization'?t.id:s.id)))return;
    return {owner:scope.owner,scope:r.memoir,audience:scope.kind==='manager'?'manager-private':'ordinary',root:r.id};
  }
  snapshotRef(value:any):{list:RecordRow;pages:string[]}|undefined {
    if(!fields(value,['format','snapshot','count'])||value.format!=='review-snapshot-1'||!Number.isSafeInteger(value.count)||value.count<0)return;
    const list=this.get(value.snapshot);
    if(list?.kind!=='review-snapshot'||list.state!=='retained'||!fields(list.data,['pages'])||!strings(list.data.pages)||list.data.pages.length!==value.count||list.id!=='review-snapshot:'+digest(JSON.stringify(list.data.pages)))return;
    for(const hash of list.data.pages){const p=this.get('review-snapshot-page:'+hash);if(p?.kind!=='review-snapshot-page'||p.state!=='retained'||digest(JSON.stringify(p.data))!==hash)return;
      const page=p.data;
      if(!fields(page,['id','memoir','title','name','body','parent','requires','links','revision','updated'])||!['id','memoir','title','name','body','revision','updated'].every(k=>typeof page[k]==='string')||
        p.parent!==page.id||page.parent!==null&&typeof page.parent!=='string'||!strings(page.requires)||!Array.isArray(page.links)||!page.links.every((link:any)=>fields(link,['target','door'])&&typeof link.target==='string'&&typeof link.door==='boolean')||contentRevision(page)!==page.revision)return;
    }
    return {list,pages:list.data.pages.map((hash:string)=>'review-snapshot-page:'+hash)};
  }
}
