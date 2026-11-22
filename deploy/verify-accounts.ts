// Verification step of memoir-deploy.sh: each account of one server instance
// reports the deployed release, through a temporary forward of its own.
//   node deploy/verify-accounts.ts PLAN COMMIT VERSION
// PLAN is the JSON `instance_setting NAME verify` prints (deploy/instances.sh):
// the instance's name, the deploy's admin ssh command, the port its reader
// listens on on the server and its account files. The forward runs over that
// ssh command to the reader's port; each account's endpoint is pointed at it.
// Each account asks the server's /v1/commands for its contract, then runs the
// context-free `monitor` account command, whose answer names the release.
// With no account the step fails rather than passing vacuously.
import {spawn} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {createServer,connect} from 'node:net';import {basename} from 'node:path';

export type Plan={instance:string,ssh:string[],port:number,accounts:string[]};

// The admin ssh command with a forward from a local port to the reader's,
// placed before its other arguments, which end with the destination.
export function forwardCommand(ssh:string[],local:number,port:number){
  const [command,...rest]=ssh;
  return [command!,['-N','-T','-o','ExitOnForwardFailure=yes','-L',`127.0.0.1:${local}:127.0.0.1:${port}`,...rest]] as const;
}

// The reader itself, through the forward. A public address may carry a
// reverse-proxy prefix (/m/NAME/v1/commands); the reader serves /v1/commands.
export function forwarded(endpoint:string,local:number){
  // Self-contained, like the rest of deploy/: the same rule as src/command-url.ts commandsPath.
  const url=new URL(endpoint);
  if(!/^(?:\/[A-Za-z0-9._~-]+)*\/v1\/commands$/.test(url.pathname))throw Error('account endpoint must name a /v1/commands address');
  url.protocol='http:';url.hostname='127.0.0.1';url.port=String(local);url.pathname='/v1/commands';
  return url.href;
}

/** The release and version one account's server reports, by the account command `monitor`. */
export async function accountRelease(endpoint:string,credential:string){
  const post=async(body:unknown)=>{
    const response=await fetch(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(30_000),
      headers:{'content-type':'application/json',authorization:`Bearer ${credential}`},body:JSON.stringify(body)});
    const data=await response.json() as any;if(!response.ok||!data?.result)throw Error(data?.error??`HTTP ${response.status}`);
    return data.result;
  };
  const {api,teaching,version}=await post({operation:'contract'});
  const packet=await post({operation:'command',contract:{api,teaching,version},alias:'memoir',input:{command:'monitor',arguments:{view:'open'}}});
  const monitor=JSON.parse(packet.result?.content?.[0]?.text);
  if(packet.result.isError||monitor?.format!=='memoir-monitor-1')throw Error('monitor');
  return {release:monitor.release as string|null,version:monitor.version as string|null};
}

async function main([planText,commit,shown]:string[]){
  const plan=JSON.parse(planText!) as Plan;
  if(!plan.accounts?.length){console.error(`  ${plan.instance}: no verify.accounts configured; nothing verified`);return 1;}
  const local=await new Promise<number>(r=>{const s=createServer().listen(0,'127.0.0.1',()=>{const p=(s.address() as {port:number}).port;s.close(()=>r(p));});});
  const [command,args]=forwardCommand(plan.ssh,local,plan.port);
  const tunnel=spawn(command,args,{stdio:['ignore','ignore','inherit']});let failed=false;
  try{
    for(let i=0;i<50;i++){if(await new Promise(r=>{const c=connect(local,'127.0.0.1',()=>{c.end();r(true);}).on('error',()=>r(false));}))break;await new Promise(r=>setTimeout(r,200));}
    for(const file of plan.accounts){
      const name=basename(file).replace(/\.json$/,'');
      let account;try{account=JSON.parse(readFileSync(file,'utf8'));if(typeof account.endpoint!=='string'||typeof account.credential!=='string')throw Error('needs endpoint and credential');}
      catch(e){console.error(`  ${plan.instance}/${name}: unreadable account file ${file} (${(e as Error).message})`);failed=true;continue;}
      let release=null,version=null,ok=true;
      try{({release,version}=await accountRelease(forwarded(account.endpoint,local),account.credential));}catch{ok=false;}
      console.error(`  ${plan.instance}/${name}: ${ok?'monitor ok':'monitor FAILED'}, release ${version??'none'} (${(release as string|null)?.slice(0,7)??'none'})`);
      if(!ok||release!==commit||(shown&&version!==shown))failed=true;
    }
  }finally{tunnel.kill();}
  return failed?1:0;
}

if(import.meta.main)process.exitCode=await main(process.argv.slice(2));
