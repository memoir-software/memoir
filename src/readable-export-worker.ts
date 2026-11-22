import {MemoirError} from './store.ts';
/** One explicit foreground export capture. No inference, migration or live edits. */
import {readdirSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {parentPort,workerData} from 'node:worker_threads';
import {Engine} from './engine/core.ts';
import {requireCurrentTeaching} from './memory-connection.ts';
import {reserveExport,writeReadableExport,storeEvidence,fileDigest} from './readable-export.ts';
let engine:Engine|undefined;
try{
  engine=new Engine(workerData.database,undefined,{readOnly:true,unit:workerData.unit});requireCurrentTeaching(engine);
  const target=reserveExport(workerData.root);
  const complete=engine.inspectExportForAccount(workerData.credential,workerData.memoir,(snapshot,store)=>{
    const evidence=storeEvidence(store,snapshot);
    return writeReadableExport(target,snapshot,workerData.linkRoot,evidence);
  });
  engine.close();engine=undefined;
  const files=readdirSync(target.root).filter(name=>!['Started.json','Complete.json'].includes(name)).map(name=>({name,bytes:statSync(join(target.root,name)).size,sha256:fileDigest(join(target.root,name))}));
  parentPort!.postMessage({ok:true,complete,files});
}catch(error){parentPort!.postMessage({ok:false,...(error instanceof MemoirError?{code:error.code}:{})});}finally{engine?.close();}
