/** Owner storage figures for the human monitor (#174): an alert on total
 * storage stands in for retention (D-516). Computed only when the monitor is
 * read, from a few stat calls: the database and its WAL, the flat backup
 * directory the deploy keeps pruned, and the instance volume. No walk, no timer. */
import {readdirSync,statSync,statfsSync} from 'node:fs';
import {join} from 'node:path';

/** The owner's proposed thresholds (#174). */
export const storageThresholds={databaseBytes:10e9,diskUsedFraction:0.7};
type Reason='database_large'|'disk_full';

const size=(path:string)=>{try{return statSync(path).size;}catch{return null;}};

export function storageUsage(database:string|undefined,instance:string|undefined){
  if(!instance)return {state:'unobserved' as const};
  const db=database?size(database):null,wal=database?size(database+'-wal')??0:0;
  let backups:{bytes:number;files:number}|null=null;
  try{
    // Retained server copies, newest `keep` only, all but the newest compressed (src/local-update.ts).
    const names=readdirSync(join(instance,'backups')).filter(f=>/\.sqlite(\.zst)?$/.test(f));
    backups={bytes:names.reduce((n,f)=>n+(size(join(instance,'backups',f))??0),0),files:names.length};
  }catch{}
  let disk:{totalBytes:number;freeBytes:number;usedFraction:number}|null=null;
  try{
    // As df reports it: blocks reserved for root count as neither used nor free.
    const s=statfsSync(instance),used=(s.blocks-s.bfree)*s.bsize,free=s.bavail*s.bsize;
    disk={totalBytes:s.blocks*s.bsize,freeBytes:free,usedFraction:used+free?Math.round(used/(used+free)*1000)/1000:0};
  }catch{}
  const reasons:Reason[]=[];
  if(db!==null&&db+wal>storageThresholds.databaseBytes)reasons.push('database_large');
  if(disk&&disk.usedFraction>storageThresholds.diskUsedFraction)reasons.push('disk_full');
  return {state:reasons.length?'warning' as const:'ok' as const,reasons,thresholds:storageThresholds,
    database:db===null?null:{bytes:db+wal},backups,disk};
}
