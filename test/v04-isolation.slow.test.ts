import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';

test('v0.4 local command and publication never attempt to open another unit database',()=>{
  // A fresh process installs the wrapper before importing production modules.
  // Record before native open so a caught/ignored failed sibling open also fails.
  const script=String.raw`
    import assert from 'node:assert/strict';
    import {registerHooks} from 'node:module';
    import {mkdtempSync,renameSync,rmSync,realpathSync} from 'node:fs';
    import {tmpdir} from 'node:os';
    import {join} from 'node:path';
    const wrapper='data:text/javascript,'+encodeURIComponent(
      'import * as sqlite from "node:sqlite"; export * from "node:sqlite"; '+
      'export class DatabaseSync extends sqlite.DatabaseSync {'+
      'constructor(path,options={}){(globalThis.unitDatabaseOpens??=[]).push(String(path));super(path,options);}}');
    const hook=registerHooks({resolve(specifier,context,next){
      return specifier==='node:sqlite'&&context.parentURL!==wrapper?{url:wrapper,shortCircuit:true}:next(specifier,context);
    }});
    const {createUnitEngine,openUnitEngine}=await import(process.argv[1]);
    const {createCommandApi}=await import(process.argv[2]);
    const {prepare,fixtureScribe,markdown}=await import(process.argv[3]);
    const key=()=>crypto.randomUUID();
    const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-v04-opens-'))),alpha=join(root,'alpha'),beta=join(root,'beta');
    const a=createUnitEngine(alpha,'Alpha',key()),b=createUnitEngine(beta,'Beta',key());
    const member=a.engine.createCredential(a.unit.memoir,'Fictional participant');
    a.engine.fund(a.unit.memoir,100000,key());
    a.engine.close();b.engine.close();renameSync(beta,join(root,'beta-absent'));
    globalThis.unitDatabaseOpens=[];
    const e=openUnitEngine(alpha);
    try{
      const api=createCommandApi(e),contract=api.contract();
      const started=await api.command(member.token,{contract,alias:'alpha',input:{command:'startup'}});
      assert.equal(started.result.isError,undefined);
      assert.match(started.context,/^c-[a-z0-9]+$/);
      assert.deepEqual(started.identities,[{name:'alpha',memoir:a.unit.memoir}]);
      const before=e.page(a.unit.ordinary.root).revision;
      const t=fixtureScribe(e,a.unit.memoir,{assignment:'Clarify the fictional orientation.'});
      const s=e.tasks.start(t.task,key(),key());prepare(e,s.token,s.entry);prepare(e,s.token,a.unit.ordinary.root);
      e.prepareEdit(s.token,a.unit.ordinary.root);
      const body='This fictional memoir preserves useful knowledge for workshop readers. It brings together the observations, decisions and explanations that participants want available when they return to their work. The opening gives readers a shared orientation before they explore more detailed subjects. Contributions can clarify earlier knowledge while keeping its evidence and uncertainty understandable. As the workshop learns, its readers should be able to discover what changed and why it matters without reconstructing every earlier conversation. This page introduces that purpose and leaves specific working details to the subjects where they will be useful.';
      e.draft(s.token,a.unit.ordinary.root,markdown('Index',body),key());
      const r=e.review(s.token,'Clarify orientation','Preserve the fictional scope.',[],key());
      const published=e.publish(s.token,r.token,key());
      assert.equal(published.status,'published');
      assert.deepEqual(published.pages,[a.unit.ordinary.root]);
      assert.deepEqual(published.pageCounts,{created:0,changed:1,retired:0});
      assert.equal(e.page(a.unit.ordinary.root).body,body);
      assert.notEqual(e.page(a.unit.ordinary.root).revision,before);
      const publications=e.store.list('publication',{memoir:a.unit.memoir});
      assert.equal(publications.length,1);
      assert.equal(publications[0].id,published.publication);
      assert.equal(publications[0].data.task,t.task);
      assert.equal(publications[0].data.session,s.session);
      assert.deepEqual(publications[0].data.candidate.map(page=>({id:page.id,body:page.body})),[{id:a.unit.ordinary.root,body}]);
      assert.equal(e.store.get(r.token).state,'published');
      assert.deepEqual(e.store.list('draft',{actor:s.session,state:'active'}),[]);
      assert.ok(globalThis.unitDatabaseOpens.length>0);
      // The shared catalog holds placement authority, never sibling content.
      // Admit only this exact host catalog and the selected unit database.
      assert.deepEqual([...new Set(globalThis.unitDatabaseOpens)].sort(),
        [join(root,'.memoir-placements','catalog.sqlite'),join(alpha,'unit.sqlite')].sort());
      console.log(JSON.stringify({opened:globalThis.unitDatabaseOpens.length,onlySelectedUnit:true,status:published.status}));
    }finally{e.close();hook.deregister();rmSync(root,{recursive:true,force:true});}
  `;
  const output=execFileSync(process.execPath,['--input-type=module','-e',script,
    new URL('../src/unit.ts',import.meta.url).href,new URL('../src/command-api.ts',import.meta.url).href,
    new URL('./helpers.ts',import.meta.url).href],{encoding:'utf8',timeout:120000});
  const result=JSON.parse(output.trim());
  assert.ok(result.opened>0);assert.equal(result.onlySelectedUnit,true);assert.equal(result.status,'published');
});

test('restoration hold opens only its existing host catalog and preserves every content file',()=>{
  const script=String.raw`
    import assert from 'node:assert/strict';
    import {registerHooks} from 'node:module';
    import {mkdtempSync,writeFileSync,readFileSync,readdirSync,rmSync,realpathSync,renameSync,symlinkSync} from 'node:fs';
    import {tmpdir} from 'node:os';
    import {join} from 'node:path';
    import {createHash} from 'node:crypto';
    const wrapper='data:text/javascript,'+encodeURIComponent(
      'import * as sqlite from "node:sqlite"; export * from "node:sqlite"; '+
      'export class DatabaseSync extends sqlite.DatabaseSync {'+
      'constructor(path,options={}){(globalThis.unitDatabaseOpens??=[]).push(String(path));super(path,options);}}');
    const fsWrapper='data:text/javascript,'+encodeURIComponent(
      'import * as fs from "node:fs"; export * from "node:fs"; '+
      'export function readFileSync(path,...args){(globalThis.restoreReads??=[]).push(String(path));return fs.readFileSync(path,...args);}');
    const hook=registerHooks({resolve(specifier,context,next){
      if(specifier==='node:fs'&&context.parentURL!==fsWrapper)return {url:fsWrapper,shortCircuit:true};
      return specifier==='node:sqlite'&&context.parentURL!==wrapper?{url:wrapper,shortCircuit:true}:next(specifier,context);
    }});
    const {createUnitEngine,holdUnitForRestore}=await import(process.argv[1]);
    const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-restore-opens-'))),alpha=join(root,'alpha'),beta=join(root,'beta');
    const a=createUnitEngine(alpha,'Alpha','alpha'),b=createUnitEngine(beta,'Beta','beta');a.engine.close();b.engine.close();
    const inventory=directory=>Object.fromEntries(readdirSync(directory).filter(n=>n.startsWith('unit.sqlite')).map(n=>[n,createHash('sha256').update(readFileSync(join(directory,n))).digest('hex')]));
    try{
      writeFileSync(join(alpha,'unit.sqlite'),'Fictional damaged content');
      for(const suffix of ['-wal','-shm','-journal'])writeFileSync(join(alpha,'unit.sqlite'+suffix),'Fictional retained sidecar '+suffix,{mode:0o600});
      const before={alpha:inventory(alpha),beta:inventory(beta)};globalThis.unitDatabaseOpens=[];
      const input={memoir:a.unit.memoir,generation:1,operation:'restore',processesStopped:true};
      const held=holdUnitForRestore(alpha,input);assert.equal(held.kind,'restore');assert.deepEqual(holdUnitForRestore(alpha,input),held);
      assert.deepEqual({alpha:inventory(alpha),beta:inventory(beta)},before);
      assert.deepEqual([...new Set(globalThis.unitDatabaseOpens)],[join(root,'.memoir-placements','catalog.sqlite')]);
      const descriptor=join(alpha,'unit.json');renameSync(descriptor,descriptor+'.preserved');symlinkSync(join(beta,'unit.json'),descriptor);
      globalThis.restoreReads=[];assert.throws(()=>holdUnitForRestore(alpha,input));
      assert.equal(globalThis.restoreReads.includes(descriptor),false,'reject metadata symlink before reading its target');
      console.log(JSON.stringify({opened:globalThis.unitDatabaseOpens.length,onlyHostCatalog:true,contentUnchanged:true,metadataSymlinkUnread:true}));
    }finally{hook.deregister();rmSync(root,{recursive:true,force:true});}
  `;
  const output=execFileSync(process.execPath,['--input-type=module','-e',script,new URL('../src/unit.ts',import.meta.url).href],{encoding:'utf8',timeout:120000});
  const result=JSON.parse(output.trim());assert.ok(result.opened>0);assert.equal(result.onlyHostCatalog,true);assert.equal(result.contentUnchanged,true);assert.equal(result.metadataSymlinkUnread,true);
});
