/** Synthetic historical-envelope grammar checks, not released v0.3 custody.
 * A real current contribution supplies identity/effect/delivery structure. Only
 * the copied packet API fields, startup selection capability and native startup presentation
 * are adapted to the historical grammar; opaque
 * result bytes, teaching hashes, request signatures and effects stay exact.
 * No legacy execution, conversion, installation or replay is established. */
import {createHash} from 'node:crypto';
import {rawParserFixture} from './raw-parser-fixture.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {chmodSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createUnitInstallation} from '../src/unit-creation.ts';
import {loadSystem} from '../src/system.ts';
import {MemoirClient} from '../src/memoir-client.ts';
import {ClientStateStore} from '../src/client-state.ts';
import {createCommandApi,type CommandRequest} from '../src/command-api.ts';
import {captureInstallation} from '../src/installation-capture.ts';
import {createLegacyHostCustody,legacyHostCustodyDisposition,type LegacyHostCustodyRequest} from '../src/legacy-host-custody.ts';
import {ClientReadingRoutes} from '../src/client-reading-routes.ts';
import {readingOperation} from '../src/delegated-read-client.ts';
import {Store} from '../src/store.ts';
import {resolveJson} from '../src/content.ts';
import {clientCallKey} from '../src/command-delivery.ts';

const marker='HOST_PRIVATE_ORIGINAL_RESULT_9b7b6455';
async function fixture(options:{historicalEnvelope?:boolean;retainStartupMetadata?:boolean;settled?:boolean;withheld?:boolean;mutate?:(state:any)=>unknown;configText?:(text:string)=>string;packet?:(packet:any)=>void}={}){
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'memoir-host-custody-'))),installation=join(dir,'installation'),clientRoot=join(dir,'client');
  mkdirSync(clientRoot,{mode:0o700});
  const {engine:e,unit}=createUnitInstallation(installation,'Workshop','found',null,{systemPages:loadSystem()});
  const m={memoir:unit.memoir,index:unit.ordinary.root},owner=e.createAccount(m.memoir,'Owner',true),member=e.createAccount(m.memoir,'Member');
  const api=createCommandApi(e,{updates:{interaction:()=>marker} as any}),requests:CommandRequest[]=[];
  const client=new MemoirClient([{name:'workshop',backend:{contract:async()=>api.discover(owner.token),command:async request=>{requests.push(JSON.parse(JSON.stringify(request)));return api.command(owner.token,request);}}}],{store:new ClientStateStore(join(clientRoot,'contexts.sqlite'),'original-programmatic-scope')});
  const startup=await client.call({command:'startup'}),context=/Context ID: (c-[a-z0-9]+)/.exec(startup.content.map((x:any)=>x.text).join('\n'))![1]!;
  const prepared=await client.prepare({command:'contribute',context,arguments:{memoir:'workshop',text:'Keep the original receiving instruction.',sources:'own account'}});
  if(!options.withheld)client.delivered(prepared.delivery);
  if(options.settled)await client.call({command:'unsent',context,arguments:{memoir:'workshop'}});
  assert.equal(prepared.result.isError,undefined);
  const original=e.store.list('unsent_items').find(r=>r.data.items?.length)!;
  assert.equal(original.data.items.length,1);assert.equal(original.data.items[0].kind,'report');assert.equal(original.data.items[0].text,'Keep the original receiving instruction.');
  const effects=e.store.db.prepare('SELECT * FROM receipts').all().map(r=>({input:resolveJson(e.store.db,r,'input'),output:resolveJson(e.store.db,r,'output')})).filter(r=>Array.isArray(r.input)&&r.input[0]==='unsent_add');
  assert.equal(effects.length,1);assert.deepEqual(effects[0].output,{item:1,sources:'own account'});assert.equal(effects[0].input[2].text,original.data.items[0].text);
  const contributions=requests.filter(r=>r.input.command==='contribute');assert.equal(contributions.length,1);
  const request=contributions[0];assert.ok(request.requestId);const packetKey=clientCallKey(owner.token,'workshop',request.requestId);
  const accepted=structuredClone(e.store.get(packetKey)!);assert.equal(accepted.data.command,'contribute');assert.equal(accepted.data.packet.result.isError,undefined);
  client.close();rawParserFixture(e.store.db,join(installation,'instance.sqlite'));e.close();
  const store=new Store(join(installation,'instance.sqlite'));
  try{
    // Explicit synthetic input adaptation, never a compatibility path in runtime.
    // Both startup and contribution packets must match the historical grammar.
    if(options.historicalEnvelope!==false)for(const r of store.list('client-call')){
      const before=structuredClone(r),p=r.data.packet;
      for(const contract of [p.contract,p.discovery,p.sharedTeaching?.source].filter(Boolean)){
        assert.equal(contract.api,'0.4');assert.equal(contract.version,null);contract.api='0.3';
      }
      assert.equal(p.discovery.startupPages,true);
      delete p.discovery.startupPages;
      if(Object.hasOwn(p,'startup')){
        assert.equal(r.data.command,'startup');
        if(!options.retainStartupMetadata)delete p.startup;
      }
      store.put(r);
      const restored=structuredClone(store.get(r.id)!);
      for(const contract of [restored.data.packet.contract,restored.data.packet.discovery,restored.data.packet.sharedTeaching?.source].filter(Boolean))contract.api='0.4';
      restored.data.packet.discovery.startupPages=before.data.packet.discovery.startupPages;
      if(Object.hasOwn(before.data.packet,'startup'))restored.data.packet.startup=before.data.packet.startup;
      assert.deepEqual(restored,before,'Only the declared API grammar and native startup fields changed.');
    }
    const retained=store.get(packetKey)!;assert.equal(retained.data.packet.requestId,request.requestId);assert.equal(retained.data.signature,accepted.data.signature);assert.deepEqual(retained.data.packet.result,accepted.data.packet.result);
    if(options.packet){options.packet(retained.data.packet);store.put(retained);}
  }finally{store.close();}
  const config={connections:[{name:'workshop',endpoint:'http://127.0.0.1:9/v1/commands',token:owner.token}]};const configText=JSON.stringify(config);writeFileSync(join(clientRoot,'memoirs.json'),options.configText?options.configText(configText):configText,{mode:0o600});
  if(options.mutate){const db=new DatabaseSync(join(clientRoot,'contexts.sqlite'));try{const row=db.prepare('SELECT * FROM contexts').get()!,value=JSON.parse(String(row.value));await options.mutate(value);db.prepare('UPDATE contexts SET value=?').run(JSON.stringify(value));}finally{db.close();}}
  for(const root of [installation,clientRoot])for(const file of readdirSync(root))chmodSync(join(root,file),0o600);
  const capture=captureInstallation({installation,client:clientRoot},join(dir,'capture'),{sourceStopped:true});
  const selection:LegacyHostCustodyRequest={format:'memoir-legacy-host-custody-1',captureChecksum:capture.checksum,backend:{root:'installation',path:'instance.sqlite'},clients:[{configuration:{root:'client',path:'memoirs.json'},state:{root:'client',path:'contexts.sqlite'},namespace:{kind:'programmatic',scope:'original-programmatic-scope'},reviewedBy:'Fictional reviewer',rationale:'Bind the exact original programmatic ClientStateStore scope; this is not loader-derived.'}]};
  return {dir,m,owner,member,requests,context,original,capture,selection,packetKey,accepted};
}
function custody(x:Awaited<ReturnType<typeof fixture>>){return createLegacyHostCustody(x.capture.directory,x.selection);}
function capturedBytes(root:string):[string,string][]{
 const entries:[string,string][]=[];
 function visit(path:string,prefix=''){for(const file of readdirSync(path,{withFileTypes:true})){const name=prefix+file.name,full=join(path,file.name);if(file.isDirectory())visit(full,name+'/');else entries.push([name,createHash('sha256').update(readFileSync(full)).digest('hex')]);}}
 visit(root);return entries.sort(([a],[b])=>a.localeCompare(b));
}
for(const settled of [false,true])test(`synthetic historical envelope accepts an intact ${settled?'acknowledged':'queued-acknowledgment'} contribution without changing captured bytes`,async()=>{
 const x=await fixture({settled}),before=capturedBytes(x.capture.directory),token=custody(x);
 const backend=x.capture.manifest.files.find(f=>f.root==='installation'&&f.path==='instance.sqlite')!;
 const result=legacyHostCustodyDisposition(token,join(x.capture.directory,backend.sqlite!.snapshot));
 assert.equal(result.summary.historyValidation,'exact-private-custody-not-semantic-replay');assert.equal(result.summary.queuedAcknowledgments,settled?0:1);
 assert.ok(result.records.has(x.packetKey));assert.deepEqual(result.tombstones.get(x.packetKey),{...x.accepted,data:{signature:x.accepted.data.signature,resultRemoved:true}});
 assert.deepEqual(capturedBytes(x.capture.directory),before);
});
test('the unadapted current API envelope remains outside historical custody',async()=>{
 const x=await fixture({historicalEnvelope:false}),before=capturedBytes(x.capture.directory);
 assert.throws(()=>custody(x),(error:any)=>error.code==='legacy_host_custody'&&error.message==='Unsupported captured client packet envelope.');
 assert.deepEqual(capturedBytes(x.capture.directory),before);
});
test('native startup presentation metadata remains outside the historical envelope',async()=>{
 const x=await fixture({retainStartupMetadata:true}),before=capturedBytes(x.capture.directory);
 assert.throws(()=>custody(x),(error:any)=>error.code==='legacy_host_custody'&&error.message==='Unsupported captured client packet envelope.');
 assert.deepEqual(capturedBytes(x.capture.directory),before);
});
test('withheld output cannot use custody to pretend delivery acceptance',async()=>{const x=await fixture({withheld:true});assert.throws(()=>custody(x),/Client output or identity recovery remains unresolved/);});
for(const [name,mutate] of [
  ['inflight',(v:any)=>v.state.inflight.push(['workshop',{requestId:'uncertain'}])],
  ['progress',(v:any)=>v.state.progress={input:{command:'startup'},content:[]}],
  ['received acknowledgment',(v:any)=>v.state.receivedAcks.push(['workshop','unreturned'])],
  ['changed acknowledgment',(v:any)=>v.state.acknowledged[0][1]='different-request'],
  ['changed backend context',(v:any)=>v.state.contexts[0][1]='c-aaaaaa'],
  ['duplicate namespace binding',(v:any)=>v.state.contexts.push(v.state.contexts[0])],
] as const)test(`custody refuses ${name}`,async()=>{const x=await fixture({mutate});assert.throws(()=>custody(x),{code:'legacy_host_custody'});});
test('reviewed scope and exact capture binding cannot be replaced',async()=>{
  const x=await fixture();const changed=structuredClone(x.selection);changed.clients[0]!.namespace={kind:'programmatic',scope:'different-original-scope'};assert.throws(()=>createLegacyHostCustody(x.capture.directory,changed),/namespace is absent/);
  assert.throws(()=>createLegacyHostCustody(x.capture.directory,{...x.selection,captureChecksum:'0'.repeat(64)}),/capture differs/);
  const configured=structuredClone(x.selection);configured.clients[0]!.namespace={kind:'configured'};assert.throws(()=>createLegacyHostCustody(x.capture.directory,configured),/namespace is absent/);
});
for(const [name,configText] of [
  ['duplicate keys',(text:string)=>'{"connections":[],'+text.slice(1)],
  ['oversized input',(text:string)=>' '.repeat(256*1024)+text],
] as const)test(`host custody uses the runtime private configuration parser for ${name}`,async()=>{
  const x=await fixture({configText});assert.throws(()=>custody(x),{code:'delegated_configuration'});
});

for(const [name,packet] of [
 ['missing contract',(p:any)=>delete p.contract],
 ['missing teaching',(p:any)=>delete p.teaching],
 ['missing memoirs',(p:any)=>delete p.memoirs],
 ['bad API',(p:any)=>p.contract.api='unsupported'],
 ['bad teaching hash',(p:any)=>p.contract.teaching='invalid'],
 ['invalid teaching',(p:any)=>p.teaching=[{}]],
 ['excess teaching',(p:any)=>p.teaching=Array.from({length:1025},()=>({page:'sys_purpose',revision:'0'.repeat(64),presentation:'0'.repeat(64)}))],
 ['empty identity',(p:any)=>p.identities[0].name=''],
 ['wrong home',(p:any)=>p.identities[0].memoir='different-memoir'],
 ['native startup capability',(p:any)=>p.discovery.startupPages=true],
 ['wrong discovery account',(p:any)=>p.discovery.participant='different-account'],
 ['wrong discovery home',(p:any)=>p.discovery.identity='different-memoir'],
 ['wrong discovery teaching',(p:any)=>p.discovery.teaching='0'.repeat(64)],
 ['bad discovery route',(p:any)=>p.discovery.routes=[{issuer:'a',target:'b',endpoint:'file:///private',grant:'g',name:'peer'}]],
 ['malformed doors',(p:any)=>p.doors=[{}]],
 ['bad required teaching',(p:any)=>p.requiredTeaching=['ordinary-page']],
 ['excess required teaching',(p:any)=>p.requiredTeaching=Array(513).fill('sys_purpose')],
 ['bad shared teaching',(p:any)=>p.sharedTeaching={}],
 ['unknown packet field',(p:any)=>p.unknown='unsupported'],
] as const)test(`host custody refuses ${name} in the accepted packet envelope`,async()=>{const x=await fixture({packet}),before=capturedBytes(x.capture.directory);assert.throws(()=>custody(x),{code:'legacy_host_custody'});assert.deepEqual(capturedBytes(x.capture.directory),before);});

test('a real interrupted delegated reader remains pending below the top-level client state',async()=>{
  const x=await fixture({mutate:async value=>{
    const now=Date.now(),home=value.identities[0][1],context=value.state.contexts[0][1],remote='m_0123456789abcdef0123456789abcdef',chains=new ClientReadingRoutes(()=>now);
    chains.addRoot('workshop',{issuer:home,target:remote,endpoint:'http://127.0.0.1:9/v1/commands',grant:'fictional-read-grant',name:'remote'});
    const route=chains.names.get('remote')![0]!,op=readingOperation(performance.now()+5000);
    const host={loaded:()=>undefined,account:async()=>({name:'workshop',identity:home,context,backend:{contract:async()=>value.state.contract,command:async()=>{throw Error('unused');},authorize:async()=>({token:'fictional-negative-read-authorization',context:'remote-read-context',expiresAt:now+60000,role:'external' as const,target:remote})}}),bind:()=>{},participant:()=>{}};
    const reader=await chains.reader(route,host,op),fetch=globalThis.fetch;
    try{globalThis.fetch=async()=>{throw Error('FICTIONAL_NETWORK_INTERRUPT');};await assert.rejects(reader.command({command:'read',arguments:{memoir:'remote',page:'index'}},value.state.contract,[],op),/FICTIONAL_NETWORK_INTERRUPT/);}finally{globalThis.fetch=fetch;}
    const retained=chains.snapshot();assert.ok(reader.snapshot().pending);new ClientReadingRoutes(()=>now,retained);assert.deepEqual(value.state.inflight,[]);assert.equal(value.output,undefined);value.state.chains=retained;
  }});
  assert.throws(()=>custody(x),/Delegated reading has an unresolved pending request/);
});
