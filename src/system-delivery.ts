/** Transport-only evidence of exact system text included in a command result.
 * Symbols do not enter MCP JSON. The command API carries these separately. */
import {type DeliveredDoor} from './foreign-references.ts';
import {digest} from './store.ts';
import {validContract,type CommandContract} from './command-contract.ts';
export type TeachingView='external'|'owner';
export interface SharedTeaching {source:CommandContract;view:TeachingView;pages:SystemDelivery[];}
export function validSharedTeaching(value:unknown):value is SharedTeaching {
  const v=value as SharedTeaching;
  return !!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join()==='pages,source,view'&&validContract(v.source,true)&&
    (v.view==='external'||v.view==='owner')&&Array.isArray(v.pages)&&v.pages.length<=512&&v.pages.every(validSystemDelivery);
}
export interface SystemDelivery {page:string;revision:string;presentation:string;}
export function validSystemDelivery(value:unknown):value is SystemDelivery {
  const r=value as SystemDelivery;
  return !!r&&typeof r==='object'&&!Array.isArray(r)&&Object.keys(r).length===3&&
    typeof r.page==='string'&&r.page.startsWith('sys_')&&r.page.length<=256&&
    typeof r.revision==='string'&&/^[a-f0-9]{64}$/.test(r.revision)&&
    typeof r.presentation==='string'&&/^[a-f0-9]{64}$/.test(r.presentation);
}
export const systemDeliveries=Symbol('systemDeliveries');
/** Stable doors from whole pages actually included before model framing. */
export const doorDeliveries=Symbol('doorDeliveries');
export function systemDelivery(page:string,revision:string,markdown:string):SystemDelivery {
  return {page,revision,presentation:digest(markdown)};
}
export function withSystemDeliveries<T extends object>(packet:T,pages:any[]):T&{isError?:boolean} {
  const receipts:SystemDelivery[]=[],doors:DeliveredDoor[]=[];
  const visit=(p:any)=>{
    if(!p||typeof p!=='object')return;
    if(p.status==='delivered'&&typeof p.markdown==='string')doors.push(...p.doorBindings??[]);
    if(p.status==='delivered'&&typeof p.id==='string'&&p.id.startsWith('sys_')&&typeof p.revision==='string'&&typeof p.markdown==='string'){
      receipts.push(systemDelivery(p.id,p.revision,p.markdown));
    }
  };
  pages.forEach(visit);
  return Object.assign(packet,{[systemDeliveries]:receipts,[doorDeliveries]:doors});
}
