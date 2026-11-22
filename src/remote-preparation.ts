import {validContract,compatible,type CommandContract} from './command-contract.ts';
import {validSystemDelivery,type SystemDelivery} from './system-delivery.ts';
/** Transport metadata for one observed remote preparation. Never publication authority. */
import {Type} from 'typebox';
import {Check} from 'typebox/value';
import type {Engine} from './engine/core.ts';
import {digest,fail} from './store.ts';
import type {RemoteReadRequest} from './remote-worker-api.ts';

export interface PageReference {memoir:string;page:string;}
export interface RemotePreparation {
  context:string;requestId:string;observedAt:string;target:PageReference;
  graphRevision:string;
  pages:{reference:PageReference;name:string;revision:string;parent:PageReference|null;
    requires:PageReference[];deliveredRevision:string|null;presentation:string;compatibleTeaching?:{source:CommandContract;delivery:SystemDelivery}}[];
}
const str=Type.String({minLength:1}),revision=Type.String({pattern:'^[a-f0-9]{64}$'});
const reference=Type.Object({memoir:str,page:str},{additionalProperties:false});
const schema=Type.Object({context:str,requestId:str,observedAt:str,target:reference,graphRevision:revision,
  pages:Type.Array(Type.Object({reference,name:str,revision,parent:Type.Union([reference,Type.Null()]),
    requires:Type.Array(reference),presentation:revision,compatibleTeaching:Type.Optional(Type.Any()),deliveredRevision:Type.Union([revision,Type.Null()])},{additionalProperties:false}),{minItems:1})
},{additionalProperties:false});
const key=(r:PageReference)=>JSON.stringify([r.memoir,r.page]);
const graphRevision=(pages:RemotePreparation['pages'])=>digest(JSON.stringify(pages.map(({deliveredRevision,...p})=>p)));

/** Observe current preparation and existing sent-page credits in one source transaction. */
export function remotePreparation(e:Engine,token:string,page:string,r:RemoteReadRequest):RemotePreparation {
  const s=e.session(token),boundary=e.sharedSystemBoundary(s),closure=e.preparation(s,page,undefined,boundary);
  // Complete access validation precedes exposing any target metadata.
  const refs=new Map(closure.map(p=>[p.id,{memoir:p.memoir,page:p.id}]));
  const pages=closure.map(p=>{
    const system=boundary&&p.memoir==='system',ledger=s.data.workerTeaching??s.data.sharedTeaching?.find(t=>t.view==='external'),delivery=system&&ledger?.pages.find(r=>r.page===p.id);
    return {reference:refs.get(p.id)!,name:p.name,revision:p.revision,
      parent:!system&&p.parent?refs.get(p.parent)!:null,requires:!system&&p.memoir==='system'?p.requires.map(id=>refs.get(id)!):[],presentation:e.remotePresentation(token,p.id),
      deliveredRevision:(e.store.db.prepare('SELECT revision FROM credits WHERE session=? AND page=?').get(s.id,p.id)?.revision as string|undefined)??null,
      ...(delivery?{compatibleTeaching:{source:ledger!.source,delivery}}:{})};
  });
  return {context:r.context,requestId:r.requestId,observedAt:e.now(),target:refs.get(page)!,graphRevision:graphRevision(pages),pages};
}

/** Validate the source's observation before retaining it in a receiving context.
 * The authenticated source vouches for its graph; a checksum is not a signature. */
export function validateRemotePreparation(value:unknown,r:RemoteReadRequest,result:any):RemotePreparation {
  if(!Check(schema,value))fail('remote_read_response');
  const m=value as RemotePreparation;
  if(r.pageIdentity&&key(m.target)!==key(r.pageIdentity))fail('remote_read_response');
  if(m.context!==r.context||m.requestId!==r.requestId||!Number.isFinite(Date.parse(m.observedAt))||
    m.graphRevision!==graphRevision(m.pages)||key(m.target)!==key(m.pages.at(-1)!.reference)||
    !Array.isArray(result)||result.length!==m.pages.length)fail('remote_read_response');
  const prior=new Set<string>(),ids=new Set<string>();
  for(const [i,p] of m.pages.entries()){
    const shared=p.compatibleTeaching;
    if(shared){
      const supplied=r.role==='external'?(r.sharedTeaching??[]).filter(t=>t.view==='external').flatMap(t=>t.pages.map(delivery=>({source:t.source,delivery}))):r.received.map(delivery=>({source:r.contract,delivery}));
      if(Object.keys(shared).sort().join()!=='delivery,source'||!validContract(shared.source,true)||!compatible(shared.source,r.contract)||!validSystemDelivery(shared.delivery)||p.reference.memoir!=='system'||shared.delivery.page!==p.reference.page||
        !supplied.some(x=>x.source.api===shared.source.api&&x.source.teaching===shared.source.teaching&&x.source.version===shared.source.version&&x.delivery.page===shared.delivery.page&&x.delivery.revision===shared.delivery.revision&&x.delivery.presentation===shared.delivery.presentation))fail('remote_read_response');
    }
    if(prior.has(key(p.reference))||ids.has(p.reference.page)||
      [p.parent,...p.requires].some(ref=>ref&&!prior.has(key(ref)))||
      result[i]?.id!==p.reference.page||result[i]?.delivered!==(!!shared||p.revision===p.deliveredRevision)||
      !!result[i]?.changed!==(!shared&&p.deliveredRevision!==null&&p.revision!==p.deliveredRevision))fail('remote_read_response');
    prior.add(key(p.reference));ids.add(p.reference.page);
  }
  // Reject unrelated extra nodes even if they happen to be topologically ordered.
  const needed=new Set<string>(),byId=new Map(m.pages.map(p=>[key(p.reference),p]));
  const visit=(ref:PageReference)=>{const k=key(ref);if(needed.has(k))return;needed.add(k);
    const p=byId.get(k)!;if(p.parent)visit(p.parent);p.requires.forEach(visit);};
  visit(m.target);if(needed.size!==m.pages.length)fail('remote_read_response');
  return m;
}
