/** Validate a retained local durable conversation without granting resumption. */
import {DatabaseSync} from 'node:sqlite';
import {privateFile} from './private-files.ts';
import {fail} from './store.ts';
export function validateDurableFile(path:string,run:string) {
  privateFile(path);const db=new DatabaseSync(path,{readOnly:true});
  try{
    const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(r=>r.name).join();
    if(tables!=='conversations,document_revisions,documents,durable_metadata,durable_schema,entries,record_ids,submissions,tasks'||
      db.prepare('SELECT version FROM durable_schema WHERE singleton=1').get()?.version!==1)fail('handover_runtime_unsupported');
    let named=0;
    for(const request of db.prepare('SELECT request_id,record FROM submissions').iterate()){
      let indexed:unknown,record:any;
      try{indexed=request.request_id===null?undefined:JSON.parse(String(request.request_id));record=JSON.parse(String(request.record));}catch{fail('handover_runtime_mismatch');}
      // Pi's SQLite adapter JSON-encodes indexed strings as well as records.
      // Compare both representations; raw-prefix checks reject real files and
      // changing only a foreign index must not relabel its retained submission.
      if(!record||typeof record!=='object'||record.requestId!==indexed||
        (request.request_id!==null&&(typeof indexed!=='string'||!indexed.startsWith(run+':'))))fail('handover_runtime_mismatch');
      if(request.request_id!==null)named++;
    }
    if(!named)fail('handover_runtime_mismatch');
    const integrity=db.prepare('PRAGMA integrity_check').all();
    if(integrity.length!==1||integrity[0].integrity_check!=='ok'||db.prepare('PRAGMA foreign_key_check').all().length)fail('handover_runtime_integrity');
  }finally{db.close();}
}
