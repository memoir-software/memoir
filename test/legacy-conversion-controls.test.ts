import {createHash} from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,chmodSync,existsSync,mkdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {releasedStorage} from './released-storage.ts';
import type {Store} from '../src/store.ts';
import {row} from '../src/store.ts';
import {fixtureTeaching} from './helpers.ts';
import {convertLegacyUnit} from '../src/legacy-unit-conversion.ts';
const at='2026-11-02T00:00:00.000Z';
function fixture(change?:(store:Store,m:ReturnType<typeof releasedStorage>['m'],account:string)=>void){
 const x=releasedStorage(),{dir,store,m,owner}=x;change?.(store,m,owner.account);
 const source=join(dir,'snapshot.sqlite');store.db.prepare('VACUUM INTO ?').run(source);chmodSync(source,0o600);store.close();
 const snapshotSha256=createHash('sha256').update(readFileSync(source)).digest('hex');
 const mapping={format:'memoir-memory-import-1',memoir:m.memoir,reviewedBy:'Fictional reviewer',reviewedAt:at,
   rationale:'Preserve the fictional memory while testing separate operational controls.',
   history:{mode:'preserve',rationale:'The released memory history is compatible.'},
   guidanceDisposition:'Replace the retired generic guidance with current unit teaching.',
   companions:[],owner:{name:'New fictional owner',endpoint:'http://127.0.0.1:4321/v1/commands'}};
 return {...x,source,snapshotSha256,mapping,destination:join(dir,'unit')};
}

const convert=(x:ReturnType<typeof fixture>,options:any={})=>convertLegacyUnit(x.source,x.snapshotSha256,x.destination,'convert',x.mapping,{systemPages:fixtureTeaching,...options});
for(const key of ['restore-hold','integrity-halt','development-pause'])test('conversion refuses current '+key,()=>{const x=fixture(e=>{e.db.prepare('INSERT INTO config VALUES(?,?)').run(key,'{}');});assert.throws(()=>convert(x),{code:'legacy_unit_profile',message:'Current operational hold requires separate review.'});assert.equal(existsSync(x.destination),false);});
for(const control of ['incident-local','incident-instance','paused-task'])test('conversion refuses current authority '+control,()=>{const x=fixture((e,m)=>{if(control.startsWith('incident'))e.put(row('incident','incident',control==='incident-local'?m.memoir:'',{scope:control==='incident-local'?'memoir':'instance',availability:'processing_paused'},'host'));else if(control==='paused-task')e.put(row('task','task-held',m.memoir,{processingPause:{next:'administrator_review'}},'memory:'+m.memoir,'','pending'));else e.put(row(control,'current-authority',m.memoir,{},'admin'));});assert.throws(()=>convert(x),{code:'legacy_unit_profile',message:control==='paused-task'?'Current task recovery restriction requires separate review.':'Current availability restriction requires separate review.'});assert.equal(existsSync(x.destination),false);});
test('bare admitted source needs no old batch, and resolved incident remains optional',()=>{let source:any;const x=fixture((e,m,a)=>{const id='s_'+'1'.repeat(32);source=row('source',id,m.memoir,{description:'Fictional direct original',content:'Exact direct source testimony.',captured:at,origin:a},a);e.put(source);e.put(row('incident','old-incident',m.memoir,{scope:'memoir'},'host','','resolved'));});const r=convert(x);try{const retained=r.engine.store.get(source.id)!;
 const {importedAttribution,...original}=retained.data;
 assert.deepEqual({...retained,data:original},source);
 assert.equal(importedAttribution.submittedBy,source.actor);
 assert.equal(importedAttribution.origin,source.data.origin);
 assert.match(importedAttribution.recordDigest,/^[a-f0-9]{64}$/);
 assert.equal(r.engine.store.get('old-incident'),undefined);assert.equal(r.conversion.omitted['records:incident'],1);}finally{r.engine.close();}});
test('retired custody option refuses instead of silently ignoring requested copying',()=>{const x=fixture();assert.throws(()=>convert(x,{hostCustody:{}}),{code:'legacy_unit_profile',message:'Runtime custody is separate from protected-memory conversion.'});assert.equal(existsSync(x.destination),false);});
test('interrupted conversion does not adopt an unbound durable directory',()=>{const x=fixture();assert.throws(()=>convert(x,{at:(stage:string)=>{if(stage==='data-committed'){mkdirSync(join(x.destination,'durable'),{mode:0o700});throw Error('interrupted');}}}),/interrupted/);assert.throws(()=>convert(x),{code:'unit_creation_artifact_unsupported'});assert.equal(existsSync(join(x.destination,'installation-complete.json')),false);});

for(const kind of ['remote-read-credential','delegated-read-grant','reading-binding'])test('old host authority is explicitly omitted: '+kind,()=>{const x=fixture((e,m)=>e.put(row(kind,'old-host-authority',m.memoir,{},'admin'))),r=convert(x);try{assert.equal(r.engine.store.get('old-host-authority'),undefined);assert.equal(r.conversion.omitted['records:'+kind],1);}finally{r.engine.close();}});
