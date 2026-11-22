/** Private clean-unit installation. The unit receipt owns the data commit;
 * the host reservation owns placement; private files own exact output delivery. */
import {validateArchiveSeed,installArchives,archiveTables,type UnitArchiveSeed} from './archive-storage.ts';
import {DatabaseSync} from 'node:sqlite';
import {memoryInputDescription,installMemoryUnitInput,type VerifiedMemoryUnitInput} from './memory-unit-input.ts';
import {existsSync,mkdirSync,readFileSync,readdirSync,renameSync,writeFileSync,lstatSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {Engine} from './engine/core.ts';
import {digest,fail,id,schemaVersion} from './store.ts';
import {resolveJson} from './content.ts';
import {loadSystem,validateSystemPages,type SystemPage} from './system.ts';
import {validateUnit,unitOwnership,type UnitDescriptor} from './unit-descriptor.ts';
import {canonicalUnitDirectory,prepareUnitCreationHost,inspectUnitCreationDestination,reserveUnitCreation,initializeUnitHostPlacement,readUnitHostOperation,retainUnitHostOperation,inspectUnitHostReservation,activateUnitHostPlacement,requireUnitHostPlacement} from './unit-placement.ts';
import {privateDirectory,privateFile,checkedPath,writeNew,syncDirectory} from './private-files.ts';
import {ownLocalInstance,removeStaleOwner} from './local-ownership.ts';
import {commandEndpoint,commandsPath} from './command-url.ts';

export type UnitCreationStage='host'|'staged'|'manifest'|'reserved'|'files'|'schema'|'prepared'|'data-committed'|'committed'|'delivered'|'descriptor'|'activation-committed'|'activated';
export interface UnitCreationOptions {conversion?:VerifiedMemoryUnitInput;archiveSeed?:UnitArchiveSeed;now?:()=>string;systemPages?:SystemPage[];at?:(stage:UnitCreationStage)=>void;}
export interface UnitCreationRequest {name:string;account:string;endpoint:string;}
interface Request {name:string;operation:string;teaching:string;owner:{name:string;endpoint:string}|null;archiveSeedDigest?:string;conversionDigest?:string;}
interface Manifest {format:'memoir-unit-installation-1';request:Request;unit:UnitDescriptor;creation:string;}
interface Receipt {format:'memoir-unit-created-1';memoir:string;editor:string;index:string;account:string|null;connectionHash:string|null;manifest:string;}
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const bytes=(value:unknown)=>JSON.stringify(value,null,2)+'\n';
const receiptActor='unit-installation',receiptKey='creation';
function json(path:string){privateFile(path);if(lstatSync(path).size>256*1024)fail('unit_creation_invalid');return JSON.parse(readFileSync(path,'utf8'));}
function publish(path:string,value:unknown){
  if(existsSync(path)){privateFile(path);if(readFileSync(path,'utf8')!==bytes(value))fail('unit_creation_file_changed');return;}
  // A torn temporary file is never input authority; only the final atomic name is.
  const temporary=path+'.pending-'+randomUUID();writeNew(temporary,value);renameSync(temporary,path);syncDirectory(dirname(path));
}
function request(name:string,operation:string,pages:SystemPage[],owner:Request['owner']):Request {
  if(typeof name!=='string'||!name.trim()||name.length>200||typeof operation!=='string'||!operation.trim()||operation.trim()!==operation||operation.length>256)fail('unit_inputs');
  validateSystemPages(pages);
  if(owner){if(typeof owner.name!=='string'||!owner.name.trim()||owner.name.length>200||typeof owner.endpoint!=='string')fail('unit_inputs');commandEndpoint(owner.endpoint);if(!commandsPath(owner.endpoint))fail('creation_endpoint');}
  return {name,operation,teaching:digest(JSON.stringify(pages)),owner};
}
function validateManifest(value:any):Manifest {
  if(!value||Object.keys(value).sort().join()!=='creation,format,request,unit'||value.format!=='memoir-unit-installation-1'||
    value.creation!==digest(JSON.stringify(value.request)))fail('unit_creation_invalid');
  validateUnit(value.unit);if(value.unit.generation!==1)fail('unit_creation_invalid');return value;
}
function installation(directory:string,req:Request,options:UnitCreationOptions):Manifest {
  const creation=digest(JSON.stringify(req));
  if(existsSync(directory)){
    privateDirectory(directory);if(!existsSync(join(directory,'installation.json')))fail('unit_creation_interrupted','Preserve this earlier or incomplete installation for explicit reconciliation.');
    const m=validateManifest(json(join(directory,'installation.json')));if(!equal(m.request,req))fail('operation_key_reused');
    // Final publication is later than reservation; it cannot recreate authority.
    reserveUnitCreation(directory,m.unit,m.creation,digest(bytes(m)));return m;
  }
  const staging=directory+'.creation';
  let m:Manifest;
  if(existsSync(staging)){
    privateDirectory(staging);m=validateManifest(json(join(staging,'installation.json')));
    if(!equal(m.request,req)||readdirSync(staging).some(n=>!['installation.json','host-placement.json'].includes(n)))fail('unit_creation_invalid');
    // The host anchor was committed before this prepublication staging existed.
    const retained=inspectUnitCreationDestination(directory);
    if(existsSync(join(staging,'host-placement.json'))&&(!retained||!equal(json(join(staging,'host-placement.json')),retained.placement)))fail('unit_host_missing');
  }else{
    // This checks spent placements before allocating any replacement identity.
    prepareUnitCreationHost(directory);options.at?.('host');
    const seed=options.archiveSeed,memoir=seed?.memoir??id('m'),unit:UnitDescriptor=options.conversion?memoryInputDescription(options.conversion).unit:validateUnit({format:'memoir-unit-2',memoir,ordinary:{scope:memoir,root:seed?.ordinaryRoot??id('p')},editor:{scope:seed?.editorScope??id('m'),root:seed?.editorRoot??id('p')},archivalScopes:seed?validateArchiveSeed(seed):[],generation:1,lifecycle:'active'});
    m={format:'memoir-unit-installation-1',request:req,unit,creation};
    const temporary=staging+'.pending-'+randomUUID();mkdirSync(temporary,{mode:0o700});writeNew(join(temporary,'installation.json'),m);syncDirectory(temporary);
    renameSync(temporary,staging);syncDirectory(dirname(staging));options.at?.('staged');
  }
  const binding=reserveUnitCreation(directory,m.unit,m.creation,digest(bytes(m)),true);options.at?.('reserved');
  publish(join(staging,'host-placement.json'),binding);
  // One atomic publication delivers the already-reserved descriptor manifest
  // and binding. The staging name disappears and cannot become restore input.
  renameSync(staging,directory);syncDirectory(dirname(directory));options.at?.('manifest');return m;
}
function receipt(engine:Engine,m:Manifest):Receipt|undefined {
  const found=engine.store.receipt(receiptActor,receiptKey);
  if(!found)return;
  const value=found.output as Receipt;
  if(found.input!==JSON.stringify(['create-unit',m.creation])||value?.format!=='memoir-unit-created-1'||value.memoir!==m.unit.memoir||value.editor!==m.unit.editor.scope||value.index!==m.unit.ordinary.root||value.manifest!==digest(bytes(m))||
    (m.request.owner?typeof value.account!=='string'||!/^a_[a-f0-9]{32}$/.test(value.account)||typeof value.connectionHash!=='string'||!/^[a-f0-9]{64}$/.test(value.connectionHash):value.account!==null||value.connectionHash!==null))fail('unit_creation_receipt_mismatch');
  return value;
}
function connection(directory:string,m:Manifest,r:Receipt,prepared=false){
  const path=join(directory,prepared?'connection.prepared.json':'connection.json'),value=json(path);
  if(digest(readFileSync(path,'utf8'))!==r.connectionHash||value.identity!==r.memoir||value.endpoint!==m.request.owner?.endpoint||value.name!==m.request.operation||typeof value.token!=='string'||value.startup!==true)fail('unit_creation_file_changed');return value as {name:string;endpoint:string;token:string;identity:string;startup:true};
}
function currentCredential(engine:Engine,r:Receipt,token:string){
  const c=engine.store.get(digest(token)),a=engine.store.get(r.account!);
  if(c?.kind!=='credential'||c.memoir!==r.memoir||c.data.account!==r.account||!['active','revoked'].includes(c.state)||
    a?.kind!=='account'||a.memoir!==r.memoir||typeof a.data.owner!=='boolean')fail('unit_creation_credential_evidence');
  if(c.state==='revoked'||a.state!=='active'||!a.data.owner)return false;
  const access=engine.connectionAccess(token);
  if(access.account!==r.account||access.memoir!==r.memoir||access.permission!=='owner')fail('unit_creation_credential_evidence');return true;
}
function initializedDatabase(directory:string,unit:UnitDescriptor){
  const path=join(directory,'unit.sqlite');privateFile(path);if(lstatSync(path).size===0)fail('unit_creation_database_missing');
  const db=new DatabaseSync(path,{readOnly:true});
  try{
    const value=(key:string)=>db.prepare('SELECT value FROM config WHERE key=?').get(key)?.value;
    if(value('schema')!==schemaVersion||!equal(JSON.parse(String(value('unit-descriptor'))),unitOwnership(unit))||
      !equal(JSON.parse(String(value('unit-placement'))),{memoir:unit.memoir,generation:1,lifecycle:'active'}))fail('unit_creation_database_mismatch');
  }finally{db.close();}
}
function pristineDatabase(engine:Engine){
  const db=engine.store.db,tables=['records','history_order','events','receipts','credits','content','content_pack',...(engine.store.unit?.archivalScopes.length?archiveTables:[])];
  const actual=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(r=>r.name);
  if(!equal(actual,[...tables,'config'].sort()))fail('unit_creation_database_mismatch');
  for(const table of tables)if(db.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get())fail('unit_creation_receipt_missing');
  const keys=db.prepare('SELECT key FROM config ORDER BY key').all().map(r=>r.key);
  if(!equal(keys,['schema','unit-descriptor','unit-placement']))fail('unit_creation_database_mismatch');
}
function incompleteArtifacts(directory:string){
  const names=['installation.json','host-placement.json','creation','unit.sqlite','unit.sqlite-wal','unit.sqlite-shm','unit.json','connection.prepared.json','connection.json','processing-owner.json'];
  for(const name of readdirSync(directory)){
    const temporary=/^(unit|installation(?:-complete)?|connection(?:\.prepared)?)\.json\.pending-[a-f0-9-]{36}$/.test(name);
    if(!names.includes(name)&&!temporary)fail('unit_creation_artifact_unsupported');
    privateFile(join(directory,name));
  }
}
function completeReceipt(directory:string,m:Manifest,r:Receipt){
  const saved=json(join(directory,'installation-complete.json'));
  if(!equal(saved,r))fail('unit_creation_receipt_mismatch');
  const committed=readUnitHostOperation(directory,m.unit,'creation-commit');
  if(!equal(committed,{creation:m.creation,receipt:digest(bytes(r))}))fail('unit_creation_receipt_mismatch');
}
function existingEngine(directory:string,m:Manifest,options:UnitCreationOptions){
  requireUnitHostPlacement(directory,m.unit);
  const descriptor=validateUnit(json(join(directory,'unit.json')));if(!equal(descriptor,m.unit))fail('unit_descriptor_mismatch');
  const engine=new Engine(join(directory,'unit.sqlite'),options.now,{unit:descriptor,readOnly:m.request.owner!==null});
  try{const r=receipt(engine,m);if(!r)fail('unit_creation_receipt_missing');
    const committed=readUnitHostOperation(directory,m.unit,'creation-commit'),activation=inspectUnitHostReservation(directory,m.unit).activation;
    if(!equal(committed,{creation:m.creation,receipt:digest(bytes(r))})||!equal(activation?.receipt,{format:'memoir-unit-installation-1',commit:digest(bytes(r))}))fail('unit_creation_receipt_mismatch');
    if(r.account){connection(directory,m,r);connection(directory,m,r,true);}
    publish(join(directory,'installation-complete.json'),r);completeReceipt(directory,m,r);return {engine,unit:m.unit,receipt:r};}catch(error){engine.close();throw error;}
}
/** Both the factory and operator command use this one installation path. */
export function createUnitInstallation(directory:string,name:string,operation:string,owner:Request['owner'],options:UnitCreationOptions={}) {
  // Copy before any hook or disk mutation: the bound input cannot change mid-install.
  options={...options,...(options.archiveSeed?{archiveSeed:JSON.parse(JSON.stringify(options.archiveSeed))}:{})};
  const pages: SystemPage[]=JSON.parse(JSON.stringify(options.systemPages??loadSystem())),req=request(name,operation,pages,owner);
  if(options.conversion){
    if(options.archiveSeed)fail('unit_inputs');
    const c=memoryInputDescription(options.conversion);if(c.name!==name||c.teaching!==req.teaching||!equal(c.owner,owner))fail('unit_inputs');req.conversionDigest=c.digest;
  }
  if(options.archiveSeed){validateArchiveSeed(options.archiveSeed);req.archiveSeedDigest=digest(JSON.stringify(options.archiveSeed));}
  directory=canonicalUnitDirectory(directory);checkedPath(directory,true);
  const m=installation(directory,req,options),unit=m.unit;
  removeStaleOwner(directory);const release=ownLocalInstance(directory,'recovery');let engine:Engine|undefined;
  try{
    reserveUnitCreation(directory,unit,m.creation,digest(bytes(m)));
    const state=inspectUnitHostReservation(directory,unit);
    // A delivered completion is irreversible. Missing activation/head evidence
    // must not turn completed work back into private initialization authority.
    if(state.activation||existsSync(join(directory,'installation-complete.json'))){
      const opened=existingEngine(directory,m,options);engine=opened.engine;const r=opened.receipt;
      const active=r.account===null||currentCredential(engine,r,connection(directory,m,r).token);
      return {engine,unit,receipt:r,credential:active?'current' as const:'superseded' as const,directory};
    }
    if(state.hold||state.retired||state.deleted||state.head)fail('unit_fenced');
    incompleteArtifacts(directory);
    const files=readUnitHostOperation(directory,unit,'creation-files'),schema=readUnitHostOperation(directory,unit,'creation-schema'),prior=readUnitHostOperation(directory,unit,'creation-commit');
    if(!files&&(schema||prior)||!schema&&prior)fail('unit_creation_evidence_missing');
    if(files){if(!equal(files,{creation:m.creation}))fail('unit_creation_invalid');privateFile(join(directory,'creation'));privateFile(join(directory,'unit.sqlite'));}
    else{
      const creation=join(directory,'creation');if(existsSync(creation)){privateFile(creation);if(readFileSync(creation,'utf8')!==m.creation)fail('unit_creation_file_changed');}
      else{writeFileSync(creation,m.creation,{mode:0o600,flag:'wx'});}
      const database=join(directory,'unit.sqlite');if(!existsSync(database))writeFileSync(database,'',{mode:0o600,flag:'wx'});else privateFile(database);
      syncDirectory(directory);retainUnitHostOperation(directory,unit,'creation-files',{creation:m.creation});
    }
    options.at?.('files');
    if(schema){if(!equal(schema,{creation:m.creation}))fail('unit_creation_invalid');initializedDatabase(directory,unit);}
    return initializeUnitHostPlacement(directory,unit,m.creation,()=>{
      engine=new Engine(join(directory,'unit.sqlite'),options.now,{unit});const e=engine;
      // From this durable boundary onward a missing/truncated database is loss,
      // never permission for the constructor to create a replacement schema.
      retainUnitHostOperation(directory,unit,'creation-schema',{creation:m.creation});options.at?.('schema');
      let r=receipt(e,m);
      if(prior&&!r)fail('unit_creation_receipt_missing');
      if(!r){
        // An uncommitted transaction may leave a private prepared secret. It
        // grants no authority; the next transaction replaces only that staging.
        pristineDatabase(e);
        r=e.store.effect(receiptActor,receiptKey,['create-unit',m.creation],()=>{
          if(options.conversion)installMemoryUnitInput(e,options.conversion);
          else {e.foundUnit(name,operation);e.installSystem(pages);}
          if(options.archiveSeed)installArchives(e.store.db,unit,options.archiveSeed.archives);
          let account:string|null=null,connectionHash:string|null=null;
          if(owner){
            const created=e.createAccount(unit.memoir,owner.name,true);account=created.account;
            const c={name:operation,endpoint:owner.endpoint,token:created.token,identity:unit.memoir,startup:true};
            // Overwrite only the precommit staging file. The transaction receipt
            // binds its exact bytes before any public delivery or activation.
            const temporary=join(directory,'connection.prepared.json.pending-'+randomUUID());writeNew(temporary,c);renameSync(temporary,join(directory,'connection.prepared.json'));syncDirectory(directory);connectionHash=digest(bytes(c));
          }
          options.at?.('prepared');return {format:'memoir-unit-created-1',memoir:unit.memoir,editor:unit.editor.scope,index:unit.ordinary.root,account,connectionHash,manifest:digest(bytes(m))} satisfies Receipt;
        });
      }
      e.store.verifyUnitConversion();
      options.at?.('data-committed');
      const committed={creation:m.creation,receipt:digest(bytes(r))};
      if(prior&&!equal(prior,committed))fail('unit_creation_receipt_mismatch');
      retainUnitHostOperation(directory,unit,'creation-commit',committed);options.at?.('committed');
      if(r.account){
        const c=connection(directory,m,r,true);if(!currentCredential(e,r,c.token))fail('unit_creation_credential_superseded');
        publish(join(directory,'connection.json'),c);
      }
      options.at?.('delivered');publish(join(directory,'unit.json'),unit);options.at?.('descriptor');
      if(options.conversion)memoryInputDescription(options.conversion);
      activateUnitHostPlacement(directory,unit,m.creation,{format:'memoir-unit-installation-1',commit:committed.receipt});options.at?.('activation-committed');
      // Completion publication is allowed after activation; replay of that tiny
      // final window validates existing data rather than running initialization.
      if(options.conversion)memoryInputDescription(options.conversion);
      publish(join(directory,'installation-complete.json'),r);options.at?.('activated');
      requireUnitHostPlacement(directory,unit);return {engine:e,unit,receipt:r,credential:'current' as const,directory};
    });
  }catch(error){engine?.close();throw error;}finally{release();}
}
/** Private operator result contains no secret. Configuration installation,
 * process startup, inference funding and provider enrollment remain separate. */
export function createLocalUnit(directory:string,operation:string,input:UnitCreationRequest,options:UnitCreationOptions={}){
  if(typeof operation!=='string'||!/^[a-z][a-z0-9_-]{0,63}$/.test(operation)||['system','all'].includes(operation))fail('invalid_creation_key');
  if(!input||Object.keys(input).sort().join()!=='account,endpoint,name')fail('unit_inputs');
  const result=createUnitInstallation(directory,input.name,operation,{name:input.account,endpoint:input.endpoint},options);
  try{return {state:result.credential==='current'?'complete':'superseded',operation,memoir:result.unit.memoir,editor:result.unit.editor.scope,index:result.unit.ordinary.root,account:result.receipt.account,
    ...(result.credential==='current'?{connection:join(result.directory,'connection.json')}:{}),placement:'active',configuration:'not_installed_by_this_operation',service:'not_started_by_this_operation',funding:'unchanged',providers:'unchanged'};
  }finally{result.engine.close();}
}
/** These private source-placement artifacts do not move with portable memoir
 * content. Exact receipt/output checks distinguish completed from pending work. */
export function inspectUnitCreationArtifacts(directory:string,db:DatabaseSync,unit:UnitDescriptor){
  const names=['installation.json','installation-complete.json','connection.prepared.json','connection.json'];
  const present=names.filter(n=>existsSync(join(directory,n)));
  if(!present.length)return;
  const m=validateManifest(json(join(directory,'installation.json')));
  if(!equal(unitOwnership(m.unit),unitOwnership(unit)))fail('unit_creation_invalid');
  const raw=db.prepare('SELECT output,refs FROM receipts WHERE actor=? AND key=?').get(receiptActor,receiptKey);
  if(!raw)fail('unit_creation_receipt_missing');
  const r=resolveJson(db,raw,'output') as Receipt;
  completeReceipt(directory,m,r);
  if(r.account){connection(directory,m,r);connection(directory,m,r,true);}
  else if(present.some(n=>n.startsWith('connection.')))fail('unit_creation_invalid');
  for(const n of readdirSync(directory))if(names.some(name=>n.startsWith(name+'.pending-')))privateFile(join(directory,n));
}
