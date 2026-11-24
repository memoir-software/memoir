/** Private command projections. All authority and recovery remain in their owning operations. */
import {readPrivateConfiguration} from './private-configuration.ts';
import {fail} from './store.ts';
import {lifecycleFields} from './unit-lifecycle-contract.ts';
import {issuePrivateChallenge,answerPrivateChallenge,preparePrivateHandover,confirmPrivateStage,activatePrivateHandover,inspectPrivatePackage,reserveUnitHandoverDestination,prepareUnitHandover,stageUnitHandover,verifyStagedUnitHandover,activateUnitHandover,retireUnitHandoverSource} from './unit-handover.ts';
import {unitMovementNotice,changeUnitAddress,unitAddressNotice,registerUnitLifecycleRoute,registerUnitLifecycleRecipient,reconcileUnitLifecycleRoutes,inspectUnitLifecycleRoute} from './unit-lifecycle.ts';
import {unitDeletionNotice} from './unit-deletion.ts';
import {deliverUnitLifecycleConcerns} from './unit-lifecycle-editor.ts';
import {openOperatorUnit} from './unit-operator.ts';
import {ownLocalInstance} from './local-ownership.ts';
import {dirname} from 'node:path';

export const unitLifecycleCommands=['unit-private-reserve','unit-private-challenge','unit-private-answer','unit-private-prepare','unit-private-inventory','unit-private-confirm','unit-private-activate','unit-reserve','unit-prepare','unit-stage','unit-verify','unit-activate','unit-retire','unit-movement-notice','unit-address','unit-address-notice','unit-deletion-notice','unit-route-pin','unit-recipient','unit-reconcile','unit-route','unit-deliver'];
export const unitLifecycleUsage=`       node src/local-admin.ts unit-private-reserve PRIVATE_DEST PRIVATE_REQUEST
       node src/local-admin.ts unit-private-challenge PRIVATE_SOURCE PRIVATE_REQUEST reserved|staged
       node src/local-admin.ts unit-private-answer PRIVATE_DEST PRIVATE_CHALLENGE
       node src/local-admin.ts unit-private-prepare PRIVATE_SOURCE PRIVATE_REQUEST PRIVATE_REPLY
       node src/local-admin.ts unit-private-inventory PRIVATE_DEST PRIVATE_PACKAGE
       node src/local-admin.ts unit-private-confirm PRIVATE_SOURCE PRIVATE_REQUEST PRIVATE_STAGED_REPLY
       node src/local-admin.ts unit-private-activate PRIVATE_DEST PRIVATE_REQUEST PRIVATE_PERMIT
       node src/local-admin.ts unit-reserve PRIVATE_DEST PRIVATE_REQUEST
       node src/local-admin.ts unit-prepare PRIVATE_SOURCE PRIVATE_REQUEST
       node src/local-admin.ts unit-stage PRIVATE_DEST PRIVATE_PACKAGE PRIVATE_SNAPSHOT_DIR
       node src/local-admin.ts unit-verify PRIVATE_PACKAGE
       node src/local-admin.ts unit-activate PRIVATE_DEST PRIVATE_REQUEST
       node src/local-admin.ts unit-retire PRIVATE_SOURCE PRIVATE_ACTIVATION_RECEIPT
       node src/local-admin.ts unit-movement-notice PRIVATE_UNIT_DIR
       node src/local-admin.ts unit-address PRIVATE_UNIT_DIR PRIVATE_REQUEST
       node src/local-admin.ts unit-address-notice PRIVATE_UNIT_DIR
       node src/local-admin.ts unit-deletion-notice PRIVATE_HOST_ROOT PRIVATE_SELECTOR
       node src/local-admin.ts unit-route-pin PRIVATE_ROUTES PRIVATE_ROUTE
       node src/local-admin.ts unit-recipient PRIVATE_ROUTES PRIVATE_SOURCE_RECIPIENT
       node src/local-admin.ts unit-reconcile PRIVATE_ROUTES PRIVATE_NOTICES_ARRAY
       node src/local-admin.ts unit-route PRIVATE_ROUTES MEMOIR_ID
       node src/local-admin.ts unit-deliver PRIVATE_RECIPIENT_UNIT PRIVATE_ROUTES`;
function request(path:string,keys:string[]){const value=readPrivateConfiguration(path);if(!lifecycleFields(value,keys))fail('lifecycle_admin_inputs');return value;}
function selectedIdentity(value:unknown){if(typeof value!=='string'||!/^m_[a-f0-9]{32}$/.test(value))fail('lifecycle_admin_inputs');return value;}
function selector(path:string){
  const value=request(path,['memoir','generation']);selectedIdentity(value.memoir);
  if(!Number.isSafeInteger(value.generation)||value.generation<1)fail('lifecycle_admin_inputs');return value;
}
function packageRequest(path:string){return request(path,['directory','signed','permission','movement']);}
export async function unitLifecycleAdmin(args:string[]){
  const [command,path,...rest]=args;if(!path)fail('usage');
  if((command==='unit-reserve'||command==='unit-private-reserve')&&rest.length===1){
    const input=request(rest[0],['memoir','operation','predecessor','successor','privateKey']);
    if(!lifecycleFields(input.successor,['generation','publicKey','endpoint'])&&!lifecycleFields(input.successor,['generation','publicKey','endpoint','placement']))fail('lifecycle_admin_inputs');
    return reserveUnitHandoverDestination(path,command==='unit-private-reserve'?{...input,mode:'private-pull'}:input);
  }
  const preparation=(file:string)=>request(file,['memoir','generation','operation','successor','processesStopped']);
  if(command==='unit-private-challenge'&&rest.length===2&&(rest[1]==='reserved'||rest[1]==='staged'))
    return issuePrivateChallenge(path,preparation(rest[0]),rest[1]);
  if(command==='unit-private-answer'&&rest.length===1)return answerPrivateChallenge(path,readPrivateConfiguration(rest[0]));
  if(command==='unit-private-prepare'&&rest.length===2)return preparePrivateHandover(path,preparation(rest[0]),readPrivateConfiguration(rest[1]));
  if(command==='unit-private-inventory'&&rest.length===1)return inspectPrivatePackage(path,packageRequest(rest[0]));
  if(command==='unit-private-confirm'&&rest.length===2)return confirmPrivateStage(path,preparation(rest[0]),readPrivateConfiguration(rest[1]));
  if(command==='unit-private-activate'&&rest.length===2){
    const result=await activatePrivateHandover(path,request(rest[0],['memoir','operation','commitment','processesStopped']),readPrivateConfiguration(rest[1]));
    return {state:result.state,memoir:result.unit.memoir,generation:result.unit.generation,receipt:result.receipt};
  }
  if(command==='unit-prepare'&&rest.length===1)return prepareUnitHandover(path,request(rest[0],['memoir','generation','operation','successor','processesStopped']));
  if(command==='unit-stage'&&rest.length===2)return stageUnitHandover(path,{...packageRequest(rest[0]),directory:rest[1]});
  if(command==='unit-verify'&&rest.length===0)return verifyStagedUnitHandover(packageRequest(path));
  if(command==='unit-activate'&&rest.length===1){
    const result=await activateUnitHandover(path,request(rest[0],['memoir','operation','commitment','processesStopped']));
    return {state:result.state,memoir:result.unit.memoir,generation:result.unit.generation,receipt:result.receipt};
  }
  if(command==='unit-retire'&&rest.length===1)return retireUnitHandoverSource(path,request(rest[0],['document','signature']));
  if(command==='unit-movement-notice'&&rest.length===0)return unitMovementNotice(path);
  if(command==='unit-address'&&rest.length===1)return changeUnitAddress(path,request(rest[0],['memoir','generation','sequence','endpoint']));
  if(command==='unit-address-notice'&&rest.length===0)return unitAddressNotice(path);
  if(command==='unit-deletion-notice'&&rest.length===1)return unitDeletionNotice(path,selector(rest[0]));
  if(command==='unit-route-pin'&&rest.length===1)return registerUnitLifecycleRoute(path,request(rest[0],['memoir','generation','publicKey','placement']));
  if(command==='unit-recipient'&&rest.length===1)return registerUnitLifecycleRecipient(path,request(rest[0],['source','recipient']));
  if(command==='unit-reconcile'&&rest.length===1)return reconcileUnitLifecycleRoutes(path,readPrivateConfiguration(rest[0]));
  if(command==='unit-route'&&rest.length===1)return inspectUnitLifecycleRoute(path,selectedIdentity(rest[0]))??null;
  if(command==='unit-deliver'&&rest.length===1){
    const inspected=openOperatorUnit(path,true),directory=dirname(inspected.databasePath);inspected.close();
    const release=ownLocalInstance(directory,'recovery');
    try{const engine=openOperatorUnit(directory);try{return deliverUnitLifecycleConcerns(rest[0],engine);}finally{engine.close();}}finally{release();}
  }
  fail('usage');
}
