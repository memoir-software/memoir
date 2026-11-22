/** Retire delivered legacy transport under exact, separate private custody.
 * Opaque outputs are retained testimony, not semantically replay-validated data. */
import {inspectLegacyRuntimeCustody,type LegacyRuntimeSelection,type LegacyRuntimeDisposition} from './legacy-runtime-custody.ts';
import {inspectLegacyAdministration,type LegacyAdministrationSelection} from './legacy-administration-custody.ts';
import {DatabaseSync} from 'node:sqlite';
import {readPrivateConfiguration} from './private-configuration.ts';
import {join} from 'node:path';
import {inspectInstallationCapture} from './installation-capture.ts';
import {openLegacyConversionSnapshot} from './legacy-conversion.ts';
import {storedRow,resolveJson} from './content.ts';
import {digest,fail,type RecordRow} from './store.ts';
import {fields,validateRemovalRow} from './removal-shapes.ts';
import {compatibleLegacy as compatible} from './legacy-command-contract.ts';
import {validSystemDelivery} from './system-delivery.ts';
import {commandEndpoint} from './command-http.ts';
import {ClientReadingRoutes} from './client-reading-routes.ts';
import {fileDigest} from './snapshot-files.ts';
import {validateClientConfiguration} from './client-config.ts';
import {connectionIdentityKey} from './connection-bridge.ts';
import {clientCallKey,clientPendingKey} from './command-delivery.ts';
import {contextIdShape} from './context-id.ts';

interface Artifact {root:string;path:string;}
export interface LegacyHostCustodyRequest {
  format:'memoir-legacy-host-custody-1';captureChecksum:string;backend:Artifact;
  administration?:LegacyAdministrationSelection;runtime?:LegacyRuntimeSelection;
  clients:{configuration:Artifact;state:Artifact;namespace:{kind:'configured';bundle?:number}|{kind:'programmatic';scope:string};reviewedBy:string;rationale:string}[];
}
export interface VerifiedLegacyHostCustody {readonly digest:string;}
export interface LegacyHostDisposition {
  runtime?:LegacyRuntimeDisposition;records:Set<string>;receipts:Set<string>;tombstones:Map<string,RecordRow>;administrativeOwners:Map<string,string>;
  summary:{format:'memoir-legacy-host-disposition-1';captureChecksum:string;selectionDigest:string;backendSnapshotSha256:string;records:number;receipts:number;spentRequests:number;queuedAcknowledgments:number;administration?:{creations:number;access:number};historyValidation:'exact-private-custody-not-semantic-replay';namespaceBindings:{state:Artifact;scope:string;kind:'configured'|'programmatic'}[]};
}
interface Retained {capture:string;request:LegacyHostCustodyRequest;disposition:LegacyHostDisposition;}
const verified=new WeakMap<VerifiedLegacyHostCustody,Retained>();
const no=(message:string):never=>fail('legacy_host_custody',message);
function need(ok:unknown,message:string):asserts ok {if(!ok)no(message);}
const json=(v:unknown)=>JSON.stringify(v),hash=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const receiptKey=(actor:unknown,key:unknown)=>json([actor,key]);
const artifact=(a:any)=>fields(a,['root','path'])&&typeof a.root==='string'&&typeof a.path==='string';
const pairs=(v:any,label:string)=>{need(Array.isArray(v)&&v.every((x:any)=>Array.isArray(x)&&x.length===2&&typeof x[0]==='string')&&new Set(v.map((x:any)=>x[0])).size===v.length,'Invalid or duplicate '+label+'.');return new Map<string,any>(v);};
/** No filesystem/endpoint recovery occurs here. The caller retains this capture
 * under its original host authority; it is never included in a portable unit. */
export function createLegacyHostCustody(capturePath:string,request:LegacyHostCustodyRequest):VerifiedLegacyHostCustody {
  request=JSON.parse(json(request));
  need(fields(request,['format','captureChecksum','backend','clients'],['administration','runtime'])&&request.format==='memoir-legacy-host-custody-1'&&hash(request.captureChecksum)&&artifact(request.backend)&&Array.isArray(request.clients)&&(request.clients.length>0||request.runtime!==undefined),'Invalid reviewed host custody selection.');
  const capture=inspectInstallationCapture(capturePath);
  need(capture.checksum===request.captureChecksum,'Host custody capture differs from the reviewed selection.');
  const select=(a:Artifact)=>{need(artifact(a),'Invalid captured artifact selection.');const f=capture.manifest.files.find(f=>f.root===a.root&&f.path===a.path);need(f,'Missing selected captured artifact.');return f;};
  const backend=select(request.backend);need(backend.sqlite,'Selected backend is not a captured SQLite snapshot.');
  const source=openLegacyConversionSnapshot(join(capture.directory,backend.sqlite.snapshot));
  const records=new Set<string>(),receipts=new Set<string>(),tombstones=new Map<string,RecordRow>(),namespaceBindings:LegacyHostDisposition['summary']['namespaceBindings']=[];
  const get=(id:string)=>{const raw=source.prepare('SELECT * FROM records WHERE id=?').get(id);return raw?storedRow<RecordRow>(source,raw):undefined;};
  type Route={name:string;token:string;account:string;memoir:string;context:string;ack?:string;identityKey:string};
  const routes:Route[]=[],stateFiles=new Map<string,{snapshot:string;scopes:Set<string>}>();
  let queuedAcknowledgments=0;
  try{
    for(const client of request.clients){
      need(fields(client,['configuration','state','namespace','reviewedBy','rationale'])&&[client.reviewedBy,client.rationale].every(x=>typeof x==='string'&&x.trim()&&x.length<=4000),'An explicit original client binding review is required.');
      const configFile=select(client.configuration),stateFile=select(client.state);need(!configFile.sqlite&&stateFile.sqlite,'Client configuration/state selection differs.');
      const config=readPrivateConfiguration(join(capture.directory,configFile.blob)),hosted=Object.hasOwn(config,'bundles');validateClientConfiguration(config,hosted);
      const ns=client.namespace;
      need(ns&&(ns.kind==='configured'?fields(ns,['kind'],['bundle'])&&(!hosted?ns.bundle===undefined:Number.isSafeInteger(ns.bundle)&&ns.bundle!>=0&&ns.bundle!<config.bundles.length):ns.kind==='programmatic'&&fields(ns,['kind','scope'])&&typeof ns.scope==='string'&&ns.scope.length>0&&ns.scope.length<=256),'Invalid original client namespace selection.');
      need(ns.kind!=='programmatic'||!hosted,'Programmatic scope requires an explicit connections configuration.');
      const bundle=hosted?config.bundles[(ns as {bundle:number}).bundle]:config,connections=bundle.connections;
      need(connections.every((c:any)=>c.lifecycle===undefined),'Resolve lifecycle configuration separately before host custody review.');
      const scope=ns.kind==='programmatic'?ns.scope:digest(json([hosted?bundle.token:'stdio',connections.map((c:any)=>[c.name,c.endpoint,c.token,c.identity??null,...(c.placement?[c.placement]:[])]).sort((a:any,b:any)=>a[0].localeCompare(b[0]))]));
      const fileKey=json(client.state),seen=stateFiles.get(fileKey)??{snapshot:stateFile.sqlite.snapshot,scopes:new Set<string>()};need(!seen.scopes.has(scope),'Client namespace is selected twice.');seen.scopes.add(scope);stateFiles.set(fileKey,seen);
      namespaceBindings.push({state:client.state,scope,kind:ns.kind});
      const db=new DatabaseSync(join(capture.directory,stateFile.sqlite.snapshot),{readOnly:true});
      try{
        need(db.prepare('PRAGMA user_version').get()?.user_version===1,'Unsupported captured client state version.');
        const schema=db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all();
        need(schema.length===1&&schema[0]?.type==='table'&&schema[0]?.name==='contexts'&&String(schema[0].sql)==='CREATE TABLE contexts (scope TEXT NOT NULL, context TEXT NOT NULL, value TEXT NOT NULL, owner TEXT, PRIMARY KEY(scope,context))','Unsupported captured client state schema.');
        const rows=db.prepare('SELECT * FROM contexts WHERE scope=? ORDER BY context').all(scope);need(rows.length>0,'Selected original namespace is absent.');
        for(const row of rows){
          need(row.owner===null&&contextIdShape.test(String(row.context)),'Client context is claimed or has an invalid identity.');
          const value=JSON.parse(String(row.value)),s=value?.state;
          need(fields(value,['version','state','identities','identityFailures'],['output'])&&value.version===1&&value.output===undefined&&Array.isArray(value.identityFailures)&&value.identityFailures.length===0,'Client output or identity recovery remains unresolved.');
          need(fields(s,['metadata','bindings','receivedAcks','contexts','teaching','targets','chains','inflight','acknowledged','routes','sharedTeaching'],['source','contract','progress'])&&s.progress===undefined&&Array.isArray(s.inflight)&&s.inflight.length===0&&Array.isArray(s.receivedAcks)&&s.receivedAcks.length===0,'Client request, output delivery or startup progress remains unresolved.');
          const contexts=pairs(s.contexts,'backend contexts'),acks=pairs(s.acknowledged,'queued acknowledgments'),identities=pairs(value.identities,'client identities'),metadata=pairs(s.metadata,'client metadata');
          const names=new Set(connections.map((c:any)=>c.name));
          // Use the runtime's local restoration validator, without invoking a
          // reader, contacting an endpoint or consuming its pending operation.
          let chains:ReturnType<ClientReadingRoutes['snapshot']>;
          try{chains=new ClientReadingRoutes(()=>0,s.chains).snapshot();}catch{no('Invalid retained delegated reading state.');}
          need(chains!.readers.every(([,reader])=>reader.pending===undefined),'Delegated reading has an unresolved pending request.');
          need(chains!.routes.every(route=>names.has(route.connection))&&chains!.authorities.every(([,authority])=>!authority.source.startsWith('account:')||names.has(authority.source.slice(8))),'Delegated reading names an unselected account connection.');
          for(const map of [contexts,acks,identities,metadata])for(const name of map.keys())need(names.has(name),'Client context names an unselected connection.');
          for(const name of acks.keys())need(contexts.has(name),'Queued acknowledgment has no backend context.');
          for(const [name,context] of contexts){
            need(contextIdShape.test(context),'Invalid retained backend context.');
            const connection=connections.find((c:any)=>c.name===name);need(typeof connection.token==='string'&&!!connection.token&&!connection.token.startsWith('memoir1.'),'Captured backend connection must name one account credential.');
            const credential=get(digest(connection.token)),account=credential&&get(credential.data.account);need(credential?.kind==='credential'&&account?.kind==='account'&&credential.memoir===account.memoir,'Captured credential has no exact backend account.');
            need(identities.get(name)===account.memoir&&metadata.get(name)?.identity===account.memoir&&(metadata.get(name)?.participant===undefined||metadata.get(name).participant===account.id)&&(connection.identity===undefined||connection.identity===account.memoir),'Client identity differs from its configured account.');
            const sessions=[...source.prepare("SELECT * FROM records WHERE kind='session' AND actor=?").iterate(account.id)].map(r=>storedRow<RecordRow>(source,r)).filter(r=>r.data.role==='external'&&r.data.context===context&&r.data.accountCredentialHash===credential.id);
            need(sessions.length===1,'Client backend context has no unique original authenticated session.');
            need(!routes.some(r=>r.name===name&&r.token===connection.token&&r.context===context),'Backend context is bound by multiple client contexts.');
            const ack=acks.get(name);need(ack===undefined||typeof ack==='string'&&/^[a-zA-Z0-9-]{1,128}$/.test(ack),'Invalid queued acknowledgment.');
            routes.push({name,token:connection.token,account:account.id,memoir:account.memoir,context,ack,identityKey:connectionIdentityKey({name,credential:connection.token})});
          }
        }
      }finally{db.close();}
    }
    // No unreviewed namespace can hide in a selected client database.
    for(const file of stateFiles.values()){
      const db=new DatabaseSync(join(capture.directory,file.snapshot),{readOnly:true});try{for(const r of db.prepare('SELECT DISTINCT scope FROM contexts').iterate())need(file.scopes.has(String(r.scope)),'Captured client database contains an unselected namespace.');}finally{db.close();}
    }
    const pending=new Map<string,RecordRow>();
    for(const raw of source.prepare("SELECT * FROM records WHERE kind='client-pending'").iterate()){
      const r=storedRow<RecordRow>(source,raw);need(fields(r.data,['requestId','key'])&&r.parent===''&&r.state==='active'&&!pending.has(r.data.key),'Invalid or duplicate pending client request.');pending.set(r.data.key,r);records.add(r.id);
    }
    const calls=new Map<string,RecordRow>();
    for(const raw of source.prepare("SELECT * FROM records WHERE kind='client-call'").iterate()){
      const r=storedRow<RecordRow>(source,raw),d=r.data,p=d.packet;
      need(r.parent===''&&r.state==='active'&&fields(d,['signature','packet','command','context','contentMemoirs','acknowledged'])&&hash(d.signature)&&typeof d.command==='string'&&typeof d.acknowledged==='boolean'&&p&&typeof p==='object'&&Array.isArray(p.result?.content)&&typeof p.requestId==='string'&&/^[a-zA-Z0-9-]{1,128}$/.test(p.requestId)&&p.context===d.context&&contextIdShape.test(d.context),'Incomplete or unsupported retained client packet.');
      // This checks the known producer envelope, not the meaning of opaque
      // result prose or the absent original request. The live client checks
      // these protocol fields before recording acceptance of any output.
      try{validateRemovalRow(r,{get,hasContext:(actor,context)=>routes.some(route=>route.account===actor&&route.context===context)});}catch{no('Unsupported captured client packet envelope.');}
      need(p.teaching.length<=1024&&p.teaching.every(validSystemDelivery)&&
        p.identities.every((i:any)=>i.name.length>0&&i.memoir.length>0&&i.memoir.length<=256)&&
        (p.result.isError===undefined||typeof p.result.isError==='boolean'),'Invalid captured client delivery metadata.');
      if(p.sharedTeaching)need(compatible(p.sharedTeaching.source,p.contract)&&p.sharedTeaching.source.teaching===p.contract.teaching,'Shared teaching differs from its packet contract.');
      if(p.discovery){
        need(compatible(p.discovery,p.contract)&&p.discovery.teaching===p.contract.teaching,'Discovery differs from its packet contract.');
        for(const route of p.discovery.routes??[]){
          need([route.issuer,route.target,route.grant].every(v=>typeof v==='string'&&v.length>0&&v.length<=256)&&/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(route.name)&&route.name!=='system','Invalid captured discovery route.');
          try{commandEndpoint(route.endpoint);}catch{no('Invalid captured discovery endpoint.');}
        }
      }
      const matching=routes.filter(route=>r.actor===route.account&&r.memoir===route.memoir&&route.context===d.context&&r.id===clientCallKey(route.token,route.name,p.requestId));need(matching.length===1,'Client packet has no exact configured account, request and context binding.');
      const route=matching[0]!,pointer=pending.get(r.id);
      need(p.identities.some((i:any)=>i.name===route.name&&i.memoir===route.memoir)&&
        p.identities.filter((i:any)=>i.name===route.name).length===1&&
        (p.discovery?.identity===undefined||p.discovery.identity===route.memoir)&&
        (p.discovery?.participant===undefined||p.discovery.participant===route.account),'Packet discovery differs from its configured account.');
      if(d.acknowledged)need(!pointer,'Acknowledged client packet still has a pending pointer.');
      else{
        need(pointer&&pointer.id===clientPendingKey(route.token,route.name,route.context)&&pointer.actor===r.actor&&pointer.memoir===r.memoir&&pointer.data.requestId===p.requestId&&route.ack===p.requestId,'Unacknowledged client packet lacks exact original delivery acceptance.');queuedAcknowledgments++;
      }
      records.add(r.id);calls.set(r.id,r);tombstones.set(r.id,{...r,data:{signature:d.signature,resultRemoved:true}});
    }
    need(calls.size>0||request.runtime!==undefined,'No supported protected client requests were captured.');
    for(const [key] of pending)need(calls.has(key),'Pending pointer has no complete protected result.');
    for(const route of routes)if(route.ack!==undefined)need(calls.get(clientCallKey(route.token,route.name,route.ack))?.data.packet.context===route.context,'Queued acknowledgment has no exact protected result.');
    const actors=new Map<string,Route>();for(const route of routes){const suffix=digest(route.identityKey+'\0'+route.context);for(const prefix of ['names:','startup:'])actors.set(prefix+suffix,route);}
    for(const raw of source.prepare('SELECT * FROM receipts ORDER BY actor,key').iterate()){
      const input=resolveJson(source,raw,'input'),output=resolveJson(source,raw,'output'),actor=String(raw.actor);
      if(actor.startsWith('names:')||actor.startsWith('startup:')){
        const route=actors.get(actor);need(route,'Host receipt has no exact captured connection/context.');
        if(actor.startsWith('names:'))need(input==='names'&&fields(output,['names','context'])&&output.context===route.context&&raw.key===digest(json(output.names)),'Invalid captured namespace receipt.');
        else need(Array.isArray(input)&&input[0]==='startup'&&json(input[1])===json([route.name])&&(input.length===2||input.length===3&&input[2]==='indexes deferred')&&fields(output,['startup','pages'])&&Array.isArray(output.pages),'Invalid captured host startup receipt.');
        receipts.add(receiptKey(raw.actor,raw.key));
      }else if(Array.isArray(input)&&input[0]==='startup'){
        const session=get(actor);need(session?.kind==='session'&&session.data.role==='external'&&routes.some(r=>r.context===session.data.context&&r.account===session.actor),'Startup receipt has no captured original reader.');
        need((input.length===1||input.length===2&&input[1]==='indexes deferred')&&fields(output,['status','pages','markdown'],['doors','teaching'])&&typeof output.status==='string'&&typeof output.markdown==='string'&&Array.isArray(output.pages)&&(output.doors===undefined||Array.isArray(output.doors))&&(output.teaching===undefined||Array.isArray(output.teaching)),'Unsupported original reader startup receipt.');
        receipts.add(receiptKey(raw.actor,raw.key));
      }
    }
    const runtime=request.runtime?inspectLegacyRuntimeCustody(capture,source,request.backend,request.runtime):undefined;
    const administrative=request.administration?inspectLegacyAdministration(capture,source,request.backend,request.administration):undefined;
    const summary:LegacyHostDisposition['summary']={format:'memoir-legacy-host-disposition-1',captureChecksum:capture.checksum,selectionDigest:digest(json(request)),backendSnapshotSha256:backend.sqlite.sha256,records:records.size,receipts:receipts.size,spentRequests:tombstones.size,queuedAcknowledgments,historyValidation:'exact-private-custody-not-semantic-replay',namespaceBindings,...(administrative?{administration:{creations:administrative.creations,access:administrative.access}}:{})};
    const token=Object.freeze({digest:digest(json(summary))});verified.set(token,{capture:capture.directory,request,disposition:{runtime,records,receipts,tombstones,administrativeOwners:administrative?.owners??new Map(),summary}});return token;
  }finally{source.close();}
}
/** Revalidate custody before making an installation input. Return independent
 * maps so callers cannot alter the module-issued authorization. */
export function legacyHostCustodyDisposition(token:VerifiedLegacyHostCustody,snapshot:string):LegacyHostDisposition {
  const retained=verified.get(token);need(retained,'A verified host custody token is required.');
  need(fileDigest(snapshot)===retained.disposition.summary.backendSnapshotSha256&&inspectInstallationCapture(retained.capture).checksum===retained.request.captureChecksum,'Host custody or selected backend changed.');
  const d=retained.disposition;return {...(d.runtime?{runtime:{selection:JSON.parse(json(d.runtime.selection)),artifacts:JSON.parse(json(d.runtime.artifacts)),files:new Map([...d.runtime.files].map(([k,v])=>[k,{...v}]))}}:{}),records:new Set(d.records),receipts:new Set(d.receipts),administrativeOwners:new Map(d.administrativeOwners),tombstones:new Map([...d.tombstones].map(([id,r])=>[id,JSON.parse(json(r))])),summary:JSON.parse(json(d.summary))};
}
