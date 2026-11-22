/** Wake hints for an outside AI's `wait` on a batch (D-532 item 6). The scribe
 * answers in the processor, another process, so the reader learns of the reply
 * the way the processor learns of new work: a filesystem notification on the
 * database directory, checked against committed state. A watcher exists only
 * while a wait does, so idle Memoir watches nothing and polls nothing. */
import {watch,type FSWatcher} from 'node:fs';
import {basename,dirname,isAbsolute} from 'node:path';

/** One wait call holds at most this long, within what outside hosts allow a
 * tool call: hosted connectors' timeouts cannot be configured. Tests shorten it. */
export const waitLimits={boundMs:50_000};
interface Watch {watcher:FSWatcher;waiters:Set<()=>void>;hint?:ReturnType<typeof setTimeout>;}
const watches=new Map<string,Watch>();
const active=new Set<()=>void>();
let ending=false;

/** Resolves at the next change to the database file from any process, after
 * `ms`, or at `endWaits`. Arm it before observing, so a change committed
 * between the observation and the wait still wakes it. */
export function nextChange(database:string,ms:number):{changed:Promise<void>;cancel:()=>void}{
  let done=()=>{};
  const changed=new Promise<void>(resolve=>{
    if(ending){resolve();return;}
    let entry=isAbsolute(database)?watches.get(database):undefined;
    if(!entry&&isAbsolute(database)){
      try{
        const name=basename(database),created:Watch={waiters:new Set(),watcher:watch(dirname(database),(_event,file)=>{
          if(file!==null&&!String(file).startsWith(name))return;
          // Coalesce a transaction's several file events into one check.
          created.hint??=setTimeout(()=>{created.hint=undefined;for(const wake of [...created.waiters])wake();},20);
        })};
        // A failed watcher leaves its waiters to their bound.
        created.watcher.on('error',()=>{created.watcher.close();if(watches.get(database)===created)watches.delete(database);});
        entry=created;watches.set(database,entry);
      }catch{}
    }
    // A caller's remaining time can already be past; Node warns on a negative delay (#666).
    const timer=setTimeout(()=>done(),Math.max(0,ms));
    done=()=>{
      clearTimeout(timer);active.delete(done);
      if(entry){entry.waiters.delete(done);if(!entry.waiters.size){clearTimeout(entry.hint);entry.watcher.close();if(watches.get(database)===entry)watches.delete(database);}}
      resolve();
    };
    entry?.waiters.add(done);active.add(done);
  });
  return {changed,cancel:()=>done()};
}
/** Shutdown: every held wait returns its current status now, and new waits
 * observe once, so a stopping server is not held open by them. */
export function endWaits(){ending=true;for(const done of [...active])done();}
export function waitsEnded(){return ending;}
