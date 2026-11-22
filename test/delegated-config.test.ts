import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {chmodSync,mkdtempSync,realpathSync,writeFileSync,symlinkSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {loadPrivateReadingConfiguration,validateDelegatedConfiguration,loadMemoirAuthority} from '../src/delegated-config.ts';
import {readPrivateConfiguration} from '../src/private-configuration.ts';
import {delegatedAdmin} from '../src/delegated-admin.ts';
const key=()=>generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'jwk'});
const config=()=>({endpoint:'https://finance.example/v1/commands',issuers:[{memoir:'finance',kid:'one',privateJwk:key(),routes:[{target:'company',endpoint:'https://company.example/v1/commands',grant:'grant',name:'company'}]}]});
test('shared private configuration validates exact shapes, keys, endpoints and choices',()=>{
  const c=config();assert.deepEqual(validateDelegatedConfiguration(c),c);
  for(const mutate of [(v:any)=>v.extra=true,(v:any)=>v.issuers.push(v.issuers[0]),(v:any)=>v.endpoint='http://outside.example/v1/commands',
    (v:any)=>v.issuers[0].privateJwk.extra='secret',(v:any)=>v.issuers[0].privateJwk.d=key().d,
    (v:any)=>v.issuers[0].routes.push({...v.issuers[0].routes[0],grant:'another'}),
    (v:any)=>v.issuers[0].routes[0].endpoint='https://user:secret@example.com/v1/commands',
    (v:any)=>v.issuers[0].routes[0].name='system',
    (v:any)=>v.issuers[0].routes=Array.from({length:129},(_,n)=>({target:'company',grant:String(n),endpoint:'https://company.example/v1/commands'}))]){
    const v=structuredClone(c);mutate(v);assert.throws(()=>validateDelegatedConfiguration(v),{code:'delegated_configuration'});
  }
  const overlap=structuredClone(c);overlap.issuers[0].routes.push({target:'company',grant:'new-grant',endpoint:'https://company.example/v1/commands',name:'company-new'});assert.ok(validateDelegatedConfiguration(overlap));
});
test('private reader/worker files refuse unsafe paths, duplicate JSON and bounded malformed input without echoing secrets',()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-private-config-'))),path=join(root,'config.json'),c=config();
  writeFileSync(path,JSON.stringify({delegated:c}),{mode:0o600});assert.throws(()=>loadPrivateReadingConfiguration(path),'inline-key runtime files are retired');
  const authority=join(root,'authority.json');writeFileSync(authority,JSON.stringify({format:'memoir-authority-1',...c.issuers[0],routes:c.issuers[0].routes.map(({endpoint,...r})=>r)}),{mode:0o600});
  const fileConfig={endpoint:c.endpoint,issuers:[{authority}]},addresses={company:'https://company.example/v1/commands'};
  const write=(v:any)=>writeFileSync(path,JSON.stringify({addresses,...v,...(v.delegated?{delegated:fileConfig}:{})}),{mode:0o600});write({delegated:c});
  assert.deepEqual(loadPrivateReadingConfiguration(path).delegated,{endpoint:c.endpoint,issuers:[{...c.issuers[0]}]},'an addressed authority route is enabled with its one address');
  const connection={from:'finance',name:'company',target:'company',grant:'grant'};
  write({delegated:c,connections:[connection]});assert.equal(loadPrivateReadingConfiguration(path).connections![0].endpoint,addresses.company);
  write({connections:[{...connection,grant:undefined,token:'fictional-token'}]});assert.equal(loadPrivateReadingConfiguration(path).connections!.length,1);
  write({delegated:c,connections:[{...connection,grant:'unknown'}]});assert.throws(()=>loadPrivateReadingConfiguration(path));
  write({delegated:c,connections:[{...connection,target:'unaddressed'}]});assert.throws(()=>loadPrivateReadingConfiguration(path),{code:'delegated_configuration'});
  write({addresses:{},delegated:c});assert.deepEqual(loadPrivateReadingConfiguration(path).delegated!.issuers[0].routes,[],'an unaddressed target is not advertised');
  for(const bad of [{company:'http://outside.example/v1/commands'},{company:'https://company.example/v1/other'},{company:{endpoint:'https://company.example/v1/commands'}},{company:{lifecycle:'missing.sqlite'}}]){write({addresses:bad,delegated:c});assert.throws(()=>loadPrivateReadingConfiguration(path));}
  for(const raw of ['{"delegated":{},"delegated":{}}','{"secret":"DO-NOT-ECHO",',' '.repeat(256*1024+1)]){writeFileSync(path,raw);assert.throws(()=>readPrivateConfiguration(path),(e:any)=>e.code==='delegated_configuration'&&!e.message.includes('DO-NOT-ECHO'));}
  write({delegated:c});chmodSync(path,0o644);assert.throws(()=>loadPrivateReadingConfiguration(path));chmodSync(path,0o600);
  const link=join(root,'link');symlinkSync(path,link);assert.throws(()=>loadPrivateReadingConfiguration(link));
  const dir=join(root,'dir');mkdirSync(dir);symlinkSync(root,join(dir,'parent'));assert.throws(()=>loadPrivateReadingConfiguration(join(dir,'parent','config.json')));
});
test('retired per-route and per-connection addresses refuse by name; config-check reports addresses without secrets',()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-retired-config-'))),path=join(root,'reading.json'),c=config(),address='https://company.example/v1/commands';
  const authority=join(root,'authority.json');writeFileSync(authority,JSON.stringify({format:'memoir-authority-1',...c.issuers[0],routes:c.issuers[0].routes.map(({endpoint,...r})=>r)}),{mode:0o600});
  const save=(v:any)=>writeFileSync(path,JSON.stringify(v),{mode:0o600});
  // The live shape before identity-bound passes: each issuer route copied the target's URL as the pass audience.
  for(const routes of [[{grant:'grant',audience:address}],[{grant:'grant',endpoint:address}],[{grant:'grant',lifecycle:'routes.sqlite'}]]){
    save({delegated:{endpoint:c.endpoint,issuers:[{authority,routes}]}});
    assert.throws(()=>loadPrivateReadingConfiguration(path),(e:any)=>e.code==='delegated_configuration_retired'&&/addresses/.test(e.message));
  }
  assert.throws(()=>validateDelegatedConfiguration({...c,issuers:[{...c.issuers[0],routes:[{target:'company',audience:address,grant:'grant'}]}]}),{code:'delegated_configuration_retired'});
  const connection={from:'finance',name:'company',target:'company',grant:'grant'};
  for(const extra of [{endpoint:address},{lifecycle:'routes.sqlite'}]){
    save({addresses:{company:address},connections:[{...connection,...extra}],delegated:{endpoint:c.endpoint,issuers:[{authority}]}});
    assert.throws(()=>loadPrivateReadingConfiguration(path),{code:'delegated_configuration_retired'});
  }
  save({addresses:{company:address},connections:[connection],delegated:{endpoint:c.endpoint,issuers:[{authority}]}});
  const checked=delegatedAdmin(['config-check',path]) as any,wire=JSON.stringify(checked);
  assert.deepEqual(checked,{valid:true,endpoint:c.endpoint,issuers:[{memoir:'finance',kid:'one',routes:[{target:'company',grant:'grant',endpoint:address,name:'company'}]}],
    connections:[{from:'finance',name:'company',target:'company',endpoint:address,signed:true}]});
  assert.equal(wire.includes(c.issuers[0].privateJwk.d!),false);
  rmSync(root,{recursive:true,force:true});
});
test('operator keys stay private and descriptors authenticate identity as well as public key',()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-key-admin-'))),path=join(root,'issuer.json');
  const result=delegatedAdmin(['key-new',path,'finance','one']);
  assert.equal((result as any).created,true);assert.ok(!(result as any).publicJwk.d);assert.deepEqual({...result,created:undefined},{...delegatedAdmin(['descriptor',path,'finance']),created:undefined});
  assert.throws(()=>delegatedAdmin(['key-new',path,'finance','two']));
  assert.equal(loadMemoirAuthority(path).kid,'one');
});
