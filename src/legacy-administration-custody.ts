/** Complete original administration joins database authority to retained private
 * delivery. It neither recreates missing staging nor imports host configuration. */
import type {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {completedCreationFiles,creationKey} from './legacy-creation-records.ts';
import {completedAccessFiles,accessKey} from './access-operation.ts';
import {deliveryKey,type DeliveryFiles} from './local-delivery.ts';
import type {inspectInstallationCapture} from './installation-capture.ts';
import {storedRow,resolveJson} from './content.ts';
import {digest,fail,type RecordRow} from './store.ts';
import {fields} from './removal-shapes.ts';
import {USD_BASIS} from './dollar-accounting.ts';

export interface LegacyAdministrationSelection {root:string;reviewedBy:string;rationale:string;}
export interface LegacyAdministrationDisposition {owners:Map<string,string>;creations:number;access:number;}
const json=(v:unknown)=>JSON.stringify(v),same=(a:unknown,b:unknown)=>json(a)===json(b);
const no=(message:string):never=>fail('legacy_host_custody',message);
function need(ok:unknown,message:string):asserts ok {if(!ok)no(message);}
const receiptKey=(actor:unknown,key:unknown)=>json([actor,key]);
export function inspectLegacyAdministration(capture:ReturnType<typeof inspectInstallationCapture>,db:DatabaseSync,backend:{root:string;path:string},selection:LegacyAdministrationSelection):LegacyAdministrationDisposition {
  need(fields(selection,['root','reviewedBy','rationale'])&&selection.root===backend.root&&!backend.path.includes('/')&&
    [selection.reviewedBy,selection.rationale].every(v=>typeof v==='string'&&v.trim()&&v.length<=4000),'An explicit original administration-root review is required.');
  const owners=new Map<string,string>(),expected=new Set<string>(),issuedAccounts=new Set<string>(),issuedCredentials=new Set<string>();let creations=0,access=0;
  const witnesses=new Map<string,number>();
  for(const raw of db.prepare("SELECT * FROM events WHERE actor='admin' AND type IN ('credential_revoked','credential_replaced') ORDER BY seq").iterate()){
    const event=storedRow<any>(db,raw);
    need(event.audience==='account'&&(event.type==='credential_replaced'?fields(event.data,[]):fields(event.data,['revoked'])&&Number.isSafeInteger(event.data.revoked)&&event.data.revoked>=0&&event.data.revoked<=1),'Invalid original credential event.');
    const key=json([event.type,event.memoir,event.subject,event.data]);witnesses.set(key,(witnesses.get(key)??0)+1);
  }
  const witness=(type:string,memoir:string,account:string,data:unknown)=>{
    const key=json([type,memoir,account,data]),n=witnesses.get(key)??0;
    need(n>0,'Administrative access receipt lacks its original credential event.');witnesses.set(key,n-1);
  };
  const get=(id:string)=>{const raw=db.prepare('SELECT * FROM records WHERE id=?').get(id);return raw?storedRow<RecordRow>(db,raw):undefined;};
  const store={receipt:(actor:string,key:string)=>{const raw=db.prepare('SELECT * FROM receipts WHERE actor=? AND key=?').get(actor,key);return raw?{input:json(resolveJson(db,raw,'input')),output:resolveJson(db,raw,'output')}:undefined;}};
  for(const raw of db.prepare("SELECT * FROM receipts WHERE actor='admin' ORDER BY key").iterate()){
    const input=resolveJson(db,raw,'input'),key=String(raw.key),kind=key.startsWith('local-create:')?'creations':key.startsWith('local-access:')?'access':undefined;
    if(!kind){need(!Array.isArray(input)||!['create','access'].includes(input[0]),'Administrative receipt has an unsupported operation key.');continue;}
    const name=key.slice(key.indexOf(':')+1);need(deliveryKey(name),'Invalid original administration key.');expected.add(kind+'/'+name);
  }
  // Directory inventory matters too: an empty or orphan unfinished operation
  // must not vanish merely because it has no file in the captured file list.
  const directories=new Set<string>();
  for(const item of capture.manifest.inventory){
    if(item.root!==selection.root||!['access','creations'].includes(item.path.split('/')[0]!))continue;
    const parts=item.path.split('/');
    if(parts.length===1){need(item.kind==='directory','Administrative container is not a directory.');continue;}
    need(deliveryKey(parts[1]!),'Invalid original administration directory.');
    if(parts.length===2){need(item.kind==='directory','Administrative operation is not a directory.');directories.add(item.path);}
    else need(parts.length===3&&item.kind==='file','Unknown nested administrative artifact.');
  }
  for(const path of directories){
    need(expected.delete(path),'Administrative delivery has no original receipt.');
    const [kind,key]=path.split('/') as ['access'|'creations',string];
    const entries=capture.manifest.files.filter(f=>f.root===selection.root&&f.path.startsWith(path+'/'));
    need(entries.every(f=>!f.sqlite),'Unexpected administrative database.');
    const byName=new Map(entries.map(f=>[f.path.slice(path.length+1),f]));
    const files:DeliveryFiles={names:[...byName.keys()],text(name){const f=byName.get(name);need(f,'Missing original administrative delivery file.');return readFileSync(join(capture.directory,f.blob),'utf8');}};
    const result=kind==='creations'?completedCreationFiles(key,files,store):completedAccessFiles(key,files,store);
    const r=result.receipt,a=get(r.account),home=get(r.memoir),connection=result.connection;
    need(home?.kind==='memoir'&&home.state==='active'&&home.data.kind==='ordinary','Administrative receipt has no original ordinary memoir.');
    need(a?.kind==='account'&&a.state==='active'&&a.memoir===r.memoir&&typeof a.data.owner==='boolean','Administrative receipt has no original participant.');
    if(kind==='creations'){
      const {receipt:r,request}=result as ReturnType<typeof completedCreationFiles>;
      need(a.data.owner===true&&a.data.name===request.account&&home.data.name===request.name,'Creation owner or name differs from its original request.');
      need(['manager','guidance','writing','index'].every(k=>(r as any)[k]===home.data[k]),'Creation identities differ from the founded memoir.');
      const budget=get('budget:'+r.memoir),basis=budget?.data.accountingBasis===USD_BASIS?USD_BASIS:'legacy-configured-units';
      need(budget?.kind==='budget'&&r.accountingBasis===basis,'Creation accounting basis differs from its original memoir.');
      const founded=store.receipt('admin','local-create-founded:'+key);
      need(founded&&founded.input===json(['found',request.name])&&same(founded.output,{memoir:r.memoir,manager:r.manager,guidance:r.guidance,writing:r.writing,index:r.index}),'Creation lacks its original bound founding receipt.');
      need(connection&&fields(connection,['name','endpoint','token','identity','startup'])&&connection.name===key&&connection.endpoint===request.endpoint&&connection.identity===r.memoir&&connection.startup===true&&typeof connection.token==='string','Invalid original creation connection.');
      need(!issuedAccounts.has(r.account),'Multiple administrative creations claim one generated participant.');issuedAccounts.add(r.account);
      creations++;
    }else{
      const {receipt:r,request}=result as ReturnType<typeof completedAccessFiles>;
      need(a.data.owner===(r.permission==='owner')&&r.revoked<=1,'Access permission or revocation count differs from the original participant model.');
      if(request.operation==='grant'){
        need(r.permission==='ordinary'&&r.revoked===0&&a.data.name===request.name,'Grant differs from its original ordinary participant.');
        need(!issuedAccounts.has(r.account),'Multiple administrative grants claim one generated participant.');issuedAccounts.add(r.account);
      }else{
        witness('credential_revoked',r.memoir,r.account,{revoked:r.revoked});
        if(request.operation==='replace')witness('credential_replaced',r.memoir,r.account,{});
      }
      if(request.operation!=='revoke')need(connection&&fields(connection,['name','endpoint','token','identity','startup'])&&connection.name===request.connection&&connection.endpoint===request.endpoint&&connection.identity===r.memoir&&connection.startup===true&&typeof connection.token==='string','Invalid original access connection.');
      else need(connection===null,'Revocation unexpectedly delivered a credential.');
      access++;
    }
    if(connection){
      const secret=digest(connection.token);need(!issuedCredentials.has(secret),'Multiple administrative operations claim one generated credential.');issuedCredentials.add(secret);
      const credential=get(secret);
      need(credential?.kind==='credential'&&credential.memoir===r.memoir&&credential.data.account===r.account&&['active','revoked'].includes(credential.state),'Delivered credential has no original participant authority.');
      if(kind==='access'){
        const request=(result as ReturnType<typeof completedAccessFiles>).request;
        need(request.operation!=='revoke'&&same(credential.data.memoirs??null,request.scope),'Delivered credential differs from its original scope.');
      }else need(credential.data.memoirs===undefined,'Creation credential has unexpected restrictions.');
    }
    owners.set(receiptKey('admin',kind==='creations'?creationKey(key):accessKey(key)),r.memoir);
  }
  need(expected.size===0,'Administrative receipt has no complete captured delivery.');
  return {owners,creations,access};
}
