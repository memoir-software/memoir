import { mkdirSync,writeFileSync,readFileSync,realpathSync,cpSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve,join } from 'node:path';
import { createUnitInstallation } from './unit-creation.ts';
import { loadSystem } from './system.ts';
import { digest } from './store.ts';
export function runScenario(directory:string) {
 mkdirSync(directory,{recursive:false});
 cpSync(new URL('./',import.meta.url),join(directory,'source'),{recursive:true});
 cpSync(new URL('../instructions/',import.meta.url),join(directory,'system'),{recursive:true});
 cpSync(new URL('../package-lock.json',import.meta.url),join(directory,'package-lock.json'));
 const {engine:e,unit}=createUnitInstallation(join(directory,'unit'),'Fictional print workshop','scenario',null);
 const outputs:unknown[]=[];
 const record=(name:string,fn:()=>unknown)=>{try{const result=fn();outputs.push({name,result});return result as any;}catch(error){outputs.push({name,error:error instanceof Error?error.message:String(error)});throw error;}};
 try{
 const m={memoir:unit.memoir,index:unit.ordinary.root,editor:unit.editor.scope};
 record('unit',()=>unit);
 const a=e.createCredential(m.memoir,'Scenario contributor','owner');e.fund(m.memoir,10000,'fund');const s=e.contexts.open(a.token,'scenario-author');
 const prepare=(token:string,page:string)=>{for(const p of e.preparationStatus(token,page))if(!p.delivered)record('page.read',()=>e.read(token,p.id));};
 prepare(s.token,s.entry);
 record('unsent.source',()=>e.unsent.source(s.token,m.memoir,{title:'Fictional venue instructions dated 2026-10-06',content:'The Harbour Room requires deliveries to end by 17:00.'},'source'));
 record('unsent.add',()=>e.unsent.add(s.token,m.memoir,{kind:'report',text:'Retain the venue delivery deadline.'},'item'));
 const sent=record('send',()=>e.unsent.send(s.token,m.memoir,'send')),sentBatch=e.store.get(sent.batches[0].batch)!,src={source:sentBatch.data.sources[0]};
 const t=e.tasks.launchBatch(sentBatch.id,'task');
 const w=e.tasks.start(t.task!,'scenario-writer','start');prepare(w.token,w.entry);prepare(w.token,m.index);
 record('batch.read',()=>e.batches.read(w.token));
 record('source.read',()=>e.sourceRead(w.token,src.source));
 record('edit.prepare',()=>e.prepareEdit(w.token,m.index));
 record('draft.write',()=>e.draft(w.token,m.index,`---\n{}\n---\n# Index\n\nThis memoir records the print workshop's exhibition arrangements and their evidence. Volunteers use the record to prepare for the exhibition and to answer practical questions when the person who booked the arrangements is away. The exhibition brings together prints made during several workshop sessions, so members may need to coordinate deliveries before they meet on site. The venue instructions below preserve the deadline supplied by the room coordinator. Keeping the instruction beside its source gives future organizers a way to confirm what applied to this exhibition before relying on it for another one.\n\nThe Harbour Room's instructions require deliveries to end by 17:00.[^1]\n\n[^1]: ${src.source} Venue instructions.`,'draft'));
 record('edit.prepare',()=>e.prepareEdit(w.token,m.index));
 const r=record('publication.review',()=>e.review(w.token,'Save venue delivery deadline','Retain the venue instruction with its original source.',[src.source],'review'));
 record('publication.commit',()=>e.publish(w.token,r.token,'commit'));record('item.confirm',()=>e.batches.confirm(w.token,{item:1,result:'saved',pages:[m.index]},'confirm'));
 record('task.finish',()=>e.tasks.finish(w.token,'success','Saved the fictional deadline and answered the request.','finish'));
 const exported=record('export',()=>e.exportMemoir(s.token,m.memoir));
 writeFileSync(join(directory,'memory.json'),JSON.stringify(exported,null,2));
 for(const p of exported.pages)writeFileSync(join(directory,`${p.id}.md`),`<!-- Memoir revision ${p.revision} -->\n${p.markdown}`);
 return {directory,task:t.task,operations:outputs.length};
 }finally{writeFileSync(join(directory,'operations.json'),JSON.stringify(outputs,null,2));writeFileSync(join(directory,'manifest.json'),JSON.stringify({fixture:'fictional-venue-v1',node:process.version,lock:digest(readFileSync(new URL('../package-lock.json',import.meta.url),'utf8')),teaching:digest(JSON.stringify(loadSystem())),semanticAssessment:'scripted demonstration; no model judgment tested'},null,2));e.close();}
}
if(process.argv[1]&&realpathSync(process.argv[1])===fileURLToPath(import.meta.url)){if(!process.argv[2])throw new Error('Supply a new scenario directory.');console.log(JSON.stringify(runScenario(resolve(process.argv[2]))));}
