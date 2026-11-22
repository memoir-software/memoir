/** Fictional full-command benchmark; never reads an installed connection or database. */
import {mkdirSync,realpathSync,writeFileSync,readFileSync,readdirSync,statSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createHash} from 'node:crypto';
import {createServer,request} from 'node:http';
import {Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import type {Engine} from '../src/engine/core.ts';
import {createUnitEngine,openUnitEngine} from '../src/unit.ts';
import {row,id} from '../src/store.ts';
import {ModelInputWriter} from '../src/model-input.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {exportReadable,fileDigest} from '../src/readable-export.ts';

const [action,path,label,rateText,encoding='gzip']=process.argv.slice(2),self=fileURLToPath(import.meta.url);
const save=(name:string,value:unknown)=>writeFileSync(join(path,name),JSON.stringify(value,null,2)+'\n',{mode:0o600});
if(action==='prepare'){
  if(!path||resolve(path)!==path||existsSync(path))throw Error('new_absolute_directory_required');
  mkdirSync(path,{mode:0o700});if(realpathSync(path)!==path)throw Error('canonical_path_required');
  const count=Number(label??6000);if(!Number.isInteger(count)||count<1||count>6000)throw Error('event_count_1_to_6000');
  const {engine:e,unit}=createUnitEngine(join(path,'unit'),'Fictional transfer benchmark',id('key'));
  const m={memoir:unit.memoir,index:unit.ordinary.root},a=e.createCredential(m.memoir,'Fictional owner','owner');
  const task=id('task'),session=id('ctx'),run=id('run');
  e.store.put(row('task',task,m.memoir,{role:'memory',assignment:'Fictional export measurement',required:[]},a.credential,'','finished'));
  e.store.put(row('session',session,m.memoir,{role:'memory',memoir:m.memoir},a.credential,task,'ended'));
  e.store.put(row('runner',run,m.memoir,{session},a.credential,task,'finished'));
  const base=e.store.get(m.index)!.data;
  for(let n=1;n<=100;n++){
    const page={...base,id:id('p'),title:`Fictional page ${n}`,parent:m.index,body:'Fictional workshop reference. '.repeat(120),links:[]};
    e.store.put(row('page',page.id,m.memoir,page));e.store.put(row('revision',id('rev'),m.memoir,{page,reason:'fictional'},'',page.id));
  }
  // 128 KiB input: repeated prose plus a 64 KiB varying hex corpus. This is
  // deliberately less compressible than an x-filled or repeated-short-line fixture.
  const prose='Fictional workshop: Café 日本語 🧭. Preserve every recorded occurrence.\n'.repeat(1000);
  const corpus=Array.from({length:1024},(_,n)=>createHash('sha256').update(`fictional-${n}`).digest('hex')).join('');
  const content=prose.slice(0,65536)+corpus;
  for(let n=0;n<213;n++)e.store.put(row('source',id('s'),m.memoir,{description:`Fictional capture ${n}`,content:content.slice(0,8192),captured:'fictional',origin:a.credential}));
  const writer=new ModelInputWriter(e.store,{memoir:m.memoir,actor:a.credential,task,session,run});
  e.store.transaction(()=>{for(let n=0;n<count;n++){
    const data={call:`${run}:${n}`,messages:[{role:'user',content:`Occurrence ${n}\n${content}`} ]};
    if(n%2)writer.event(data,'memoir','fictional');else e.store.event(m.memoir,a.credential,'memoir',task,'model_request',data,'fictional');
  }});
  save('Fixture.json',{memoir:m.memoir,credential:a.token,count,inputUtf8Bytes:Buffer.byteLength(content),pages:101,sources:213});
  save('Local.json',{unit:join(path,'unit'),credential:a.token});e.close();console.log(JSON.stringify({prepared:path,count}));
}else if(action==='server'){
  const e=openUnitEngine(join(path,'unit'),{readOnly:true}),server=createMemoryService(e);
  server.listen(0,'127.0.0.1');await once(server,'listening');console.log(JSON.stringify({port:(server.address() as any).port}));
  process.once('SIGTERM',()=>{server.close(()=>{console.log(JSON.stringify({resources:process.resourceUsage(),memory:process.memoryUsage()}));e.close();});server.closeAllConnections();});
}else if(action==='client'){
  const before=process.cpuUsage(),start=performance.now(),destination=join(path,label);
  const complete=await exportReadable(join(path,rateText==='local'?'Local.json':`Connection-${label}.json`),destination);
  console.log(JSON.stringify({elapsedMs:performance.now()-start,cpu:process.cpuUsage(before),resources:process.resourceUsage(),memory:process.memoryUsage(),complete,
    packageBytes:readdirSync(destination).reduce((sum,name)=>sum+statSync(join(destination,name)).size,0),snapshotBytes:statSync(join(destination,'Snapshot.json')).size,
    checksumVerified:fileDigest(join(destination,'Snapshot.json'))===complete.snapshotSha256}));
}else if(action==='run'){
  const rate=Number(rateText);if(!label||!Number.isFinite(rate)||rate<0)throw Error('run DIRECTORY LABEL MIB_PER_SECOND [gzip|identity]');
  const fixture=JSON.parse(readFileSync(join(path,'Fixture.json'),'utf8'));
  const child=(args:string[])=>spawn(process.execPath,['--max-old-space-size=128',self,...args],{stdio:['ignore','pipe','pipe']});
  const server=child(['server',path]);let serverOut='',serverErr='',clientOut='',clientErr='';
  server.stdout.on('data',b=>serverOut+=b);server.stderr.on('data',b=>serverErr+=b);await once(server.stdout,'data');
  const port=JSON.parse(serverOut.split('\n')[0]).port;
  const observation={wireBytes:0,captureMs:0,encoding:'',samples:0,failures:0,maxLatencyMs:0};let polling=true;
  const proxy=createServer((req,res)=>{
    const start=performance.now();
    const upstream=request({hostname:'127.0.0.1',port,path:'/v1/commands',method:'POST',headers:{...req.headers,'accept-encoding':encoding}},incoming=>{
      observation.captureMs=performance.now()-start;observation.encoding=String(incoming.headers['content-encoding']??'identity');
      res.writeHead(incoming.statusCode!,incoming.headers);let deadline=performance.now();
      const throttle=new Transform({transform(chunk,_encoding,callback){
        observation.wireBytes+=chunk.length;
        deadline+=rate?chunk.length/(rate*1024*1024)*1000:0;
        const delay=deadline-performance.now();if(delay>1)setTimeout(()=>callback(null,chunk),delay);else callback(null,chunk);
      }});
      void pipeline(incoming,throttle,res).catch(()=>res.destroy());
    });upstream.on('error',()=>res.destroy());res.on('close',()=>upstream.destroy());req.pipe(upstream);
  });proxy.listen(0,'127.0.0.1');await once(proxy,'listening');
  save(`Connection-${label}.json`,{endpoint:`http://127.0.0.1:${(proxy.address() as any).port}/v1/commands`,credential:fixture.credential});
  const monitor=(async()=>{while(polling){const start=performance.now();try{
    const response=await fetch(`http://127.0.0.1:${port}/v1/commands`,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${fixture.credential}`},body:JSON.stringify({operation:'current_pages'}),signal:AbortSignal.timeout(8000)});
    await response.arrayBuffer();if(!response.ok)observation.failures++;
  }catch{observation.failures++;}observation.samples++;observation.maxLatencyMs=Math.max(observation.maxLatencyMs,performance.now()-start);if(polling)await new Promise(r=>setTimeout(r,200));}})();
  try{
    const client=child(['client',path,label]);client.stdout.on('data',b=>clientOut+=b);client.stderr.on('data',b=>clientErr+=b);
    const [status,signal]=await once(client,'exit');
    save(`Result-${label}.json`,{label,rateMiB:rate,requestedEncoding:encoding,status,signal,observation,...(status===0?JSON.parse(clientOut):{})});
    if(status!==0)process.exitCode=1;
  }finally{
    polling=false;await monitor;proxy.close();proxy.closeAllConnections();await once(proxy,'close');server.kill('SIGTERM');await once(server,'exit');
    save(`Logs-${label}.json`,{serverOut,serverErr,clientOut,clientErr});
  }
  console.log(readFileSync(join(path,`Result-${label}.json`),'utf8'));
}else throw Error('prepare DIRECTORY [EVENTS] | run DIRECTORY LABEL MIB_PER_SECOND [gzip|identity]');
