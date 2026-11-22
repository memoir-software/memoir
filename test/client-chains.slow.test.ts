import {createUnitEngine} from '../src/unit.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPair,exportJWK} from 'jose';
import {realpathSync,mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {Engine} from '../src/engine/core.ts';
import {loadSystem} from '../src/system.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {retainForeignReference} from '../src/foreign-references.ts';
import {contentRevision} from '../src/pages.ts';
import {grantDelegatedReading,publicSigningKey,type DelegatedConfiguration} from '../src/delegated-read-auth.ts';
const text=(r:any)=>r.content.map((p:any)=>p.text).join('\n');
test('released stdio client follows Department through Finance to Company',{timeout:120000},async()=>{
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'memoir-chains-stdio-')));
  const {engine:f,unit:financeUnit}=createUnitEngine(join(dir,'finance'),'Finance',crypto.randomUUID()),finance={memoir:financeUnit.memoir,index:financeUnit.ordinary.root};
  const {engine:c,unit:companyUnit}=createUnitEngine(join(dir,'company'),'Company',crypto.randomUUID()),company={memoir:companyUnit.memoir,index:companyUnit.ordinary.root};
  const {engine:d,unit:departmentUnit}=createUnitEngine(join(dir,'department'),'Department',crypto.randomUUID()),department={memoir:departmentUnit.memoir,index:departmentUnit.ordinary.root};
  const a=d.createAccount(department.memoir,'Fictional reader');
  const key=await exportJWK((await generateKeyPair('ES256',{extractable:true})).privateKey),grant=grantDelegatedReading(c,company.memoir,finance.memoir,'key',publicSigningKey(key));
  const fc:DelegatedConfiguration={endpoint:'',issuers:[{memoir:finance.memoir,kid:'key',privateJwk:key,routes:[]}]},cc:DelegatedConfiguration={endpoint:'',issuers:[]};
  const dkey=await exportJWK((await generateKeyPair('ES256',{extractable:true})).privateKey),dg=grantDelegatedReading(f,finance.memoir,department.memoir,'d-key',publicSigningKey(dkey));
  const dc:DelegatedConfiguration={endpoint:'',issuers:[{memoir:department.memoir,kid:'d-key',privateJwk:dkey,routes:[]}]};
  const ds=createMemoryService(d,{delegated:dc});
  const ref=retainForeignReference(f.store,finance.memoir,{memoir:company.memoir,page:company.index,route:'corporate',name:'index'});
  const index=f.store.get(finance.index)!;index.data.body+='\n\nFor company policy, open → [[corporate:index]].';index.data.links.push({target:ref.id,door:true});index.data.revision=contentRevision(index.data);f.store.put(index);
  const fs=createMemoryService(f,{delegated:fc}),cs=createMemoryService(c,{delegated:cc});
  let child:ReturnType<typeof spawn>|undefined;
  try{
    ds.listen(0,'127.0.0.1');fs.listen(0,'127.0.0.1');cs.listen(0,'127.0.0.1');await Promise.all([once(ds,'listening'),once(fs,'listening'),once(cs,'listening')]);
    fc.endpoint=`http://127.0.0.1:${(fs.address() as any).port}/v1/commands`;cc.endpoint=`http://127.0.0.1:${(cs.address() as any).port}/v1/commands`;
    dc.endpoint=`http://127.0.0.1:${(ds.address() as any).port}/v1/commands`;dc.issuers[0].routes.push({name:'finance',target:finance.memoir,endpoint:fc.endpoint,grant:dg});
    fc.issuers[0].routes.push({name:'company',target:company.memoir,endpoint:cc.endpoint,grant});
    const config=join(dir,'private.json');writeFileSync(config,JSON.stringify({connections:[{name:'department',endpoint:dc.endpoint,token:a.token,identity:department.memoir}]}),{mode:0o600});
    child=spawn(process.execPath,['src/client-main.ts',config],{cwd:process.cwd(),stdio:['pipe','pipe','pipe']});
    const lines=createInterface({input:child.stdout!}),pending=new Map<number,(r:any)=>void>();let id=0;
    lines.on('line',line=>{const result=JSON.parse(line);pending.get(result.id)?.(result.result);pending.delete(result.id);});
    const call=(args:any)=>new Promise<any>(resolve=>{const n=++id;pending.set(n,resolve);child!.stdin!.write(JSON.stringify({jsonrpc:'2.0',id:n,method:'tools/call',params:{name:'memoir',arguments:args}})+'\n');});
    const startup=await call({command:'startup'}),context=/Context ID: (c-[a-z0-9]+)/.exec(text(startup))![1];
    const middle=await call({command:'read',context,arguments:{memoir:'finance',page:'index'}});assert.match(text(middle),/corporate:index/);
    const first=await call({command:'read',context,arguments:{memoir:'corporate',page:'index'}});assert.match(text(first),/# company \/ index/);assert.doesNotMatch(text(first),/Bearer|dpop|expiresAt|renew/);
    const second=await call({command:'read',context,arguments:{memoir:'corporate',page:'index'}});assert.equal(second.isError,undefined);assert.equal(c.store.list('remote-reader').length,1);
    child.stdin!.end();assert.equal((await once(child,'exit'))[0],0);
  }finally{
    if(child&&child.exitCode===null){child.kill();await once(child,'exit');}
    for(const server of [ds,fs,cs])await new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});
    f.close();c.close();d.close();
  }
});
