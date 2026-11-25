/** Low-level private configuration and key validation; no loader or transport dependency. */
import {closeSync,constants,fstatSync,openSync,readSync} from 'node:fs';
import {createPrivateKey,createPublicKey,sign,verify} from 'node:crypto';
import {parseDocument} from 'yaml';
import type {JWK} from 'jose';
import {privateFile} from './private-files.ts';
import {fail} from './core-primitives.ts';
const bad=()=>fail('delegated_configuration');
const object=(v:any)=>!!v&&typeof v==='object'&&!Array.isArray(v);
const fields=(v:any,required:string[],optional:string[]=[])=>object(v)&&required.every(k=>Object.hasOwn(v,k))&&Object.keys(v).every(k=>[...required,...optional].includes(k));
const text=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=256;
export function publicSigningKey(key:JWK):JWK {
  if(!key||key.kty!=='EC'||key.crv!=='P-256'||!text(key.x)||!text(key.y))fail('delegated_key');
  return {kty:'EC',crv:'P-256',x:key.x,y:key.y};
}
const coordinate=(v:any)=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v)&&Buffer.from(v,'base64url').toString('base64url')===v;

/** Validate both the curve point and, for private keys, matching key material. */
export function validateSigningKey(key:any,privateKey=false):JWK {
  if(!fields(key,privateKey?['kty','crv','x','y','d']:['kty','crv','x','y'])||key.kty!=='EC'||key.crv!=='P-256'||
    !coordinate(key.x)||!coordinate(key.y)||privateKey&&!coordinate(key.d))bad();
  try{
    const publicKey=createPublicKey({key:publicSigningKey(key),format:'jwk'});
    if(privateKey){const data=Buffer.from('Memoir private signing key validation');
      if(!verify('sha256',data,publicKey,sign('sha256',data,createPrivateKey({key,format:'jwk'}))))bad();}
  }catch{bad();}
  return key;
}
/** One syntax contract for runtime files and private backup artifacts. */
export function parsePrivateConfiguration(raw:string):any {
  try{
    if(Buffer.byteLength(raw,'utf8')>256*1024)bad();
    const value=JSON.parse(raw);if(parseDocument(raw,{uniqueKeys:true}).errors.length)bad();return value;
  }catch{bad();}
}
/** Bounded, owner-only regular file, without symlink path components or JSON ambiguity.
 * Never propagate parser text, filenames or cryptographic error details. */
export function readPrivateConfiguration(path:string):any {
  let fd:number|undefined;
  try{
    privateFile(path);fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW);
    const stat=fstatSync(fd);if(!stat.isFile()||(stat.mode&0o077)!==0||stat.size>256*1024)bad();
    const buffer=Buffer.alloc(256*1024+1);let length=0,n=0;
    while(length<buffer.length&&(n=readSync(fd,buffer,length,buffer.length-length,null))>0)length+=n;
    if(length>256*1024)bad();const raw=buffer.subarray(0,length).toString('utf8');
    return parsePrivateConfiguration(raw);
  }catch{bad();}finally{if(fd!==undefined)closeSync(fd);}
}
