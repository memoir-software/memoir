import {fail,id,row,type Store,type RecordRow} from './store.ts';
import type {Page} from './pages.ts';
import {storedRow} from './content.ts';

export interface DatedTag {id:string;date:string;offset:number;}
export interface DatedReview {
  tag:string;date:string;page:string;snapshot:string;offset:number;
  created:string;task?:string;ended?:string;outcome?:string;taskState?:string;
}
const marker=/^\s*<!-- memoir-review:(dr_[a-f0-9]{32}) -->/;
/** Mask literal Markdown examples without changing offsets. This intentionally
 * supports ordinary fences, inline code, indented code, blockquotes and source
 * definitions, rather than claiming a complete Markdown parser. */
function proseMask(body:string){
  // HTML comments are literal, including the generated identity marker. The
  // original body still supplies that marker after a live date is recognized.
  const uncommented=body.replace(/<!--[\s\S]*?(?:-->|$)/g,m=>m.replace(/[^\n]/g,' '));
  let fence='';const lists:number[]=[];
  const masked=uncommented.split('\n').map(line=>{
    const indent=/^[ \t]*/.exec(line)![0].replaceAll('\t','    ').length;
    const blank=!line.trim();
    if(!blank)while(lists.length&&indent<lists.at(-1)!)lists.pop();
    const base=lists.at(-1)??0;
    const f=/^[ \t]{0,3}(`{3,}|~{3,})/.exec(line.slice(base));
    if(f){if(!fence)fence=f[1];else if(f[1][0]===fence[0]&&f[1].length>=fence.length)fence='';return ' '.repeat(line.length);}
    if(fence||/^\s*>/.test(line))return ' '.repeat(line.length);
    const list=/^([ \t]*)(?:[-+*]|\d{1,9}[.)])([ \t]+)/.exec(line);
    if(list&&indent<base+4)lists.push(list[0].replaceAll('\t','    ').length);
    else if(indent>=base+4&&!blank)return ' '.repeat(line.length);
    if(/^\s*\[\^[^\]]+\]:/.test(line))return ' '.repeat(line.length);
    return line;
  }).join('\n');
  // Exact backtick runs delimit inline code, including wrapped code spans.
  const spans:{start:number;end:number}[]=[];const runs=[...masked.matchAll(/`+/g)];
  for(let i=0;i<runs.length;i++){
    let j=i+1;while(j<runs.length&&runs[j][0].length!==runs[i][0].length)j++;
    if(j<runs.length){spans.push({start:runs[i].index!,end:runs[j].index!+runs[j][0].length});i=j;}
  }
  let result=masked;
  for(const span of spans.reverse())result=result.slice(0,span.start)+result.slice(span.start,span.end).replace(/[^\n]/g,' ')+result.slice(span.end);
  return result;
}
export function datedTags(body:string,assign=false,legacy=false):{body:string;tags:DatedTag[]}{
  const masked=proseMask(body),changes:{at:number;text:string}[]=[],tags:DatedTag[]=[];
  for(const m of masked.matchAll(/(?<![\w/#\\])#remind\/([^\s<>`]+)/g)){
    const date=/^\d{4}-\d{2}-\d{2}/.exec(m[1])?.[0];
    if(legacy&&(!date||!marker.exec(body.slice(m.index!+8+date.length))))continue;
    const suffix=m[1].slice(10);
    if(!date||date<'0001-01-01'||!/^[.,;:!?)]*$/.test(suffix)||!Number.isFinite(Date.parse(`${date}T00:00:00.000Z`))||new Date(`${date}T00:00:00.000Z`).toISOString().slice(0,10)!==date)
      fail('dated_review_date','Use a real calendar date in #remind/YYYY-MM-DD, or put literal examples in code.');
    const end=m.index!+8+date.length,found=marker.exec(body.slice(end));
    if(!found&&!assign)fail('dated_review_identity','A published dated tag needs its engine-issued identity. Save the page through draft_write first.');
    const tag=found?.[1]??id('dr');
    if(tags.some(t=>t.id===tag))fail('dated_review_duplicate','Each dated-review identity must occur once; preserve it with its own passage.');
    tags.push({id:tag,date,offset:m.index!});
    if(!found)changes.push({at:end,text:`<!-- memoir-review:${tag} -->`});
  }
  for(const c of changes.reverse())body=body.slice(0,c.at)+c.text+body.slice(c.at);
  // Return offsets in the normalized representation.
  return changes.length?datedTags(body):{body,tags};
}
export function stripReviewMarkers(body:string){return body.replace(/<!-- memoir-review:dr_[a-f0-9]{32} -->/g,'');}
export function reviewChanges(store:Store,memoir:string,before:Page[],after:Page[]){
  const prior=new Map<string,{page:string;date:string}>(),next=new Map<string,{page:Page;tag:DatedTag}>();
  for(const p of before)for(const t of datedTags(p.body,false,true).tags)prior.set(t.id,{page:p.id,date:t.date});
  for(const p of after)for(const t of datedTags(p.body).tags){
    if(next.has(t.id))fail('dated_review_duplicate','A dated-review identity occurs on more than one proposed page. Move the marker; do not copy it.');
    const old=store.get(t.id);
    if(old&&(old.kind!=='dated-tag'||old.memoir!==memoir))fail('dated_review_identity');
    if(old?.state==='active'&&!prior.has(t.id))fail('dated_review_duplicate','This review tag still belongs to an unchanged page. Include its removal in this same publication.');
    if(old&&old.state!=='active')fail('dated_review_retired_identity','A withdrawn review marker cannot be reused. Remove the marker and save a new plain date tag.');
    next.set(t.id,{page:p,tag:t});
  }
  return {prior,next,removed:[...prior].filter(([tag])=>!next.has(tag)).map(([tag,p])=>({tag,...p,warning:'Removing this tag withdraws pending care. Keep its identity with the passage when rewriting or moving it; an already assigned task is not cancelled.'}))};
}
/** Called inside the publication transaction, once for the whole stage. */
export function publishReviews(store:Store,memoir:string,before:Page[],after:Page[],at:string){
  const {next,removed}=reviewChanges(store,memoir,before,after);
  for(const gone of removed){
    const tag=store.get(gone.tag);if(!tag)continue;
    const current=store.get<DatedReview>(tag.data.current)!;
    if(current.state==='pending'){current.state='withdrawn';current.data.ended=at;store.put(current);}
    tag.state='withdrawn';store.put(tag);
  }
  for(const [key,{page,tag:t}] of next){
    const prior=store.get(key),revision=store.db.prepare('SELECT revision FROM history_order WHERE page=? ORDER BY seq DESC LIMIT 1').get(page.id)!.revision as string;
    let current=prior?.data.current as string|undefined;
    if(!prior||prior.data.date!==t.date){
      if(current){const old=store.get<DatedReview>(current)!;if(old.state==='pending'){old.state='superseded';old.data.ended=at;store.put(old);}}
      current=id('dated');
      store.put(row<DatedReview>('dated-review',current,memoir,{tag:key,date:t.date,page:page.id,snapshot:revision,offset:t.offset,created:at},'',key,'pending'));
    }else {
      const old=store.get<DatedReview>(current!)!;
      if(old.state==='pending'){old.data.page=page.id;old.data.snapshot=revision;old.data.offset=t.offset;store.put(old);}
    }
    store.put(row('dated-tag',key,memoir,{date:t.date,page:page.id,offset:t.offset,current},'',page.id));
  }
}
export function nextDatedReview(store:Store,memoir:string):RecordRow<DatedReview>|undefined{
  // Skip successors while an earlier generation still owns its task. Terminal
  // generations never reenter the queue, regardless of their outcome.
  const r=store.db.prepare(`SELECT r.* FROM records r INDEXED BY records_dated_deadline
    WHERE r.kind='dated-review' AND r.state='pending' AND r.memoir=?
    AND NOT EXISTS(SELECT 1 FROM records a WHERE a.kind='dated-review' AND a.parent=r.parent AND a.state='assigned')
    ORDER BY json_extract(r.data,'$.date'),r.id LIMIT 1`).get(memoir) as any;
  return r?storedRow(store.db,r):undefined;
}
