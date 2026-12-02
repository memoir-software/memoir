import test from 'node:test';
import assert from 'node:assert/strict';
import {accountResponse} from '../src/account-http.ts';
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
  assert.throws(()=>validateAccounts([{...account,placement:{memoir}}],true));
  assert.throws(()=>validateAccounts([{...account,endpoint:'http://127.0.0.1:4319/mcp'}],true),{message:'invalid_mcp_client_configuration'});
});
