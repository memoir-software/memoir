import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,copyFileSync,readdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {convertAccountCurrentUnit,accountCaptureDigest,type AccountCurrentInput} from '../src/account-current-input.ts';
import {renderHandles} from '../src/handles.ts';
import {digest} from '../src/store.ts';
import {contentRevision,type Page} from '../src/pages.ts';
import {foreignDoorAliasId,optionalDoor} from '../src/foreign-references.ts';
import {openUnitEngine} from '../src/unit-engine.ts';
import {backupDatabase} from '../src/local-update.ts';
import {reserveExport,writeReadableExport} from '../src/readable-export.ts';
import {checkUnitDatabase} from '../src/unit-backup.ts';
import {fixtureTeaching,prepare,worker,markdown,attachFixtureResources} from './helpers.ts';
import type {MemoryUnitMapping} from '../src/memory-unit-input.ts';
const m='m_'+'1'.repeat(32),editor='m_'+'2'.repeat(32),shared='m_'+'3'.repeat(32),root='p_'+'1'.repeat(32),child='p_'+'2'.repeat(32),privateRoot='p_'+'3'.repeat(32),foreign='p_'+'4'.repeat(32),source='s_'+'1'.repeat(32),privateSource='s_'+'2'.repeat(32),at='2026-11-14T01:00:00.000Z';
const narrative='This fictional workshop keeps qualified accounts of its practices and the reasons for them. The material is useful to people planning the next session because it explains which choices are settled, which observations remain uncertain, and where supporting testimony can be read. It serves regular planners and occasional visitors through the same carefully arranged pages. Current procedures lead, while relevant earlier observations remain discoverable with their evidence. Reading this context should make the next practical decision clearer without treating a witness statement as a guarantee.';
function page(id:string,memoir:string,name:string,body:string,parent:string|null,links:Page['links']=[]):Page {const p={id,memoir,name,title:name,body,parent,requires:[],links,revision:'',updated:at};p.revision=contentRevision(p);return p;}
function fixture(){
 const dir=realpathSync(mkdtempSync(join(tmpdir(),'memoir-account-current-'))),path=join(dir,'capture.json'),destination=join(dir,'unit');
 const rawDescription='Fictional witness task task_'+('a'.repeat(32))+' '+('🧭'.repeat(220));
 const publicSource={id:source,description:renderHandles(rawDescription,letter=>letter+'-abc123'),content:'The room may be available Friday; confirmation is pending.',captured:at,contentSha256:'',contentUtf8Bytes:0},secretSource={...publicSource,id:privateSource,description:'Private editorial observation',content:'A private concern about navigation.'};
 for(const s of [publicSource,secretSource]){s.contentSha256=digest(s.content);s.contentUtf8Bytes=Buffer.byteLength(s.content);}
 const ordinaryPages=[page(child,m,'room',narrative+'\n\nThe witness said the room may be available Friday; confirmation is pending.[^w]\n\n[^w]: '+source,root),page(root,m,'index',narrative+'\n\nFor room planning, [[room]]. For the shared method, open → [[shared:forecast]].',null,[{target:child,door:false},{target:foreign,door:true}])],editorPages=[page(privateRoot,editor,'index',narrative+'\n\nPrivate editorial concern.[^p]\n\n[^p]: '+privateSource,null)];
 const scope=(id:string,name:string,index:string,pages:Page[],s:typeof publicSource)=>{const before={format:'memoir-current-pages-1' as const,contentRevision:7,memoir:{id,name,index},pages,destinations:{},sources:[{id:s.id,data:{description:[...(s.id===source?rawDescription:s.description)].slice(0,221).join('')}}]};return {before,after:structuredClone(before),sources:[s]};};
 const capture:AccountCurrentInput={format:'memoir-account-current-input-1',catalog:{format:'memoir-catalog-1',items:[{id:m,name:'memoir',kind:'ordinary',index:root,home:true,tree:true},{id:editor,name:'memoir-manager',kind:'manager',index:privateRoot,home:false,tree:true}],next:null,readingCredit:false},ordinary:scope(m,'Workshop',root,ordinaryPages,publicSource),editor:scope(editor,'Workshop editorial memory',privateRoot,editorPages,secretSource),interval:{pagesBeforeAt:at,sourcesStartedAt:at,sourcesFinishedAt:at,pagesAfterAt:at},foreignTargets:[{memoir:{id:shared,name:'Company',index:foreign},route:'shared',contentRevision:9,pages:[{id:foreign,name:'forecast'}]}]};
 const mapping:MemoryUnitMapping={format:'memoir-memory-import-1',memoir:m,reviewedBy:'Fictional operator',reviewedAt:at,rationale:'Isolated current-state preservation from authorized account captures.',history:{mode:'current-state-only',rationale:'History, retired-only knowledge and work are unavailable and omitted.'},guidanceDisposition:'No useful policy in the fictional retired guidance; current editor meaning remains private.',companions:[],owner:{name:'New fictional owner',endpoint:'http://127.0.0.1:4321/v1/commands'}};
 const save=()=>{writeFileSync(path,JSON.stringify(capture),{mode:0o600});return digest(readFileSync(path,'utf8'));};
 const run=(options:any={})=>convertAccountCurrentUnit(path,save(),destination,'current-copy',mapping,{systemPages:fixtureTeaching,...options});
 return {dir,path,destination,capture,mapping,run,save};
}
test('account current import preserves bytes, source meaning and private audience; baseline and native alias publication survive reopen/retry',()=>{
 const f=fixture(),sha=f.save(),before=readFileSync(f.path),r=convertAccountCurrentUnit(f.path,sha,f.destination,'current-copy',f.mapping,{systemPages:fixtureTeaching}),e=r.engine;
 try{
  for(const s of [f.capture.ordinary,f.capture.editor])for(const p of s.before.pages)assert.deepEqual(e.store.get(p.id)!.data,p);
  assert.equal(r.conversion.profile,'account-current-state-v1');assert.ok(r.conversion.limitations.includes('uncited-sources-not-captured-counts-unknown'));assert.deepEqual(r.conversion.omitted,{});
  assert.equal(e.store.list('grant').length,1);assert.equal(e.store.list('reading-binding').length,0);assert.equal(e.store.get('budget:'+m)!.data.balance,0);assert.equal(e.store.list('publication').length,0);
  const imported=e.store.get(source)!;assert.equal(imported.actor,'');assert.equal(imported.data.origin,null);assert.equal(imported.data.content,f.capture.ordinary.sources[0].content);assert.equal(imported.data.importedAttribution.submittedBy,null);assert.equal(imported.data.importedAttribution.captureKind,'public-source-read');assert.equal(imported.data.description,f.capture.ordinary.sources[0].description);assert.equal(imported.data.importedAttribution.rawDescriptionPrefix,f.capture.ordinary.before.sources[0].data.description);assert.notEqual(imported.data.importedAttribution.rawDescriptionPrefix,[...imported.data.description].slice(0,221).join(''));assert.ok(imported.data.importedAttribution.unavailable.includes('fullRawDescription'));
  const alias=e.store.get(foreignDoorAliasId(m,foreign))!;assert.equal(alias.data.binding,foreign);assert.equal(optionalDoor(e.store,m,foreign)!.data.memoir,shared);assert.equal(e.store.get(foreign),undefined);
  const a=e.createAccount(m,'Ordinary reader'),s=e.contexts.open(a.token,'current-reader');prepare(e,s.token,s.entry);prepare(e,s.token,child);const cited=e.sourceReadReference(s.token,child,'w').source as any;assert.equal(cited.content,imported.data.content);assert.equal(cited.importedAttribution.origin,null);
  assert.throws(()=>e.sourceRead(s.token,privateSource),{code:'unavailable'});assert.throws(()=>e.read(s.token,privateRoot),{code:'unavailable'});
  const history=e.pageHistory(s.token,child);assert.equal(history.revisions[0].importedBaseline,true);assert.equal(history.revisions[0].priorPageHistory,'omitted-during-import');
  assert.equal(e.store.get(editor)!.data.kind,'editor');assert.equal(e.store.get(m)!.data.editor,editor);assert.equal(e.store.get(m)!.data.manager,undefined);
  const exported=e.exportForAccount(a.token);assert.ok(exported.sources.some(s=>s.id===source));assert.ok(!exported.sources.some(s=>s.id===privateSource));assert.equal(exported.importedHistory?.pageHistory,'omitted-before-import-baseline');assert.equal(exported.importedHistory?.sourceCoverage,'cited-current-pages-only');
  const readable=join(f.dir,'readable');writeReadableExport(reserveExport(readable),exported);assert.match(readFileSync(join(readable,'Start.md'),'utf8'),/Only sources cited by current pages were imported/);const sourceFile=readdirSync(readable).find(name=>name.startsWith('source-')&&name.endsWith('.md'))!;assert.match(readFileSync(join(readable,sourceFile),'utf8'),/unknown \(not exposed by the account capture\)/);
  // An unavailable foreign source grants no current reads, but an unchanged
  // published door must not prevent an independent native local edit.
  attachFixtureResources(e,join(f.dir,'host.sqlite'));e.setResource('simulation',true);e.fund(m,100000,'native-funds');
  const w=worker(e,m);prepare(e,w.token,root);e.prepareEdit(w.token,root);
  e.draft(w.token,root,markdown('index',narrative+'\n\nThe workshop also has a useful local planning routine.\n\nFor room planning, [[room]]. For the shared method, open → [[shared:forecast]].'),'native-draft');
  e.publish(w.token,e.review(w.token,'Local planning route','Retain the exact foreign binding while improving local context.',[],'native-review').token,'native-publish');
  assert.equal(e.store.list('publication').length,1);assert.equal(e.store.get(root)!.data.links[1].target,foreign);
  assert.throws(()=>e.read(w.token,foreign),{code:'unavailable'});
 }finally{e.close();}
 assert.deepEqual(readFileSync(f.path),before);
 const replay=f.run();try{assert.equal(replay.engine.store.list('publication').length,1);assert.ok(replay.engine.store.get('budget:'+m)!.data.balance>0);assert.match(replay.engine.store.get(root)!.data.body,/local planning routine/);assert.equal(replay.engine.store.get(root)!.data.links[1].target,foreign);}finally{replay.engine.close();}
 f.capture.ordinary.sources[0].description+='Changed reviewed input';assert.throws(()=>f.run(),{code:'operation_key_reused'});
 const reopened=openUnitEngine(f.destination);const backup=join(f.dir,'inspection.sqlite');try{copyFileSync(backupDatabase(join(f.destination,'unit.sqlite'),join(f.dir,'kept'),3).file,backup);}finally{reopened.close();}assert.equal(checkUnitDatabase(backup,{executableSchema:true}).integrity,'ok');
});
const negatives:Record<string,(f:ReturnType<typeof fixture>)=>void>={
 'native role spelling in historical catalog':f=>{f.capture.catalog.items[1].kind='editor';},
 'changed complete payload':f=>f.capture.ordinary.after.destinations['other']={title:'New metadata',memoirName:'Other'},
 'changed monotonic revision':f=>f.capture.editor.after.contentRevision++,
 'source content corruption':f=>f.capture.ordinary.sources[0].content+='unsupported',
 'source byte mismatch':f=>f.capture.editor.sources[0].contentUtf8Bytes++,
 'duplicate source':f=>f.capture.ordinary.sources.push(f.capture.ordinary.sources[0]),
 'missing cited source':f=>f.capture.editor.sources=[],
 'private source relabeled ordinary':f=>{f.capture.ordinary.sources[0]={...f.capture.editor.sources[0]};},
 'duplicate page identity':f=>{f.capture.ordinary.before.pages.push(f.capture.ordinary.before.pages[0]);f.capture.ordinary.after=structuredClone(f.capture.ordinary.before);},
 'invalid page revision':f=>{f.capture.ordinary.before.pages[0].body+='changed';f.capture.ordinary.after=structuredClone(f.capture.ordinary.before);},
 'missing parent link':f=>{const p=f.capture.ordinary.before.pages[1];p.links.shift();p.revision=contentRevision(p);f.capture.ordinary.after=structuredClone(f.capture.ordinary.before);},
 'external canonical link':f=>{const p=f.capture.ordinary.before.pages[1];p.links[1].door=false;p.revision=contentRevision(p);f.capture.ordinary.after=structuredClone(f.capture.ordinary.before);},
 'external recommended reference':f=>{const p=f.capture.ordinary.before.pages[1];p.requires=[foreign];p.revision=contentRevision(p);f.capture.ordinary.after=structuredClone(f.capture.ordinary.before);},
 'unmapped optional door':f=>f.capture.foreignTargets=[],
 'alias shadows page':f=>f.capture.foreignTargets[0].pages[0].id=root,
 'legacy source fields smuggled':f=>(f.capture.ordinary.sources[0] as any).origin='invented',
 'malformed reference prefix':f=>{(f.capture.ordinary.before.sources[0].data as any).description=42;f.capture.ordinary.after=structuredClone(f.capture.ordinary.before);},
 'oversized reference prefix':f=>{f.capture.ordinary.before.sources[0].data.description='🧭'.repeat(222);f.capture.ordinary.after=structuredClone(f.capture.ordinary.before);},
 'history not available':f=>f.mapping.history.mode='preserve',
 'sources outside bracket':f=>f.capture.interval.sourcesStartedAt='2026-11-13T00:00:00.000Z',
};
for(const [name,mutate] of Object.entries(negatives))test('account capture refuses '+name+' before placement',()=>{const f=fixture();mutate(f);assert.throws(()=>f.run());assert.equal(existsSync(f.destination),false);assert.equal(existsSync(join(f.dir,'.memoir-placements')),false);});
for(const stage of ['prepared','data-committed','activation-committed'] as const)test('account capture resumes exact installation after '+stage,()=>{const f=fixture();assert.throws(()=>f.run({at:(at:string)=>{if(at===stage)throw Error('interrupted');}}),/interrupted/);const r=f.run();try{assert.deepEqual(r.engine.store.get(child)!.data,f.capture.ordinary.before.pages[0]);}finally{r.engine.close();}});
test('canonical digest covers complete payload while ignoring object key insertion order',()=>{assert.equal(accountCaptureDigest({a:1,b:[2]}),accountCaptureDigest({b:[2],a:1}));assert.notEqual(accountCaptureDigest({a:[1,2]}),accountCaptureDigest({a:[2,1]}));});
