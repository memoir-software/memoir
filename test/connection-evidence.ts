/** Opt-in evidence for the three fictional connected-reading fixtures only. */
import {appendFileSync,chmodSync,copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,isAbsolute,join,relative,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import type {Engine} from '../src/engine/core.ts';
import {durableFile} from '../src/durable-files.ts';
import {RemoteWorkerReads} from '../src/remote-worker-client.ts';
import {WorkerReadingAuthority} from '../src/worker-reading-authority.ts';

let active:ConnectionEvidence|undefined;
const within=(parent:string,path:string)=>{const part=relative(parent,path);return part===''||part!=='..'&&!part.startsWith('../')&&!isAbsolute(part);};
function errorEvidence(error:unknown,seen=new Set<unknown>()):unknown {
  if(!error||typeof error!=='object')return error;
  if(seen.has(error))return '[circular cause]';seen.add(error);
  try{
    const e=error as Error&{code?:unknown;cause?:unknown};
    return {name:e.name,message:e.message,stack:e.stack,...(e.code!==undefined?{code:e.code}:{}),...(e.cause!==undefined?{cause:errorEvidence(e.cause,seen)}:{})};
  }catch{return {diagnostic:'Error properties could not be inspected'};}
}

export class ConnectionEvidence {
  readonly root:string;
  readonly enabled:boolean;
  private events:string[]=[];
  private restores:(()=>void)[]=[];
  private sequence=0;
  private flushed=false;
  private databases=new Set<string>();
  constructor(prefix:string){
    const supplied=process.env.MEMOIR_CONNECTION_EVIDENCE_DIR;
    this.enabled=!!supplied;
    let parent=tmpdir();
    if(supplied){
      if(!isAbsolute(supplied))throw Error('MEMOIR_CONNECTION_EVIDENCE_DIR must be an existing absolute external directory');
      parent=realpathSync(supplied);
      const temporary=realpathSync(tmpdir());
      if(!statSync(parent).isDirectory()||within(temporary,parent)||within(resolve('.'),parent))
        throw Error('MEMOIR_CONNECTION_EVIDENCE_DIR must be outside the runner temporary directory and checkout');
    }
    this.root=realpathSync(mkdtempSync(join(parent,prefix)));
    if(this.enabled){chmodSync(this.root,0o700);this.record('fixture.created',{root:this.root,pid:process.pid});}
  }
  record(event:string,detail:unknown={}){
    if(!this.enabled)return;
    try{
      const line=JSON.stringify({sequence:++this.sequence,at:new Date().toISOString(),monotonicMs:performance.now(),event,detail})+'\n';
      if(this.flushed)appendFileSync(join(this.root,'connection-trace.jsonl'),line,{mode:0o600});else this.events.push(line);
    }catch(error){console.error('connection evidence recording failed:',errorEvidence(error));}
  }
  span<T>(event:string,detail:unknown,operation:()=>Promise<T>,resultEvidence:(result:T)=>unknown=result=>result):Promise<T>{
    if(!this.enabled)return operation();
    const started=performance.now(),span=++this.sequence;this.record(event+'.start',{span,...detail as object});
    try{return operation().then(result=>{
      let observed:unknown;try{observed=resultEvidence(result);}catch(error){this.record('diagnostic.result-error',{error:errorEvidence(error)});}
      this.record(event+'.result',{span,elapsedMs:performance.now()-started,result:observed});return result;
    },error=>{
      this.record(event+'.error',{span,elapsedMs:performance.now()-started,error:errorEvidence(error)});throw error;
    });}catch(error){this.record(event+'.error',{span,elapsedMs:performance.now()-started,error:errorEvidence(error)});throw error;}
  }
  /** Install only after fixture setup. Node runs these top-level tests serially. */
  observe(engines:Engine[],options:{terminalDurable?:boolean}={}){
    if(!this.enabled)return;
    if(active)throw Error('Overlapping connection evidence fixtures are unsupported');
    active=this;this.databases=new Set(engines.map(e=>e.databasePath));
    this.restores.push(()=>{active=undefined;});
    // Only the unit fixture opts in. After the harness closes, the runner puts
    // its released-owner terminal row immediately before deleting its file.
    if(options.terminalDurable)for(const e of engines){
      const own=Object.getOwnPropertyDescriptor(e.store,'put'),original=e.store.put,evidence=this,current=new Set<string>(),captured=new Set<string>();
      e.store.put=function(record){
        const result=original.call(this,record);
        try{
          if(record.kind==='runner'&&(record.data as any).durable){
            const data=record.data as any;
            if(data.owner?.pid===process.pid)current.add(record.id);
            if(current.has(record.id)&&!captured.has(record.id)&&data.owner===null&&['fault','failed','stopped'].includes(record.state)){
              captured.add(record.id);evidence.captureDurable(e,record.id,record.parent,record.state);
            }
          }
        }catch(error){evidence.record('durable.capture.error',{run:record.id,error:errorEvidence(error)});console.error('connection durable capture failed:',errorEvidence(error));}
        return result;
      };
      this.restores.push(()=>{if(own)Object.defineProperty(e.store,'put',own);else delete (e.store as any).put;});
    }
    const patch=(prototype:any,name:string,event:string,describe:(receiver:any,args:any[])=>unknown)=>{
      const descriptor=Object.getOwnPropertyDescriptor(prototype,name)!,original=descriptor.value,evidence=this;
      Object.defineProperty(prototype,name,{...descriptor,value:function(...args:any[]){
        let detail:unknown;try{detail=describe(this,args);}catch(error){evidence.record('diagnostic.description-error',{error:errorEvidence(error)});}
        return evidence.span(event,detail,()=>original.apply(this,args));
      }});
      this.restores.push(()=>Object.defineProperty(prototype,name,descriptor));
    };
    patch(RemoteWorkerReads.prototype,'call','worker.remote',(_self,args)=>({command:args[1],arguments:args[2],call:args[3],deadline:args[5]}));
    patch(WorkerReadingAuthority.prototype,'permission','authority.permission',(self,args)=>({depth:args[0],force:args[1],deadline:self.op.deadline,path:self.route.path}));
    patch(WorkerReadingAuthority.prototype,'exchange','authority.exchange',(self,args)=>({operation:args[0],arguments:args[1],depth:args[2],deadline:self.op.deadline,path:self.route.path}));
    const originalFetch=globalThis.fetch,evidence=this;
    globalThis.fetch=function(...args){
      const request=++evidence.sequence;
      return evidence.span('http.fetch',{request,url:String(args[0]),body:args[1]?.body},async()=>{
        const response=await originalFetch(...args);
        evidence.record('http.headers',{request,status:response.status});
        const body=response.body;
        if(body)try{
          const original=body.getReader;
          // Observe the same reader; never clone, tee or consume ahead of callers.
          Object.defineProperty(body,'getReader',{configurable:true,value:function(...readerArgs:any[]){
            const reader=(original as any).apply(this,readerArgs),read=reader.read;
            try{reader.read=function(...readArgs:any[]){return evidence.span('http.body.read',{request},()=>read.apply(this,readArgs).then((part:any)=>{
                evidence.record(part.done?'http.body.end':'http.body.chunk',{request,bytes:part.value?.byteLength??0});return part;
              }),(part:any)=>({done:part.done,bytes:part.value?.byteLength??0}));};
            }catch(error){evidence.record('diagnostic.reader-observer-error',{request,error:errorEvidence(error)});}
            return reader;
          }});
        }catch(error){evidence.record('diagnostic.body-observer-error',{request,error:errorEvidence(error)});}
        // The response itself is returned unchanged and is not serialized.
        return response;
      },response=>({status:response.status}));
    };
    this.restores.push(()=>{globalThis.fetch=originalFetch;});
  }
  private captureDurable(e:Engine,run:string,task:string,state:string){
    const current=realpathSync(dirname(e.databasePath));
    if(!within(this.root,current))throw Error('Durable diagnostic source is outside this current fictional fixture');
    // The row's stored durable.file is historical provenance, never authority.
    const file=durableFile(join(current,'durable'),run);
    if(!existsSync(file))throw Error('Current terminal durable file is absent before native cleanup');
    const parent=join(this.root,'captured-durable');mkdirSync(parent,{recursive:true,mode:0o700});
    const destination=mkdtempSync(join(parent,run+'-')),family=[];
    for(const suffix of ['','-wal','-shm','-journal'])if(existsSync(file+suffix)){
      const source=file+suffix,target=join(destination,run+'.sqlite'+suffix),bytes=readFileSync(source);
      copyFileSync(source,target);chmodSync(target,0o600);
      const copied=readFileSync(target);if(!bytes.equals(copied))throw Error('Closed durable diagnostic copy differs');
      family.push({suffix,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});
    }
    const manifest={stage:'terminal-released-owner-put-before-native-remove',run,task,state,currentDatabase:e.databasePath,source:file,destination,family};
    writeFileSync(join(destination,'capture.json'),JSON.stringify(manifest,null,2)+'\n',{mode:0o600});
    this.record('durable.captured',manifest);
  }
  /** Call before engine/server teardown. The original root survives orderly close;
   * it is diagnostic state, not a point-in-time snapshot or restoration package. */
  beforeClose(){
    if(!this.enabled)return;
    this.record('fixture.before-close',{root:this.root});
    for(const restore of this.restores.reverse())try{restore();}catch(error){console.error('connection evidence restoration failed:',errorEvidence(error));}this.restores=[];
    try{appendFileSync(join(this.root,'connection-trace.jsonl'),this.events.join(''),{mode:0o600});this.events=[];this.flushed=true;}
    catch(error){console.error('connection evidence flush failed:',errorEvidence(error));}
    console.error('Retained fictional connection evidence:',this.root);
  }
  cleanup(){
    if(this.enabled)this.record('fixture.closed',{root:this.root});
    else rmSync(this.root,{recursive:true,force:true});
  }
  owns(e:Engine){return this.databases.has(e.databasePath);}
}

/** Capture the actual helper tool result/error, including local preparation. */
export function connectionTool<T>(e:Engine,name:string,args:unknown,operation:()=>Promise<T>):Promise<T>{
  const evidence=active?.owns(e)?active:undefined;return evidence?evidence.span('actor.tool',{name,arguments:args},operation):operation();
}
