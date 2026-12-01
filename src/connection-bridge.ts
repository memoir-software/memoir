/** One client connection to this server: one account credential under the
 * client's name for its memoir, serving every AI context that client opens.
 * Names, startup and routing follow the connection; the engine checks access. */
import {withSystemDeliveries} from './system-delivery.ts';
import {Type} from 'typebox';
import {Check} from 'typebox/value';
import {Engine} from './engine/core.ts';
import {MemoryBridge,pageHeadroom,handleMemoirCommands,memoirHandle,ownerNotice} from './memory-bridge.ts';
import {startupPresentation,type StartupPresentation} from './startup-presentation.ts';
import {startupPagesSchema,validStartupPages,type StartupPage} from './startup-pages.ts';
import {currentArguments} from './argument-names.ts';
import {resolveArguments} from './handles.ts';
import {recordUnexpectedFailure,unavailableMessage,memoirAvailability} from './availability.ts';
import {onboardingNotice} from './onboarding-notice.ts';
import {inboxStatus} from './inbox.ts';
import {MemoirError,fail,digest} from './store.ts';
import {createHash} from 'node:crypto';
import {refusalFields} from './refusals.ts';
import {freeName} from './memoir-names.ts';

export interface BridgeConnection {name:string;credential:string;testMode?:boolean;}
/** Stored with each context's issued names; `connection` is always this connection's name. */
type Route={connection:string;localName:string;memoir:string};
interface Context {startup?:unknown;namespace:Map<string,Route>;}

const logged=new WeakSet<object>();
/** One line for the operator per error Memoir does not recognize, which the
 * AI sees only as unexpected_error (#809): the command and the error's kind,
 * never arguments or page text. A SyntaxError's message quotes its input. */
function logUnexpected(command:string,error:unknown){
  if(error&&typeof error==='object'){if(logged.has(error))return;logged.add(error);}
  const e=error as {name?:string;code?:string;errcode?:number;message?:string;stack?:string};
  console.error(JSON.stringify({reader:'unexpected_error',command,name:e?.name,code:e?.code,errcode:e?.errcode,
    message:e instanceof SyntaxError?undefined:e?.message,at:e?.stack?.split('\n').slice(1,4).map(line=>line.trim().replace(/(?:file:\/\/)?\/\S*?\/src\//,''))}));
}
/** The key a bridge signs its context labels with: the connection's name and
 * credential, so it changes when either does. Retained labels and legacy host
 * custody depend on this exact derivation. */
export function connectionIdentityKey(connection:{name:string;credential:string}){
  return createHash('sha256').update(JSON.stringify([[connection.name,connection.credential]])).digest('hex');
}
export class ConnectionBridge {
  private readonly bridge:MemoryBridge;
  private readonly contexts=new Map<string,Context>();
  private readonly engine:Engine;
  private readonly identityKey:string;
  readonly name:string;
  private readonly testMode:boolean;
  private readonly maxReaders:number;
  constructor(engine:Engine,connection:BridgeConnection,maxReaders=128){
    if(!/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(connection.name)||connection.name==='system'||!connection.credential)fail('invalid_configuration');
    this.engine=engine;this.name=connection.name;this.testMode=!!connection.testMode;this.maxReaders=maxReaders;
    this.identityKey=connectionIdentityKey(connection);
    this.bridge=new MemoryBridge(engine,connection.credential,connection.testMode,maxReaders,connection.name);
  }
  hostMemoirNames(context:string){return [...this.state(context).namespace.keys()].filter(name=>name!=='system');}
  hostMemoirIdentities(context:string){return [...this.state(context).namespace].filter(([name])=>name!=='system').map(([name,r])=>({name,memoir:r.memoir}));}
  private state(context:string){
    let state=this.contexts.get(context);
    if(!state){
      if(this.contexts.size>=this.maxReaders)fail('reader_capacity','This connection serves too many contexts. Restart the host session; existing effects are retained.');
      const namespace=new Map<string,Route>();
      try{const identity=this.bridge.hostMemoirIdentity();namespace.set(this.name,{connection:this.name,localName:this.name,memoir:identity.memoir});}catch{}
      // Names this context was already issued keep their memoirs after a server restart.
      for(const [name,route] of this.engine.store.latestEffect<{names:[string,Route][]}>(this.namesActor(context))?.names??[])namespace.set(name,route);
      state={namespace};this.contexts.set(context,state);
    }
    return state;
  }
  private reader(context:string){return this.bridge.hostReader(context);}
  private namesActor(context:string){return `names:${digest(`${this.identityKey}\0${context}`)}`;}
  /** Names the memoirs this connection reaches in the context. A name keeps
   * its memoir for the context's life (#742); the context's names are kept
   * with it, so a rebuilt bridge reissues the same ones. */
  private discover(context:string) {
    const state=this.state(context),before=state.namespace.size;
    for(const binding of this.bridge.hostMemoirBindings(context)){
      if([...state.namespace.values()].some(r=>r.localName===binding.name&&r.memoir===binding.memoir))continue;
      if(state.namespace.get(binding.name)?.memoir===binding.memoir)continue;
      state.namespace.set(freeName(name=>state.namespace.has(name),this.name,binding.name),{connection:this.name,localName:binding.name,memoir:binding.memoir});
    }
    if(!state.namespace.has('system'))state.namespace.set('system',{connection:this.name,localName:'system',memoir:'system'});
    if(state.namespace.size===before)return;
    const names=[...state.namespace];
    this.engine.store.effect(this.namesActor(context),digest(JSON.stringify(names)),'names',()=>({names,context}));
  }
  private memoirTarget(reference:string,context:string) {
    // After a server restart this bridge is new: rediscover door-reached
    // memoirs from the context's existing session before refusing a name.
    if(!this.state(context).namespace.has(reference))try{this.reader(context);this.discover(context);}catch{}
    const target=this.state(context).namespace.get(reference);
    if(!target)fail('memoir_unavailable','Use a memoir name supplied by startup or an authorized cross-memoir door.');
    return target;
  }
  /** A retained name reserves one identity even when that memoir is removed.
   * Never let a rebuilt downstream namespace give the old spelling a new ID. */
  private assertRoute(route:Route,context:string) {
    const memoir=this.engine.store.get(route.memoir);
    if(memoir?.kind!=='memoir'||memoir.state!=='active')fail('unavailable');
    const binding=this.bridge.hostMemoirBindings(context).find(x=>x.name===route.localName);
    if(binding?.memoir!==route.memoir)fail('unavailable');
  }
  /** A command without memoir goes to the memoir that holds its handle (#304);
   * the bridge still checks access. */
  private handleTarget(handle:unknown,context:string) {
    if(typeof handle!=='string')fail('invalid_arguments');
    const record=this.engine.store.get(handle);if(!record)fail('unavailable');
    const routes=()=>[...this.state(context).namespace].filter(([,r])=>r.memoir===record.memoir);
    if(!routes().length)try{this.reader(context);this.discover(context);}catch{}
    const found=routes(),[,route]=found.find(([name])=>name===this.name)??found[0]??[];
    if(!route)fail('unavailable');
    return route;
  }
  /** Display names: a memoir's configured connection name wins over any door
   * name that also reaches it (#117); every name in the namespace still routes. */
  private labels(context:string) {
    const entries=[...this.state(context).namespace];
    const labels:Record<string,string>={system:'system'};
    for(const [name,route] of [...entries.filter(([name])=>name===this.name),...entries])labels[route.memoir]??=name;
    return labels;
  }
  list(){
    return [
      {name:'startup',description:`Deliver common system teaching and the index of ${this.name}. Pass pages to select ordered {memoir,page} pairs for this call, or indexes:false to defer ordinary pages.`,inputSchema:Type.Object({indexes:Type.Optional(Type.Boolean()),pages:Type.Optional(startupPagesSchema)},{additionalProperties:false}),_meta:{'anthropic/maxResultSizeChars':pageHeadroom}},
      ...this.bridge.list().filter(t=>t.name!=='startup'),
    ];
  }
  private failure(error:unknown,command:string){
    if(error instanceof MemoirError&&['unavailable','unavailable_preparation'].includes(error.code))
      return {error:error.code,message:'The selected memoir or required preparation is unavailable under current access. Check its configured authentication and information-access bindings. No other memoir was tried.'};
    if(error instanceof MemoirError)return refusalFields(error.code,error.message);
    logUnexpected(command,error);recordUnexpectedFailure(this.engine.store,'reader',this.engine.now());
    return {error:'memoir_unavailable',message:unavailableMessage};
  }
  private prepare(context:string,page:string,pages:any[]){
    const reader=this.reader(context);this.discover(context);
    const plan=this.engine.preparationStatus(reader.token,page);
    // A read target the entry's preparation just delivered is not repeated (#537).
    for(const item of plan)if(!item.delivered){
      if(item.id.startsWith('sys_')&&this.engine.sharedSystemBoundary(this.engine.session(reader.token)))fail('system_preparation',{missing:[{id:item.id}],nextRead:{operation:'read',arguments:{page:item.id}}});
      const destination=this.engine.contexts.hostExternalReadTarget(reader.token,item.id);
      const result=this.bridge.hostReadPage(context,item.id,this.labels(context));
      if(result.status!=='delivered')fail('preparation_changed','Preparation changed while loading. Retry after reading the pages already delivered in this result.');
      pages.push({...destination,...result,connection:this.name,startupRead:this.engine.contexts.hostPageReference(reader.token,item.id,this.labels(context))});
    }
  }
  private packet(result:any,pages:any[],isError=false){
    // This entire MCP content is model-facing. Routing, revisions and credit
    // remain in the engine/host; no parallel structuredContent duplicates them.
    if(result.error&&!pages.length)return {isError:true,content:[{type:'text' as const,text:JSON.stringify(result)}]};
    const lines:string[]=[],selections:StartupPresentation['selections']=[];
    if(result.selections){
      lines.push(result.status==='partial'?'Startup partially complete.':'Startup complete.');
      if(result.deferred)lines.push('Indexes deferred: read each destination’s own index before contributing there.');
      if(result.testMode)lines.push('Development test mode is on. Follow → [[system:testing]], including the final reflection.');
      for(const selection of result.selections){const line=selection.status==='prepared'
        ?`Memoir: ${selection.name}.${selection.owner?` ${ownerNotice(selection.name)}`:''}`
        :`Could not open ${selection.memoir??selection.connection}: ${selection.message??selection.error}.`;
        const notices=[selection.inbox,selection.onboarding,selection.availability?.message].filter((s):s is string=>typeof s==='string'&&!!s);
        lines.push(line,...notices);selections.push({name:selection.name??selection.memoir??selection.connection,text:line,notices,failed:selection.status!=='prepared',deferred:!!result.deferred&&selection.status==='prepared'});
      }
    }else if(result.error)lines.push(`${result.error}: ${result.message}`);
    else if(!pages.length)lines.push('Preparation is current.');
    if(!result.selections)return withSystemDeliveries({...(isError?{isError:true}:{}),content:[{type:'text' as const,text:[...lines,...pages.map(p=>p.markdown)].join('\n\n')}]},pages);
    const content=[{type:'text' as const,text:lines.join('\n\n')}];
    if(pages.length)content.push({type:'text',text:[...(result.selections?['Memoir supplies required instructions first, then required memoir pages, with dependencies before dependents.']:[]),...pages.map(p=>result.selections?`Startup read: read(${JSON.stringify(p.startupRead)})\n\n${p.markdown}`:p.markdown)].join('\n\n')});
    return withSystemDeliveries({...(isError?{isError:true}:{}),content,...(result.selections?{[startupPresentation]:{announcement:0,selections,testing:!!result.testMode,partial:result.status==='partial'} satisfies StartupPresentation}:{})},pages);
  }
  hostStartupPage(context:string,ref:StartupPage){
    if(ref.memoir!==this.name)fail('invalid_arguments');
    return this.bridge.hostInstalledPage(context,ref.page,this.labels(context));
  }
  private startup(context:string,state:Context,pages:any[],deferred:boolean,targets?:StartupPage[]){
    const testMode=this.testMode,name=this.name;
    try{
      const r=this.reader(context);
      for(const target of [r.entry,...(testMode||this.engine.teachingTest(r.token)?['sys_testing']:[])])this.prepare(context,target,pages);
    }catch(error){
      state.startup={status:'partial',testMode,system:{status:'failed',...this.failure(error,'startup')},selections:[{connection:name,status:'failed',...this.failure(error,'startup')}]};
      return this.packet(state.startup,pages);
    }
    let selection:any;
    try{
      const reader=this.reader(context);
      if(targets){
        for(const ref of targets){
          const page=this.hostStartupPage(context,ref);
          this.prepare(context,page,pages);
        }
      }else if(!deferred)this.prepare(context,reader.index,pages);
      const waiting=inboxStatus(this.engine.inbox(reader.token),deferred);
      selection={memoir:name,name,status:'prepared',...(memoirAvailability(this.engine.store,reader.memoir)?{availability:memoirAvailability(this.engine.store,reader.memoir)}:{}),owner:this.bridge.hostOwnerConnection(),...(waiting?{inbox:waiting}:{})};
      const onboarding=selection.owner?onboardingNotice(this.engine.store,reader.memoir,this.engine.now()):undefined;if(onboarding)selection.onboarding=onboarding;
    }catch(error){selection={connection:name,status:'failed',...this.failure(error,'startup')};}
    state.startup={status:selection.status==='failed'?'partial':'prepared',testMode,selections:[selection],...(deferred?{deferred}:{})};
    return this.packet(state.startup,pages);
  }
  private startupActor(context:string){return `startup:${digest(`${this.identityKey}\0${context}`)}`;}
  /** This context's latest startup outcome; after a server restart its receipt
   * still holds it, as the context's reading survives (#222). */
  private startupOutcome(context:string,state:Context){
    const actor=this.startupActor(context);
    return state.startup??=this.engine.store.latestEffect<{startup:unknown}>(actor)?.startup??
      (this.engine.store.db.prepare("SELECT 1 FROM records WHERE kind='effect-tombstone' AND actor=? LIMIT 1").get(actor)?{status:'retired'}:undefined);
  }
  /** Local startup has no asynchronous operation. Canonical command delivery
   * encloses this same branch and its complete response in one transaction. */
  callStartup(input:unknown,context:string,key:string):any {
    const pages:any[]=[];
    try{
      const tool=this.list().find(t=>t.name==='startup'),current=currentArguments('startup',input);
      if(!tool||!Check(tool.inputSchema,current))fail('invalid_arguments');
      const args=resolveArguments(this.engine.store,current),state=this.state(context);
      // As in MemoryBridge: a resent startup delivers the receipt's pages again.
      let packet:any;
      const targets:StartupPage[]|undefined=args.pages;
      if(targets!==undefined){
        if(args.indexes!==undefined||!validStartupPages(targets)||targets.some(ref=>ref.memoir!==this.name))fail('invalid_arguments');
        this.bridge.hostRefuseIds(context,'startup',args);
      }
      const deferred=args.indexes===false||targets?.length===0;
      // The effect input keeps its earlier shape, so a retried key still matches.
      const receipt=this.engine.store.effect(this.startupActor(context),key,['startup',[this.name],...(deferred?['indexes deferred']:[]),...(targets?[targets]:[])],()=>{
        packet=this.startup(context,state,pages,deferred,targets);
        return {startup:state.startup,pages:pages.map(p=>({connection:p.connection,page:p.page}))};
      });
      if(packet)return packet;
      state.startup=receipt.startup;
      for(const p of receipt.pages){
        const result=this.bridge.hostReadPage(context,p.page,this.labels(context));
        if(result.status==='delivered'){const reader=this.reader(context);pages.push({...result,startupRead:this.engine.contexts.hostPageReference(reader.token,p.page,this.labels(context))});}
      }
      return this.packet(state.startup,pages);
    }catch(error){return this.packet(this.failure(error,'startup'),pages,true);}
  }
  async callAsync(name:string,input:unknown,context:string,key:string):Promise<any>{
    if(name==='startup')return this.callStartup(input,context,key);
    return this.route(name,input,context,(args,labels)=>this.bridge.callAsync(name,args,context,key,labels));
  }
  /** A local command other than wait and find has no asynchronous operation.
   * Canonical command delivery encloses a protected one and its complete
   * response in one transaction, as it does for startup. */
  callSync(name:string,input:unknown,context:string,key:string):any {
    if(name==='startup')return this.callStartup(input,context,key);
    return this.route(name,input,context,(args,labels)=>this.bridge.call(name,args,context,key,labels));
  }
  private route<T>(name:string,input:unknown,context:string,invoke:(args:any,labels:Record<string,string>)=>T):T {
    const pages:any[]=[];
    let routed=false;
    const failed=(error:unknown)=>this.packet(error instanceof MemoirError&&routed
      ?this.bridge.hostFailure(context,error,this.labels(context)):this.failure(error,name),pages,true);
    try{
      const tool=this.list().find(t=>t.name===name),current=currentArguments(name,input);
      if(!tool||!Check(tool.inputSchema,current))fail('invalid_arguments');
      const args=resolveArguments(this.engine.store,current);
      const state=this.state(context);
      const route=args.memoir===undefined&&Object.hasOwn(handleMemoirCommands,name)?this.handleTarget(memoirHandle(name,args),context):this.memoirTarget(args.memoir,context);
      routed=true;
      this.reader(context);
      this.assertRoute(route,context);
      const {memoir:_,...rest}=args;
      const finish=(result:any)=>{
        if(['read','read_with_preparation'].includes(name))this.discover(context);
        if(!result.isError&&name==='status'){
          const data=JSON.parse(result.content[0].text);result.content[0].text=JSON.stringify({...data,memoir:args.memoir,startup:{status:(this.startupOutcome(context,state) as any)?.status??'not_started',memoirs:[this.name]}});
        }
        return result;
      };
      const result=invoke({...rest,memoir:route.localName},this.labels(context));
      return (result instanceof Promise?result.then(finish).catch(failed):finish(result)) as T;
    }catch(error){return failed(error) as T;}
  }
}
