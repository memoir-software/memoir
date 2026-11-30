import test from 'node:test';
import assert from 'node:assert/strict';
import {chmodSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,statSync,symlinkSync,unlinkSync,writeFileSync} from 'node:fs';
import {tmpdir,hostname} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {changeClientConfiguration,previewClientConfiguration,type ClientConfigurationRequest,type ClientConfigurationHooks} from '../src/local-client-config.ts';
import {loadClientConfiguration,validateClientConfiguration} from '../src/client-config.ts';
import {localAdmin} from '../src/local-admin.ts';
import {createLocalUnit} from '../src/unit-creation.ts';
import {openUnitEngine} from '../src/unit-engine.ts';
import {changeUnitAccess} from '../src/unit-access.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {ownLocalInstance} from '../src/local-ownership.ts';
import {digest} from '../src/store.ts';
const connection={name:'work',endpoint:'https://work.example/v1/commands',token:'fictional-backend-secret',identity:'fictional-stable-identity',startup:true};
const config={connections:[connection]};
const save=(path:string,v:unknown)=>writeFileSync(path,JSON.stringify(v,null,2)+'\n',{mode:0o600});
const hash=(path:string)=>existsSync(path)?digest(readFileSync(path,'utf8')):null;
const read=(path:string)=>JSON.parse(readFileSync(path,'utf8'));
function fixture(t:any){
  const dir=mkdtempSync(join(realpathSync(tmpdir()),'memoir-config-')),path=join(dir,'client.json');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return {dir,path,request:{mode:'stdio',expectedHash:null,configuration:config} as ClientConfigurationRequest};
}
const stages:Parameters<NonNullable<ClientConfigurationHooks['at']>>[0][]=['bound','staged','renamed','published','complete','cleaned'];
for(const action of ['install','replace','retire'])for(const stage of stages)test(`${action} resumes after ${stage} with no secret journal after completion`,t=>{
  const f=fixture(t);if(action!=='install')save(f.path,{connections:[{...connection,token:'old-private-secret'}]});
  const request={...f.request,expectedHash:hash(f.path),configuration:action==='retire'?null:config};
  assert.throws(()=>changeClientConfiguration(f.path,'operation',request,{at:s=>{if(s===stage)throw Error('injected');}}),/injected/);
  const result=changeClientConfiguration(f.path,'operation',request);
  assert.equal(result.configuration,action==='retire'?'retired':'installed');
  assert.deepEqual(changeClientConfiguration(f.path,'operation',request),result);
  const dir=join(f.path+'.admin','operation');assert.deepEqual(readdirSync(dir),['receipt.json']);
  const receipt=readFileSync(join(dir,'receipt.json'),'utf8');
  for(const secret of [connection.token,'old-private-secret',connection.endpoint,connection.identity])assert.equal(receipt.includes(secret),false);
  assert.equal(JSON.stringify(result).includes(connection.token),false);
  assert.equal(statSync(dir).mode&0o777,0o700);assert.equal(statSync(join(dir,'receipt.json')).mode&0o777,0o600);
  if(action!=='retire'){assert.deepEqual(read(f.path),config);assert.equal(statSync(f.path).mode&0o777,0o600);}
  else assert.equal(existsSync(f.path),false);
});

test('spent operation keys never reinstall old access, including an exact ABA cycle',t=>{
  const f=fixture(t);save(f.path,config);const original=readFileSync(f.path,'utf8');
  const next={connections:[{...connection,token:'replacement-private-secret'}]},r={...f.request,expectedHash:hash(f.path),configuration:next};
  changeClientConfiguration(f.path,'replace',r);
  changeClientConfiguration(f.path,'back',{...f.request,expectedHash:hash(f.path),configuration:config});
  assert.equal(readFileSync(f.path,'utf8'),original);
  assert.equal(changeClientConfiguration(f.path,'replace',r).configuration,'superseded');
  assert.equal(readFileSync(f.path,'utf8'),original);
  const retire={...f.request,expectedHash:hash(f.path),configuration:null};
  changeClientConfiguration(f.path,'retire',retire);
  const install={...f.request,configuration:next};changeClientConfiguration(f.path,'fresh',install);
  assert.equal(changeClientConfiguration(f.path,'retire',retire).configuration,'superseded');assert.deepEqual(read(f.path),next);
  assert.throws(()=>changeClientConfiguration(f.path,'replace',{...r,configuration:config}),{code:'operation_key_reused'});
});

test('dry run and invalid preflight do not bind a key, create context state or touch bytes',t=>{
  const f=fixture(t),requestPath=join(f.dir,'request.json');save(requestPath,f.request);
  const names=readdirSync(f.dir),preview=localAdmin(['client-config',f.path,'first',requestPath,'--dry-run']);
  assert.ok('applied' in preview);assert.equal(preview.applied,false);
  assert.deepEqual(readdirSync(f.dir),names);
  assert.throws(()=>changeClientConfiguration(f.path,'first',{...f.request,expectedHash:'0'.repeat(64)}),{code:'client_configuration_changed'});
  assert.equal(existsSync(f.path+'.admin'),false);
  const applied=localAdmin(['client-config',f.path,'first',requestPath]);assert.ok('configuration' in applied);assert.equal(applied.configuration,'installed');
  const loaded=loadClientConfiguration(f.path,false);assert.equal(loaded.client!.connections[0].name,'work');loaded.client!.close();
});

test('pending work blocks successor operations; external edits and staged changes refuse',t=>{
  const f=fixture(t);save(f.path,config);
  const next={connections:[{...connection,token:'changed'}]},r={...f.request,expectedHash:hash(f.path),configuration:next};
  assert.throws(()=>changeClientConfiguration(f.path,'first',r,{at:s=>{if(s==='staged')throw Error('cut');}}),/cut/);
  assert.throws(()=>changeClientConfiguration(f.path,'second',r),{code:'client_configuration_pending'});
  const stage=join(f.path+'.admin','first','configuration.json'),original=readFileSync(stage,'utf8');save(stage,config);
  assert.throws(()=>changeClientConfiguration(f.path,'first',r),{code:'client_configuration_stage_changed'});writeFileSync(stage,original);
  const before=readFileSync(f.path,'utf8');save(f.path,{connections:[{...connection,startup:false}]});
  assert.throws(()=>changeClientConfiguration(f.path,'first',r),{code:'client_configuration_changed'});writeFileSync(f.path,before);
  assert.equal(changeClientConfiguration(f.path,'first',r).configuration,'installed');
});

test('a changed file between staging and publication is preserved',t=>{
  const f=fixture(t),other={connections:[{...connection,startup:false}]};
  assert.throws(()=>changeClientConfiguration(f.path,'race',f.request,{at:s=>{if(s==='staged')save(f.path,other);}}),{code:'client_configuration_changed'});
  assert.deepEqual(read(f.path),other);
});

test('ownership, private paths, known receipts and backend-instance boundaries are enforced',t=>{
  const f=fixture(t),root=f.path+'.admin';mkdirSync(root,{mode:0o700});const release=ownLocalInstance(root,'recovery');
  try{assert.throws(()=>changeClientConfiguration(f.path,'locked',f.request),{code:'processing_owned'});}finally{release();}
  assert.equal(existsSync(f.path),false);
  symlinkSync(join(f.dir,'missing'),f.path);assert.throws(()=>changeClientConfiguration(f.path,'link',f.request),{code:'symlink_refused'});unlinkSync(f.path);
  save(f.path,config);chmodSync(f.path,0o644);assert.throws(()=>previewClientConfiguration(f.path,{...f.request,expectedHash:hash(f.path)}),{code:'private_file_required'});chmodSync(f.path,0o600);
  const instance=join(f.dir,'instance');mkdirSync(instance,{mode:0o700});save(join(instance,'initialization.json'),{});
  assert.throws(()=>changeClientConfiguration(join(instance,'client.json'),'blocked',f.request),{code:'client_configuration_path'});
  const current={...f.request,expectedHash:hash(f.path)};changeClientConfiguration(f.path,'valid',current);
  save(join(root,'valid','unknown.json'),{});assert.throws(()=>changeClientConfiguration(f.path,'valid',current),{code:'client_configuration_unknown_file'});
});

test('one pure validator rejects unusable MCP client settings before any state is created',t=>{
  const f=fixture(t),token='fictional-mcp-client-token'.repeat(2),bundle={token,connections:[connection]};
  const invalid=[{bundles:[bundle,bundle]},{bundles:[bundle],publicUrl:'https://mcp-client.example'},
    {bundles:[{...bundle,token:'short'}]},{bundles:[]},{bundles:[{...bundle,connections:[]}]},
    {bundles:[{...bundle,connections:[connection,connection]}]},
    {bundles:[{...bundle,connections:[{...connection,endpoint:'http://untrusted.example'}]}]},
    {bundles:[bundle],publicUrl:'https://mcp-client.example/path',oauthDatabase:'/private/oauth.sqlite'}];
  for(const configuration of invalid){
    assert.throws(()=>validateClientConfiguration(configuration,true),/invalid_mcp_client_configuration/);
    assert.throws(()=>changeClientConfiguration(f.path,'invalid',{mode:'hosted',expectedHash:null,configuration}),/invalid_mcp_client_configuration/);
    assert.equal(existsSync(f.path+'.admin'),false);
    save(f.path,configuration);assert.throws(()=>loadClientConfiguration(f.path,true),/invalid_mcp_client_configuration/);
    assert.equal(existsSync(f.path+'.state'),false);rmSync(f.path);
  }
});

test('OAuth storage cannot overlap the configuration, its journal or context store',t=>{
  const f=fixture(t),token='fictional-mcp-client-token'.repeat(2);
  for(const oauthDatabase of [f.path,f.path+'.admin',join(f.path+'.admin','oauth.sqlite'),join(f.path+'.state','contexts.sqlite'),'relative.sqlite']){
    const request:ClientConfigurationRequest={mode:'hosted',expectedHash:null,configuration:{publicUrl:'https://mcp-client.example',oauthDatabase,bundles:[{token,connections:[connection]}]}};
    assert.throws(()=>changeClientConfiguration(f.path,'overlap',request),{code:'client_configuration_oauth_path'});
    assert.equal(existsSync(f.path+'.admin'),false);
  }
});

test('real creation and replacement deliveries install without changing their immutable source files',async t=>{
  const f=fixture(t),instance=join(f.dir,'unit'),created=createLocalUnit(instance,'workshop',{name:'Workshop',account:'Owner',endpoint:'http://127.0.0.1:9/v1/commands'});
  const engine=openUnitEngine(instance),server=createMemoryService(engine);
  server.listen(0,'127.0.0.1');await once(server,'listening');
  let client:ReturnType<typeof loadClientConfiguration>['client'];
  try{
    const endpoint=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`;
    const delivered={...read(created.connection!),endpoint},original=readFileSync(created.connection!,'utf8');
    changeClientConfiguration(f.path,'install',{...f.request,configuration:{connections:[delivered]}});
    client=loadClientConfiguration(f.path,false).client!;
    const started=await client.call({command:'startup'}),text=started.content.map((c:any)=>c.text).join('\n');
    const context=/Context ID: (c-[a-z0-9]+)/.exec(text)![1];assert.match(text,/# workshop \/ index/);
    const saved=await client.call({command:'contribute',context,arguments:{memoir:'workshop',text:'Fictional contributed knowledge',sources:'own account'}});assert.notEqual(saved.isError,true);
    client.close();client=undefined;
    const replacement=changeUnitAccess(instance,'replace',{operation:'replace',credential:created.account!,scope:null,endpoint,connection:'workshop'});
    const next=read(replacement.connection!);
    changeClientConfiguration(f.path,'replace',{...f.request,expectedHash:hash(f.path),configuration:{connections:[next]}});
    client=loadClientConfiguration(f.path,false).client!;
    const old=await client.call({command:'read',context,arguments:{memoir:'workshop',page:'index'}});assert.equal(old.isError,true);assert.match(JSON.stringify(old),/context_unknown/);
    const fresh=await client.call({command:'startup'});assert.notEqual(fresh.isError,true);
    client.close();client=undefined;
    changeClientConfiguration(f.path,'retire',{...f.request,expectedHash:hash(f.path),configuration:null});
    assert.equal(engine.connectionAccess(next.token).account,created.account);
    assert.equal(readFileSync(created.connection!,'utf8'),original);
    assert.deepEqual(read(replacement.connection!),next);
    assert.equal(existsSync(f.path+'.state'),true);
  }finally{
    client?.close();await new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});engine.close();
  }
});

test('malformed, live and foreign configuration owners cannot be taken over',t=>{
  const f=fixture(t),root=f.path+'.admin';mkdirSync(root,{mode:0o700});
  const valid={token:crypto.randomUUID(),host:hostname(),pid:process.pid,started:new Date().toISOString(),operation:'recovery'};
  for(const owner of [{token:'bad',host:hostname()},{...valid,pid:0},{...valid,started:'invalid'},
    {...valid,operation:'unknown'},{...valid,extra:true},valid,{...valid,host:'other-host'}]){
    const path=join(root,'processing-owner.json');save(path,owner);const before=readFileSync(path,'utf8');
    assert.throws(()=>changeClientConfiguration(f.path,'blocked',f.request),(error:any)=>['client_configuration_owned','processing_owned'].includes(error.code));
    assert.equal(readFileSync(path,'utf8'),before);assert.equal(existsSync(f.path),false);unlinkSync(path);
  }
});

test('OAuth paths cannot name backend data, another client state or the CLI request',t=>{
  const f=fixture(t),instance=join(f.dir,'backend');createLocalUnit(instance,'workshop',{name:'Initial',account:'Owner',endpoint:'http://127.0.0.1:9/v1/commands'});
  const database=join(instance,'unit.sqlite'),before=hash(database),token='fictional-mcp-client-token'.repeat(2),requestPath=join(f.dir,'request.json');
  const oauthPaths=[database,join(instance,'oauth.sqlite'),join(f.dir,'other.json.state','oauth.sqlite'),join(f.dir,'other.json.admin','oauth.sqlite'),requestPath];
  for(const oauthDatabase of oauthPaths){
    save(requestPath,{mode:'hosted',expectedHash:null,configuration:{publicUrl:'https://mcp-client.example',oauthDatabase,bundles:[{token,connections:[connection]}]}});
    for(const suffix of [[],['--dry-run']])assert.throws(()=>localAdmin(['client-config',f.path,'blocked',requestPath,...suffix]),{code:'client_configuration_oauth_path'});
    assert.equal(hash(database),before);assert.equal(existsSync(f.path+'.admin'),false);
  }
});

test('completed retry needs no retired OAuth directory and never recreates it',t=>{
  const f=fixture(t),oauth=join(f.dir,'oauth');mkdirSync(oauth,{mode:0o700});
  const request:ClientConfigurationRequest={mode:'hosted',expectedHash:null,configuration:{publicUrl:'https://mcp-client.example',oauthDatabase:join(oauth,'oauth.sqlite'),
    bundles:[{token:'fictional-mcp-client-token'.repeat(2),connections:[connection]}]}};
  changeClientConfiguration(f.path,'install',request);
  changeClientConfiguration(f.path,'retire',{mode:'hosted',expectedHash:hash(f.path),configuration:null});
  rmSync(oauth,{recursive:true});
  assert.equal(changeClientConfiguration(f.path,'install',request).configuration,'superseded');
  assert.equal(existsSync(f.path),false);assert.equal(existsSync(oauth),false);
});
