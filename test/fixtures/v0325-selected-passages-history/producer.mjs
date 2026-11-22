/** Compose fictional orchestration around unchanged released producer APIs.
 * No source patch or SQL repair creates these positive histories. */
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
const [root,database,variant='report-receipts',baseDriver]=process.argv.slice(1);
const variants=['memory-receipts','memory-digest','report-receipts','report-digest','mixed-selection','same-content-sources','bounded-review','repeat-review','later-passage','structural-receipts','structural-digest','structural-corrections','automatic-passages'];
if(!variants.includes(variant)||!baseDriver)throw Error('Unknown selected-passages variant or missing original driver.');
const structural=variant.startsWith('structural-')||variant==='automatic-passages';
const baseVariant=variant==='structural-digest'?'writer-after-approval':variant==='structural-corrections'?'combined-corrections':variant==='automatic-passages'?'automatic-split-continuation':structural?'writer-after-draft':variant.startsWith('memory-')?'changed-handled':'handoff-draft';
function selectionHelpers(e,call,variant,selections){
 let serial=0;
 function consult(token,source){const located=call('sourceLocate',()=>e.sourceLocate(token,source));return call('sourcePassage',()=>e.sourcePassage(token,source,located.version,0,Math.min(12,located.totalCharacters)));}
 function select(token,sources){
  const context=e.session(token,false),entry={session:context.id,role:context.data.role,sources:[...sources],passages:[],input:[],later:[]};
  for(const source of sources){
   const located=call('sourceLocate',()=>e.sourceLocate(token,source));
   const ranges=[[14,9],[0,7],[14,9],[5,17]],content=e.store.get(source).data.content,emoji=content.indexOf('🍊');
   if(emoji>=0)ranges.push([emoji,1],[emoji+1,1]);
   for(const [offset,limit] of ranges){if(offset>=located.totalCharacters)continue;const input={source,version:located.version,offset,limit},result=call('sourcePassage',()=>e.sourcePassage(token,source,located.version,offset,limit));entry.passages.push({input,result});}
  }
  const receipts=entry.passages.map(x=>x.result.receipt),versions=[...new Set(entry.passages.map(x=>x.result.version))];
  entry.input=variant.includes('digest')||['same-content-sources','later-passage'].includes(variant)?versions:variant==='mixed-selection'?[receipts.at(-1),versions[0],receipts[0],...versions,receipts.at(-1)]:[...receipts].reverse();
  selections.push(entry);return entry;
 }
 function review(token,summary,explanation,sources,key){
  sources=variant==='same-content-sources'?[...sources].reverse():variant==='mixed-selection'?[...sources,sources[0]]:sources;
  const entry=select(token,sources),bounded=variant==='bounded-review';
  let result=bounded?e.publicationPrepare(token,summary,explanation,sources,key,entry.input):e.review(token,summary,explanation,sources,key,entry.input);entry.review=structuredClone(result);entry.key=key;
  if(bounded){entry.parts=[];let part=result;while(part.next){const args=part.next.arguments;part=call('publicationReviewPart',()=>e.publicationReviewPart(token,args.token,args.offset,args.limit,args.version));entry.parts.push(part);}}
  if(variant==='repeat-review'){
   const source=sources[0],located=call('sourceLocate',()=>e.sourceLocate(token,source));entry.later.push(call('sourcePassage',()=>e.sourcePassage(token,source,located.version,24,11)));
   const again={session:entry.session,role:entry.role,sources:[...sources],passages:[],input:[...new Set(entry.passages.map(p=>p.result.version))].reverse(),later:[]};selections.push(again);
   result=e.review(token,summary+' after additional original inspection',explanation,sources,key+'-repeat-'+(++serial),again.input);again.review=structuredClone(result);again.key=key+'-repeat-'+serial;
  }
  if(variant==='later-passage'){
   const source=sources[0],located=call('sourceLocate',()=>e.sourceLocate(token,source));entry.later.push(call('sourcePassage',()=>e.sourcePassage(token,source,located.version,24,11)));
  }
  return result;
 }
 return {consult,review};
}
const original=readFileSync(baseDriver,'utf8');let executed=original;
function replaceOnce(before,after){if(executed.split(before).length!==2)throw Error('Original orchestration boundary changed: '+before);executed=executed.replace(before,after);}
// The old Engine still interprets every selected source and passage receipt.
executed=executed.replaceAll('e.review(','selectedReview(');
executed=executed.replace(/call\('sourceRead',\(\)=>e\.sourceRead\(([^,]+),([^)]*)\)\)/g,'consult($1,$2)');
replaceOnce('try{\n e.installSystem(teaching);',`const selections=[];const {consult,review:selectedReview}=(${selectionHelpers.toString()})(e,call,${JSON.stringify(variant)},selections);\ntry{\n e.installSystem(teaching);`);
replaceOnce('scenario:{at,variant,memoir,','scenario:{selections,at,variant,memoir,');
if(!structural){
 replaceOnce("'Orchard receives deliveries at the east gate. The gate opens at nine. Packing uses red crates.'","'Orchard receives deliveries at the east gate. The gate opens at nine. Packing uses red crates. Café 🍊 is a literal label; quote \"yes\" remains exact.'");
 if(variant.startsWith('memory-'))replaceOnce("publish(seed,sw,'Retain initial receiving facts');confirm(seed,sw,{item:seed.itemNumbers[0],result:'saved',pages:[memoir.index]});finish(seed,sw);","const successor=handoff(seed,sw,'Retain the unpublished source-qualified draft. Obtain this context’s own source passages and inspect its full candidate.');call('draftRead',()=>e.draftRead(successor.token,memoir.index));publish(seed,successor,'Retain initial receiving facts');confirm(seed,successor,{item:seed.itemNumbers[0],result:'saved',pages:[memoir.index]});finish(seed,successor);");
 if(variant==='same-content-sources')replaceOnce("if(notice)call('unsent.source',()=>e.unsent.source(outside.token,memoir.memoir,{title:'Fictional Orchard receiving notice, November 1 2026',content:notice},key()));","if(notice){call('unsent.source',()=>e.unsent.source(outside.token,memoir.memoir,{title:'Fictional Orchard receiving notice, November 1 2026',content:notice},key()));call('unsent.source',()=>e.unsent.source(outside.token,memoir.memoir,{title:'Fictional independently supplied same-worded receiving notice',content:notice},key()));}");
}
writeFileSync(join(dirname(baseDriver),'executed-base-producer.mjs'),executed,{flag:'wx',mode:0o600});
const result=JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',executed,root,database,baseVariant],{cwd:root,maxBuffer:128*1024*1024,timeout:120000,encoding:'utf8'}));
const digest=value=>createHash('sha256').update(value).digest('hex');
result.scenario={...result.scenario,variant,baseVariant,baseExecution:{composed:true,digest:digest(executed)}};
process.stdout.write(JSON.stringify(result));
