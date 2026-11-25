/** A single source in one intact outside context. Renewal is transport only. */
import {remoteHandles} from './handles.ts';
import {present,tableNames,refuseIdArguments} from './presentation.ts';
import {validDeliveredDoors} from './foreign-references.ts';
import {generateKeyPair,exportJWK,type JWK} from 'jose';
import {randomUUID} from 'node:crypto';
import {digest} from './store.ts';
import {beforeDeadline,ConnectionTimeout} from './client-deadline.ts';
import {commandEndpoint,commandHttp} from './command-http.ts';
import {signDelegatedProof,type AuthorizationRequest,type DelegatedAuthorization,type DelegatedRouteDescriptor} from './delegated-read-auth.ts';
import type {CommandBackend} from './memoir-client.ts';
import type {CommandContract,CommandInput} from './command-api.ts';
import type {RemoteReadRequest,RemoteReadPacket} from './remote-worker-api.ts';
import {remoteReadCommands} from './command-contract.ts';
import {systemDelivery,validSystemDelivery,type SystemDelivery,type SharedTeaching} from './system-delivery.ts';
import {validSharedTeaching} from './system-delivery.ts';
import {validContract} from './command-contract.ts';
import {validateReadingDiscovery,type ReadingDiscovery} from './delegated-discovery.ts';
import {validateRemotePreparation} from './remote-preparation.ts';
const text=(text:string)=>({type:'text' as const,text});
const handled=new Set(['task','publication','snapshot','before','source','sources','version','evidencePassages','revision','message','token','review','intentionalCitationRemovals','to']);
function argumentsFor(value:any,scope:string,key=''):any{
  if(Array.isArray(value))return value.map(v=>argumentsFor(v,scope,key));
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,argumentsFor(v,scope,k)]));
  if(handled.has(key)&&typeof value==='string'){
    if(value.startsWith(scope+'/'))return value.slice(scope.length+1);
    if(value.includes('/')||/^[a-z]-[a-z0-9]{6}$/.test(value))throw Error('remote_context_scope');
  }
  return value;
}
/** Preserve exact page bodies and every refusal field, without duplicating pages. */
export function frameDelegatedPacket(packet:RemoteReadPacket,request:RemoteReadRequest,name:string){
  if(!packet||packet.target!==request.target||packet.requestId!==request.requestId||!packet.result||typeof packet.result!=='object'||request.command==='read'&&Array.isArray(packet.result)||!Array.isArray(packet.teaching)||packet.teaching.length>1024||!packet.teaching.every(validSystemDelivery))throw Error('invalid_backend_response');
  if(packet.doors!==undefined&&!validDeliveredDoors(packet.doors))throw Error('invalid_backend_response');
  if(Buffer.byteLength(JSON.stringify(packet))>request.maxBytes)throw Error('invalid_backend_response');
  if(request.command==='preparation'&&!packet.result.error)validateRemotePreparation(packet.preparation,request,packet.result);
  else if(packet.preparation!==undefined)throw Error('invalid_backend_response');
  const pages:string[]=[],receipts:SystemDelivery[]=[];
  const visit=(p:any):any=>{
    if(!p||typeof p!=='object'||Array.isArray(p))throw Error('invalid_backend_response');
    if(p.deliveredPreparation!==undefined)throw Error('invalid_backend_response');
    const {markdown,...metadata}=p;
    if(p.status==='delivered'){
      if(typeof markdown!=='string'||typeof p.id!=='string'||typeof p.revision!=='string'||! /^[a-f0-9]{64}$/.test(p.revision))throw Error('invalid_backend_response');
      pages.push(markdown);if(p.id.startsWith('sys_'))receipts.push(systemDelivery(p.id,p.revision,markdown));
    }else if(markdown!==undefined)throw Error('invalid_backend_response');
    return metadata;
  };
  const pageRead=request.command==='read'&&request.arguments?.document!=='editorial-rules';
  if(!pageRead&&request.command==='read'&&(packet.doors?.length||packet.result.status==='delivered'))throw Error('invalid_backend_response');
  let metadata:any;
  if(pageRead)metadata=visit(packet.result);
  else metadata=packet.result;
  if(JSON.stringify(packet.teaching)!==JSON.stringify(receipts))throw Error('invalid_backend_response');
  const shown=remoteHandles(packet.result,packet.handles,request.handleScope,request.role!=='external',request.command.startsWith('source_'));
  const content=[text(`Memoir: ${name}.`),...pages.map(text)];
  // A page's transport metadata stays in the packet; refusal/recovery detail and
  // non-page results remain complete, including preparation delivered on error.
  if(!pageRead||metadata.error||metadata.status!=='delivered')content.push(text(JSON.stringify(present(shown,tableNames(packet.names),'',request.command.startsWith('source_')))));
  const result={...(metadata.error||metadata.status==='withheld'?{isError:true}:{}),content};
  if(Buffer.byteLength(JSON.stringify(result))>request.maxBytes)throw Error('remote_delivery_too_large');
  return {result,teaching:receipts};
}
/** One operation owns one deadline and at most one renewal at each authority. */
export interface ReadingOperation {deadline:number;renewed:Set<DelegatedReadAuthority>;}
export const readingOperation=(deadline:number):ReadingOperation=>({deadline,renewed:new Set()});
export interface DelegatedAuthoritySnapshot {version:1;key?:JWK;authorization?:DelegatedAuthorization;}
export interface DelegatedReaderSnapshot {version:1;pending?:Omit<RemoteReadRequest,'context'>&{context?:string};}
const object=(v:any)=>!!v&&typeof v==='object'&&!Array.isArray(v);
const fields=(v:any,allowed:string[])=>object(v)&&Object.keys(v).every(k=>allowed.includes(k));
const invalidState=()=>{throw Error('invalid_client_reading_state');};
export function validReadingKey(key:any):key is JWK {
  return fields(key,['kty','crv','x','y','d'])&&key.kty==='EC'&&key.crv==='P-256'&&['x','y','d'].every(k=>typeof key[k]==='string'&&/^[A-Za-z0-9_-]{43}$/.test(key[k]));
}
export function validateAuthoritySnapshot(value:unknown):DelegatedAuthoritySnapshot {
  const s=value as DelegatedAuthoritySnapshot,a=s?.authorization;
  if(!fields(s,['version','key','authorization'])||s.version!==1||s.key!==undefined&&!validReadingKey(s.key)||a!==undefined&&
    (!s.key||!fields(a,['token','context','expiresAt','role','target'])||typeof a.token!=='string'||!a.token||a.token.length>8192||typeof a.context!=='string'||! /^[a-zA-Z0-9-]{1,128}$/.test(a.context)||
      a.role!=='external'||typeof a.target!=='string'||!a.target||!Number.isSafeInteger(a.expiresAt)))invalidState();
  return structuredClone(s);
}
export function validateReaderSnapshot(value:unknown):DelegatedReaderSnapshot {
  const s=value as DelegatedReaderSnapshot,p=s?.pending;
  if(!fields(s,['version','pending'])||s.version!==1||p!==undefined&&
    (!fields(p,['contract','target','context','role','requestId','displayName','command','arguments','received','sharedTeaching','maxBytes','handleScope'])||!validContract(p.contract)||p.role!=='external'||
      !['target','requestId','displayName','handleScope'].every(k=>typeof (p as any)[k]==='string'&&!!(p as any)[k])||p.context!==undefined&&(typeof p.context!=='string'||!p.context)||
      !remoteReadCommands.has(p.command)||!object(p.arguments)||!Array.isArray(p.received)||!p.received.every(validSystemDelivery)||
      p.sharedTeaching!==undefined&&(!Array.isArray(p.sharedTeaching)||!p.sharedTeaching.every(validSharedTeaching))||p.maxBytes!==1024*1024))invalidState();
  return structuredClone(s);
}
export const delegatedReaderScope=(name:string,path:string,target:string)=>`${name}/${digest(JSON.stringify([path,target])).slice(0,16)}`;
/** The private holder belongs to a lineage; cohost selections have separate readers. */
export class DelegatedReadAuthority {
  private holder:{key?:JWK};private authorization?:DelegatedAuthorization;
  route:DelegatedRouteDescriptor;
  private issuer:CommandBackend|DelegatedReadAuthority;private issuerContext:string;private now:()=>number;
  private checkpoint:()=>void;
  constructor(route:DelegatedRouteDescriptor,issuer:CommandBackend|DelegatedReadAuthority,issuerContext:string,now:()=>number,snapshot?:DelegatedAuthoritySnapshot,checkpoint:()=>void=()=>{}){
    this.issuer=issuer;this.issuerContext=issuerContext;this.now=now;
    this.route=structuredClone(route);commandEndpoint(route.endpoint);
    this.holder=issuer instanceof DelegatedReadAuthority?issuer.holder:{};
    this.checkpoint=checkpoint;
    if(snapshot){const saved=validateAuthoritySnapshot(snapshot);
      if(saved.authorization&&saved.authorization.target!==route.target)invalidState();
      if(this.holder.key&&saved.key&&JSON.stringify(this.holder.key)!==JSON.stringify(saved.key))invalidState();
      this.holder.key??=saved.key;this.authorization=saved.authorization;
    }
  }
  /** A newer authenticated address for this same route identity. Passes name
   * the memoir, so saved authority stays valid; only the called URL changes. */
  readdress(route:DelegatedRouteDescriptor){
    if(['issuer','target','grant','name'].some(k=>(route as any)[k]!==(this.route as any)[k]))throw Error('connection_identity');
    commandEndpoint(route.endpoint);this.route=structuredClone(route);
  }
  snapshot():DelegatedAuthoritySnapshot {return structuredClone({version:1,...(this.holder.key?{key:this.holder.key}:{}),...(this.authorization?{authorization:this.authorization}:{})});}
  private async key(op:ReadingOperation){
    if(!this.holder.key){this.holder.key=await beforeDeadline(op.deadline,async()=>exportJWK((await generateKeyPair('ES256',{extractable:true})).privateKey));this.checkpoint();}
    return this.holder.key;
  }
  async permission(op:ReadingOperation,force=false):Promise<DelegatedAuthorization>{
    if(this.authorization&&!force&&this.now()<this.authorization.expiresAt)return this.authorization;
    if(this.authorization){if(op.renewed.has(this))throw Error('delegated_expired');op.renewed.add(this);}
    const key=await this.key(op);
    let auth:DelegatedAuthorization,parent:DelegatedAuthorization|undefined;
    const request={issuer:this.route.issuer,target:this.route.target,grant:this.route.grant,context:this.issuerContext};
    if(this.issuer instanceof DelegatedReadAuthority){
      parent=await this.issuer.permission(op);
      auth=await this.issuer.issue({...request,context:parent.context},op);
      parent=await this.issuer.permission(op);
    }else{
      if(!this.issuer.authorize)throw Error('connection_unavailable');
      this.checkpoint();
      auth=await beforeDeadline(op.deadline,signal=>(this.issuer as CommandBackend).authorize!(request,key,this.now(),signal));
    }
    if(!auth||typeof auth.token!=='string'||!auth.token||auth.token.length>8192||typeof auth.context!=='string'||! /^[a-zA-Z0-9-]{1,128}$/.test(auth.context)||auth.target!==this.route.target||auth.role!=='external'||!Number.isSafeInteger(auth.expiresAt)||auth.expiresAt<=this.now()||parent&&auth.expiresAt>parent.expiresAt||this.authorization&&auth.context!==this.authorization.context)throw Error('invalid_backend_response');
    this.authorization=structuredClone(auth);this.checkpoint();return this.authorization;
  }
  private async exchange(operation:string,args:Record<string,unknown>,op:ReadingOperation):Promise<any>{
    const attempt=async()=>{
      const auth=await this.permission(op),key=await this.key(op);
      return beforeDeadline(op.deadline,async signal=>{
        const body={operation,...args},proof=await signDelegatedProof(key,auth.token,this.route.endpoint,body,this.now());
        if(signal.aborted)throw new ConnectionTimeout();
        this.checkpoint();
        if(performance.now()>=op.deadline)throw new ConnectionTimeout();
        return commandHttp(this.route.endpoint,auth.token,body,signal,proof,this.route.placement);
      });
    };
    try{return await attempt();}catch(error){
      if(!(error instanceof Error)||error.message!=='delegated_expired'||op.renewed.has(this))throw error;
      await this.permission(op,true);return attempt();
    }
  }
  private async issue(request:AuthorizationRequest,op:ReadingOperation):Promise<DelegatedAuthorization>{return this.exchange('delegated_authorize',request as unknown as Record<string,unknown>,op);}
  async discover(target:string,contract:CommandContract,op:ReadingOperation):Promise<ReadingDiscovery>{
    const auth=await this.permission(op),request={contract,context:auth.context,target};
    const result=await this.exchange('delegated_discover',request,op);
    return validateReadingDiscovery(result,request,this.route.target);
  }
  read(request:RemoteReadRequest,op:ReadingOperation):Promise<RemoteReadPacket>{return this.exchange('delegated_read',request as unknown as Record<string,unknown>,op);}
}
export class DelegatedReadClient {
  private pending?:Omit<RemoteReadRequest,'context'>&{context?:string};
  readonly scope:string;
  readonly authority:DelegatedReadAuthority;readonly target:string;readonly name:string;
  private checkpoint:()=>void;
  constructor(authority:DelegatedReadAuthority,target:string,name:string,path:string,snapshot?:DelegatedReaderSnapshot,checkpoint:()=>void=()=>{}){
    this.authority=authority;this.target=target;this.name=name;
    this.scope=delegatedReaderScope(authority.route.name,path,target);
    this.checkpoint=checkpoint;
    if(snapshot){this.pending=validateReaderSnapshot(snapshot).pending;
      if(this.pending&&(this.pending.target!==target||this.pending.displayName!==name||this.pending.handleScope!==this.scope))invalidState();
    }
  }
  snapshot():DelegatedReaderSnapshot {return structuredClone({version:1,...(this.pending?{pending:this.pending}:{})});}
  async command(input:CommandInput,contract:CommandContract,received:SystemDelivery[],op:ReadingOperation,sharedTeaching?:SharedTeaching[]){
    const interrupted=this.pending;
    if(!this.pending){
      if(!remoteReadCommands.has(input.command))throw Error('remote_read_only');
      const {memoir,...args}=input.arguments??{};
      refuseIdArguments(args,{page:()=>undefined,memoir:()=>undefined});
      this.pending=structuredClone({contract,target:this.target,displayName:this.name,role:'external',requestId:randomUUID(),
        command:input.command,arguments:argumentsFor(args,this.scope),received,...(sharedTeaching?{sharedTeaching}:{}),maxBytes:1024*1024,handleScope:this.scope});
      this.checkpoint();
    }
    const auth=await this.authority.permission(op);
    if(this.pending.context&&this.pending.context!==auth.context)throw Error('delegated_context');
    this.pending.context=auth.context;
    this.checkpoint();
    const request=this.pending as RemoteReadRequest,packet=await this.authority.read(request,op);
    const framed=frameDelegatedPacket(packet,request,this.name);
    this.pending=undefined;
    // The parent commits the cleared request with its complete host output.
    // Until then the durable pending input remains safe to retry after a crash.
    if(interrupted)framed.result.content.push(text(`Retried the earlier ${request.command} against current ${this.name} contents. The newly requested operation has not run; read this result before deciding what to do next.`));
    return {...framed,packet};
  }
}
