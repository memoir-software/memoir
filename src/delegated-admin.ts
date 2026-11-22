/** Local operator entry point. Never registered with model, worker or HTTP tools. */
import {generateKeyPairSync} from 'node:crypto';
import {dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {openOperatorUnit} from './unit-operator.ts';
import {digest,fail,MemoirError} from './store.ts';
import {checkedPath,privateDirectory,writeNew,syncDirectory} from './private-files.ts';
import {grantDelegatedReading,revokeDelegatedReading,publicSigningKey} from './delegated-read-auth.ts';
import {loadMemoirAuthority,validateMemoirAuthority,loadPrivateReadingConfiguration} from './delegated-config.ts';
import {readPrivateConfiguration,validateSigningKey} from './private-configuration.ts';

const format='memoir-delegated-key-1';
function descriptor(issuer:string,kid:string,publicJwk:any){
  const body={format,issuer,kid,publicJwk:publicSigningKey(publicJwk)};
  return {...body,fingerprint:digest(JSON.stringify(body))};
}
export function delegatedAdmin(args:string[]){
  const [operation,...a]=args;
  if(operation==='key-new'&&a.length===3){
    const [path,memoir,kid]=a;
    const privateJwk=generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'jwk'});
    const authority=validateMemoirAuthority({format:'memoir-authority-1',memoir,kid,privateJwk,routes:[]});
    privateDirectory(dirname(resolve(path)));checkedPath(path,true);writeNew(path,authority);syncDirectory(dirname(resolve(path)));
    return {created:true,...descriptor(memoir,kid,privateJwk)};
  }
  if(operation==='descriptor'&&a.length===2){
    const [path,memoir]=a,issuer=loadMemoirAuthority(path,memoir);
    if(!issuer)fail('delegated_configuration');return descriptor(issuer.memoir,issuer.kid,issuer.privateJwk);
  }
  if(operation==='grant'&&a.length===5&&a[3]==='--authenticated-fingerprint'){
    const [directory,source,path,,authenticated]=a,value=readPrivateConfiguration(path);
    if(!value||Object.keys(value).sort().join()!=='fingerprint,format,issuer,kid,publicJwk'||value.format!==format||
      ![value.issuer,value.kid].every(v=>typeof v==='string'&&v.length>0&&v.length<=256))fail('delegated_descriptor');
    validateSigningKey(value.publicJwk);
    const expected=descriptor(value.issuer,value.kid,value.publicJwk);
    if(value.fingerprint!==expected.fingerprint||authenticated!==expected.fingerprint)fail('delegated_descriptor');
    const e=openOperatorUnit(directory);
    try{return e.store.transaction(()=>{
      if(source!==e.store.unit!.memoir||e.memoir(source).state!=='active')fail('delegated_configuration');
      return {grant:grantDelegatedReading(e,source,value.issuer,value.kid,value.publicJwk),source,issuer:value.issuer,kid:value.kid,fingerprint:expected.fingerprint};
    });}finally{e.close();}
  }
  // Offline check of a hand-edited reading configuration before a restart.
  // It prints addresses and identities only, never keys or tokens.
  if(operation==='config-check'&&a.length===1){
    const c=loadPrivateReadingConfiguration(a[0]);
    return {valid:true,endpoint:c.delegated?.endpoint??null,
      issuers:(c.delegated?.issuers??[]).map(i=>({memoir:i.memoir,kid:i.kid,routes:i.routes.map(r=>({target:r.target,grant:r.grant,endpoint:r.endpoint,...(r.name?{name:r.name}:{}),...(r.placement?{lifecycle:r.placement.generation}:{})}))})),
      connections:(c.connections??[]).map(x=>({from:x.from,name:x.name,target:x.target,endpoint:x.endpoint,signed:x.grant!==undefined}))};
  }
  if(operation==='revoke'&&a.length===2){
    const [directory,grant]=a;const e=openOperatorUnit(directory);
    try{return e.store.transaction(()=>{
      const record=e.store.get(grant);
      if(record?.kind!=='delegated-read-grant'||record.memoir!==e.store.unit!.memoir)fail('delegated_configuration');
      revokeDelegatedReading(e,grant);return {grant,revoked:true};
    });}finally{e.close();}
  }
  fail('usage');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{process.umask(0o077);console.log(JSON.stringify(delegatedAdmin(process.argv.slice(2))));}
  catch(error){
    const code=error instanceof MemoirError&&['usage','delegated_configuration','delegated_configuration_retired','delegated_descriptor','lifecycle_state','lifecycle_route'].includes(error.code)?error.code:'delegated_admin_failed';
    // Configuration refusals carry fixed guidance, never file excerpts or keys.
    const guidance=process.argv[2]==='config-check'&&code!=='delegated_admin_failed'&&error instanceof MemoirError&&error.message!==code?error.message+' ':'';
    console.error(JSON.stringify({error:code,
    message:guidance+'Use delegated-admin.ts key-new NEW_AUTHORITY MEMOIR KEY_ID | descriptor AUTHORITY MEMOIR | grant UNIT_DIRECTORY SOURCE PRIVATE_DESCRIPTOR --authenticated-fingerprint SHA256 | revoke UNIT_DIRECTORY GRANT | config-check PRIVATE_READING_CONFIGURATION. Authenticate the descriptor through the operators before granting. No secret is printed; inspect retained effects before retrying.'}));process.exitCode=1;}
}
