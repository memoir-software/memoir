/** Retained legacy creation evidence for conversion and removal custody.
 * This module cannot initialize an instance or create a memoir. */
import {resolve} from 'node:path';
import {digest,fail,type Store} from './store.ts';
import {commandEndpoint,commandsPath} from './command-url.ts';
import {USD_BASIS} from './dollar-accounting.ts';
import {sameDelivery as same,deliveryKey as safeKey,privateDeliveryFiles,checkDeliveryFiles,deliveryJson,type DeliveryFiles} from './local-delivery.ts';

export const creationFormat='memoir-creation-1';
export const creationKey=(key:string)=>`local-create:${key}`;
export interface CreationRequest {
  name:string;account:string;endpoint:string;
  /** Existing approved processing policy, or deliberately no processing. */
  processing:string|null;
  /** Explicit authority to add this memoir to the existing search provider. */
  search:boolean;
}
interface Identities {memoir:string;manager:string;guidance:string;writing:string;index:string;account:string;}
export interface CreationReceipt extends Identities {preparedHash:string;connectionHash:string;accountingBasis:string;}
export function validateCreationRequest(input:CreationRequest):CreationRequest {
  if(!input||Object.keys(input).sort().join()!==['name','account','endpoint','processing','search'].sort().join()||
    ![input.name,input.account].every(v=>typeof v==='string'&&!!v.trim()&&v.length<=200)||
    (input.processing!==null&&(typeof input.processing!=='string'||!input.processing))||typeof input.search!=='boolean')fail('creation_request');
  // Reuse the canonical client's endpoint policy (HTTPS or loopback, commands
  // endpoint, no redirects/URL credentials) without opening a connection.
  commandEndpoint(input.endpoint);
  if(!commandsPath(input.endpoint))fail('creation_endpoint');
  return {name:input.name,account:input.account,endpoint:input.endpoint,processing:input.processing===null?null:resolve(input.processing),search:input.search};
}
export function validateCreationReceipt(value:any):value is CreationReceipt {
  return !!value&&typeof value==='object'&&!Array.isArray(value)&&
    Object.keys(value).sort().join()===['memoir','manager','guidance','writing','index','account','preparedHash','connectionHash','accountingBasis'].sort().join()&&
    ['memoir','manager','guidance','writing'].every(k=>/^m_[a-f0-9]+$/.test(value[k]))&&/^p_[a-f0-9]+$/.test(value.index)&&/^a_[a-f0-9]+$/.test(value.account)&&
    ['preparedHash','connectionHash'].every(k=>typeof value[k]==='string'&&/^[a-f0-9]{64}$/.test(value[k]))&&
    [USD_BASIS,'legacy-configured-units'].includes(value.accountingBasis);
}
export function creationReceipt(store:Pick<Store,'receipt'>,key:string,request:CreationRequest){
  const r=store.receipt('admin',creationKey(key));
  if(r&&(r.input!==JSON.stringify(['create',digest(JSON.stringify(request))])||!validateCreationReceipt(r.output)))fail('creation_receipt_mismatch');
  return r?.output as CreationReceipt|undefined;
}
/** Used by removal too: a completed delivery has exactly one owned client file
 * and non-secret request/receipt files. Its binding comes from the DB receipt,
 * never from a folder label or a credential copied from somewhere else. */
export function completedCreation(directory:string,store:Store){
  return completedCreationFiles(directory.split('/').at(-1)!,privateDeliveryFiles(directory),store).receipt;
}
/** Same completion contract for a captured delivery; it has no live authority. */
export function completedCreationFiles(key:string,files:DeliveryFiles,store:Pick<Store,'receipt'>){
  checkDeliveryFiles(files,'creation');
  if(!safeKey(key)||!files.names.includes('complete.json'))fail('creation_incomplete');
  const request=validateCreationRequest(deliveryJson(files,'request.json')),r=creationReceipt(store,key,request);
  if(!r||!same(deliveryJson(files,'complete.json'),r)||digest(files.text('connection.json'))!==r.connectionHash)fail('creation_file_changed');
  if(files.names.includes('prepared.json')&&digest(files.text('prepared.json'))!==r.preparedHash)fail('creation_file_changed');
  if(files.names.some(n=>n.endsWith('.new')))fail('creation_incomplete');
  return {receipt:r,request,connection:deliveryJson(files,'connection.json')};
}

