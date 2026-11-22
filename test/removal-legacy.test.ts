import test from 'node:test';import assert from 'node:assert/strict';
import {existsSync,readFileSync,writeFileSync,mkdirSync,renameSync,symlinkSync,unlinkSync,readdirSync} from 'node:fs';import {join} from 'node:path';
import {Store} from '../src/store.ts';import {previewLocalRemoval,confirmLocalRemoval} from '../src/local-remove.ts';import {inventoryLegacyRetirement} from '../src/removal-legacy.ts';
import {legacyFixture,none,save,hash} from './removal-legacy-fixture.ts';import {backUp} from './removal-fixture.ts';
test('raw obsolete files require a complete bound declaration; cleanup preserves unrelated credentials and records',()=>{
 const f=legacyFixture(),target=f.raw.memoir.memoir,secret=f.secret('first');assert.equal(previewLocalRemoval(f.root,target,secret,none).status,'preview');
 const store=new Store(f.database),before=store.db.prepare('SELECT * FROM records WHERE memoir=? ORDER BY id').all(f.raw.sibling.memoir);store.close();
 const p=previewLocalRemoval(f.root,target,secret,{...none,retireLegacy:f.declaration()}),plan=readFileSync(join(f.root,'memoir-removal-preview.json'),'utf8');for(const label of ['first','second'])assert.equal(plan.includes(f.secret(label)),false);
 assert.equal(confirmLocalRemoval(f.root,secret,p.token,f.name,backUp(f.root),true).status,'complete');assert.deepEqual(readdirSync(join(f.root,'clients')),[]);
 const after=new Store(f.database);try{assert.deepEqual(after.db.prepare('SELECT * FROM records WHERE memoir=? ORDER BY id').all(f.raw.sibling.memoir),before);}finally{after.close();}
});
test('strict retirement declarations refuse traversal, other roots, unknown files, duplicate packages and mismatched bytes',()=>{
 const f=legacyFixture(),store=new Store(f.database,{readOnly:true});try{const cases=[(d:any)=>d.packages[0].label='../first',(d:any)=>d.root=f.parent,(d:any)=>d.packages.push(d.packages[0]),(d:any)=>d.unknown=true,(d:any)=>d.obsoleteCopies=false,(d:any)=>delete d.packages[0].files['memoirs.json'],(d:any)=>d.packages[0].files['extra.json']='0'.repeat(64),(d:any)=>d.packages[0].files['memoirs.json']='0'.repeat(64),(d:any)=>d.packages[0].label='absent',(d:any)=>d.trial={'trial-started.json':'0'.repeat(64)},(d:any)=>d.packages=[]];for(const change of cases){const d=structuredClone(f.declaration());change(d);assert.throws(()=>inventoryLegacyRetirement(f.root,store,d));}assert.ok(store.get(f.raw.memoir.memoir));}finally{store.close();}
});
test('raw personal packages reject mixed-only goalOwner, unknown content, symlinks and unfinished trial markers',()=>{
 const f=legacyFixture(),store=new Store(f.database,{readOnly:true});try{const p=join(f.root,'clients/first/memoirs.json');save(p,{connections:{personal:'personal-connection.json'},startup:['personal'],goalOwner:'personal'});assert.throws(()=>inventoryLegacyRetirement(f.root,store,f.declaration()),{code:'removal_legacy_declaration'});save(p,{connections:{personal:'personal-connection.json'},startup:['personal']});assert.equal(inventoryLegacyRetirement(f.root,store,f.declaration()).files.length,4);
 const old=readFileSync(p);writeFileSync(p,JSON.stringify({connections:{personal:'personal-connection.json'},startup:['personal'],goalOwner:'shared'}));assert.throws(()=>inventoryLegacyRetirement(f.root,store,f.declaration()));writeFileSync(p,old);
 const held=join(f.parent,'held');renameSync(p,held);symlinkSync(held,p);assert.throws(()=>inventoryLegacyRetirement(f.root,store,f.declaration()));unlinkSync(p);renameSync(held,p);
 save(join(f.root,'trial-started.json'),{format:'memoir-two-person-trial-1',state:'started'});assert.throws(()=>inventoryLegacyRetirement(f.root,store,f.declaration()),{code:'removal_legacy_trial_required'});
 }finally{store.close();}
});
test('changed obsolete bytes after preview refuse before any database deletion',()=>{
 const f=legacyFixture(),p=previewLocalRemoval(f.root,f.raw.memoir.memoir,f.secret('first'),{...none,retireLegacy:f.declaration()}),backup=backUp(f.root),file=join(f.root,'clients/first/memoirs.json');writeFileSync(file,readFileSync(file,'utf8')+' ');
 assert.throws(()=>confirmLocalRemoval(f.root,f.secret('first'),p.token,f.name,backup,true));const s=new Store(f.database);assert.ok(s.get(f.raw.memoir.memoir));s.close();
});
