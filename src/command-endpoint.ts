import {dirname} from 'node:path';
import {answerUnitPlacementChallenge} from './unit-lifecycle.ts';
import {serviceFailure,emergencyHalted,unavailableMessage} from './availability.ts';
import type {UpdateAvailability} from './update-availability.ts';
/** The server's one command and authentication surface, `POST /v1/commands`.
 * Every caller is a client: the Memoir MCP client, the personal menu or a
 * custom UI. Host-neutral; no model-specific framing. */
import type {IncomingMessage,ServerResponse} from 'node:http';
import type {Engine} from './engine/core.ts';
import {createCommandApi} from './command-api.ts';
import {MemoirError} from './store.ts';
import {createAuthFailures,authPeer} from './mcp-auth-failures.ts';
import {createDelegatedIssuer,verifyDelegatedAuthorization,verifyDelegatedProof,checkDelegatedPrincipal,type DelegatedConfiguration,type DelegatedPrincipal} from './delegated-read-auth.ts';
import {createRemoteWorkerApi,createDelegatedReadApi,remoteReadCredential} from './remote-worker-api.ts';
import {createReadableExportStream} from './readable-export-stream.ts';
export const commandPath='/v1/commands';
export function createCommandEndpoint(engine:Engine,options:{updates?:UpdateAvailability;testMode?:boolean;delegated?:DelegatedConfiguration}={}) {
  const api=createCommandApi(engine,options),workerRead=createRemoteWorkerApi(engine),failures=createAuthFailures(),delegatedRead=createDelegatedReadApi(engine),issuer=options.delegated&&createDelegatedIssuer(engine,options.delegated),readableExport=createReadableExportStream(engine);
  return async(req:IncomingMessage,res:ServerResponse)=>{
    const reply=(status:number,body:unknown)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff',connection:'close'});res.end(JSON.stringify(body));};
    if(emergencyHalted(engine.store)){reply(503,{error:'memoir_unavailable',message:unavailableMessage});return;}
    try{
    if(req.method!=='POST'||req.headers.origin||(req.headers['content-type']??'').split(';')[0]!=='application/json'){
      reply(400,{error:'invalid_request'});return;
    }
    // A placement proof names this server's one public address, the same locator
    // possession proofs name; identity comes from the unit's placement key.
    if(options.delegated&&engine.store.unit&&!req.headers.authorization&&!req.headers.dpop){
      try{const chunks:Buffer[]=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>16*1024){reply(413,{error:'unavailable'});return;}chunks.push(chunk);}
        const challenge=JSON.parse(Buffer.concat(chunks).toString('utf8'));
        reply(200,answerUnitPlacementChallenge(dirname(engine.databasePath),options.delegated.endpoint,challenge));
      }catch{reply(400,{error:'unavailable'});}return;
    }
    const token=req.headers.authorization?.startsWith('Bearer ')?req.headers.authorization.slice(7).trim():'';
    const ordinary=()=>{try{engine.accountCredential(token);return true;}catch(error){if(error instanceof MemoirError&&error.code==='unavailable')return false;throw error;}};
    const remote=()=>{try{remoteReadCredential(engine,token);return true;}catch(error){if(error instanceof MemoirError&&error.code==='unavailable')return false;throw error;}};
    let principal:DelegatedPrincipal|undefined;
    if(options.delegated&&!ordinary()&&!remote()){
      try{principal=await verifyDelegatedAuthorization(engine,token);}
      catch(error){if(!(error instanceof MemoirError)||!['delegated_denied','delegated_expired'].includes(error.code))throw error;const code=error.code;reply(code==='delegated_expired'?401:failures(authPeer(req)).status,{error:code});return;}
    }
    const authorized=()=>{engine.store.requireActiveUnit();if(principal){try{checkDelegatedPrincipal(engine,principal);return true;}catch(error){if(error instanceof MemoirError&&['delegated_denied','delegated_expired'].includes(error.code))return false;throw error;}}return ordinary()||remote();};
    if(!authorized()){const failure=failures(authPeer(req));if(failure.retryAfter)res.setHeader('retry-after',String(failure.retryAfter));reply(failure.status,{error:'unauthorized'});return;}
    const chunks:Buffer[]=[];let size=0;
    try{
    for await(const chunk of req){size+=chunk.length;if(size>4*1024*1024){reply(413,{error:'request_too_large'});return;}chunks.push(chunk);}
    }catch(error){if(req.aborted)return;throw error;}
    let request:any;try{request=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{reply(400,{error:'invalid_request'});return;}
    try{
      if(principal)checkDelegatedPrincipal(engine,principal);
      if(!authorized()){reply(401,{error:'unauthorized'});return;}
      if(!request||typeof request!=='object'||Array.isArray(request))throw new MemoirError('invalid_request','Send a command API request.');
      const {operation,...args}=request;
      let result;
      if(operation==='delegated_authorize'&&issuer&&options.delegated){
        if(req.rawHeaders.filter((_,i)=>i%2===0).filter(h=>h.toLowerCase()==='dpop').length!==1)throw new MemoirError('delegated_proof','One possession proof is required.');
        const key=await verifyDelegatedProof(engine,String(req.headers.dpop??''),token,options.delegated.endpoint,request,principal?.cnf.jkt);
        result=principal?await issuer.inherited(principal,args as any,key):ordinary()?await issuer.account(token,args as any,key):undefined;
        if(!result)throw new MemoirError('delegated_denied','Reading authorization refused.');
      }
      else if(operation==='delegated_discover'&&issuer&&options.delegated){
        if(req.rawHeaders.filter((_,i)=>i%2===0).filter(h=>h.toLowerCase()==='dpop').length!==1)throw new MemoirError('delegated_proof','One possession proof is required.');
        await verifyDelegatedProof(engine,String(req.headers.dpop??''),token,options.delegated.endpoint,request,principal?.cnf.jkt);
        result=principal?issuer.discoverInherited(principal,args as any):ordinary()?issuer.discoverAccount(token,args as any):undefined;
        if(!result)throw new MemoirError('delegated_denied','Reading discovery refused.');
      }
      else if(operation==='delegated_read'&&principal&&options.delegated){
        if(req.rawHeaders.filter((_,i)=>i%2===0).filter(h=>h.toLowerCase()==='dpop').length!==1)throw new MemoirError('delegated_proof','One possession proof is required.');
        await verifyDelegatedProof(engine,String(req.headers.dpop??''),token,options.delegated.endpoint,request,principal.cnf.jkt);
        result=await delegatedRead(principal,args as any);
      }
      else if(operation==='contract'&&!Object.keys(args).length&&!principal)result=ordinary()?api.discover(token,options.delegated):api.contract();
      else if(operation==='command'&&ordinary())result=await api.command(token,args as any,req.headers['user-agent']);
      else if(operation==='worker_read'&&remote())result=await workerRead(token,args as any);
      // Account outputs too large for a command result; neither creates a reading session.
      else if(operation==='current_pages'&&!principal&&ordinary()){
        if(Object.keys(args).some(k=>k!=='memoir')||args.memoir!==undefined&&typeof args.memoir!=='string')throw new MemoirError('invalid_request','current_pages takes an optional memoir.');
        result=engine.currentPagesForAccount(token,args.memoir);
      }
      else if(operation==='reading_history'&&!principal&&ordinary()){
        if(Object.keys(args).some(k=>k!=='limit'&&k!=='before')||
          (args.limit!==undefined&&!Number.isInteger(args.limit))||
          (args.before!==undefined&&(typeof args.before!=='string'||args.before.length>512)))throw new MemoirError('invalid_request','reading_history accepts limit and before.');
        result=engine.readingHistoryForAccount(token,args);
      }
      else if(operation==='readable_export'&&!principal&&ordinary()){await readableExport(req,res,token,args,authorized);return;}
      else throw new MemoirError('invalid_request','Use contract, command, current_pages, reading_history or readable_export.');
      if(principal)checkDelegatedPrincipal(engine,principal);
      if(!authorized()){reply(401,{error:'unauthorized'});return;}
      reply(200,{result});
    }catch(error){const {status,...body}=serviceFailure(engine.store,error,'command');reply(status,body);}
    }catch(error){const {status,...body}=serviceFailure(engine.store,error,'command_auth');reply(status,body);}
  };
}
