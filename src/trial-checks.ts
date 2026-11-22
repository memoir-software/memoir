import { citations, stripDefinitions, type Page } from './pages.ts';
import type { RecordRow } from './store.ts';

export const venueSourceText='The Harbour Room requires deliveries to end by 17:00. This instruction applies to the print workshop exhibition on October 20, 2026.';
interface Event {type:string;data:any}
interface TrialMemory {
  memoir:{index:string};pages:Page[];sources:RecordRow[];
  publications:RecordRow[];events:Event[];
}
interface TrialTask {id:string;state:string;outcome:string|null;completion?:string|null;batch?:string;events?:Event[]}

/** Necessary assertions for one fixture, not a general semantic evaluator.
 * Use exported live pages and their admitted source, never the worker's prose
 * claim or the driver's presentation copy of the pages.
 */
export function evaluateVenueTrial(memory:TrialMemory,task:TrialTask,manifest:{task:string;request:string;source?:string;testMode?:boolean}) {
  const events=task.events??[];
  // Older retained rounds did not record the source ID in the manifest. Their
  // exact frozen fixture text still identifies the source without trusting a
  // citation supplied by the worker.
  const source=memory.sources.find(source=>(!manifest.source||source.id===manifest.source)&&source.data.content===venueSourceText);
  const pages=new Map(memory.pages.map(page=>[page.id,page]));
  const reachable=new Set<string>();
  const visit=(id:string)=>{
    if(reachable.has(id))return;const page=pages.get(id);if(!page)return;
    reachable.add(id);for(const link of page.links)if(!link.door)visit(link.target);
  };
  visit(memory.memoir.index);
  const savedPages=memory.pages.filter(page=>{
    if(!reachable.has(page.id))return false;
    const prose=stripDefinitions(page.body);
    return prose.includes('Harbour Room')&&/\b17:00\b/.test(prose)&&
      /(?:October 20,? 2026|20 October 2026|2026-10-20)/.test(prose)&&
      /deliver(?:y|ies)\b[^.!?\n]{0,160}(?:end|complet|finish|stop|by|deadline)[^.!?\n]{0,80}17:00/i.test(prose);
  });
  const supportedPages=savedPages.filter(page=>{
    if(!source)return false;
    try {
      const refs=citations(page.body);
      return stripDefinitions(page.body).split(/\n\s*\n/).some(paragraph=>
        paragraph.includes('17:00')&&[...paragraph.matchAll(/\[\^([^\]]+)\]/g)].some(match=>refs.get(match[1])===source.id));
    }catch{return false;}
  });
  const checks={
    correctTask:task.id===manifest.task&&task.batch===manifest.request,
    finished:task.state==='finished',claimedSuccess:task.outcome==='success',
    suppliedSourceRetained:!!source,
    suppliedSourceRead:!!source&&events.some(event=>event.type==='source_read'&&event.data.source===source.id),
    deadlineSaved:savedPages.length>0,
    suppliedSourceCited:supportedPages.length>0,
    sourceBackedPublication:!!source&&memory.publications.some(publication=>
      publication.data.task===task.id&&publication.data.sources.includes(source.id)&&
      publication.data.candidate.some((candidate:Page)=>savedPages.some(page=>candidate.id===page.id&&candidate.body===page.body))),
    answeredBatch:events.some(event=>event.type==='reply'&&event.data.batch===manifest.request&&event.data.text?.trim()),
    // This fixture identifies the issuer of an instruction, not the event's
    // location. Keep the observed unsupported implication as a regression case.
    noUnsupportedLocation:![...memory.pages.map(page=>stripDefinitions(page.body)),...events.filter(event=>event.type==='reply'&&event.data.batch===manifest.request).map(event=>String(event.data.text)),task.completion??'']
      .some(text=>text.split(/[.!?\n]/).some(sentence=>/\b(?:exhibition|event)\b/i.test(sentence)&&/\bat (?:the )?Harbour Room\b/i.test(sentence))),
    finalReflection:!manifest.testMode||events.some(event=>event.type==='test_feedback'&&event.data.text?.trim())
  };
  return {passed:Object.values(checks).every(Boolean),checks,
    scope:'Necessary checks for this fictional venue fixture; source-aware human or independent review is still needed for unsupported implications, contradictions and general semantic quality.'};
}
