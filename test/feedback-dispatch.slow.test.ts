import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,realpathSync,writeFileSync,readFileSync,existsSync,chmodSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Store} from '../src/store.ts';
import {feedbackDeliveryRecord} from '../src/feedback-delivery.ts';
import {FeedbackDispatch} from '../src/feedback-dispatch.ts';
import {githubFeedbackTransport} from '../src/feedback-transport.ts';
const repository='fictional/private';
const wait=()=>new Promise<void>(r=>setTimeout(r,10));
async function until(fn:()=>boolean){const start=Date.now();while(!fn()){if(Date.now()-start>60_000)throw Error('Fixture timeout');await wait();}}
function fixture(t:any){const dir=realpathSync(mkdtempSync(join(tmpdir(),'feedback-process-')));t.after(()=>rmSync(dir,{recursive:true,force:true}));const path=join(dir,'instance.sqlite'),store=new Store(path);store.put(feedbackDeliveryRecord('feedback_fictional',{text:'Fictional submitted feedback',at:new Date().toISOString(),role:'external',account:'fictional',memoir:'fictional'}));return {dir,path,store};}
for(const boundary of ['claim','created'])test(`killed process after ${boundary} cannot automatically recreate`,async t=>{
 const {dir,path,store}=fixture(t);store.close();
 const marker=join(dir,'marker'),remote=join(dir,'remote.json'),script=join(dir,'crash.mjs');
 const storeUrl=new URL('../src/store.ts',import.meta.url).href,dispatchUrl=new URL('../src/feedback-dispatch.ts',import.meta.url).href;
 writeFileSync(script,`import {Store} from ${JSON.stringify(storeUrl)};import {FeedbackDispatch} from ${JSON.stringify(dispatchUrl)};import {writeFileSync} from 'node:fs';
 const s=new Store(${JSON.stringify(path)});const hold=()=>new Promise(()=>{});
 const d=new FeedbackDispatch(s,{repository:'${repository}'},{privateRepository:async()=>{if('${boundary}'==='claim'){writeFileSync(${JSON.stringify(marker)},'claimed');await hold();}return true;},create:async(_r,p)=>{writeFileSync(${JSON.stringify(remote)},JSON.stringify({number:1,title:p.title,body:p.body,html_url:'https://github.com/${repository}/issues/1'}));writeFileSync(${JSON.stringify(marker)},'created');await hold();},lookup:async()=>[]});setInterval(()=>{},1000);await d.wake();`);
 const child=spawn(process.execPath,[script],{stdio:'ignore'});const exited=once(child,'exit');
 try{await until(()=>existsSync(marker));child.kill('SIGKILL');await exited;}finally{if(child.exitCode===null&&child.signalCode===null){child.kill('SIGKILL');await exited;}}
 const recovered=new Store(path);let posts=0;
 const d=new FeedbackDispatch(recovered,{repository},{privateRepository:async()=>true,create:async()=>{posts++;throw Error('No create');},lookup:async()=>existsSync(remote)?[JSON.parse(readFileSync(remote,'utf8'))]:[]});
 try{await d.wake();assert.equal(posts,0);assert.equal(recovered.get('feedback-delivery:feedback_fictional')!.state,boundary==='created'?'delivered':'uncertain');await d.wake();assert.equal(d.metrics.lookups,1);}finally{d.stop();recovered.close();}
});

test('actual gh adapter sends JSON on stdin, checks private identity, and reconciles a lost process response',async t=>{
 const {dir,store}=fixture(t),gh=join(dir,'gh'),log=join(dir,'requests.jsonl'),remote=join(dir,'remote.json');
 writeFileSync(gh,`#!${process.execPath}
 const fs=require('node:fs');const args=process.argv.slice(2),endpoint=args[args.indexOf('--method')+2];let input='';process.stdin.on('data',x=>input+=x);process.stdin.on('end',()=>{
 fs.appendFileSync(${JSON.stringify(log)},JSON.stringify({args,input,prompt:process.env.GH_PROMPT_DISABLED})+'\\n');
 if(endpoint==='repos/${repository}')console.log(JSON.stringify({private:true,full_name:'${repository}'}));
 else if(args.includes('POST')){const p=JSON.parse(input);fs.writeFileSync(${JSON.stringify(remote)},JSON.stringify({number:1,title:p.title,body:p.body,html_url:'https://github.com/${repository}/issues/1'}));process.stderr.write('PRIVATE_RAW_DIAGNOSTIC');process.exitCode=1;}
 else if(endpoint.startsWith('search/issues?'))console.log(JSON.stringify({incomplete_results:false,total_count:1,items:[{number:1,repository_url:'https://api.github.com/repos/${repository}'}]}));
 else console.log(fs.readFileSync(${JSON.stringify(remote)},'utf8'));
 });`);chmodSync(gh,0o700);
 const oldPath=process.env.PATH;process.env.PATH=dir+':'+oldPath;
 let d=new FeedbackDispatch(store,{repository},githubFeedbackTransport());
 try{
  await d.wake();assert.equal(store.get('feedback-delivery:feedback_fictional')!.state,'uncertain');d.stop();
  d=new FeedbackDispatch(store,{repository},githubFeedbackTransport());await d.wake();assert.equal(store.get('feedback-delivery:feedback_fictional')!.state,'delivered');
  const requests=readFileSync(log,'utf8').trim().split('\n').map(x=>JSON.parse(x));assert.equal(requests.filter(x=>x.args.includes('POST')).length,1);
  const post=requests.find(x=>x.args.includes('POST'));assert.ok(post.args.includes('--input'));assert.equal(post.prompt,'1');assert.ok(JSON.parse(post.input).body.includes('Fictional submitted feedback'));
  assert.ok(!post.args.some((x:string)=>x.includes('Fictional submitted feedback')));assert.doesNotMatch(JSON.stringify(store.get('feedback-delivery:feedback_fictional')),/PRIVATE_RAW_DIAGNOSTIC/);
 }finally{d.stop();await d.idle();store.close();process.env.PATH=oldPath;}
});
