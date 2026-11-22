/** Test helpers for the real AI path: an AI host speaks MCP to the Memoir
 * MCP client, which reaches each memoir server through its /v1/commands. */
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {createClientService} from '../src/client-mcp.ts';
import {MemoirClient,HttpCommandBackend} from '../src/memoir-client.ts';
import {repeatableRead} from '../src/command-api.ts';

/** An in-process Memoir MCP client for one credential on one server. Its
 * `context` maps a client context ID to the server's own context ID. */
export async function mcpClient(commands:string,credential:string,name='memoir'){
  const token=randomBytes(32).toString('base64url'),client=new MemoirClient([{name,backend:new HttpCommandBackend(commands,credential)}]);
  const server=createClientService([{token,client}]);server.listen(0,'127.0.0.1');await once(server,'listening');
  return {endpoint:`http://127.0.0.1:${(server.address() as any).port}/v1/mcp`,token,
    serverContext:(context:string):string|undefined=>(client as any).contexts.get(context)?.contexts.get(name),
    close:()=>new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();})};
}
/** Socket test helper using the same public contract as native MCP hosts. */
export function directClient(endpoint:string,credential:string) {
 let id=0,context:string|undefined;
 const rpc=async(method:string,params?:unknown)=>{
  const response=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${credential}`},body:JSON.stringify({jsonrpc:'2.0',id:++id,method,params})});
  if(!response.ok)throw Error(`HTTP ${response.status}`);
  const result=await response.json() as any;if(result.error)throw Error(JSON.stringify(result.error));return result.result;
 };
 const call=async(command:string,args:any={})=>rpc('tools/call',{name:'memoir',arguments:{command,...(context?{context}:{}),arguments:args}});
 return {rpc,call,async startup(){const result=await call('startup');if(result.isError)throw Error(result.content[0].text);context=/^Context ID: (\S+)\./.exec(result.content[0].text)?.[1];if(!context)throw Error('Startup supplied no context');return result;}};
}
/** A host on the Memoir MCP client in front of `commands`, for one credential. */
export async function hostedClient(commands:string,credential:string,name='memoir'){
  const mcp=await mcpClient(commands,credential,name);
  return {...directClient(mcp.endpoint,mcp.token),mcp,close:mcp.close};
}
/** A person's UI on a server's /v1/commands: account commands without a
 * context, and the large-output operations, with only the account's token. */
export function commandsClient(endpoint:string,token:string){
  let current:{api:string;teaching:string;version:string|null}|undefined;
  const post=(body:unknown,headers:Record<string,string>={})=>fetch(endpoint,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${token}`,...headers},body:JSON.stringify(body)});
  const contract=async()=>{if(!current){const response=await post({operation:'contract'});if(!response.ok)throw Error(`HTTP ${response.status}`);const {api,teaching,version}=(await response.json() as any).result;current={api,teaching,version};}return current;};
  /** One account command's parsed answer; throws on an HTTP refusal. */
  const command=async(name:string,args:Record<string,unknown>={})=>{
    const response=await post({operation:'command',contract:await contract(),alias:'memoir',input:{command:name,arguments:args}});
    if(!response.ok)throw Error(`HTTP ${response.status}`);
    const result=(await response.json() as any).result.result;return {isError:!!result.isError,json:JSON.parse(result.content[0].text)};
  };
  return {post,contract,command};
}

/** The last retained protected request of each token's context, which the
 * next call in that context acknowledges, as the Memoir MCP client does. */
const pending=new Map<string,string>();
/** A client as the server sees it: one bearer token, one `command` request per
 * call, acknowledging retained results as the Memoir MCP client does. Server
 * context IDs stay visible: a fresh startup's result carries `issued`. */
export function commandHost(endpoint:string,token:string,headers:Record<string,string>={}){
  let current:any;
  const post=(body:unknown,extra:Record<string,string>={})=>fetch(endpoint,{method:'POST',
    headers:{'content-type':'application/json',authorization:`Bearer ${token}`,...headers,...extra},
    body:typeof body==='string'?body:JSON.stringify(body)});
  const contract=async()=>{if(!current){const {api,teaching,version}=(await (await post({operation:'contract'})).json() as any).result;current={api,teaching,version};}return current;};
  const call=async(command:string,args?:unknown,context?:string)=>{
    const input={command,...(context===undefined?{}:{context}),...(args===undefined?{}:{arguments:args as Record<string,unknown>})};
    const requestId=crypto.randomUUID(),acknowledge=context===undefined?undefined:pending.get(token+'\n'+context);
    const r=await post({operation:'command',contract:await contract(),alias:'memoir',input,requestId,...(acknowledge?{acknowledge}:{})});
    const body=await r.json() as any;assert.equal(r.status,200,JSON.stringify(body));
    const packet=body.result;
    if(packet.context&&!repeatableRead(input))pending.set(token+'\n'+packet.context,requestId);
    return Object.assign(packet.result,command==='startup'&&context===undefined&&!packet.result.isError?{issued:packet.context}:{});
  };
  return {post,contract,call};
}
