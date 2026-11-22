import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,readFileSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {releasedLocalStorage} from './released-local-storage.ts';import {Store} from '../src/store.ts';import {row,digest} from '../src/store.ts';import {selectMemoirRemoval} from '../src/removal-selection.ts';
const cases:[string,(store:Store,a:any,b:any)=>void][]=[
 ['legacy-account-live-token',(store,a,b)=>store.put(row('account','fictional-legacy-worker',b.memoir,{name:'report',owner:false,tokenHash:'f'.repeat(64)}))],
 ['legacy-feedback-partial-attribution',(store,a,b)=>store.put(row('developer-feedback','fictional-feedback','',{text:'Fictional feedback',at:new Date().toISOString(),role:'external',account:'fictional-account'},'','','shared'))],
 ['cross-owner-session-credential',(store,a,b)=>{store.put(row('credential','synthetic-cross-owner',a.memoir,{kind:'session',session:'missing',account:b.memoir},b.memoir))}],
 ['surviving-budget-extra',(store,a,b)=>{const r=store.get('budget:'+b.memoir)!;r.data.extra='PrivateKite';store.put(r)}],
 ['surviving-alignment-extra',(store,a,b)=>{const r=store.get('alignment:'+b.memoir)!;r.data.extra='PrivateKite';store.put(r)}],
 ['global-teaching-update-extra',(store,a,b)=>store.put(row('teaching-update','unknown-update','system',{text:'PrivateKite'},'host'))],
 ['resource-nested-extra',(store,a,b)=>store.put(row('resource','fixture-resource','',{available:true,providerRetry:{reason:'PrivateKite'}},'host'))],
 ['surviving-binding-extra',(store,a,b)=>store.put(row('reading-binding','fixture-binding',b.memoir,{target:b.memoir,name:'self',extra:'PrivateKite'}))],
 ['client-packet-scope-forgery',(store,a,b)=>store.put(row('client-call','fixture-call',b.memoir,{signature:'f'.repeat(64),command:'startup',context:'c-fiction',contentMemoirs:[b.memoir],packet:{result:'PrivateKite'},acknowledged:true},'missing-account'))],
 ['unknown-receipt-target',(store,a,b)=>store.effect('host-recovery','fixture-receipt',['settleFailure','missing-task','PrivateKite'],()=>({task:'missing-task',evidence:'PrivateKite'}))],
 ['known-receipt-extra-output',(store,a,b)=>store.effect('admin','fixture-receipt',['fund',b.memoir,0],()=>({balance:0,extra:'PrivateKite'}))],
 ['source-event-without-source',(store,a,b)=>store.event(b.memoir,'missing-account','memoir','missing-source','source_admitted',{description:'PrivateKite',content:'PrivateKite'},new Date().toISOString())],
 ['system-page-extra',(store,a,b)=>{const p=store.get('sys_purpose')!;p.data.extra='PrivateKite';store.put(p)}],
];
for(const [name,add]of cases)test(name,()=>{const root=realpathSync(mkdtempSync(join(tmpdir(),'removal-shapes-'))),raw=releasedLocalStorage(join(root,'instance')),store=new Store(raw.database),a=raw.memoir,b=raw.sibling;try{add(store,a,b);assert.throws(()=>selectMemoirRemoval(store,[a.memoir,a.manager,a.guidance,a.writing]),{code:'removal_unsupported'});}finally{store.close();}});

import {readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {removalKinds} from '../src/removal-selection.ts';
test('literal and current dynamic record constructors have an explicit removal classification',()=>{
  const root=fileURLToPath(new URL('../src/',import.meta.url)),found=new Set<string>();
  for(const file of readdirSync(root,{recursive:true,encoding:'utf8'}).filter(f=>f.endsWith('.ts')))
    for(const match of readFileSync(join(root,file),'utf8').matchAll(/row(?:<[^>\n]+>)?\(\s*["']([^"']+)["']/g))
      if(/^[a-z][a-z_-]*$/.test(match[1]))found.add(match[1]);
  // Dynamic alignment sections and direct SQL writers have independent sites.
  for(const kind of ['alignment-changes','alignment-candidates','review-snapshot','review-snapshot-page','teaching-update','ownership-recovery','transfer-origin','transfer-receipt'])found.add(kind);
  assert.deepEqual([...found].filter(k=>!removalKinds.has(k)),[]);
  assert.ok(found.size>70);
});
