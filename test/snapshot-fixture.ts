/** Native structural snapshot fixture; no legacy founding or host worker runtime. */
import type {Engine} from '../src/engine/core.ts';
import {fixtureScribe} from '../tools/fixture-scribe.ts';
import {setupUnit,prepare} from './native-helpers.ts';
export {setupUnit,prepare};
export const key=()=>crypto.randomUUID();
export const clock=()=>'2026-10-01T09:00:00.000Z';
export const checks={original:'Checked the fictional original against retained supplied evidence; no outside claims.',preservation:'Compared all retained material and its qualifications.',connections:'Checked canonical placement and incoming local dependencies.'};
export const markdown=(title:string,body:string,requires:string[]=[])=>`---\nrequires: ${JSON.stringify(requires)}\n---\n# ${title}\n\n${body}`;
export function start(e:Engine,task:string){const s=e.tasks.start(task,key(),key());prepare(e,s.token,s.entry);for(const p of s.required)prepare(e,s.token,p);return {...s,task};}
export function worker(e:Engine,memoir:string){return start(e,fixtureScribe(e,memoir,{assignment:'Integrate supplied fictional evidence and report the outcome.'}).task);}
/** Explicit current and proposed edit paths before the combined review. */
export function prepareDrafts(e:Engine,token:string){
  const drafts=e.store.list('draft',{actor:e.draftOwner(e.session(token)),state:'active'});
  for(const d of drafts){
    if(e.store.get(d.parent)?.kind==='page')prepare(e,token,d.parent);
    const read=e.draftRead(token,d.parent);
    if(read.status!=='delivered')throw Error('Fixture draft preparation is incomplete.');
    e.prepareEdit(token,d.parent);
  }
}
export function reviewSequentially(e:Engine,token:string,version:'old'|'proposed',page:string,diff=false):ReturnType<Engine['reviewPage']>{
  let result=e.reviewPage(token,version,page,diff);
  if(result.status==='withheld'){for(const p of result.missing)reviewSequentially(e,token,version,p.id);result=e.reviewPage(token,version,page,diff);}
  return result;
}
/** Pass each entry of review_stage's reads to review_page, in order: none is
 * withheld, each delivers a body, and after each call review_stage lists the
 * rest. `prefixes:false` skips that last check on a large stage. */
export function followReads(e:Engine,token:string,prefixes=true){
  const reads=e.reviewStage(token).reads;
  return reads.map(({version,page},i)=>{
    const result=e.reviewPage(token,version,page);
    if(result.status!=='delivered')throw new Error(`reads[${i}] (${version} ${page}) was ${result.status}, not delivered.`);
    if(prefixes&&JSON.stringify(e.reviewStage(token).reads)!==JSON.stringify(reads.slice(i+1)))throw new Error(`After reads[${i}], review_stage does not list the remaining reads.`);
    return result;
  });
}
/** Unrelated retained material has its own usable path; neither stage edits it. */
export function filedArchive(e:Engine,token:string,count:number){
  const filed=Array.from({length:count},(_,i)=>`[[${e.draft(token,null,markdown(`Filed note ${i}`,`Filed note ${i} preserves a fictional observation from a completed workshop session. These notes are retained separately from the numbered working record because they concern earlier sessions rather than the current grouping exercise. The note number distinguishes this account from other filed observations; it does not indicate priority or confidence. A reader consulting past work can recover the particular account without bringing every archived session into the current workshop introduction. Keeping the account here preserves its context while allowing the working record to develop independently.\n\nSession ${i}: volunteers recorded the equipment condition before putting the tools away; the account describes an observation rather than permission for later use.`),key()).page}]] preserves the account of earlier session ${i}.`);
  const shelves=Array.from({length:Math.ceil(count/30)},(_,i)=>`[[${e.draft(token,null,markdown(`Shelf ${i}`,`Shelf ${i} groups the archived workshop accounts numbered ${i*30} through ${Math.min(count-1,(i+1)*30-1)}. This range gives a reader who knows an account number a predictable place to look, without requiring the archive introduction to list every observation. Each account keeps its own session context and can be read independently after this introduction. The shelf is a navigation layer rather than another copy of those accounts: its routes identify which earlier session each note concerns. The numerical arrangement is intentionally separate from the groups of current observations used by the active workshop record.\n\n`+filed.slice(i*30,(i+1)*30).join('\n')),key()).page}]] opens archived accounts ${i*30} through ${Math.min(count-1,(i+1)*30-1)}.`);
  return e.draft(token,null,markdown('Archive','The archive retains fictional accounts from completed workshop sessions, apart from the active numbered record. Earlier observations remain available when someone needs to check what happened in a particular session, but they do not supply the organization for current work. Accounts are arranged by number in shelves so that their location remains predictable as the collection grows. Each shelf introduces its range and leads to individual notes, where the session context belongs. This arrangement lets readers investigate earlier work deliberately while keeping the active workshop introduction focused on its present purpose.\n\n'+shelves.join('\n')),key()).page;
}
export const workshopLead='The workshop record preserves observations that volunteers use to understand the equipment sessions they have run together. Each numbered observation keeps a distinct piece of that account, so changes to the organization must preserve both its wording and its place in the overall collection. The working record is separate from archived accounts of earlier sessions, which remain available for a different kind of investigation. Readers begin here to understand that distinction and choose a useful route: the active observations explain current work, while the archive supplies the earlier session context.';
/** A fictional structural stage, splitting a long index into four group pages,
 * in a memoir that also holds `unrelated` published pages under archive
 * pages the stage never touches. */
export function stage(unrelated:number){
  const f=setupUnit(clock),{e,m}=f,w0=worker(e,m.memoir);prepare(e,w0.token,m.index);e.prepareEdit(w0.token,m.index);
  const requires=e.store.get(m.index)!.data.requires;
  const archive=filedArchive(e,w0.token,unrelated);
  e.draft(w0.token,m.index,markdown('Index',workshopLead+'\n\n'+`[[${archive}]] holds filed notes.`+'\n\n'+Array.from({length:150},(_,i)=>`Record ${i}: a retained fictional workshop observation with its own context.`).join('\n\n'),requires),key());
  prepareDrafts(e,w0.token);
  let r=e.review(w0.token,'Retain records','Fixture contributes records.',[],key());e.publish(w0.token,r.token,key());e.tasks.finish(w0.token,'success','Saved records.',key());
  const w=start(e,e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!);
  e.editor.consider(w.token,'The active index is oversized; preserve every numbered observation under four coherent groups.',key());
  e.tasks.scratchpad(w.token,'Separate numbered workshop observations into coherent fictional groups; preserve every record.',key());e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index],false,key());
  const paragraphs=(e.store.get(m.index)!.data.body as string).split('\n\n'),links:string[]=[];
  for(let i=0;i<4;i++){const page=e.draft(w.token,null,markdown(`Records ${i+1}`,`This group preserves workshop observations numbered ${i*40} through ${Math.min(149,(i+1)*40-1)} as one continuous part of the active record. The numbers distinguish individual observations and retain their original sequence; they are not scores, priorities or claims that later observations supersede earlier ones. A volunteer arriving from the workshop introduction can read this part without loading the other groups or the archive of earlier sessions. The accounts below keep their original wording so that a change in organization can be checked separately from a change in what the workshop remembers.\n\n`+paragraphs.slice(2+i*40,2+(i+1)*40).join('\n\n')),key());links.push(`[[${page.page}]] explains the corresponding group of observations.`);}
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',paragraphs.slice(0,2).join('\n\n')+'\n\n'+links.join('\n'),requires),key());
  prepareDrafts(e,w.token);
  r=e.review(w.token,'Organize records','Preserve observations under useful group introductions.',[],key());
  const v=start(e,r.reviewers![0]);
  return {f,w,r,v,groups:links.map(l=>/\[\[([^\]]+)\]\]/.exec(l)![1])};
}
