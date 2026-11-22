/** Disposable bounded whole-page vectors; callers supply already authorized pages. */
import {DatabaseSync} from 'node:sqlite';
import {chmodSync} from 'node:fs';
import {digest} from './store.ts';
import {stripDefinitions,type Page} from './pages.ts';
import type {Embedding,EmbeddingProvider} from './embeddings.ts';
export const searchText=(p:Page)=>`${p.title}\n\n${stripDefinitions(p.body)}`;
export const preview=(p:Page)=>stripDefinitions(p.body).split(/\n\s*\n/)[0];
const terms=(text:string)=>text.toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu)??[];
/** Query words, one per whitespace-separated token as written, so `D-525` and
 * `semantic-search.ts` stay single words; each is matched as its run of terms (#924). */
const queryWords=(query:string)=>[...new Map(query.split(/\s+/).map(token=>[terms(token).join(' '),
  token.toLocaleLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu,'')] as const).filter(([run])=>run)).entries()];
// Scripts written without spaces between words keep matching inside a term.
const unspaced=/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
/** The query words a text contains as whole terms, never as fragments of longer ones. */
const contained=(text:string,query:string)=>{
  const runs=` ${terms(text).join(' ')} `;
  return queryWords(query).filter(([run])=>runs.includes(unspaced.test(run)?run:` ${run} `)).map(([,word])=>word);
};
const coverage=(text:string,query:string)=>{
  const words=queryWords(query).length;
  return words?contained(text,query).length/words:0;
};
export const lexical=(p:Page,query:string)=>coverage(searchText(p),query);
/** Which query words a match contains and what ranked it (#137). Lists at
 * most ten words and 200 characters; matchedTermsOmitted counts the rest. */
function explain(p:Page,query:string,lexicalScore:number,semantic:number|null){
  const words=lexicalScore?contained(searchText(p),query):[];
  const matchedTerms:string[]=[];let size=0;
  for(const word of words){if(matchedTerms.length===10||size+word.length>200)break;matchedTerms.push(word);size+=word.length;}
  return {matchedTerms,...(words.length>matchedTerms.length?{matchedTermsOmitted:words.length-matchedTerms.length}:{}),
    matchedBy:(lexicalScore?semantic===null?'lexical':'both':'semantic') as 'lexical'|'semantic'|'both'};
}
/** Word ranking key: query words found in the page, then in its title or name,
 * then how much of that title or name the query accounts for. Among equal word
 * matches, the page named for the subject comes first. */
const wordKey=(p:Page,query:string)=>{
  const asked=new Set(terms(query)),focus=(name:string)=>{const words=terms(name);return words.length?words.filter(w=>asked.has(w)).length/words.length:0;};
  return [lexical(p,query),coverage(`${p.title} ${p.name}`,query),Math.max(focus(p.title),focus(p.name))];
};
const compareKeys=(a:number[],b:number[])=>{for(let i=0;i<a.length;i++)if(a[i]!==b[i])return b[i]-a[i];return 0;};
// Equal keys share one rank, so page identifiers never order them (#611).
function rankWords<T extends {key:number[]}>(pages:T[]){
  const sorted=pages.filter(p=>p.key[0]>0).sort((a,b)=>compareKeys(a.key,b.key));
  let rank=0;return sorted.map((p,i)=>{if(i&&compareKeys(sorted[i-1].key,p.key))rank=i;return {p,rank};});
}
export interface SearchMatch {id:string;title:string;preview:string;revision:string;score:number;lexical:number;semantic:number|null;
  matchedTerms:string[];matchedTermsOmitted?:number;matchedBy:'lexical'|'semantic'|'both';}
export interface SearchResult {coverage:string;semantic:{status:string;indexed:number;missing:number;oversized:number;total:number;maxTokens?:number;};matches:SearchMatch[];weak?:true;}
/** Discovery is a ranked preview, not delivery of the entire scoped graph.
 * limit and offset page through the ranked matches, as external find does. */
export const previewPage={default:10,maximum:20};
export function searchPreview(result:SearchResult,{limit=previewPage.default,offset=0}:{limit?:number;offset?:number}={}) {
  const end=offset+limit,nextOffset=result.matches.length>end?end:null;
  const matches=result.matches.slice(offset,end).map(match=>{
    // Bound encoded content, including escaping and non-ASCII text. Never
    // split a Unicode code point; only previews may be shortened this way.
    let preview='',bytes=2;
    for(const character of match.preview){const size=Buffer.byteLength(JSON.stringify(character),'utf8')-2;if(bytes+size>1000)break;preview+=character;bytes+=size;}
    return {...match,preview,...(preview!==match.preview?{previewShortened:true}:{})};
  });
  return {...result,matches,returned:matches.length,totalMatches:result.matches.length,nextOffset,
    ...(nextOffset===null?{}:{more:`More matches follow: call find again with offset ${nextOffset}, or refine the query.`})};
}
export function wordSearch(pages:Page[],query:string,notice='Semantic search is not configured; word matches only.'):SearchResult{
  return {coverage:notice,semantic:{status:'unavailable',indexed:0,missing:pages.length,oversized:0,total:pages.length},matches:rankWords(pages.map(p=>({...p,key:wordKey(p,query)}))).sort((a,b)=>a.rank-b.rank||a.p.id.localeCompare(b.p.id)).map(({p})=>({id:p.id,title:p.title,preview:preview(p),revision:p.revision,score:p.key[0],lexical:p.key[0],semantic:null,...explain(p,query,p.key[0],null)}))};
}
function valid(value:Embedding,dimensions:number):Embedding{
  if(!Number.isInteger(value.tokens)||value.tokens<1)throw Error('invalid_embedding');
  if(value.oversized)return {tokens:value.tokens,oversized:true};
  const vector=value.vector;
  if(!Array.isArray(vector)||vector.length!==dimensions||vector.some(x=>!Number.isFinite(x)))throw Error('invalid_embedding');
  const norm=Math.sqrt(vector.reduce((sum,x)=>sum+x*x,0));if(!Number.isFinite(norm)||norm===0)throw Error('invalid_embedding');
  return {tokens:value.tokens,vector:vector.map(x=>x/norm)};
}
export class SemanticSearch{
  private db:DatabaseSync;private inFlight=new Map<string,Promise<Embedding>>();private queries=new Map<string,Embedding>();private tick=0;private closed=false;
  // Queries go first: indexing dispatches no page while a find waits for its query.
  private queriesWaiting=0;private queryWaiters:(()=>void)[]=[];
  readonly provider:EmbeddingProvider;private maxEntries:number;private waitMs:number;
  /** waitMs bounds a find's query embedding, below the client's 5 s call deadline. */
  constructor(provider:EmbeddingProvider,path:string,maxEntries=10000,waitMs=3000){
    this.provider=provider;this.maxEntries=maxEntries;this.waitMs=waitMs;
    this.db=new DatabaseSync(path);if(path!==':memory:')chmodSync(path,0o600);
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS vectors (key TEXT PRIMARY KEY,data TEXT NOT NULL,used INTEGER NOT NULL) STRICT; CREATE INDEX IF NOT EXISTS vectors_used ON vectors(used);');
    // New process uses a larger tick than retained rows, preserving eviction order.
    this.tick=Number(this.db.prepare('SELECT coalesce(max(used),0) AS n FROM vectors').get()!.n);
  }
  private key(text:string){return digest(this.provider.identity+'\n'+text);}
  private cached(text:string):Embedding|undefined{
    const saved=this.db.prepare('SELECT data FROM vectors WHERE key=?').get(this.key(text));
    // A damaged row counts as missing, so indexing replaces it.
    try{return saved?valid(JSON.parse(String(saved.data)),this.provider.dimensions):undefined;}catch{return undefined;}
  }
  private async vector(text:string,assertAccess:()=>void=()=>{}):Promise<Embedding>{
    const key=this.key(text),saved=this.cached(text);
    if(saved)return saved;
    const pending=this.inFlight.get(key);if(pending)return pending;
    assertAccess();
    const work=this.provider.embed(text,assertAccess).then(value=>{
      const checked=valid(value,this.provider.dimensions);
      if(!this.closed){this.db.prepare('INSERT OR REPLACE INTO vectors VALUES(?,?,?)').run(key,JSON.stringify(checked),++this.tick);
        this.db.prepare('DELETE FROM vectors WHERE key IN (SELECT key FROM vectors ORDER BY used DESC LIMIT -1 OFFSET ?)').run(this.maxEntries);}
      return checked;
    }).finally(()=>this.inFlight.delete(key));
    this.inFlight.set(key,work);return work;
  }
  /** Private explicit warm operation, one snapshot and no query embedding. */
  async warm(pages:Page[]) {
    let indexed=0,oversized=0;
    for(const page of pages){const value=await this.vector(searchText(page));if(value.oversized)oversized++;else indexed++;}
    return {total:pages.length,indexed,oversized,maxTokens:this.provider.maxTokens};
  }
  /** Background indexing after pages change: embeds only uncached current text,
   * one input at a time, rechecking before each provider call. The first
   * provider failure ends the pass; a later change or restart starts another. */
  async index(pages:Page[],proceed:()=>boolean):Promise<number>{
    let embedded=0;
    for(const page of pages){
      const text=searchText(page);
      if(this.closed||this.cached(text))continue;
      while(this.queriesWaiting)await new Promise<void>(resolve=>this.queryWaiters.push(resolve));
      if(this.closed||!proceed())break;
      await this.vector(text,()=>{if(!proceed())throw Error('search_index_stopped');});embedded++;
    }
    return embedded;
  }
  /** Ranks with the vectors already indexed; it never embeds pages, so a find
   * answers within its call deadline. Pages still waiting for their vector
   * rank by words and are reported to missing for background indexing. */
  async find(pages:Page[],query:string,assertAccess:()=>void=()=>{},missingPages?:(ids:string[])=>void):Promise<SearchResult>{
    const vectors=new Map<string,Embedding>(),absent:string[]=[];let unavailable=false;
    for(const page of pages){
      const value=this.cached(searchText(page));
      if(value)vectors.set(page.id,value);else absent.push(page.id);
    }
    if(absent.length)missingPages?.(absent);
    // The timer and Date.now() are different clocks: the timer can fire while
    // Date.now() is still just short of the deadline. Once it has fired, the
    // deadline has passed for every later check too.
    const deadline=Date.now()+this.waitMs;let expired=false;const passed=()=>expired||Date.now()>=deadline;
    // A request may wait in the provider queue or credential helper. Recheck there
    // too, so a timed-out search cannot later dispatch new remote work.
    const canDispatch=()=>{assertAccess();if(passed())throw Error('search_deadline');};
    let q:Embedding|undefined;
    try{assertAccess();q=this.queries.get(query);if(!q){
      let timer:NodeJS.Timeout|undefined;this.queriesWaiting++;
      try{q=valid(await Promise.race([this.provider.embed(query,canDispatch),new Promise<never>((_,reject)=>{timer=setTimeout(()=>{expired=true;reject(Error('search_deadline'));},this.waitMs);})]),this.provider.dimensions);}
      finally{clearTimeout(timer);if(!--this.queriesWaiting)for(const resume of this.queryWaiters.splice(0))resume();}
      this.queries.set(query,q);if(this.queries.size>64)this.queries.delete(this.queries.keys().next().value!);}}catch{unavailable=true;}
    const indexed=[...vectors.values()].filter(v=>v.vector).length,oversized=[...vectors.values()].filter(v=>v.oversized).length,missing=pages.length-indexed-oversized;
    const status=unavailable?'unavailable':q?.oversized?'query_oversized':missing||oversized?'partial':'complete';
    const candidates=pages.map(p=>{
      const vector=vectors.get(p.id)?.vector,key=wordKey(p,query),semantic=vector&&q?.vector?vector.reduce((sum,x,i)=>sum+x*q!.vector![i],0):null;
      return {id:p.id,title:p.title,preview:preview(p),revision:p.revision,score:0,lexical:key[0],key,semantic,page:p};
    });
    // Same reciprocal-rank fusion as KG and the earlier Memoir search_index.py.
    // A provider-specific cosine cutoff would discard valid differently worded results.
    for(const {p,rank} of rankWords(candidates))p.score+=1/(60+rank+1);
    candidates.filter(p=>p.semantic!==null).sort((a,b)=>b.semantic!-a.semantic!||a.id.localeCompare(b.id)).forEach((p,i)=>{p.score+=1/(60+i+1);});
    const matches=candidates.filter(p=>p.score>0).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id)).map(({key,page,...p})=>({...p,...explain(page,query,p.lexical,p.semantic)}));
    // Fused scores are reciprocal ranks (at most 2/61, about 0.033), not strength.
    // Cosine scales differ by provider, so only word evidence marks a weak
    // result: no match contains any query word, and meaning alone ranks them (#137).
    const weak=matches.length>0&&matches.every(m=>m.lexical===0);
    return {coverage:`Whole-page semantic coverage: ${indexed}/${pages.length}; ${oversized} oversized, ${missing} missing. ${status==='complete'?'All current scoped pages covered.':status==='query_oversized'?'Query exceeds the provider token limit; word matches only.':unavailable?'Embedding unavailable; available vectors and word matches only.':'Oversized pages and pages not yet indexed use word matches only; pages are indexed in the background after they change.'} Previews give no reading credit.`,semantic:{status,indexed,oversized,missing,total:pages.length,maxTokens:this.provider.maxTokens},matches,...(weak?{weak:true as const}:{})};
  }
  close(){this.closed=true;for(const resume of this.queryWaiters.splice(0))resume();this.provider.close();this.db.close();}
}
