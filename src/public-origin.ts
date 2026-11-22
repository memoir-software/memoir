/** Shared URL policy without loading HTTP assets or opening runtime state. */
export function publicOrigin(value:string|undefined):string|undefined {
  if(!value)return undefined;
  let url:URL;try{url=new URL(value);}catch{return undefined;}
  if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash)return undefined;
  return url.origin;
}
