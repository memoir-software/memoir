import type {Engine} from '../src/engine/core.ts';
import type {Page} from '../src/pages.ts';
import {fixtureScribe} from './fixture-scribe.ts';
export interface PublicationInput {
 memoir:{name:string;index:string};pages:(Page&{markdown:string})[];
 sources:{id:string;data:{description:string;content:string}}[];
}
export function seedPublication(e:Engine,original:PublicationInput) {
 if(original.memoir.name!=='Fictional print workshop')throw new Error('This fixture accepts only the retained fictional print-workshop trial.');
 const prepare=(token:string,page:string)=>{for(const p of e.preparationStatus(token,page))if(!p.delivered&&e.read(token,p.id).status!=='delivered')throw new Error(`Withheld ${p.id}`);};
 const unit=e.store.unit;if(!unit)throw new Error('Publication fixture requires a native unit.');
 const m={memoir:unit.memoir,index:unit.ordinary.root};e.fund(m.memoir,100000,'fund');
 const a=e.createCredential(m.memoir,'Fixture contributor','owner'),s=e.contexts.open(a.token,'fixture-builder');prepare(s.token,s.entry);
 const sources=new Map<string,string>();
 for(const source of original.sources)sources.set(source.id,e.admitSource(m.memoir,a.credential,source.data.description,source.data.content));
 const t=fixtureScribe(e,m.memoir,{assignment:'Seed exact previously published fictional wording, remapping identifiers only.'},'fixture');
 const w=e.tasks.start(t.task,'scripted-fixture','start');for(const page of [w.entry,...w.required,m.index])prepare(w.token,page);e.prepareEdit(w.token,m.index);
 for(const source of sources.values())e.sourceRead(w.token,source);
 const pages=new Map<string,string>([[original.memoir.index,m.index]]),pending=[...original.pages];
 while(pending.length){
  const position=pending.findIndex(p=>p.links.every(l=>pages.has(l.target))&&p.requires.every(r=>pages.has(r)));
  if(position<0)throw new Error('Fixture graph requires a seeding route not supported by this driver.');
  const page=pending.splice(position,1)[0];let markdown=page.markdown;
  for(const [oldId,newId] of [...sources,...pages])markdown=markdown.replaceAll(oldId,newId);
  const saved=e.draft(w.token,pages.get(page.id)??null,markdown,page.id);pages.set(page.id,saved.page);
 }
 for(const draft of e.store.list('draft',{actor:e.draftOwner(e.session(w.token)),state:'active'}))e.prepareEdit(w.token,draft.parent!);
 const r=e.review(w.token,'Seed retained publication','Exact prose replay with remapped IDs, not restore of the original history.',[...sources.values()],'review');
 e.publish(w.token,r.token,'publish');e.tasks.finish(w.token,'success','Seeded the retained publication.','finish');
 return {m,a,s,pages,sources};
}
