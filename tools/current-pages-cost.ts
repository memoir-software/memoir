/** Fictional isolated comparison of the old menu's complete package and current pages. */
import {mkdirSync,writeFileSync,readFileSync,statSync,readdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import type {Engine} from '../src/engine/core.ts';
import {createUnitEngine,openUnitEngine} from '../src/unit.ts';
import {row,id} from '../src/store.ts';
import {reserveExport,writeReadableExport} from '../src/readable-export.ts';

export function prepareCurrentPages(dir:string,count:number){
    const {engine:e,unit}=createUnitEngine(join(dir,'unit'),'Fictional current-page growth',id('key'));
    const m={memoir:unit.memoir,index:unit.ordinary.root},a=e.createCredential(m.memoir,'Fictional owner','owner');
    const base=e.store.get(m.index)!.data,ids=[m.index,...Array.from({length:count-1},()=>id('p'))];
    let pageBodyBytes=0;
    e.store.transaction(()=>{
      for(let n=0;n<count;n++){
        // Groups of ten siblings, plus optional lateral doors and a requirement
        // on an earlier branch. Local identities remain stable and acyclic.
        const parent=n===0?null:n<11?ids[0]:ids[1+Math.floor((n-11)/10)];
        const children=ids.flatMap((target,k)=>k>n&&(k<11?0:1+Math.floor((k-11)/10))===n?[target]:[]);
        const links=children.map(target=>({target,door:false}));
        if(n>1)links.push({target:ids[n-1],door:true});
        const title=n===0?'Index':`Fictional handbook ${n}`;
        const navigation=links.map(l=>`${l.door?'→ ':''}[[${l.target}]] introduces a fictional topic.`).join('\n');
        const body=('Fictional workshop guidance retains a concrete instruction for this cost fixture. '.repeat(60)).slice(0,Math.max(1,4096-navigation.length-2))+'\n\n'+navigation;
        pageBodyBytes+=Buffer.byteLength(body,'utf8');
        const page={...base,id:ids[n],title,parent,requires:n>20?[ids[1]]:[],links,body,revision:`fictional-${n}`};
        e.store.put(row('page',page.id,m.memoir,page));e.store.put(row('revision',id('rev'),m.memoir,{page,reason:'fictional-current'},'',page.id));
      }
    });
    writeFileSync(join(dir,'Fixture.json'),JSON.stringify({credential:a.token,memoir:m.memoir,currentPages:count,pageBodyBytes,
      explanation:'Fictional ~4 KiB bodies in a tree with ten sibling groups, lateral doors and earlier-branch requirements.'}),{mode:0o600});e.close();return {pageBodyBytes};
}
export function prepareRetainedEvidence(dir:string,retainedMiB:number){
    const {engine:e,unit}=createUnitEngine(join(dir,'unit'),'Fictional export growth',id('key'));
    const m={memoir:unit.memoir,index:unit.ordinary.root},a=e.createCredential(m.memoir,'Fictional owner','owner');
    const page=e.store.get(m.index)!.data,task=id('task'),chunk='x'.repeat(128*1024);
    e.store.transaction(()=>{
      e.store.put(row('task',task,m.memoir,{role:'memory',assignment:'Fictional retained task',required:[]},'', '', 'finished'));
      for(let n=0;n<retainedMiB*8/3;n++){
        e.store.put(row('source',id('s'),m.memoir,{description:`Fictional source ${n}`,content:chunk,captured:'fictional',origin:a.credential}));
        e.store.put(row('revision',id('rev'),m.memoir,{page:{...page,body:chunk},reason:'fictional-retained'},'',m.index));
        e.store.event(m.memoir,a.credential,'memoir',task,'model_message',{content:chunk},'fictional');
      }
    });
    writeFileSync(join(dir,'Fixture.json'),JSON.stringify({credential:a.token,memoir:m.memoir,retainedMiB,
      recordsPerKind:retainedMiB*8/3,currentPages:1,pageBodyCharacters:page.body.length,
      explanation:'Each iteration retains one 128 KiB source, old page body and authorized scribe event. Names/credentials/data are fictional.'}),{mode:0o600});
    e.close();
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
const [mode,path,kind]=process.argv.slice(2);
if(mode==='--worker'){
  const fixture=JSON.parse(readFileSync(join(path,'Fixture.json'),'utf8'));
  const e=openUnitEngine(join(path,'unit'));
  try{
    global.gc?.();const before=process.memoryUsage(),resourcesBefore=process.resourceUsage(),start=performance.now();
    const snapshot=kind==='complete'?e.exportForAccount(fixture.credential):e.currentPagesForAccount(fixture.credential);
    const snapshotMs=performance.now()-start,serialized=JSON.stringify(snapshot),jsonBytes=Buffer.byteLength(serialized);
    let files=0,diskBytes=0;
    if(kind==='complete'){
      const destination=join(path,'Complete-package');writeReadableExport(reserveExport(destination),snapshot as ReturnType<Engine['exportForAccount']>);
      const names=readdirSync(destination);files=names.length;diskBytes=names.reduce((n,name)=>n+statSync(join(destination,name)).size,0);
    }
    const after=process.memoryUsage(),resourcesAfter=process.resourceUsage();
    console.log(JSON.stringify({kind,snapshotMs,totalMs:performance.now()-start,jsonBytes,files,diskBytes,
      before,after,maxRSSKiB:resourcesAfter.maxRSS,
      cpuUserMicroseconds:resourcesAfter.userCPUTime-resourcesBefore.userCPUTime,
      cpuSystemMicroseconds:resourcesAfter.systemCPUTime-resourcesBefore.systemCPUTime}));
  }finally{e.close();}
}else if(mode==='--pages'){
  if(!path||kind)throw Error('Usage: node tools/current-pages-cost.ts --pages NEW_ABSOLUTE_EVIDENCE_DIRECTORY');
  const root=resolve(path);mkdirSync(root,{mode:0o700});const results:any[]=[];
  for(const count of [121,1210,12100]){
    const dir=join(root,`current-${count}-pages`);mkdirSync(dir,{mode:0o700});
    const {pageBodyBytes}=prepareCurrentPages(dir,count);
    for(const heapLimitMiB of count===12100?[128,512]:[128]){
      const run=spawnSync(process.execPath,[`--max-old-space-size=${heapLimitMiB}`,'--expose-gc',fileURLToPath(import.meta.url),'--worker',dir,'current'],{encoding:'utf8',timeout:60_000,maxBuffer:1024*1024});
      writeFileSync(join(dir,`current-${heapLimitMiB}MiB-stdout.txt`),run.stdout??'',{mode:0o600});writeFileSync(join(dir,`current-${heapLimitMiB}MiB-stderr.txt`),run.stderr??'',{mode:0o600});
      const item={currentPages:count,pageBodyBytes,heapLimitMiB,status:run.status,signal:run.signal,error:run.error?.message,...(run.status===0?JSON.parse(run.stdout):{})};
      results.push(item);console.log(JSON.stringify(item));
    }
  }
  writeFileSync(join(root,'Results.json'),JSON.stringify({node:process.version,platform:process.platform,results},null,2)+'\n',{mode:0o600});
}else{
  if(!mode||path||kind)throw Error('Usage: node tools/current-pages-cost.ts NEW_ABSOLUTE_EVIDENCE_DIRECTORY');
  const root=resolve(mode);mkdirSync(root,{mode:0o700});const results:any[]=[];
  for(const retainedMiB of [0,12,48,96]){
    const dir=join(root,`retained-${retainedMiB}MiB`);mkdirSync(dir,{mode:0o700});
    prepareRetainedEvidence(dir,retainedMiB);
    for(const route of ['complete','current']){
      const run=spawnSync(process.execPath,['--max-old-space-size=128','--expose-gc',fileURLToPath(import.meta.url),'--worker',dir,route],{encoding:'utf8',timeout:60_000,maxBuffer:1024*1024});
      writeFileSync(join(dir,`${route}-stdout.txt`),run.stdout??'',{mode:0o600});writeFileSync(join(dir,`${route}-stderr.txt`),run.stderr??'',{mode:0o600});
      const item={retainedMiB,route,status:run.status,signal:run.signal,error:run.error?.message,
        ...(run.status===0?JSON.parse(run.stdout):{})};results.push(item);console.log(JSON.stringify(item));
    }
  }
  writeFileSync(join(root,'Results.json'),JSON.stringify({node:process.version,platform:process.platform,heapLimitMiB:128,results},null,2)+'\n',{mode:0o600});
}

}
