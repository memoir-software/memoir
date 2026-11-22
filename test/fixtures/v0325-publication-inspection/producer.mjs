/** Fictional orchestration only. Every positive row is produced by unchanged
 * released Engine/loadSystem APIs; final SQL exports original cells. */
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
const [root,database,variant='report-overlap',baseDriver]=process.argv.slice(1);
const variants=['memory-sequential','memory-out-of-order','report-overlap','report-repeated','report-partial-then-new','report-handoff','report-draft-credit','report-cycles','structural-corrections','structural-publisher','structural-partial-publisher','automatic-split','selected-passages','whole-then-parts','interleaved-reviews','stage-parts'];
if(!variants.includes(variant)||!baseDriver)throw Error('Unknown publication-inspection variant or missing base driver.');
const structural=variant.startsWith('structural-')||variant==='automatic-split'||variant==='stage-parts';
const baseVariant=variant==='structural-corrections'?'combined-corrections':variant==='structural-publisher'?'reviewer-resumed-correction':variant==='structural-partial-publisher'?'writer-after-approval':variant==='automatic-split'?'automatic-split-continuation':structural?'writer-after-draft':variant==='report-cycles'?'publication-cycles':variant==='report-handoff'||variant==='report-draft-credit'||variant==='selected-passages'?'handoff-draft':'changed-handled';
function inspectionHelpers(e,call,variant,inspections){
 let sequence=0;
 function read(token,review,mode=variant){
  const context=e.session(token,false),entry={session:context.id,role:context.data.role,review:review.token,parts:[],mode};inspections.push(entry);
  const part=(offset,limit,version)=>{const input={review:review.token,offset,limit,...(version?{version}:{})},result=call('publicationReviewPart',()=>e.publicationReviewPart(token,review.token,offset,limit,version));entry.parts.push({input,result});return result;};
  let r=part(0,1,review.version);
  if(variant==='report-draft-credit'&&context.data.role==='report'&&mode!=='after-edit'){
   const page=e.store.get(review.token).data.candidate[0].id;
   try{call('draftEdit.before-inspection',()=>e.draftEdit(token,page,undefined,[{old:'The fictional Orchard notice says',new:'The source-qualified fictional Orchard notice says'}],'before-inspection-'+(++sequence)));throw Error('Incomplete candidate unexpectedly granted draft credit.');}catch(error){if(error.code!=='draft_unread')throw error;entry.expectedRefusal={code:error.code,message:error.message};}
  }
  if(mode==='partial-only')return entry;
  if(mode!=='memory-sequential'){
   r=part(Math.max(1,Math.floor(r.totalCharacters/2)),Math.min(16000,Math.ceil(r.totalCharacters/2)),r.version);
   r=part(0,Math.min(37,r.totalCharacters),r.version);
   r=part(0,Math.min(37,r.totalCharacters),r.version);
  }
  while(!r.complete)r=part(r.firstUnreadOffset,mode==='memory-sequential'?71:113,r.version);
  const text=Array.from({length:r.totalCharacters},()=>'' );for(const p of entry.parts)for(let i=0;i<p.result.text.length;i++)text[p.result.offset+i]=p.result.text[i];
  const whole=text.join('');entry.decoded=JSON.parse(whole);entry.text=whole;
  const emoji=whole.indexOf('🍊');if(emoji>=0){part(emoji,1,r.version);part(emoji+1,1,r.version);}
  return entry;
 }
 function review(token,summary,explanation,sources,key){
  const context=e.session(token,false),selected=variant==='selected-passages'?sources.map(source=>{const located=call('sourceLocate',()=>e.sourceLocate(token,source));return call('sourcePassage',()=>e.sourcePassage(token,source,located.version,0,Math.min(17,located.totalCharacters))).receipt;}):[];
  let result=variant==='whole-then-parts'?e.review(token,summary,explanation,sources,key,selected):e.publicationPrepare(token,summary,explanation,sources,key,selected),entry=read(token,result,variant==='report-partial-then-new'||variant==='structural-partial-publisher'&&context.data.role==='reorganization'?'partial-only':variant);entry.key=key;entry.prepared=structuredClone(result);entry.sources=[...sources];entry.selected=[...selected];
  if(['report-repeated','report-partial-then-new'].includes(variant)){
   const nextKey=key+'-repeat-'+(++sequence);result=call('publicationPrepare.repeat',()=>e.publicationPrepare(token,summary+' after renewed inspection',explanation,sources,nextKey,selected));entry=read(token,result);entry.key=nextKey;entry.prepared=structuredClone(result);entry.sources=[...sources];entry.selected=[...selected];
  }
  if(variant==='interleaved-reviews'){
   const bKey=key+'-b-'+(++sequence),b=call('publicationPrepare.interleaved-b',()=>e.publicationPrepare(token,summary+' intermediate review',explanation,sources,bKey,selected)),bEntry=read(token,b,'partial-only');bEntry.key=bKey;bEntry.prepared=structuredClone(b);bEntry.sources=[...sources];bEntry.selected=[...selected];
   const cKey=key+'-c-'+(++sequence),c=call('publicationPrepare.interleaved-c',()=>e.publicationPrepare(token,summary+' final review',explanation,sources,cKey,selected));
   read(token,b,'complete-intermediate');
   entry=read(token,c);entry.key=cKey;entry.prepared=structuredClone(c);entry.sources=[...sources];entry.selected=[...selected];result=c;
  }
  if(variant==='report-draft-credit'&&context.data.role==='report'){
   const page=e.store.get(result.token).data.candidate[0].id;
   entry.edit=call('draftEdit.after-inspection',()=>e.draftEdit(token,page,undefined,[{old:'The fictional Orchard notice says',new:'The source-qualified fictional Orchard notice says'}],'after-inspection-'+(++sequence)));
   const nextKey=key+'-edited-'+(++sequence);result=call('publicationPrepare.edited',()=>e.publicationPrepare(token,summary+' with precise attribution',explanation,sources,nextKey,selected));entry=read(token,result,'after-edit');entry.key=nextKey;entry.prepared=structuredClone(result);entry.sources=[...sources];entry.selected=[...selected];
  }
  // Orchestration consumes structural reviewer IDs from the retained exact
  // review record; the writer still obtains their presentation through parts.
  return {...result,...(context.data.role==='reorganization'?{reviewers:e.store.get(result.token).data.reviewers}:{})};
 }
 function publish(token,review,key,...rest){
  const context=e.session(token,false),record=e.store.get(review);
  if(record.data.boundedInspection&&!e.store.get(`${context.id}:inspection:publication:${review}`)?.data.complete)read(token,{token:review},'successor');
  return e.publish(token,review,key,...rest);
 }
 return {review,publish};
}
const original=readFileSync(baseDriver,'utf8');let executed=original;
function once(before,after){if(executed.split(before).length!==2)throw Error('Base orchestration boundary changed: '+before);executed=executed.replace(before,after);}
executed=executed.replaceAll('e.review(','boundedReview(').replaceAll('e.publish(','inspectedPublish(');
once('try{\n e.installSystem(teaching);',`const inspections=[];const {review:boundedReview,publish:inspectedPublish}=(${inspectionHelpers.toString()})(e,call,${JSON.stringify(variant)},inspections);\ntry{\n e.installSystem(teaching);`);
once('scenario:{at,variant,memoir,','scenario:{inspections,at,variant,memoir,');
if(!structural){
 once("'Orchard receives deliveries at the east gate. The gate opens at nine. Packing uses red crates.'","'Orchard receives deliveries at the east gate. The gate opens at nine. Packing uses red crates. Café 🍊 is the literal label; quote \"yes\" remains exact.'");
 once('seedBody=`The fictional Orchard notice says', 'seedBody=`Café 🍊 is the literal label; quote "yes" remains exact.[^1]\\n\\nThe fictional Orchard notice says');
 if(variant.startsWith('memory-'))once("publish(seed,sw,'Retain initial receiving facts');confirm(seed,sw,{item:seed.itemNumbers[0],result:'saved',pages:[memoir.index]});finish(seed,sw);","const successor=handoff(seed,sw,'Read the retained unpublished candidate and its exact source in this context.');call('draftRead',()=>e.draftRead(successor.token,memoir.index));publish(seed,successor,'Retain initial receiving facts');confirm(seed,successor,{item:seed.itemNumbers[0],result:'saved',pages:[memoir.index]});finish(seed,successor);");
}
if(variant==='report-draft-credit')once("call('draftRead',()=>e.draftRead(w.token,memoir.index));", "/* The successor obtains draft credit only by complete candidate inspection. */");
if(variant==='structural-publisher'){
 once("else call('draft',()=>e.draft(structural.token,delivery,markdown('Delivery',initialBody+`\\n\\nThis receiving description retains the originally recorded practical scope after correction ${round+1}.`,[packing]),key()));", "else { /* The reviewer requests renewed inspection without changing the candidate. */ }");
 once("if(variant==='writer-after-approval')writerHandoff", "if(true)writerHandoff");
}
if(variant==='stage-parts')once("const packet=call('reviewStage',()=>e.reviewStage(reviewer.token));packets.push(packet);", "const stageParts=[];let part=call('reviewStagePart',()=>e.reviewStagePart(reviewer.token,0,79));stageParts.push(part);while(!part.complete){part=call('reviewStagePart',()=>e.reviewStagePart(reviewer.token,part.firstUnreadOffset,79,part.version));stageParts.push(part);}const packet=call('reviewStage',()=>e.reviewStage(reviewer.token));packets.push(packet);");
writeFileSync(join(dirname(baseDriver),'executed-base-producer.mjs'),executed,{flag:'wx',mode:0o600});
const result=JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',executed,root,database,baseVariant],{cwd:root,maxBuffer:128*1024*1024,timeout:120000,encoding:'utf8'}));
const digest=value=>createHash('sha256').update(value).digest('hex');
result.scenario={...result.scenario,variant,baseVariant,baseExecution:{composed:true,digest:digest(executed)}};
process.stdout.write(JSON.stringify(result));
