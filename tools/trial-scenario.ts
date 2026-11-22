/** Shared setup for fictional actual-model trials: a scripted starting memory
 * and the check that a trial uses the configured subscription scribe. */
import {randomUUID} from 'node:crypto';
import {Engine} from '../src/engine/core.ts';
import type {RuntimeConfig} from '../src/runtime-config.ts';
import {fixtureScribe} from './fixture-scribe.ts';

export interface TrialSeed {indexBody:string;pages:{title:string;body:string;opener:string}[];}
/** Scripted fixture setup through ordinary writing/publication, never model evidence. */
export function seedTrial(e:Engine,credential:string,memoir:string,index:string,seed:TrialSeed|undefined) {
 if(!seed)return null;
 const prepare=(token:string,page:string)=>{for(const p of e.preparationStatus(token,page))if(!p.delivered)e.read(token,p.id);};
 const reader=e.contexts.open(credential,'scripted-fixture-source');prepare(reader.token,reader.entry);
 const source=e.admitSource(memoir,e.session(reader.token).actor,'Scripted fictional starting-memory fixture',JSON.stringify(seed,null,2));
 const task=fixtureScribe(e,memoir,{assignment:'Scripted setup: establish the supplied fictional starting memory before the actual-model trial.'},randomUUID());
 const session=e.tasks.start(task.task,randomUUID(),randomUUID());prepare(session.token,session.entry);for(const p of session.required)prepare(session.token,p);prepare(session.token,index);
 e.sourceRead(session.token,source);e.prepareEdit(session.token,index);
 const markdown=(title:string,body:string)=>`---\nrequires: []\n---\n# ${title}\n\n${body}`;
 const pages=seed.pages.map(page=>({page:e.draft(session.token,null,markdown(page.title,page.body),randomUUID()).page,opener:page.opener}));
 e.draft(session.token,index,markdown('Index',[seed.indexBody,...pages.map(p=>`[[${p.page}]] ${p.opener}`)].join('\n\n')),randomUUID());
 for(const page of [index,...pages.map(p=>p.page)])e.prepareEdit(session.token,page);
 const review=e.review(session.token,'Establish fictional starting memory','Scripted setup before model inference; retain the supplied equipment guidance and its route.',[source],randomUUID());
 const publication=e.publish(session.token,review.token,randomUUID());e.tasks.finish(session.token,'success','Scripted fictional starting memory established.',randomUUID());
 return {kind:'scripted-setup',source,task:task.task,session:session.session,pages,publication};
}
export function requireTrialConnection(runtime:RuntimeConfig){
 const selected=runtime.workloads.scribe,profile=runtime.connections[selected.connection];
 if(profile.adapter!=='chatgpt-subscription'||profile.provider!=='openai'||selected.model!=='gpt-5.6-terra'||selected.thinkingLevel!=='medium')throw Error('This fixture requires the configured Terra/medium scribe through the existing OpenAI subscription connection.');
}
