/** Exact v0.3 retained-envelope validation. No live transport imports this module. */
/** Wire compatibility is the API series; teaching hashes identify actual text. */
export interface LegacyCommandContract {api:'0.3';teaching:string;version?:string|null;}
export function validLegacyContract(value:unknown,exact=false):value is LegacyCommandContract {
  const v=value as LegacyCommandContract;
  return !!v&&typeof v==='object'&&!Array.isArray(v)&&(!exact||Object.keys(v).every(k=>['api','teaching','version'].includes(k)))&&v.api==='0.3'&&typeof v.teaching==='string'&&/^[a-f0-9]{64}$/.test(v.teaching)&&
    (v.version===undefined||v.version===null||typeof v.version==='string'&&v.version.length<=64&&/^v?0\.3\.\d+$/.test(v.version));
}
export function compatibleLegacy(a:unknown,b:unknown){return validLegacyContract(a)&&validLegacyContract(b)&&a.api===b.api;}

import {validSystemDelivery} from './system-delivery.ts';
export function validLegacySharedTeaching(value:unknown) {
 const v=value as any;return !!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join()==='pages,source,view'&&validLegacyContract(v.source,true)&&(v.view==='external'||v.view==='owner')&&Array.isArray(v.pages)&&v.pages.length<=512&&v.pages.every(validSystemDelivery);
}
