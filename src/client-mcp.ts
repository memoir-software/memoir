/** Local stdio and each hosted connection bundle use the same AI-facing adapter. */
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {closeSync,openSync} from 'node:fs';
import {dirname} from 'node:path';
import {MemoirClient} from './memoir-client.ts';
import {contextTool,connectorTool} from './memoir-tool.ts';
import {contextBinding,connectorBinding,hostOrigins,protocols,mcpPath} from './mcp-protocol.ts';
import {createOAuth} from './oauth.ts';
import {authPeer,createAuthFailures} from './mcp-auth-failures.ts';
import {publicIcon,serverIcons} from './public-icons.ts';
import {serverInfo} from './release.ts';
import {checkedPath,privateDirectory,privateFile} from './private-files.ts';
export const clientDelivery=Symbol('clientDelivery');
export function createClientMcp(client:MemoirClient,autoDeliver=true,options:{connector?:boolean;publicUrl?:string}={}) {
  return async(message:any):Promise<any>=>{
    const error=(code:number,text:string)=>({jsonrpc:'2.0',id:message?.id??null,error:{code,message:text}});
    if(!message||Array.isArray(message)||message.jsonrpc!=='2.0')return error(-32600,'Invalid JSON-RPC request.');
    if(typeof message.method==='string'?message.id===undefined:'result' in message||'error' in message)return undefined;
    if(typeof message.method!=='string')return error(-32600,'Invalid JSON-RPC request.');
    let result:any,delivery:string|undefined;
    switch(message.method){
      case 'initialize':{
        const protocolVersion=protocols.includes(message.params?.protocolVersion)?message.params.protocolVersion:protocols.at(-1),icons=serverIcons(options.publicUrl);
        result={protocolVersion,capabilities:{tools:{}},serverInfo:protocolVersion==='2025-11-25'&&icons?{...serverInfo,icons}:serverInfo,
          instructions:options.connector?connectorBinding:contextBinding};break;
      }
      case 'ping':result={};break;
      case 'tools/list':result={tools:[options.connector?connectorTool:contextTool]};break;
      case 'tools/call':
        if(message.params?.name!=='memoir')return error(-32602,'Call the memoir tool.');
        {const packet=await client.prepare(message.params.arguments);result=packet.result;delivery=packet.delivery;
        if(autoDeliver)client.delivered(delivery);break;}
      default:return error(-32601,'Method not found.');
    }
    return {jsonrpc:'2.0',id:message.id,result,...(delivery?{[clientDelivery]:delivery}:{})};
  };
}
export interface ClientBundle {token:string;client:MemoirClient;}
/** Each private token names one independently configured bundle. Hosting beside
 * a memoir server grants no access and requires no local Engine or account. */
export function createClientService(bundles:ClientBundle[],options:{publicUrl?:string;oauthDatabase?:string}={}) {
  const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
  if(!Array.isArray(bundles)||!bundles.length||bundles.length>128||bundles.some(b=>typeof b.token!=='string'||!/^[A-Za-z0-9_-]{32,256}$/.test(b.token)||!(b.client instanceof MemoirClient))||
    new Set(bundles.map(b=>b.token)).size!==bundles.length||new Set(bundles.map(b=>b.client)).size!==bundles.length)throw Error('invalid_mcp_client_configuration');
  if((options.publicUrl===undefined)!==(options.oauthDatabase===undefined)||options.publicUrl!==undefined&&!serverIcons(options.publicUrl))throw Error('invalid_mcp_client_configuration');
  const entries=new Map(bundles.map(({token,client})=>[hash(token),{client,
    direct:createClientMcp(client,false,{publicUrl:options.publicUrl}),connector:createClientMcp(client,false,{connector:true,publicUrl:options.publicUrl})}]));
  const acceptsToken=(token:string)=>entries.has(hash(token));
  // The MCP client's OAuth state belongs in its own private directory. It is not
  // a memoir database. Existing state must retain owner-only permissions.
  if(options.oauthDatabase){
    privateDirectory(dirname(options.oauthDatabase));checkedPath(options.oauthDatabase,true);
    try{closeSync(openSync(options.oauthDatabase,'wx',0o600));}catch(error){if((error as NodeJS.ErrnoException).code!=='EEXIST')throw error;privateFile(options.oauthDatabase);}
  }
  const oauth=options.publicUrl?createOAuth({database:options.oauthDatabase!,issuer:options.publicUrl,acceptsToken}):undefined;
  const authFailure=createAuthFailures();
  const server=createServer({requestTimeout:30_000,headersTimeout:10_000,maxHeaderSize:8192},(req,res)=>{
    const reply=(status:number,result?:any,headers:Record<string,string>={})=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff',connection:'close',...headers});res.end(result===undefined?undefined:JSON.stringify(result));};
    const handle=async()=>{
      if(publicIcon(req,res)||await oauth?.handle(req,res))return;
      if(req.url!==mcpPath){reply(404);return;}
      if(req.method!=='POST'){reply(405,undefined,{allow:'POST'});return;}
      if(req.headers.origin&&!hostOrigins.has(req.headers.origin)){reply(403);return;}
      if((req.headers['content-type']??'').split(';')[0].trim().toLowerCase()!=='application/json'){reply(415);return;}
      const auth=req.headers.authorization,bearer=auth?.startsWith('Bearer ')?auth.slice(7).trim():'';
      const granted=oauth?.connectionToken(bearer),token=granted??bearer,entry=entries.get(hash(token));
      const unauthorized=()=>{const failure=bearer?authFailure(authPeer(req)):{status:401,retryAfter:0};reply(failure.status,undefined,
        {'www-authenticate':oauth?.challenge??'Bearer realm="memoir"',...(failure.retryAfter?{'retry-after':String(failure.retryAfter)}:{})});};
      if(!entry){unauthorized();return;}
      const chunks:Buffer[]=[];let size=0;
      for await(const chunk of req){size+=chunk.length;if(size>4*1024*1024){reply(413);return;}chunks.push(chunk);}
      let message:any;try{message=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{reply(400,{error:'invalid_request'});return;}
      if(!acceptsToken(token)){unauthorized();return;}
      const result=await (granted===undefined?entry.direct:entry.connector)(message);
      if(!acceptsToken(token)){unauthorized();return;}
      if(result?.[clientDelivery])res.once('finish',()=>entry.client.delivered(result[clientDelivery]));
      reply(result===undefined?202:200,result);
    };
    void handle().catch(()=>{if(!res.headersSent)reply(500,{error:'request_failed',message:'Inspect retained effects before retrying a contribution.'});else res.destroy();});
  });
  server.maxConnections=64;
  server.on('close',()=>{oauth?.close();for(const b of bundles)b.client.close();});
  return server;
}
