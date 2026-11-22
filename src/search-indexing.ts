/** Whole-page search indexing triggered by page changes, never by a waiting find.
 * Hints are disposable: a rolled-back or missed hint only delays a vector, and
 * the reading service's startup pass recovers anything a process never saw. */
import type {Store} from './store.ts';
import type {Page} from './pages.ts';
import type {SemanticSearch} from './semantic-search.ts';
import {requireAvailable} from './availability.ts';
/** After a provider failure, find's missing-page hints wait this long; page changes still start a pass. */
export const indexFailureQuietMs=10*60_000;
/** At most this many pages per find hint, so provider cost per search stays bounded. */
export const missingHintLimit=8;
export class SearchIndexer {
  private pending=new Map<string,Set<string>|'all'>();
  private timer?:NodeJS.Timeout;private running?:Promise<void>;private closed=false;private quietUntil=0;
  private readonly off:()=>void;
  private readonly store:Store;private readonly search:()=>SemanticSearch|undefined;
  private readonly delayMs:number;private readonly now:()=>number;
  constructor(store:Store,search:()=>SemanticSearch|undefined,delayMs:number,now:()=>number=Date.now){
    this.store=store;this.search=search;this.delayMs=delayMs;this.now=now;
    this.off=store.onPageChange((memoir,page)=>this.changed(memoir,[page]));
  }
  /** Pages of one memoir to (re)index after the quiet delay; 'all' visits its active pages once. */
  changed(memoir:string,pages:string[]|'all'){
    if(this.closed)return;
    const current=this.pending.get(memoir);
    if(pages==='all'||current==='all')this.pending.set(memoir,'all');
    else this.pending.set(memoir,new Set([...(current??[]),...pages]));
    this.schedule();
  }
  /** A find's report of pages still lacking vectors: the safety net for missed hints. */
  missing(memoir:string,pages:string[]){if(this.now()>=this.quietUntil)this.changed(memoir,pages.slice(0,missingHintLimit));}
  private schedule(){
    if(this.timer||this.running||this.closed||!this.pending.size)return;
    this.timer=setTimeout(()=>{
      this.timer=undefined;
      this.running=this.run().catch(()=>{}).finally(()=>{this.running=undefined;this.schedule();});
    },this.delayMs);
    this.timer.unref?.();
  }
  private async run(){
    while(this.pending.size&&!this.closed){
      const [memoir,ids]=this.pending.entries().next().value!;this.pending.delete(memoir);
      const search=this.search();
      if(!search){this.pending.clear();return;}
      if(search.provider.supportsMemoir&&!search.provider.supportsMemoir(memoir))continue;
      // Rechecked before every provider call. Whatever stops reading stops indexing too:
      // current unit placement, removal, retirement, holds, halts and active incidents.
      const proceed=()=>{
        if(this.closed)return false;
        try{requireAvailable(this.store,memoir==='system'?undefined:memoir);return this.store.get(memoir)?.state==='active';}
        catch{return false;}
      };
      if(!proceed())continue;
      const pages=ids==='all'
        ?this.store.list<Page>('page',{memoir,state:'active'}).map(r=>r.data)
        :this.store.rows<Page>([...ids]).filter(r=>r.kind==='page'&&r.state==='active'&&r.memoir===memoir).map(r=>r.data);
      // A provider failure ends the whole pass: no retry, and no further memoir tried.
      try{await search.index(pages,proceed);}
      catch{this.quietUntil=this.now()+indexFailureQuietMs;this.pending.clear();return;}
    }
  }
  /** Resolves once nothing is scheduled or running; for checks and orderly shutdown. */
  async settled(){
    await new Promise(resolve=>setImmediate(resolve));// page hints arrive as microtasks
    while(!this.closed&&(this.timer||this.running)){
      if(this.running)await this.running;
      else await new Promise(resolve=>setTimeout(resolve,this.delayMs+1));
    }
  }
  close(){this.closed=true;clearTimeout(this.timer);this.timer=undefined;this.pending.clear();this.off();}
}
