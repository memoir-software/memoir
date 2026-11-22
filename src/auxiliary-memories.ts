import type {DatabaseSync} from 'node:sqlite';
import {contentRevision} from './pages.ts';
import {id} from './store.ts';

/** Historical four-memory storage fields used by conversion and legacy
 * fixture/administration inventories. Current reading names only ordinary
 * and private manager memory; report/writing guidance is sealed evidence. */
export const auxiliaryKinds=['manager','guidance','writing'] as const;
export type Auxiliary=typeof auxiliaryKinds[number];
/** The auxiliary memoir IDs a memoir record's data names. */
export const auxiliaries=(data:Record<string,unknown>):string[]=>auxiliaryKinds.map(k=>data[k]).filter((v):v is string=>typeof v==='string');
/** The founding index of writing guidance. */
export const writingGuidanceSeed='This guidance records local writing style for the ordinary memoir; conventions every reader needs belong in that memoir\'s index. Fixed system instructions govern all writing.';

/** Memoirs founded before #790 have no writing guidance. This founds it once,
 * in the caller's transaction, for each ordinary memoir without one, as
 * founding does: its memoir record and index, the ordinary memoir's and
 * manager memory's grants to it, and its ID on the records of the memoir and
 * its other auxiliary memories. Existing pages, revisions and events are not
 * touched. Running it again changes nothing. It reads storage version 2 rows:
 * content-migration.ts runs it before converting. */
export function migrateWritingGuidance(db:DatabaseSync,now=new Date().toISOString()) {
  const memoirs=new Map((db.prepare("SELECT id,data FROM records WHERE kind='memoir' ORDER BY rowid").all() as {id:string;data:string}[])
    .map(r=>[r.id,JSON.parse(r.data)]));
  const insert=db.prepare("INSERT INTO records VALUES(?,?,?,'',?,'active',?)");
  const history=db.prepare("INSERT INTO history_order(revision,memoir,page,reason) VALUES(?,?,?,'founding')");
  const update=db.prepare('UPDATE records SET data=? WHERE id=?');
  const founded:string[]=[];
  for(const [memoir,data] of memoirs){
    if(data.kind!=='ordinary'||data.budget!==memoir||typeof data.writing==='string'||typeof data.manager!=='string'||typeof data.guidance!=='string')continue;
    const writing=id('m'),index=id('p'),revision=id('rev');
    const page={id:index,memoir:writing,title:'Index',name:'index',body:writingGuidanceSeed,parent:null,requires:[],links:[]};
    const full={...page,revision:contentRevision(page),updated:now};
    insert.run(writing,'memoir',writing,'',JSON.stringify({name:`${data.name} writing guidance`,index,kind:'writing',budget:memoir,manager:data.manager,guidance:data.guidance,writing,epoch:0,created:now}));
    insert.run(index,'page',writing,'',JSON.stringify(full));
    insert.run(revision,'revision',writing,index,JSON.stringify({page:full,reason:'founding'}));
    history.run(revision,writing,index);
    db.prepare('INSERT OR IGNORE INTO config(key,value) VALUES(?,?)').run(`usage-since:${writing}`,now);
    for(const from of [memoir,data.manager])insert.run(`${from}:${writing}`,'grant',from,'',JSON.stringify({target:writing,available:true}));
    for(const key of [memoir,data.manager,data.guidance]){
      const m=memoirs.get(key);if(m)update.run(JSON.stringify({...m,writing}),key);
    }
    founded.push(writing);
  }
  return founded;
}
