/** Bounded failed-auth responses, not an account lockout. Valid tokens always
 * reach the endpoint. No timer, credentials, request bodies or persistent state. */
import {isIP} from 'node:net';
import type {IncomingMessage} from 'node:http';

export function authPeer(req:Pick<IncomingMessage,'socket'|'headers'>):string {
  const remote=req.socket.remoteAddress??'unknown';
  // Caddy overwrites this header with its TCP peer. Never trust X-Forwarded-For.
  // The service listens only on loopback; local processes already have that trust.
  const forwarded=req.headers['x-memoir-peer'];
  return ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(remote)&&typeof forwarded==='string'&&isIP(forwarded)
    ?forwarded:remote;
}
export function createAuthFailures(options:{now?:()=>number;audit?:(event:object)=>void}={}) {
  const now=options.now??Date.now,audit=options.audit??(event=>console.error(JSON.stringify(event)));
  const peers=new Map<string,{until:number;count:number}>();
  const windowMs=60_000,limit=10,maxPeers=4096;
  let nextAudit=0;
  return (peer:string)=>{
    const time=now();let state=peers.get(peer);
    if(!state||time>=state.until){
      // Bound attacker-controlled keys. Eviction may relax throttling under
      // distributed load: this is a modest abuse guard, not DDoS protection.
      if(!state&&peers.size>=maxPeers)peers.delete(peers.keys().next().value!);
      state={until:time+windowMs,count:0};peers.set(peer,state);
    }
    state.count=Math.min(state.count+1,limit+1);
    const limited=state.count>limit;
    if(time>=nextAudit){
      audit({event:'mcp_auth_failure',peer,limited});nextAudit=time+10_000;
    }
    return {status:limited?429:401,retryAfter:limited?Math.max(1,Math.ceil((state.until-time)/1000)):0};
  };
}
