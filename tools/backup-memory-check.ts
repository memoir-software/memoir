/** Fictional instance generator for the backup export/inspection benchmark
 * (tools/backup-stream-check.ts). Creates a new private test directory; no
 * provider, external host or live instance is consulted. */
import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {restoreV0325Fixture} from '../test/v0325-fixture.ts';
const tables=['records','history_order','events','receipts','credits','config','sqlite_sequence','content'];

export function createBackupMemoryFixture(path:string,sizeMiB=432){
  const directory=resolve(path);mkdirSync(directory,{mode:0o700});
  const instance=join(directory,'instance');mkdirSync(instance,{mode:0o700});
  // Fixed released raw storage; synthetic scale rows below supply no runtime.
  const created=restoreV0325Fixture(join(instance,'instance.sqlite')).memoir;
  const db=new DatabaseSync(join(instance,'instance.sqlite'));
  const recordCount=sizeMiB>=128?5204:200,eventCount=sizeMiB>=128?16972:1000;
  const recordPayload=sizeMiB>=128?5120:128,runnerPayload=sizeMiB>=128?16*1024*1024:1024;
  try{
    db.exec('BEGIN');
    // Inline on purpose: a benchmark of large rows, not of the content store.
    const insert=db.prepare('INSERT INTO records(id,kind,memoir,actor,parent,state,data) VALUES(?,?,?,?,?,?,?)');
    insert.run('fictional-task','task',created.memoir,'fictional-owner','','finished','{}');
    insert.run('fictional-runner','runner',created.memoir,'fictional-owner','fictional-task','finished',
      JSON.stringify({owner:null,conversation:'é🙂 '+ 'x'.repeat(runnerPayload)}));
    const existing=Number(db.prepare('SELECT count(*) AS n FROM records').get()!.n);
    const recordData=JSON.stringify({fictionalEvidence:'é🙂 '+ 'x'.repeat(recordPayload)});
    for(let i=existing;i<recordCount;i++)insert.run('fictional-source-'+i,'source',created.memoir,'fictional-owner','','active',recordData);
    const eventData=JSON.stringify({fictionalEvidence:'é🙂 '+ 'x'.repeat(Math.max(1,Math.floor((sizeMiB*1024*1024-recordCount*(recordPayload+180)-runnerPayload)/eventCount)-180))});
    const event=db.prepare('INSERT INTO events(memoir,actor,audience,subject,type,at,data) VALUES(?,?,?,?,?,?,?)');
    for(let i=0;i<eventCount;i++)event.run(created.memoir,'fictional-owner','private','fictional-task','fictional-evidence','2026-10-13T12:00:00Z',eventData);
    db.exec('COMMIT');
    const counts:Record<string,number>={};
    for(const table of tables)counts[table]=Number(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n);
    const pages=Number(db.prepare("SELECT count(*) AS n FROM records WHERE kind='page' AND state='active'").get()!.n);
    const result={fictional:true,counts,pages,runnerPayload,recordPayload};
    writeFileSync(join(directory,'fixture.json'),JSON.stringify(result,null,2)+'\n',{mode:0o600});return result;
  }finally{db.close();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const [action,path,size]=process.argv.slice(2);
  if(action!=='create'||!path||size&&(!Number.isSafeInteger(Number(size))||Number(size)<4))throw Error('create NEW_FICTIONAL_DIR [MiB]');
  console.log(JSON.stringify(createBackupMemoryFixture(path,Number(size??432)),null,2));
}
