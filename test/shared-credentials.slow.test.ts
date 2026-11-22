import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,existsSync,symlinkSync,rmSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn,type ChildProcess} from 'node:child_process';
import {createServer} from 'node:http';
import {writeProtected} from '../src/chatgpt-auth.ts';
// Several processors may share one subscription sign-in: two instances whose
// credential directories resolve to one profile, one through a symlink.
const child=resolve('test/fixtures/shared-credentials-child.ts');
const profile=(expires:number)=>({host:'urn:uuid:fake',client:'fake-client',subject:'fake-person',idToken:'FAKE-ID-SECRET',accessToken:'FAKE-ACCESS-SECRET',refreshToken:'FAKE-REFRESH-SECRET',scopes:['chatgpt.tokens.use.direct'],expires});
async function until(check:()=>boolean,timeout=60_000){const start=Date.now();while(!check()){if(Date.now()-start>timeout)throw new Error('Timed out waiting for fixture state');await new Promise(r=>setTimeout(r,20));}}
function fixture(t:any){
  const root=mkdtempSync(join(tmpdir(),'memoir-shared-credentials-')),directory=join(root,'chatgpt'),alias=join(root,'alias');
  mkdirSync(directory);symlinkSync(directory,alias,'dir');writeProtected(join(directory,'profile.json'),profile(Date.now()+30_000));
  t.after(()=>rmSync(root,{recursive:true,force:true}));return {directory,alias};
}
/** A fictional identity origin that answers each refresh only once released. */
async function identityOrigin(t:any){
  let posts=0,release!:()=>void;const released=new Promise<void>(r=>{release=r;});
  const server=createServer(async(request,response)=>{
    if(request.method!=='POST'||request.url!=='/api/accounts/oauth/token'){response.writeHead(404);response.end();return;}
    posts++;await released;
    response.setHeader('content-type','application/json');response.end(JSON.stringify({access_token:'FAKE-NEW-ACCESS',refresh_token:'FAKE-NEW-REFRESH',expires_in:3600}));
  });
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{server.closeAllConnections();server.close();});
  const address=server.address();assert.ok(address&&typeof address==='object');
  return {endpoint:`http://127.0.0.1:${address.port}`,posts:()=>posts,release};
}
function peer(directory:string,endpoint:string,mode?:string){
  const p=spawn(process.execPath,[child,directory,endpoint,...(mode?[mode]:[])],{stdio:['ignore','pipe','pipe']});
  const out={lines:[] as any[],stderr:'',exit:null as number|null};
  let buffer='';p.stdout!.on('data',d=>{buffer+=d;const lines=buffer.split('\n');buffer=lines.pop()!;for(const l of lines)if(l.trim())out.lines.push(JSON.parse(l));});
  p.stderr!.on('data',d=>{out.stderr+=d;});
  const exited=new Promise<number|null>(r=>p.on('exit',code=>{out.exit=code;r(code);}));
  return {process:p,out,exited};
}
const guard=(p:ChildProcess)=>setTimeout(()=>p.kill('SIGKILL'),120_000).unref();

test('three processes sharing a symlinked profile near expiry refresh it once and all get the token',async t=>{
  const {directory,alias}=fixture(t),origin=await identityOrigin(t);
  const first=peer(directory,origin.endpoint);guard(first.process);
  await until(()=>origin.posts()===1);
  // The second process meets the first one's refresh in progress and waits.
  const second=peer(alias,origin.endpoint,'after-lock');guard(second.process);
  const third=peer(directory,origin.endpoint,'after-lock');guard(third.process);
  await until(()=>second.out.lines.some(l=>l.lockSeen)&&third.out.lines.some(l=>l.lockSeen));origin.release();
  assert.deepEqual(await Promise.all([first.exited,second.exited,third.exited]),[0,0,0],first.out.stderr+second.out.stderr+third.out.stderr);
  for(const p of [first,second,third])assert.equal(p.out.lines.find(l=>l.token)?.token,'FAKE-NEW-ACCESS');
  assert.equal(origin.posts(),1);assert.equal(existsSync(join(directory,'auth.lock')),false);
  const saved=JSON.parse(readFileSync(join(directory,'profile.json'),'utf8'));assert.equal(saved.refreshToken,'FAKE-NEW-REFRESH');
});

test('a killed refresher retains its lock until an operator verifies cessation and removes it',async t=>{
  const {directory,alias}=fixture(t),origin=await identityOrigin(t);
  const killed=peer(directory,origin.endpoint);guard(killed.process);
  await until(()=>origin.posts()===1);killed.process.kill('SIGKILL');await killed.exited;
  assert.ok(existsSync(join(directory,'auth.lock')));origin.release();
  const blocked=peer(alias,origin.endpoint,'bounded-wait');guard(blocked.process);
  assert.equal(await blocked.exited,1);assert.match(blocked.out.stderr,/connection_auth_locked/);
  assert.equal(origin.posts(),1);assert.ok(existsSync(join(directory,'auth.lock')));
  // Both attempted processors exited. This explicit fixture cleanup represents
  // the operator verifying cessation, never automatic stale-lock stealing.
  unlinkSync(join(directory,'auth.lock'));
  const next=peer(alias,origin.endpoint);guard(next.process);
  assert.equal(await next.exited,0,next.out.stderr);assert.equal(next.out.lines.find(l=>l.token)?.token,'FAKE-NEW-ACCESS');
  assert.equal(origin.posts(),2);assert.equal(existsSync(join(directory,'auth.lock')),false);
});
