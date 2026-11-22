/** Inert navigation identities. A foreign reference is never a local Page or a grant. */
import {digest,fail,row,type Store,type RecordRow} from './store.ts';
export interface ForeignReference {memoir:string;page:string;name:string;route:string;}
export const foreignReferenceId=(origin:string,memoir:string,page:string)=>`foreign:${digest(JSON.stringify([origin,memoir,page]))}`;
// Retained labels also come from authenticated memoir catalogs; unlike configured
// connection prefixes, they may be numeric or longer than 64 characters.
const name=(s:unknown)=>typeof s==='string'&&s.length>0&&s.length<=256&&!/[\[\]|:]/.test(s);
export function validForeignReference(r:RecordRow|undefined,origin:string):r is RecordRow<ForeignReference>{
  const d=r?.data;return !!r&&r.kind==='foreign-reference'&&r.memoir===origin&&r.state==='active'&&
    d&&Object.keys(d).sort().join() === 'memoir,name,page,route'&&
    typeof d.memoir==='string'&&!!d.memoir&&d.memoir!==origin&&d.memoir!=='system'&&typeof d.page==='string'&&!!d.page&&
    name(d.name)&&typeof d.route==='string'&&/^[a-zA-Z0-9_-]+$/.test(d.route)&&d.route!=='system'&&
    r.id===foreignReferenceId(origin,d.memoir,d.page);
}
export function foreignReference(store:Store,origin:string,id:string){const r=store.get(id);return validForeignReference(r,origin)?r:undefined;}
export function retainForeignReference(store:Store,origin:string,data:ForeignReference){
  const id=foreignReferenceId(origin,data.memoir,data.page),prior=store.get(id),r=row('foreign-reference',id,origin,data);
  if(!validForeignReference(r,origin))fail('remote_read_response');
  // The identity is permanent; its label is the latest authenticated source name.
  if(prior&&!validForeignReference(prior,origin))fail('foreign_reference_invalid');
  if(prior&&prior.data.name===data.name)return prior;
  if(prior)r.data={...prior.data,name:data.name};
  store.put(r);return r;
}
export interface DeliveredDoor {spelling:string;memoir:string;page:string;}
export function validDeliveredDoors(value:unknown):value is DeliveredDoor[]{return Array.isArray(value)&&value.length<=1000&&value.every(d=>
  d&&Object.keys(d).sort().join()==='memoir,page,spelling'&&typeof d.spelling==='string'&&d.spelling.length<=513&&
  /^[^:\[\]|]+:[^:\[\]|]+$/.test(d.spelling)&&typeof d.memoir==='string'&&!!d.memoir&&d.memoir.length<=256&&
  typeof d.page==='string'&&!!d.page&&d.page.length<=256);}

/** Normalize the supported displayed-link forms without changing destination. */
export function doorSpelling(memoir:string,page:string){
  const inner=/^\[\[(.+)\]\]$/.exec(page)?.[1]??page;
  if(inner.includes(':')){const [scope,...rest]=inner.split(':');if(scope!==memoir)return undefined;return `${memoir}:${rest.join(':')}`;}
  return `${memoir}:${inner}`;
}

/** A legacy cohost door keeps its exact stored Page ID binding. The record ID
 * is origin-scoped; the destination tuple alone determines remote identity. */
export interface ForeignDoorAlias extends ForeignReference {binding:string;}
export const foreignDoorAliasId=(origin:string,binding:string)=>`foreign-door-alias:${digest(JSON.stringify([origin,binding]))}`;
export function validForeignDoorAlias(r:RecordRow|undefined,origin:string):r is RecordRow<ForeignDoorAlias>{
  const d=r?.data;return !!r&&r.kind==='foreign-door-alias'&&r.memoir===origin&&r.state==='retained'&&
    d&&Object.keys(d).sort().join()==='binding,memoir,name,page,route'&&typeof d.binding==='string'&&!!d.binding&&d.binding===d.page&&
    r.id===foreignDoorAliasId(origin,d.binding)&&validForeignReference(row('foreign-reference',foreignReferenceId(origin,d.memoir,d.page),origin,{memoir:d.memoir,page:d.page,name:d.name,route:d.route}),origin);
}
export interface OptionalDoor {id:string;memoir:string;data:ForeignReference;binding:string;canonical:string;retainedRecord:RecordRow;}
export function optionalDoor(store:Store,origin:string,binding:string):OptionalDoor|undefined {
  const direct=foreignReference(store,origin,binding),alias=direct?undefined:store.get(foreignDoorAliasId(origin,binding));
  const r=direct??(validForeignDoorAlias(alias,origin)&&!store.get(binding)?alias:undefined);
  return r?{id:r.id,memoir:origin,data:r.data,binding,canonical:foreignReferenceId(origin,r.data.memoir,r.data.page),retainedRecord:r}:undefined;
}
export const routeReservationId=(origin:string,name:string)=>`reading-reservation:${digest(JSON.stringify([origin,name]))}`;
export function validRouteReservation(r:RecordRow|undefined):boolean {
  const d=r?.data;return !!r&&r.kind==='reading-reservation'&&r.state==='retained'&&d&&Object.keys(d).sort().join()==='name,target'&&
    typeof d.target==='string'&&!!d.target&&d.target!==r.memoir&&d.target!=='system'&&typeof d.name==='string'&&/^[a-zA-Z0-9_-]+$/.test(d.name)&&d.name!=='system'&&r.id===routeReservationId(r.memoir,d.name);
}
