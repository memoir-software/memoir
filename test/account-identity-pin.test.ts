import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {accountResponse,forgetPin,pinBound} from '../src/account-http.ts';
import {validateAccounts} from '../src/client-accounts.ts';

const endpoint='https://memoir.example/v1/commands',memoir='m_'+'a'.repeat(32);
/** A fictional server: it answers the contract for `serves` and echoes any other operation. */
function server(serves:string,contractStatus=200){
  const calls:{operation:string;authorization:string|null}[]=[];
  const fetchImpl=(async(url:string,init:RequestInit)=>{
    const body=JSON.parse(String(init.body));
    calls.push({operation:body.operation,authorization:new Headers(init.headers).get('authorization')});
    if(body.operation==='contract')return new Response(JSON.stringify(contractStatus===200?{result:{api:'0.4',identity:serves}}:{error:'unauthorized'}),{status:contractStatus});
    return new Response(JSON.stringify({result:{echo:body.operation}}),{status:200});
  }) as typeof fetch;
  return {calls,fetchImpl};
}

test('an unplaced account that names its memoir is held to that name before anything else is asked',async()=>{
  const {calls,fetchImpl}=server(memoir),account={endpoint,token:'fictional-token',identity:memoir};
  assert.deepEqual(await (await accountResponse(account,{operation:'current_pages'},fetchImpl)).json(),{result:{echo:'current_pages'}});
  await accountResponse(account,{operation:'reading_history'},fetchImpl);
  // The pin is compared once per account, on the contract, with the account's own token.
  assert.deepEqual(calls.map(c=>c.operation),['contract','current_pages','reading_history']);
  assert.ok(calls.every(c=>c.authorization==='Bearer fictional-token'));
});

test('another memoir at the address receives the contract request and nothing after it',async()=>{
  const {calls,fetchImpl}=server('m_'+'b'.repeat(32)),account={endpoint,token:'fictional-token',identity:memoir};
  await assert.rejects(accountResponse(account,{operation:'current_pages'},fetchImpl),{message:'connection_identity',code:'connection_identity'});
  await assert.rejects(accountResponse(account,{operation:'contract'},fetchImpl),{code:'connection_identity'});
  assert.deepEqual(calls.map(c=>c.operation),['contract']);
});

test('a refused contract is the answer to the request, which is not sent, and is asked again later',async()=>{
  const refused=server(memoir,401),account={endpoint,token:'fictional-token',identity:memoir};
  // Two requests at once share the one contract call, and each can read the refusal.
  const responses=await Promise.all([accountResponse(account,{operation:'current_pages'},refused.fetchImpl),accountResponse(account,{operation:'reading_history'},refused.fetchImpl)]);
  for(const response of responses){assert.equal(response.status,401);assert.deepEqual(await response.json(),{error:'unauthorized'});}
  assert.deepEqual(refused.calls.map(c=>c.operation),['contract']);
  const restored=server(memoir);
  assert.equal((await accountResponse(account,{operation:'current_pages'},restored.fetchImpl)).status,200);
  assert.deepEqual(restored.calls.map(c=>c.operation),['contract','current_pages']);
});

test('an answer that names no memoir stops the request and is asked again',async()=>{
  // A proxy's maintenance page, then a contract without an identity: neither is another memoir.
  const account={endpoint,token:'fictional-token',identity:memoir},answers=['<html>Back soon</html>',JSON.stringify({result:{api:'0.4'}})];
  const operations:string[]=[];
  const unreadable=(async(_url:string,init:RequestInit)=>{operations.push(JSON.parse(String(init.body)).operation);return new Response(answers.shift(),{status:200});}) as typeof fetch;
  for(let attempt=0;attempt<2;attempt++)await assert.rejects(accountResponse(account,{operation:'current_pages'},unreadable),{code:'connection_identity'});
  assert.deepEqual(operations,['contract','contract']);
  // The same account object reaches its memoir once the address answers properly again.
  const restored=server(memoir);
  assert.equal((await accountResponse(account,{operation:'current_pages'},restored.fetchImpl)).status,200);
  assert.deepEqual(restored.calls.map(c=>c.operation),['contract','current_pages']);
});

/** A fictional server whose contract answer is held until released, and which honours the request's signal. */
function held(serves:string){
  const calls:string[]=[];let release!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;});
  const fetchImpl=(async(_url:string,init:RequestInit)=>{
    const body=JSON.parse(String(init.body)),signal=init.signal;calls.push(body.operation);
    if(body.operation!=='contract')return new Response(JSON.stringify({result:{echo:body.operation}}),{status:200});
    await new Promise<void>((resolve,reject)=>{gate.then(resolve);signal?.addEventListener('abort',()=>reject(signal.reason),{once:true});});
    return new Response(JSON.stringify({result:{api:'0.4',identity:serves}}),{status:200});
  }) as typeof fetch;
  return {calls,fetchImpl,release};
}
const settled=(pending:Promise<unknown>)=>Promise.race([pending.then(()=>'answered',error=>String(error?.name)),new Promise<string>(resolve=>setTimeout(()=>resolve('waiting'),100))]);

test('a caller that gives up during the contract does not take the other callers with it',async()=>{
  const {calls,fetchImpl,release}=held(memoir),account={endpoint,token:'fictional-token',identity:memoir},first=new AbortController();
  const gone=accountResponse(account,{operation:'current_pages'},fetchImpl,first.signal);
  const patient=accountResponse(account,{operation:'reading_history'},fetchImpl,new AbortController().signal);
  const unbounded=accountResponse(account,{operation:'monitor'},fetchImpl);
  first.abort();
  await assert.rejects(gone,{name:'AbortError'});
  release();
  assert.equal((await patient).status,200);assert.equal((await unbounded).status,200);
  assert.deepEqual(calls.sort(),['contract','monitor','reading_history']);
});

test('a caller waiting on another caller\'s contract stops at its own signal',async()=>{
  const {calls,fetchImpl,release}=held(memoir),account={endpoint,token:'fictional-token',identity:memoir},second=new AbortController();
  const first=accountResponse(account,{operation:'current_pages'},fetchImpl);
  const waiter=accountResponse(account,{operation:'reading_history'},fetchImpl,second.signal);
  second.abort();
  assert.equal(await settled(waiter),'AbortError');
  release();
  assert.equal((await first).status,200);
  assert.deepEqual(calls,['contract','current_pages']);
});

test('a contract that never answers ends by itself, for callers without a signal too, and is asked again',async t=>{
  const bound=pinBound.ms;pinBound.ms=20;t.after(()=>{pinBound.ms=bound;});
  assert.equal(bound,20_000);
  const {fetchImpl}=held(memoir),account={endpoint,token:'fictional-token',identity:memoir};
  await assert.rejects(accountResponse(account,{operation:'current_pages'},fetchImpl),{name:'TimeoutError'});
  const restored=server(memoir);
  assert.equal((await accountResponse(account,{operation:'current_pages'},restored.fetchImpl)).status,200);
  assert.deepEqual(restored.calls.map(c=>c.operation),['contract','current_pages']);
});

test('a contract mismatch on a command has the shared transport compare the memoir\'s name again',async()=>{
  const {accountCommand}=await import(new URL('../clients/common/transport.mjs',import.meta.url).href);
  const account={endpoint,token:'fictional-token',identity:memoir},other='m_'+'b'.repeat(32),calls:string[]=[];
  let serves=memoir;
  const fetchImpl=(async(_url:string,init:RequestInit)=>{
    const body=JSON.parse(String(init.body));calls.push(body.operation);
    if(body.operation==='contract')return Response.json({result:{api:'0.4',identity:serves,version:serves}});
    // Each memoir refuses a command prepared under the other's contract.
    return body.contract.version===serves?Response.json({result:{result:serves}}):Response.json({error:'contract_mismatch'},{status:409});
  }) as typeof fetch;
  assert.equal(await accountCommand(account,'memoirs',{},fetchImpl),memoir);
  // The address now answers for another memoir, which accepts the token.
  serves=other;calls.length=0;
  await assert.rejects(accountCommand(account,'memoirs',{},fetchImpl),{code:'connection_identity'});
  assert.deepEqual(calls,['command','contract']);
  await assert.rejects(accountResponse(account,{operation:'current_pages'},fetchImpl),{code:'connection_identity'});
  assert.deepEqual(calls,['command','contract']);
});

test('a pin forgotten while a caller waits is compared again, and another memoir\'s name stays remembered',async()=>{
  const first=held(memoir),other=server('m_'+'b'.repeat(32)),account={endpoint,token:'fictional-token',identity:memoir};
  const waiter=accountResponse(account,{operation:'current_pages'},first.fetchImpl);
  forgetPin(account);   // the server changed while the first contract was in flight
  await assert.rejects(accountResponse(account,{operation:'reading_history'},other.fetchImpl),{code:'connection_identity'});
  first.release();      // the earlier contract still answers for the named memoir
  await assert.rejects(waiter,{code:'connection_identity'});
  forgetPin(account);
  await assert.rejects(accountResponse(account,{operation:'monitor'},other.fetchImpl),{code:'connection_identity'});
  assert.deepEqual(first.calls,['contract']);assert.deepEqual(other.calls.map(c=>c.operation),['contract']);
});

test('an account without a name for its memoir is called as before',async()=>{
  const {calls,fetchImpl}=server(memoir);
  await accountResponse({endpoint,token:'fictional-token'},{operation:'current_pages'},fetchImpl);
  assert.deepEqual(calls.map(c=>c.operation),['current_pages']);
});

test('the shared account format accepts the connection of a new memoir and still refuses a false placement',()=>{
  // unit-create returns these fields for a new memoir, which has no placement signing key.
  const created={name:'my-memoir',endpoint:'http://127.0.0.1:4319/v1/commands',token:'fictional-token',identity:memoir,startup:true};
  validateAccounts([created],true);
  validateAccounts([created]);
  const {startup:_,...account}=created;
  // A placement that is present must be valid and name the same memoir and endpoint.
  const {publicKey}=generateKeyPairSync('ec',{namedCurve:'P-256'}),{kty,crv,x,y}=publicKey.export({format:'jwk'});
  const placed=(names:string,at:string)=>({memoir:names,generation:1,publicKey:{kty,crv,x,y},placement:'c'.repeat(64),address:{endpoint:at,sequence:0}});
  validateAccounts([{...account,placement:placed(memoir,account.endpoint)}],true);
  assert.throws(()=>validateAccounts([{...account,placement:placed('m_'+'b'.repeat(32),account.endpoint)}],true),{message:'invalid_mcp_client_configuration'});
  assert.throws(()=>validateAccounts([{...account,placement:placed(memoir,'http://127.0.0.1:4320/v1/commands')}],true),{message:'invalid_mcp_client_configuration'});
  assert.throws(()=>validateAccounts([{...account,placement:{memoir}}],true));
  assert.throws(()=>validateAccounts([{...account,endpoint:'http://127.0.0.1:4319/mcp'}],true),{message:'invalid_mcp_client_configuration'});
});
