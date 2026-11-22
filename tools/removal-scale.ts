/** Fictional, provider-free removal scale drill. Creates only a new directory.
 * node tools/removal-scale.ts create /private/new-fixture [records] [textBytes] [unique]
 * node --max-old-space-size=192 tools/removal-scale.ts run /private/new-fixture
 * `unique` keeps distinct text per record for a real-size physical DB; without
 * it, heavily deduplicated evidence tests decoded heap amplification cheaply.
 */
import {join,resolve} from 'node:path';
import {mkdirSync,readFileSync,writeFileSync,statSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {restoreV0325Fixture,releaseFixture} from '../test/v0325-fixture.ts';
import {Store,row} from '../src/store.ts';
import {loadSystem,systemCorpus} from '../src/system.ts';
import {previewLocalRemoval,confirmLocalRemoval} from '../src/local-remove.ts';
import {backupDatabase} from '../src/local-update.ts';
import {basename} from 'node:path';
import {createHash} from 'node:crypto';

export function createRemovalScale(directory:string,n=12000,bytes=32768,unique=false){
  mkdirSync(directory,{mode:0o700});
  const db=join(directory,'instance.sqlite'),original=restoreV0325Fixture(db),f={...original.memoir,account:original.owner.account},other=original.sibling,account=original.siblingOwner;
  const secret=original.owner.token;
  // Synthetic host envelope for raw removal testing. Original records remain
  // released rows; this envelope is not authentic installation custody.
  writeFileSync(join(directory,'admin.json'),JSON.stringify({format:'memoir-local-instance-1',state:'complete',database:'instance.sqlite',connection:'connection.json',...f,teaching:releaseFixture.teaching.fingerprint,created:original.at,timezone:'UTC'}),{mode:0o600});
  writeFileSync(join(directory,'initialization.json'),JSON.stringify({format:'memoir-local-instance-1',created:original.at,timezone:'UTC'}),{mode:0o600});
  writeFileSync(join(directory,'connection.json'),JSON.stringify({database:'instance.sqlite',credential:secret}),{mode:0o600});
  const store=new Store(db),corpus=systemCorpus(loadSystem());
  // Synthetic scale input, not historical conversion acceptance. Current
  // private removal checks fixed teaching; no Engine or old workflow runs.
  store.transaction(()=>{
    store.db.prepare("DELETE FROM history_order WHERE memoir='system'").run();
    store.db.prepare("DELETE FROM records WHERE memoir='system'").run();
    store.put(row('memoir','system','system',corpus.system));
    for(const p of corpus.pages){const page={...p,updated:original.at};store.put(row('page',p.id,'system',page));store.put(row('revision','scale-system-'+p.id,'system',{page,reason:'fictional-benchmark'},'',p.id));}
  });
  const text='Fictional retained scale evidence. '.repeat(Math.ceil(bytes/34)).slice(0,bytes);
  // Both selected and unrelated history grow: neither assessment nor selection
  // may retain their decoded bodies. Other half must survive byte-for-byte.
  store.transaction(()=>{
    for(let i=0;i<n;i++){
      const selected=i%2===0,memoir=selected?f.memoir:other.memoir,actor=selected?f.account:account.account;
      const content=unique?String(i).padStart(12,'0')+text:text;
      store.put(row('source',`scale-source-${i}`,memoir,{description:'Fictional scale evidence',content,captured:'2026-01-01T00:00:00Z',origin:'fictional'},actor));
      store.event(memoir,actor,'external',`scale-source-${i}`,'source_admitted',{description:'Fictional scale evidence',content},'2026-01-01T00:00:00Z');
    }
  });store.close();
  const name=storeName(db,f.memoir);
  const spec={memoir:f.memoir,name,secret,survivor:other.memoir,records:n,bytes,unique};
  writeFileSync(join(directory,'scale.json'),JSON.stringify(spec),{mode:0o600});
  return {databaseBytes:statSync(db).size,records:n,logicalTextBytes:n*text.length,unique};
}
function storeName(database:string,memoir:string){const s=new Store(database,{readOnly:true});try{return s.get(memoir)!.data.name as string;}finally{s.close();}}
export function runRemovalScale(directory:string){
  const report=(stage:string)=>{if(process.env.MEMOIR_SCALE_PROFILE)console.error(JSON.stringify({stage,...process.memoryUsage(),maxRSSKiB:process.resourceUsage().maxRSS}));};
  const spec=JSON.parse(readFileSync(join(directory,'scale.json'),'utf8')),db=join(directory,'instance.sqlite');
  const fingerprint=()=>{const s=new Store(db,{readOnly:true}),h=createHash('sha256');let count=0;
    try{for(const r of s.db.prepare("SELECT * FROM records WHERE memoir=? AND kind='source' ORDER BY id").iterate(spec.survivor)){h.update(JSON.stringify(s.record(r)));count++;}return {digest:h.digest('hex'),count};}finally{s.close();}};
  const before=fingerprint(),started=performance.now();report('start');
  const backup=basename(backupDatabase(db,join(directory,'backups'),3).file),backed=performance.now();report('backup');
  const p=previewLocalRemoval(directory,spec.memoir,spec.secret,{processing:null,reading:null,authority:null}),previewed=performance.now();report('preview');
  const r=confirmLocalRemoval(directory,spec.secret,p.token,spec.name,backup,true,{beforeContentErase:()=>report('erased-records'),beforeCheckpoint:()=>report('committed')}),finished=performance.now();report('confirmed');
  const after=fingerprint();if(JSON.stringify(before)!==JSON.stringify(after)||after.count!==Math.floor(spec.records/2))throw Error('Surviving evidence changed');
  const s=new Store(db,{readOnly:true});try{if(s.get(spec.memoir))throw Error('Selected memoir remains');}finally{s.close();}
  return {status:r.status,databaseBytes:statSync(db).size,records:spec.records,backupMs:Math.round(backed-started),previewMs:Math.round(previewed-backed),confirmMs:Math.round(finished-previewed),maxRSSKiB:process.resourceUsage().maxRSS,heapBytes:process.memoryUsage().heapUsed,survivingSources:after.count};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const [action,path,n,bytes,unique]=process.argv.slice(2);if(!path||!['create','run'].includes(action))throw Error('Use create NEW_DIRECTORY [records] [textBytes] [unique], or run DIRECTORY');
  console.log(JSON.stringify(action==='create'?createRemovalScale(resolve(path),n?Number(n):undefined,bytes?Number(bytes):undefined,unique==='unique'):runRemovalScale(resolve(path))));
}
