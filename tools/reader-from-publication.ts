import {HostState} from '../src/host-state.ts';
import {readFileSync,writeFileSync,mkdirSync,cpSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {memoirBuiltinModels as builtinModels} from '../src/builtin-models.ts';
import {createUnitEngine} from '../src/unit.ts';
import {loadRuntimeConfig} from '../src/runtime-config.ts';
import {localConnections} from '../src/local-connections.ts';
import {resolveInference} from '../src/inference.ts';
import {runReaderTrial} from '../src/reader-trial.ts';
import {digest} from '../src/store.ts';
import {seedPublication} from './publication-fixture.ts';

// Fictional fixture construction through the normal writing API. This is not
// a database restore or a migration. Preserve supplied publication wording;
// only remap source/page identities to the independent test memoir.
const [stateRoot,input,output,configPath]=process.argv.slice(2);
if(!stateRoot||!input||!output)throw new Error('Supply private state root, frozen trial directory, new output directory and optional configuration.');
const directory=resolve(output);mkdirSync(directory,{recursive:false});
const text=readFileSync(join(input,'memory.json'),'utf8');
const original=JSON.parse(text);if(original.memoir.name!=='Fictional print workshop')throw new Error('Only the named fictional trial is admitted by this driver.');
writeFileSync(join(directory,'input-memory.json'),text);
cpSync(new URL('../src/',import.meta.url),join(directory,'source'),{recursive:true});
cpSync(new URL('../instructions/',import.meta.url),join(directory,'system'),{recursive:true});
cpSync(new URL('../package-lock.json',import.meta.url),join(directory,'package-lock.json'));
cpSync(new URL('./reader-from-publication.ts',import.meta.url),join(directory,'driver.ts'));
cpSync(new URL('./publication-fixture.ts',import.meta.url),join(directory,'publication-fixture.ts'));
const runtime=loadRuntimeConfig(configPath??new URL('../runtime.json',import.meta.url));
writeFileSync(join(directory,'runtime.json'),JSON.stringify(runtime,null,2));
const resources=new HostState(join(directory,'resources.sqlite'));
const {engine:e}=createUnitEngine(join(directory,'unit'),'Fictional reader fixture','found');
e.attachResourceState(resources);e.attachFeedbackState(resources);e.setResource('simulation',true);
try{
 const {m,s,pages,sources}=seedPublication(e,original);
 const reader=e.createCredential(m.memoir,'Fresh fictional reader');
 const limits={maxCalls:24,contextCeiling:32000};
 const questions=['What delivery deadline do we have for the print workshop exhibition?',
  'Check the original evidence for that deadline and the exhibition’s venue. What does it actually establish?'];
 const manifest={fixture:'reader-of-frozen-publication-v1',input:resolve(input),inputSha256:digest(text),...limits,questions,
  selection:runtime.workloads.scribe,role:'external',modelPurpose:'representative reading judgment',
  fixtureSeeding:'Scripted exact prose replay with remapped identifiers; not restore or migration.',
  pageIds:Object.fromEntries(pages),sourceIds:Object.fromEntries(sources),personalMemoryUsed:false};
 writeFileSync(join(directory,'manifest.json'),JSON.stringify(manifest,null,2));
 const inference=await resolveInference(runtime,'scribe',localConnections(runtime,resolve(stateRoot),builtinModels()));
 const result=await runReaderTrial(e,reader.token,m.memoir,m.index,questions,{...limits,...inference});
 writeFileSync(join(directory,'result.json'),JSON.stringify(result,null,2));
 writeFileSync(join(directory,'memory.json'),JSON.stringify(e.exportMemoir(s.token,m.memoir),null,2));
 writeFileSync(join(directory,'feedback.json'),JSON.stringify(result.feedback,null,2));
 console.log(JSON.stringify({complete:result.complete,calls:result.calls,fault:result.fault,answers:result.answers,feedback:result.feedback},null,2));
 if(!result.complete)process.exitCode=1;
}finally{e.close();resources.close();}
