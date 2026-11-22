/** Source-safe growing exact-evidence reproduction. Raw artifacts stay outside Git. */
import {mkdirSync,writeFileSync,readFileSync,realpathSync,readdirSync,statSync,existsSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync,spawn} from 'node:child_process';
import {once} from 'node:events';
import type {Engine} from '../src/engine/core.ts';
import {createUnitEngine,openUnitEngine} from '../src/unit.ts';
import {row,id} from '../src/store.ts';
import {ModelInputWriter} from '../src/model-input.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {reserveExport,writeReadableExport,exportReadable,fileDigest} from '../src/readable-export.ts';
export function prepareExportCost(dir:string,count:number,recordGrowth:boolean){
    const {engine:e,unit}=createUnitEngine(join(dir,'unit'),'Fictional growing evidence',id('key'));
    const m={memoir:unit.memoir,index:unit.ordinary.root},a=e.createCredential(m.memoir,'Fictional owner','owner'),task=id('task'),session=id('ctx'),run=id('run');
    e.store.put(row('task',task,m.memoir,{role:'memory',assignment:'Fictional complete growing record',required:[]},a.credential,'','finished'));
    e.store.put(row('session',session,m.memoir,{role:'memory',memoir:m.memoir},a.credential,task,'ended'));e.store.put(row('runner',run,m.memoir,{session},a.credential,task,'finished'));
    const writer=new ModelInputWriter(e.store,{memoir:m.memoir,actor:a.credential,task,session,run}),messages:any[]=recordGrowth?[{role:'user',content:'x'.repeat(81920)},{role:'user',content:'x'.repeat(81920)}]:[];
    if(recordGrowth){
      const base=e.store.get(m.index)!.data;
      for(let n=1;n<=100;n++){const page={...base,id:id('p'),title:`Fictional page ${n}`,parent:m.index,body:'Fictional whole page. '.repeat(200),links:[]};e.store.put(row('page',page.id,m.memoir,page));e.store.put(row('revision',id('rev'),m.memoir,{page,reason:'fictional-growth'},'',page.id));if(n<=96)e.store.put(row('revision',id('rev'),m.memoir,{page,reason:'fictional-earlier'},'',page.id));}
      for(let n=0;n<213;n++)e.store.put(row('source',id('s'),m.memoir,{description:`Fictional retained source ${n}`,content:'Fictional source evidence. '.repeat(250),captured:'fictional',origin:a.credential}));
    }
    // Genuine Unicode repetitions, cumulative legacy requests, exact shared-chain
    // requests and admitted whole sources. Model-input rows are small physically,
    // but every request must reconstruct its complete input in the export.
    for(let n=0;n<count;n++){
      if(!recordGrowth)messages.push({role:'user',content:('Café 日本語 🧭 repeated evidence.\n'.repeat(480)).slice(0,16384),timestamp:n});
      const input=recordGrowth&&n>=count-3?[{role:'user',content:'Worst-sized fictional input. '.padEnd(632*1024,'x')}]:messages;
      e.store.event(m.memoir,a.credential,'memoir',task,'model_request',{call:`legacy:${n}`,messages:input},'fictional');
      writer.event({call:`${run}:${n}`,messages:input},'memoir','fictional');
      if(!recordGrowth&&n%8===0)e.store.put(row('source',id('s'),m.memoir,{description:`Fictional source ${n}`,content:messages[0].content.repeat(16),captured:'fictional',origin:a.credential}));
    }
    const fixture={credential:a.token,memoir:m.memoir,count,recordGrowth,legacyRequests:count,chainRequests:count};writeFileSync(join(dir,'Fixture.json'),JSON.stringify(fixture),{mode:0o600});
    writeFileSync(join(dir,'Connection.json'),JSON.stringify({unit:join(dir,'unit'),credential:a.token}),{mode:0o600});e.close();return fixture;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
const [action,path,countText]=process.argv.slice(2),self=fileURLToPath(import.meta.url);
if(action==='worker'||action==='server'){
  const fixture=JSON.parse(readFileSync(join(path,'Fixture.json'),'utf8')),e=openUnitEngine(join(path,'unit'));
  if(action==='server'){
    const s=createMemoryService(e);s.listen(0,'127.0.0.1');await once(s,'listening');console.log(JSON.stringify({endpoint:`http://127.0.0.1:${(s.address() as any).port}/v1/commands`}));
    process.once('SIGTERM',()=>s.close(()=>{console.log(JSON.stringify({resources:process.resourceUsage()}));e.close();}));
  }else{
    try{
      const before=process.resourceUsage(),start=performance.now(),kind=countText;
      if(kind==='legacy'){const snapshot=e.exportForAccount(fixture.credential);writeReadableExport(reserveExport(join(path,'legacy')),snapshot);}
      else {e.close();const local=join(path,'Local-connection.json');writeFileSync(local,JSON.stringify({unit:join(path,'unit'),credential:fixture.credential}),{mode:0o600});await exportReadable(kind?.startsWith('remote')?join(path,'Connection.json'):local,join(path,kind??'local'));}
      const dest=join(path,kind==='legacy'?'legacy':kind??'local'),after=process.resourceUsage();
      console.log(JSON.stringify({kind,elapsedMs:performance.now()-start,resources:after,memory:process.memoryUsage(),cpuUserUs:after.userCPUTime-before.userCPUTime,cpuSystemUs:after.systemCPUTime-before.systemCPUTime,
        snapshotBytes:statSync(join(dest,'Snapshot.json')).size,packageBytes:readdirSync(dest).reduce((sum,n)=>sum+statSync(join(dest,n)).size,0),complete:JSON.parse(readFileSync(join(dest,'Complete.json'),'utf8')),
        checksumVerified:fileDigest(join(dest,'Snapshot.json'))===JSON.parse(readFileSync(join(dest,'Complete.json'),'utf8')).snapshotSha256}));
    }finally{if(countText==='legacy')e.close();}
  }
}else{
  if(!action||(action!=='--records'&&path)||countText)throw Error('Usage: node tools/readable-export-cost.ts [--records] NEW_ABSOLUTE_EVIDENCE_DIRECTORY');
  const recordGrowth=action==='--records',destination=recordGrowth?path:action;if(!destination)throw Error('destination');
  mkdirSync(resolve(destination),{mode:0o700});const root=realpathSync(resolve(destination)),results:any[]=[];
  for(const count of recordGrowth?[300,1500,3000]:[32,128,256]){
    const dir=join(root,`requests-${count}`);mkdirSync(dir,{mode:0o700});
    const fixture=prepareExportCost(dir,count,recordGrowth);
    for(const kind of ['legacy','local']){
      const r=spawnSync(process.execPath,['--max-old-space-size=128',self,'worker',dir,kind],{encoding:'utf8',timeout:120_000,maxBuffer:1024*1024});
      writeFileSync(join(dir,kind+'-stdout.txt'),r.stdout??'',{mode:0o600});writeFileSync(join(dir,kind+'-stderr.txt'),r.stderr??'',{mode:0o600});
      const item={count,kind,status:r.status,signal:r.signal,error:r.error?.message,...(r.status===0?JSON.parse(r.stdout):{})};results.push(item);console.log(JSON.stringify(item));
    }
    const server=spawn(process.execPath,['--max-old-space-size=128',self,'server',dir],{stdio:['ignore','pipe','pipe']}),outputs:string[]=[];let stderr='';server.stderr.on('data',b=>stderr+=b);
    server.stdout.on('data',b=>outputs.push(String(b)));await once(server.stdout,'data');
    const endpoint=JSON.parse(outputs.join('').split('\n')[0]).endpoint;writeFileSync(join(dir,'Connection.json'),JSON.stringify({endpoint,credential:fixture.credential}),{mode:0o600});
    // Async child keeps the supervising process responsive; server/client have
    // independent 128 MiB heaps and outputs remain in the fictional directory.
    const observations:any[]=[];let polling=true;
    const observe=(async()=>{while(polling){for(const method of ['monitor','current-pages']){const start=performance.now();try{const reply=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${fixture.credential}`},body:JSON.stringify({method,params:method==='monitor'?{view:'open'}:{}}),signal:AbortSignal.timeout(8000)});await reply.json();observations.push({method,status:reply.status,elapsedMs:performance.now()-start});}catch{observations.push({method,status:'failed',elapsedMs:performance.now()-start});}}if(polling)await new Promise(r=>setTimeout(r,100));}})();
    const client=spawn(process.execPath,['--max-old-space-size=128',self,'worker',dir,'remote'],{stdio:['ignore','pipe','pipe']});let stdout='',errors='';client.stdout.on('data',b=>stdout+=b);client.stderr.on('data',b=>errors+=b);
    const [status,signal]=await once(client,'exit');polling=false;await observe;server.kill('SIGTERM');await once(server,'exit');
    writeFileSync(join(dir,'remote-stdout.txt'),stdout,{mode:0o600});writeFileSync(join(dir,'remote-stderr.txt'),errors,{mode:0o600});writeFileSync(join(dir,'server-stdout.txt'),outputs.join(''),{mode:0o600});writeFileSync(join(dir,'server-stderr.txt'),stderr,{mode:0o600});
    const item={count,kind:'remote',status,signal,...(status===0?JSON.parse(stdout):{}),observations:{count:observations.length,failures:observations.filter(o=>o.status!==200),maxLatencyMs:Math.max(...observations.map(o=>o.elapsedMs))},server:outputs.join('').trim().split('\n').map(s=>JSON.parse(s)).at(-1)};results.push(item);console.log(JSON.stringify(item));
  }
  writeFileSync(join(root,'Results.json'),JSON.stringify({node:process.version,heapLimitMiB:128,results},null,2)+'\n',{mode:0o600});
}

}
