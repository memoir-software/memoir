import {compatible} from './command-contract.ts';
import {captureNames,refuseIdArguments,type Names,type NameTable} from './presentation.ts';
import {ordinaryReach} from './delegated-discovery.ts';
/** Read-only server-to-server capability. Never an ordinary account token. */
import {checkDelegatedPrincipal,type DelegatedPrincipal} from './delegated-read-auth.ts';
import {randomUUID} from 'node:crypto';
import {Type} from 'typebox';
import {Check} from 'typebox/value';
import type {Engine,Role,Context} from './engine/core.ts';
import {digest,fail,row,MemoirError} from './store.ts';
import {sharedCommands,remoteReadCommands} from './shared-commands.ts';
import {resolveArguments,captureHandles,type HandleTable} from './handles.ts';
import {searchPreview} from './semantic-search.ts';
import {withSystemDeliveries,systemDeliveries,doorDeliveries,type SystemDelivery,type SharedTeaching} from './system-delivery.ts';
import type {CommandContract} from './command-api.ts';
import {remotePreparation,type RemotePreparation} from './remote-preparation.ts';

const roles:Role[]=['report','editor','reviewer'];
export interface RemoteReadRequest {
  contract:CommandContract;target:string;context:string;role:Role;requestId:string;
  sharedTeaching?:SharedTeaching[];displayName?:string;pageIdentity?:{memoir:string;page:string};command:string;arguments:Record<string,unknown>;received:SystemDelivery[];maxBytes:number;handleScope:string;
}
export interface RemoteReadPacket {requestId:string;target:string;result:any;names:NameTable;handles:HandleTable;preparation?:RemotePreparation;teaching?:SystemDelivery[];reference?:{memoir:string;page:string;name:string};doors?:import('./foreign-references.ts').DeliveredDoor[];}
/** Private administrative API. The secret is returned once; only its digest is stored. */
export function issueRemoteReadCredential(e:Engine,memoir:string,label:string) {
  if(e.memoir(memoir).data.kind!=='ordinary'||!label.trim()||label.length>200)fail('remote_read_configuration');
  const token=randomUUID()+randomUUID(),credential=digest(token);
  e.store.put(row('remote-read-credential',credential,memoir,{label},'admin'));
  return {credential,token,memoir};
}
export function revokeRemoteReadCredential(e:Engine,credential:string) {
  const r=e.record(credential,'remote-read-credential');r.state='revoked';e.store.put(r);
}
export function remoteReadCredential(e:Engine,token:string) {
  const r=e.store.get(digest(token));
  if(r?.kind!=='remote-read-credential'||r.state!=='active'||e.memoir(r.memoir).data.kind!=='ordinary')fail('unavailable');
  return r;
}
const identifier=(s:unknown)=>typeof s==='string'&&/^[a-zA-Z0-9-]{1,128}$/.test(s);
export const remoteReaderKey=(credential:string,context:string)=>`remote-reader:${digest(`${credential}\0${context}`)}`;
export function createRemoteWorkerApi(e:Engine) {
  const read=createReadOnlyApi(e);
  return (token:string,r:RemoteReadRequest)=>read({check:()=>{const c=remoteReadCredential(e,token);return {id:c.id,memoir:c.memoir};}},r);
}
export function createDelegatedReadApi(e:Engine){
  const read=createReadOnlyApi(e);
  return (principal:DelegatedPrincipal,r:RemoteReadRequest)=>{
    if(r?.context!==principal.ctx||r?.role!==principal.role)fail('delegated_context');
    return read({principal,check:()=>{checkDelegatedPrincipal(e,principal);return {id:`delegated:${digest(JSON.stringify([principal.iss,principal.source,principal.grant,principal.ctx,principal.cnf.jkt]))}`,memoir:principal.source};}},r);
  };
}
function createReadOnlyApi(e:Engine) {
  const busy=new Set<string>();
  return async(authority:{principal?:DelegatedPrincipal;check:()=>{id:string;memoir:string}},r:RemoteReadRequest):Promise<RemoteReadPacket>=>{
    const credential=authority.check(),delegated=authority.principal;
    const check=()=>{authority.check();if(delegated&&!ordinaryReach(e,credential.memoir,r.target))fail('delegated_denied');};
    const acceptedRoles=delegated?['external',...roles]:roles;
    if(!r||Object.keys(r).some(k=>!['contract','target','context','role','requestId','command','arguments','received','sharedTeaching','maxBytes','handleScope','pageIdentity','displayName'].includes(k))||
      (typeof r.handleScope!=='string'||! /^[a-zA-Z][a-zA-Z0-9_-]{0,63}\/[a-f0-9]{16}$/.test(r.handleScope))||
      (r.displayName!==undefined&&(typeof r.displayName!=='string'||!r.displayName))||(!delegated&&r.target!==credential.memoir)||typeof r.target!=='string'||!acceptedRoles.includes(r.role)||![r.context,r.requestId].every(identifier)||
      !Number.isInteger(r.maxBytes)||r.maxBytes<1024||r.maxBytes>1024*1024)fail('invalid_arguments');
    check();
    const contract={api:'0.4',teaching:e.store.get('system')!.data.fingerprint};
    if(!compatible(r.contract,contract))fail('contract_mismatch');
    const command=sharedCommands(r.role!=='external',true).find(c=>c.name===r.command&&remoteReadCommands.has(c.name));
    if(!command)fail('remote_read_only');
    const fields={...command.fields};delete fields.memoir;
    if(!Check(Type.Object(fields,{additionalProperties:false}),r.arguments))fail('invalid_arguments');
    // Presentation only: the authenticated credential still supplies every right.
    const handleScope=r.handleScope;
    const key=remoteReaderKey(credential.id,delegated&&r.target!==credential.memoir?JSON.stringify([r.context,r.target]):r.context);
    if(busy.has(key))fail('remote_read_busy');busy.add(key);
    try{
      let reader=e.store.get(key);
      if(!reader){
        e.store.transaction(()=>{
          // This is a reading identity, not a task or ordinary participant.
          const opened=e.contexts.newSession(credential.id,credential.memoir,r.role,null,r.context,delegated&&r.role==='external'?'sys_external':'sys_purpose');
          const session=e.record<Context>(opened.session,'session');if(delegated)session.data.delegatedAuthorization=delegated;else session.data.remoteCredentialHash=credential.id;session.data.remoteHandleScope=handleScope;e.store.put(session);
          reader=row('remote-reader',key,credential.memoir,{session:opened.session,token:opened.token,role:r.role},credential.id);e.store.put(reader!);
        });
      }
      if(delegated){const session=e.record<Context>(reader!.data.session,'session');session.data.delegatedAuthorization=delegated;e.store.put(session);}
      check();
      if(reader!.data.role!==r.role)fail('remote_context_role');
      if(e.record<Context>(reader!.data.session,'session').data.remoteHandleScope!==handleScope)fail('remote_context_scope');
      const sessionToken=reader!.data.token as string;
      // External pages use the same source-owned presentation as account reads.
      // Worker rendering remains separate; the client never rewrites page bodies.
      const names:Record<string,string>|undefined=delegated&&r.role==='external'?{}:undefined;
      if(names){
        for(const [name,id] of [...e.memoirNames(r.target),...e.memoirNames(credential.memoir)])names[id]??=name;
        names.system='system';names[credential.memoir]=handleScope.split('/')[0];names[r.target]=r.displayName??names[r.target]??handleScope.split('/')[0];
      }
      // Names are permission-scoped to this proxy, even when its role is editor.
      const sourceNames:Names={memoir:id=>{
        const session=e.session(sessionToken);
        if(!e.allowed(session,id))return undefined;
        if(id===r.target)return r.displayName??handleScope.split('/')[0];
        if(id===credential.memoir)return handleScope.split('/')[0];
        return names?.[id]??[...e.memoirNames(credential.memoir)].find(([,m])=>m===id)?.[0];
      },page:id=>{
        const p=e.store.get(id);if(p?.kind!=='page'||!e.allowed(e.session(sessionToken),p.memoir))return undefined;
        return p.memoir===r.target?p.data.name:sourceNames.memoir(p.memoir)&&`${sourceNames.memoir(p.memoir)}:${p.data.name}`;
      }};
      let preparationTarget:string|undefined;
      const respond=(result:any,preparation?:RemotePreparation)=>e.store.transaction(()=>{
        check();
        const target=r.command==='read'&&result.status==='delivered'?e.store.get(result.id):undefined;
        const packet:RemoteReadPacket={requestId:r.requestId,target:r.target,result,handles:captureHandles(e.store,result,r.role!=='external',r.command.startsWith('source_'),handleScope),names:captureNames(result,sourceNames,r.command.startsWith('source_')),doors:(withSystemDeliveries({},[result]) as any)[doorDeliveries],...(target?.kind==='page'&&target.memoir===r.target?{reference:{memoir:target.memoir,page:target.id,name:target.data.name}}:{}),...(preparation?{preparation}:{}),...(delegated?{teaching:(withSystemDeliveries({},[result]) as any)[systemDeliveries]}:{})};
        if(Buffer.byteLength(JSON.stringify(packet))>r.maxBytes)fail('remote_delivery_too_large');
        if(preparationTarget&&!result.error){reader!.data.preparationTarget=preparationTarget;e.store.put(reader!);}
        return packet;
      });
      try{
      e.acknowledgeSystem(sessionToken,r.received);
      if(r.role!=='external')e.admitWorkerTeaching(sessionToken,r.contract,r.received);
      if(r.sharedTeaching)e.admitSharedTeaching(sessionToken,r.sharedTeaching);
      refuseIdArguments(r.arguments,sourceNames);
      const args=resolveArguments(e.store,r.arguments) as any;
      const scope=new Map(e.memoirNames(credential.memoir));
      scope.set(r.displayName??handleScope.split('/')[0],r.target);
      if(r.pageIdentity!==undefined){
        const p=r.pageIdentity;
        if(!p||typeof p!=='object'||r.role==='external'||command.name!=='preparation'||!command.page||Object.keys(p).sort().join()!=='memoir,page'||p.memoir!==r.target||typeof p.page!=='string')fail('invalid_arguments');
        const known=e.store.get(p.page);if(known?.kind!=='page'||known.memoir!==r.target||!e.allowed(e.session(sessionToken),known.memoir))fail('unavailable');
        args.page=p.page;
      }else if(command.page&&['read','preparation'].includes(command.name)){
        const prior=e.store.get(reader!.data.preparationTarget??'');
        const spelling=/^\[\[(.+)\]\]$/.exec(args.page)?.[1]??args.page,qualified=/^([^:]+):/.exec(spelling);
        const requestedMemoir=qualified&&scope.get(qualified[1]);
        // The remembered target only helps resolve a disclosed cross-memoir
        // ordinary prerequisite. It cannot gate local names or teaching.
        if(requestedMemoir&&requestedMemoir!==r.target&&e.memoir(requestedMemoir).data.kind==='ordinary'&&prior?.kind==='page'&&prior.state==='active'&&prior.memoir===r.target){
          const candidates=e.preparation(e.session(sessionToken),prior.id).filter(p=>sourceNames.page(p.id)===args.page);
          if(candidates.length===1)args.page=candidates[0].id;
        }
      }
      if(command.page&&!args.archive){
        if(!e.store.get(args.page)){
          args.page=e.contexts.scopedSpelling(undefined,r.target,scope,args.page,(memoir,name)=>{
            if(!e.allowed(e.session(sessionToken),memoir))fail('unavailable');
            return e.contexts.scopedName(e.session(sessionToken),memoir,name,command.page!.retired,command.page!.snapshot?.(args));
          });
        }
        const known=e.store.get(args.page),s=e.session(sessionToken);
        if(delegated&&known?.kind==='page'&&e.memoir(known.memoir).data.kind==='ordinary'&&known.memoir!==r.target){
          // A disclosed prerequisite stays within the selected target's current
          // authorized closure; earlier disclosure never preserves access.
          const target=e.store.get(reader!.data.preparationTarget??'');
          if(!['read','preparation'].includes(command.name)||target?.kind!=='page'||target.memoir!==r.target||!e.preparation(s,target.id).some(p=>p.id===known.id))fail('unavailable');
        }
        args.page=known?.kind==='page'&&e.allowed(s,known.memoir)?known.id:
          e.memoirPage(sessionToken,r.target,args.page,command.page.retired,command.page.snapshot?.(args));
        if(delegated&&['read','preparation'].includes(command.name)&&e.store.get(args.page)?.memoir===r.target){
          const prior=e.store.get(reader!.data.preparationTarget??'');let prerequisite=false;
          if(prior?.kind==='page'&&prior.state==='active'&&prior.memoir===r.target)try{
            prerequisite=e.preparation(s,prior.id).some(p=>p.id===args.page);
          }catch(error){if(!(error instanceof MemoirError&&['unavailable','unavailable_preparation'].includes(error.code)))throw error;}
          if(!prerequisite)preparationTarget=args.page;
        }
      }
      const external=(value:any):any=>{
        if(['history_read','page_history','passage_history','publication_read'].includes(command.name)){
          const history=(v:any):any=>Array.isArray(v)?v.map(history):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).filter(([k])=>!['session','contentRevision'].includes(k)).map(([k,x])=>[k,history(x)])):v;
          return history(value);
        }
        if(command.name==='source_reference')return {...value,source:{...value.source,origin:undefined}};
        if(['source_locate','source_passage','source_read'].includes(command.name))return {...value,origin:undefined};
        return value;
      };
      const encode=(value:any)=>r.role==='external'?external(value):value;
      const bounded=(value:any)=>{
        const result=encode(value);
        if(Buffer.byteLength(JSON.stringify(result))>r.maxBytes)fail('remote_delivery_too_large','Read one prerequisite at a time or request a smaller evidence part. No credit was committed.');
        return result;
      };
      let found:any;
      if(command.name==='find')found=searchPreview(await e.pageFind(sessionToken,r.target,args.query),args);
      check();
      return e.store.transaction(()=>{
        const result=bounded(command.name==='find'?found:command.execute(e,sessionToken,args,names));
        return respond(result,command.name==='preparation'?remotePreparation(e,sessionToken,args.page,r):undefined);
      });
      }catch(error){
        if(!(error instanceof MemoirError)||error.code.startsWith('delegated_'))throw error;
        check();
        // A definitive refusal lets the worker correct the next request.
        return respond({error:error.code,message:error.message});
      }
    }finally{busy.delete(key);}
  };
}
