/** Wire compatibility is the API series; teaching hashes identify actual text. */
export interface CommandContract {api:'0.4';teaching:string;version?:string|null;}
export function validContract(value:unknown,exact=false):value is CommandContract {
  const v=value as CommandContract;
  return !!v&&typeof v==='object'&&!Array.isArray(v)&&(!exact||Object.keys(v).every(k=>['api','teaching','version'].includes(k)))&&v.api==='0.4'&&typeof v.teaching==='string'&&/^[a-f0-9]{64}$/.test(v.teaching)&&
    (v.version===undefined||v.version===null||typeof v.version==='string'&&v.version.length<=64&&/^v?0\.4\.\d+$/.test(v.version));
}
export function compatible(a:unknown,b:unknown){return validContract(a)&&validContract(b)&&a.api===b.api;}
/** Unknown/development versions rank below numbered releases, never by hash. */
export function releaseRank(c:CommandContract){const patch=/^v?0\.4\.(\d+)$/.exec(c.version??'')?.[1];return patch&&Number.isSafeInteger(Number(patch))?Number(patch):-1;}
