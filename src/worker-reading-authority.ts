/** Durable sealed authority. A lineage shares one private holder, never an account. */
import type {Engine} from './engine/core.ts';
import {digest,fail,row,MemoirError} from './store.ts';
import {beforeDeadline,ConnectionTimeout} from './client-deadline.ts';
import {commandHttp,commandEndpoint} from './command-http.ts';
import {validateLifecycleState,lifecycleEndpoint} from './unit-lifecycle-contract.ts';
import {createDelegatedIssuer,signDelegatedProof,type DelegatedAuthorization,type DelegatedConfiguration,type DelegatedRouteDescriptor} from './delegated-read-auth.ts';
import {WorkerReadHolders,type WorkerReadHolder} from './worker-read-holder.ts';
export interface WorkerReadingOperation {deadline:number;renewed:Set<string>;}
export interface WorkerAuthorityRoute {holderKey:string;path:DelegatedRouteDescriptor[];}
/** Only public context/key fingerprints enter Store. The private file precedes
 * its durable context record, so interrupted writes cannot silently replace it. */
export class WorkerReadingAuthority {
  private holder?:WorkerReadHolder;
  private e:Engine;private token:string;private route:WorkerAuthorityRoute;private holders:WorkerReadHolders;
  private configuration:()=>DelegatedConfiguration;private current:()=>void;private op:WorkerReadingOperation;
  constructor(e:Engine,token:string,route:WorkerAuthorityRoute,holders:WorkerReadHolders,
    configuration:()=>DelegatedConfiguration,current:()=>void,op:WorkerReadingOperation){
    this.e=e;this.token=token;this.route=route;this.holders=holders;this.configuration=configuration;this.current=current;this.op=op;
  }
  private now(){return Math.floor(Date.parse(this.e.now())/1000);}
  private key(depth:number){return depth===0?'root':digest(JSON.stringify(this.route.path.slice(0,depth+1)));}
  private stateKey(depth:number){return `${this.route.holderKey}:authority:${this.key(depth)}`;}
  private guard(signal?:AbortSignal){this.current();if(signal?.aborted||performance.now()>=this.op.deadline)throw new ConnectionTimeout();}
  private async load(){
    if(this.holder)return this.holder;
    return beforeDeadline(this.op.deadline,async signal=>{
      this.guard(signal);
      const root=this.e.store.get(this.stateKey(0)),reader=this.e.store.get(this.route.holderKey);
      const holder=await this.holders.load(this.route.holderKey,root?.data.holder??reader?.data.holder);
      this.guard(signal);this.holder=holder;return holder;
    });
  }
  async permission(depth=this.route.path.length-1,force=false):Promise<DelegatedAuthorization>{
    this.guard();const holder=await this.load();this.guard();
    const key=this.key(depth),state=this.e.store.get(this.stateKey(depth)),reader=depth===0?this.e.store.get(this.route.holderKey):undefined;
    const auth=depth===0?holder.authorization:holder.authorizations?.[key],route=this.route.path[depth],session=this.e.session(this.token);
    if((state||reader)&&!auth)fail('remote_worker_context_lost');
    const valid=(a:DelegatedAuthorization)=>a&&typeof a.token==='string'&&!!a.token&&a.token.length<=8192&&a.target===route.target&&a.role===session.data.role&&
      typeof a.context==='string'&&/^[a-zA-Z0-9-]{1,128}$/.test(a.context)&&Number.isSafeInteger(a.expiresAt)&&
      (!state||a.context===state.data.context&&holder.thumbprint===state.data.holder)&&(!reader||a.context===reader.data.context);
    if(auth&&!valid(auth))fail('remote_worker_context_lost');
    if(auth&&!force&&this.now()<auth.expiresAt)return auth;
    const operationKey=this.stateKey(depth);
    if(auth){if(this.op.renewed.has(operationKey))fail('delegated_expired');this.op.renewed.add(operationKey);}
    let next:DelegatedAuthorization,parent:DelegatedAuthorization|undefined;
    if(depth===0){
      next=await beforeDeadline(this.op.deadline,async signal=>{
        this.guard(signal);const result=await createDelegatedIssuer(this.e,this.configuration()).worker(this.token,
          {issuer:route.issuer,target:route.target,grant:route.grant,context:session.id},holder.thumbprint);
        this.guard(signal);return result;
      });
    }else{
      parent=await this.permission(depth-1);
      next=await this.exchange('delegated_authorize',{issuer:route.issuer,target:route.target,grant:route.grant,context:parent.context},depth-1);
      // A typed parent-expiry recovery may have replaced its authorization.
      parent=await this.permission(depth-1);
    }
    this.guard();
    if(!valid(next)||next.expiresAt<=this.now()||next.expiresAt>this.now()+1800||parent&&next.expiresAt>parent.expiresAt||auth&&auth.context!==next.context)
      fail('remote_read_response');
    if(depth===0)holder.authorization=next;else (holder.authorizations??={})[key]=next;
    this.holders.save(this.route.holderKey,holder);
    this.e.store.put(row('worker-read-authority',this.stateKey(depth),session.memoir,{context:next.context,holder:holder.thumbprint},session.id,session.data.task!));
    return next;
  }
  async exchange(operation:string,args:Record<string,unknown>,depth=this.route.path.length-1):Promise<any>{
    const attempt=async()=>{
      const auth=await this.permission(depth),holder=await this.load(),endpoint=this.route.path[depth].endpoint;
      return beforeDeadline(this.op.deadline,async signal=>{
        this.guard(signal);const body={operation,...args},proof=await signDelegatedProof(holder.key,auth.token,endpoint,body,this.now());
        this.guard(signal);
        // Local route validation and signing stay outside the remote-failure
        // boundary, as do holder reads/writes and the post-response guard.
        commandEndpoint(endpoint);const placement=this.route.path[depth].placement;
        if(placement&&lifecycleEndpoint(validateLifecycleState(placement))!==endpoint)fail('lifecycle_route');
        let result:any;
        try{result=await commandHttp(endpoint,auth.token,body,signal,proof,placement);}
        catch(error){
          if(error instanceof MemoirError||error instanceof ConnectionTimeout)throw error;
          const code=(error as Error).message;
          if(code==='delegated_expired')throw new MemoirError(code,code);
          fail(code==='contract_mismatch'?'contract_mismatch':'remote_read_unavailable',
            `Remote memoir ${this.route.path[depth].name} could not return a complete result (${['contract_mismatch','remote_delivery_too_large','unavailable_preparation','system_preparation'].includes(code)?code:'connection unavailable'}). No other destination was tried. Retry when the connection is available.`);
        }
        this.guard(signal);return result;
      });
    };
    try{return await attempt();}catch(error){
      if(!(error instanceof MemoirError)||error.code!=='delegated_expired'||this.op.renewed.has(this.stateKey(depth)))throw error;
      await this.permission(depth,true);return attempt();
    }
  }
  async thumbprint(){return (await this.load()).thumbprint;}
}
