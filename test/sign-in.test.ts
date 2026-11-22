import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPair,exportJWK,SignJWT } from 'jose';
import { mkdtempSync,mkdirSync,readFileSync,existsSync,writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { connectChatGPT } from '../src/chatgpt-auth.ts';
test('complete sign-in validates signed identity and stores only the issued registration (mock network)',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'memoir-login-test-'));const {privateKey,publicKey}=await generateKeyPair('RS256');
 const jwk={...await exportJWK(publicKey),kid:'fixture',alg:'RS256',use:'sig'};const fetchOriginal=globalThis.fetch;let nonce='';let requests=0;
 globalThis.fetch=async(input,init)=>{
  const url=String(input);requests++;
  if(url.endsWith('/oauth/token')){
   const form=init?.body as URLSearchParams;assert.equal(form.get('client_id'),'oaiapp_test');assert.equal(form.get('resource'),'https://api.openai.com/v1');
   const token=await new SignJWT({nonce,email:'fictional@example.invalid'}).setProtectedHeader({alg:'RS256',kid:'fixture'}).setIssuer('https://auth.openai.com').setAudience('oaiapp_test').setSubject('fictional-user').setIssuedAt().setExpirationTime('5m').sign(privateKey);
   return Response.json({id_token:token,access_token:'fictional-access',refresh_token:'fictional-refresh',expires_in:3600,scope:'openid chatgpt.tokens.use.direct'});
  }
  if(url.endsWith('/.well-known/openid-configuration'))return Response.json({issuer:'https://auth.openai.com',jwks_uri:'https://auth.openai.com/fixture-jwks'});
  if(url.endsWith('/fixture-jwks'))return Response.json({keys:[jwk]});
  throw new Error(`Unexpected mock network URL ${url}`);
 };
 try{
  const result=await connectChatGPT(directory,url=>{
   const auth=new URL(url);nonce=auth.searchParams.get('nonce')!;const callback=new URL(auth.searchParams.get('redirect_uri')!);
   callback.searchParams.set('state',auth.searchParams.get('state')!);callback.searchParams.set('client_id','oaiapp_test');callback.searchParams.set('code','fictional-code');void fetchOriginal(callback);
  });
  assert.equal(result.planUsage,true);assert.equal(result.email,'fictional@example.invalid');assert.equal(requests,3);
  const saved=JSON.parse(readFileSync(join(directory,'profile.json'),'utf8'));assert.equal(saved.subject,'fictional-user');assert.equal(saved.client,'oaiapp_test');
 }finally{globalThis.fetch=fetchOriginal;}
});

test('expired sign-in closes the listener, clears its lock and saves no credentials',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'memoir-login-timeout-'));let callback='';
 await assert.rejects(connectChatGPT(directory,url=>{callback=new URL(url).searchParams.get('redirect_uri')!;},30),/Sign-in timed out/);
 for(const lock of ['signin.lock','auth.lock'])assert.equal(existsSync(join(directory,lock)),false);
 assert.equal(existsSync(join(directory,'profile.json')),false);
 assert.ok(callback);await assert.rejects(fetch(callback));
});

for (const route of ['missing','failed','opened','manual'] as const) {
 test(`sign-in CLI provides a local fallback URL for the ${route} browser route when needed`,async()=>{
  const directory=mkdtempSync(join(tmpdir(),'memoir-login-browser-'));
  const profile=join(directory,'profile'),bin=join(directory,'bin');
  mkdirSync(bin);
  const opener=join(bin,process.platform==='darwin'?'open':'xdg-open');
  const browser=join(bin,'browser.mjs');
  if(route==='opened'){
   writeFileSync(opener,'#!/bin/sh\nexec "$FIXTURE_NODE" "$FIXTURE_BROWSER" "$1"\n',{mode:0o700});
   writeFileSync(browser,`
     const auth = new URL(process.argv[2]);
     const callback = new URL(auth.searchParams.get('redirect_uri'));
     callback.searchParams.set('state', auth.searchParams.get('state'));
     callback.searchParams.set('error', 'access_denied');
     const response = await fetch(callback);
     if (response.status !== 400) process.exitCode = 1;
   `);
  }else if(route!=='missing'){
   writeFileSync(opener,'#!/bin/sh\nexit 3\n',{mode:0o700});
  }
  const cli=fileURLToPath(new URL('../src/connect.ts',import.meta.url));
  const child=spawn(process.execPath,[cli,'login',profile,...(route==='manual'?['--manual-browser']:[])],{
   env:{PATH:bin,FIXTURE_NODE:process.execPath,FIXTURE_BROWSER:browser},timeout:60_000,
  });
  const closed=once(child,'close'),prefix='Open this sign-in URL locally: ';
  let errors='',shown=0,announcedPort=false;
  child.stderr.setEncoding('utf8').on('data',data=>{errors+=data;});
  try{
   for await (const line of createInterface({input:child.stdout})){
    if(line.startsWith('Callback port: '))announcedPort=true;
    if(!line.startsWith(prefix)||++shown!==1)continue;
    const auth=new URL(line.slice(prefix.length)),callback=new URL(auth.searchParams.get('redirect_uri')!);
    assert.equal(callback.hostname,'127.0.0.1');
    callback.searchParams.set('state',auth.searchParams.get('state')!);
    callback.searchParams.set('error','access_denied');
    assert.equal((await fetch(callback)).status,400);
   }
   assert.deepEqual(await closed,[1,null]);
   assert.match(errors,/sign-in was declined/);
   assert.equal(shown,route==='opened'?0:1);
   assert.equal(announcedPort,route==='manual');
   assert.equal(existsSync(join(profile,'profile.json')),false);
  }finally{child.kill();}
 });
}
