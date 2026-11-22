import {readingReach} from './reading-access.ts';
/** Current local pages for human viewing, without retained history or evidence bodies. */
import {fail,type Store} from './store.ts';
import type {Page} from './pages.ts';
import {resolveJson} from './content.ts';

export function currentPagesSnapshot(store:Store,memoir:string,allowed:(memoir:string)=>boolean){
  if(!allowed(memoir))fail('unavailable');
  const memory=store.get(memoir);
  if(memory?.kind!=='memoir'||memory.state!=='active')fail('unavailable');
  const permitted=(target:string)=>{
    if(!allowed(target)||store.get(target)?.data.kind==='editor')return false;
    if(target===memoir||target==='system')return true;
    return readingReach(store,memoir).memoirs.has(target);
  };
  const pages:Page[]=[];
  // Iterate raw rows so the current graph does not also retain a complete
  // array of SQLite JSON strings while constructing its page objects.
  for(const r of store.db.prepare("SELECT data,refs FROM records WHERE kind='page' AND memoir=? AND state='active' ORDER BY rowid").iterate(memoir))pages.push(resolveJson(store.db,r));
  const local=new Set(pages.map(p=>p.id)),destinations:Record<string,{title:string;memoirName:string}>={};
  const sources=new Map<string,{id:string;data:{description:string}}>();
  // Project only metadata for referenced records. In particular, never pass a
  // source body, connected page body, revision, task or event into JavaScript.
  const destination=store.db.prepare("SELECT memoir FROM records WHERE id=? AND kind='page'");
  const title=store.db.prepare("SELECT json_extract(data,'$.title') AS title FROM records WHERE id=?");
  const description=store.db.prepare("SELECT substr(json_extract(data,'$.description'),1,221) AS description FROM records WHERE id=? AND kind='source' AND memoir=?");
  for(const p of pages){
    for(const target of new Set([...(p.parent?[p.parent]:[]),...p.requires,...p.links.map(l=>l.target)])){
      if(local.has(target)||Object.hasOwn(destinations,target))continue;
      const found=destination.get(target);
      if(!found||!permitted(String(found.memoir)))continue;
      destinations[target]={title:String(title.get(target)!.title),memoirName:String(store.get(String(found.memoir))!.data.name)};
    }
    for(const match of p.body.matchAll(/^\[\^[^\]]+\]:[ \t]+(s_[a-zA-Z0-9_-]+)/gm)){
      if(sources.has(match[1]))continue;
      const found=description.get(match[1],memoir);
      if(found)sources.set(match[1],{id:match[1],data:{description:String(found.description??'')}});
    }
  }
  const contentRevision=Number(store.db.prepare('SELECT MAX(seq) AS revision FROM history_order WHERE memoir=?').get(memoir)!.revision??0);
  return {format:'memoir-current-pages-1' as const,contentRevision,
    memoir:{id:memoir,name:memory.data.name,index:memory.data.index},
    pages,destinations,sources:[...sources.values()]};
}
