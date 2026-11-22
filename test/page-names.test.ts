import test from 'node:test';
import assert from 'node:assert/strict';
import {rmSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {Store,row} from '../src/store.ts';
import {Engine} from '../src/engine/core.ts';
import {contentRevision,type Page} from '../src/pages.ts';
import {replaceWikiLinks} from '../src/wiki-links.ts';
import {pageNamesReason} from '../src/page-names.ts';
import {ModelInputWriter,logicalNode,validateModelInputs} from '../src/model-input.ts';
import {editorHealth} from '../src/editor-inspection.ts';
import {checkDatabase} from '../src/backup.ts';
import {asVersion2,convertVersion2,setup,worker,prepare,workshopMarkdown,workshopOpening} from './helpers.ts';
import {resolveJson} from '../src/content.ts';
const key=()=>crypto.randomUUID();
const legacyName=(title:string)=>title.toLowerCase().replaceAll(' ','-');

/** Return a database the current engine wrote to the state the engine before
 * this change wrote: a title's colon stayed in its name, and a same-memoir link
 * to such a page was stored as `[[p_…]]` (refreshLinkNames). Every page copy
 * (current, historical, drafted) and every record naming its version follow. */
function asBeforeColonNames(db:DatabaseSync) {
  asVersion2(db);
  const kinds="kind IN ('page','revision','draft')";
  const rows=db.prepare(`SELECT rowid,kind,data FROM records WHERE ${kinds} AND memoir<>'system'`).all() as {rowid:number;kind:string;data:string}[];
  const pageOf=(r:{kind:string;data:any})=>r.kind==='revision'?r.data.page as Page:r.data as Page;
  const colon=new Map<string,string>();
  for(const r of rows){const p=pageOf({kind:r.kind,data:JSON.parse(r.data)});if(p.title!==undefined&&legacyName(p.title)!==p.name)colon.set(p.id,p.memoir);}
  const versions=new Map<string,string>();
  for(const r of rows){
    const data=JSON.parse(r.data),p=pageOf({kind:r.kind,data});
    if(colon.has(p.id))p.name=legacyName(p.title);
    p.body=replaceWikiLinks(p.body,(text,arrow,_raw,_offset,index)=>{
      const target=p.links[index]?.target;return target&&colon.get(target)===p.memoir?`${arrow??''}[[${target}]]`:text;
    },p.links.length);
    const revision=contentRevision(p);if(revision!==p.revision){versions.set(p.revision,revision);p.revision=revision;}
    db.prepare('UPDATE records SET data=? WHERE rowid=?').run(JSON.stringify(data),r.rowid);
  }
  for(const [now,before] of versions){
    db.prepare('UPDATE credits SET revision=? WHERE revision=?').run(before,now);
    db.prepare(`UPDATE records SET data=json_set(data,'$.revision',?) WHERE NOT (${kinds}) AND json_extract(data,'$.revision')=?`).run(before,now);
  }
  db.prepare("DELETE FROM config WHERE key='page-names'").run();
}
/** Synthetic historical-name FORMAT input, created in a NEW generic raw schema.
 * Exact fictional rows retain history/model inputs, but native schema and host
 * authority are excluded. This is not authentic historical custody or writer
 * admission, and the projected file is never opened by an Engine. */
function historicalNameInput(source:DatabaseSync,path:string){
  const target=new Store(path);
  try{target.db.exec('BEGIN; PRAGMA defer_foreign_keys=ON');
    for(const table of ['content_pack','content','records','events','receipts','credits','history_order','config','sqlite_sequence']){
      target.db.prepare(`DELETE FROM ${table}`).run();
      for(const r of source.prepare(`SELECT * FROM ${table} ORDER BY rowid`).iterate()){
        if(table==='config'&&['unit-descriptor','unit-placement'].includes(String(r.key)))continue;
        const values=Object.values(r);target.db.prepare(`INSERT INTO ${table} VALUES(${values.map(()=>'?').join(',')})`).run(...values as (string|number|null|Uint8Array)[]);
      }
    }
    target.db.exec('COMMIT');asBeforeColonNames(target.db);
  }finally{target.close();}
}
/** Exact logical history, from version 2 rows or from the content store. */
const historical=(db:DatabaseSync)=>db.prepare("SELECT * FROM records WHERE kind IN ('revision','model-input','publication','review') ORDER BY id").all()
  .map(r=>({id:r.id,data:'refs' in r?JSON.stringify(r.kind==='model-input'?logicalNode(resolveJson(db,r)):resolveJson(db,r)):r.data}));

test('a database from before names dropped colons is renamed once by new revisions; history and model input stay exact',()=>{
  const f=setup(),{e,m,s}=f,title='Previous systems: skills and knowledge vault',name='previous-systems-skills-and-knowledge-vault';
  const input=join(f.root,'synthetic-name-input.sqlite');
  let store:Store|undefined,engine:Engine|undefined;
  try{
    // Published through the engine: a colon title, its canonical parent and a door to it.
    const w=worker(e,m.memoir);prepare(e,w.token,m.index);
    e.prepareEdit(w.token,e.store.unit.ordinary.root);const vault=e.draft(w.token,null,workshopMarkdown(title,'Earlier tools kept fictional notes in folders.'),key()).page;
    e.prepareEdit(w.token,e.store.unit.ordinary.root);const tools=e.draft(w.token,null,workshopMarkdown('Tools','The workshop uses fictional tools.\n\n→ [[previous-systems-skills-and-knowledge-vault]] explains what came before.'),key()).page;
    e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,workshopMarkdown('Index',`Workshop memory.\n\n[[${vault}]] explains earlier systems.\n[[tools]] lists the tools.`),key());
    e.prepareEdit(w.token,vault);e.prepareEdit(w.token,tools);
    e.publish(w.token,e.review(w.token,'Seed','Fictional pages.',[],key()).token,key());e.tasks.finish(w.token,'success','Saved.',key());
    // A later edit gives the page history; a reader holds credit for it.
    const edit=worker(e,m.memoir);prepare(e,edit.token,vault);
    e.prepareEdit(edit.token,vault);e.draft(edit.token,vault,workshopMarkdown(title,'Earlier tools kept fictional notes in folders. They were retired in spring.'),key());
    e.publish(edit.token,e.review(edit.token,'Edit','Fictional edit.',[],key()).token,key());e.tasks.finish(edit.token,'success','Saved.',key());
    prepare(e,s.token,vault);
    // A held draft of another scribe links to it by name.
    const held=worker(e,m.memoir);prepare(e,held.token,tools);
    e.prepareEdit(held.token,tools);e.draft(held.token,tools,workshopMarkdown('Tools',`The workshop uses fictional tools and a kiln.\n\n→ [[${name}]] explains what came before.`),key());
    // Model input is content-addressed: it must survive byte for byte.
    const session=e.session(held.token);e.store.put(row('runner','run_fict',m.memoir,{task:held.task,session:session.id},session.actor,held.task,'running'));
    new ModelInputWriter(e.store,{memoir:m.memoir,actor:session.actor,task:held.task,run:'run_fict',session:session.id})
      .event({call:'run_fict:1',model:'fictional',provider:'fictional',messages:[{role:'user',content:`Read [[${legacyName(title)}]].`}]},'memoir','2026-10-01T00:00:00.000Z');
    const readerSession=e.session(s.token).id,heldSession=e.session(held.token).id;
    const admittedBefore=e.store.db.prepare('SELECT * FROM records ORDER BY id').all();
    historicalNameInput(e.store.db,input);e.close();

    const db=new DatabaseSync(input),get=(id:string)=>JSON.parse(String(db.prepare('SELECT data FROM records WHERE id=?').get(id)!.data));
    const legacy={vault:get(vault) as Page,history:historical(db),reader:readerSession};
    db.close();convertVersion2(input);
    assert.equal(legacy.vault.name,'previous-systems:-skills-and-knowledge-vault');

    store=new Store(input);
    const marker=JSON.parse(String(store.db.prepare("SELECT value FROM config WHERE key='page-names'").get()!.value));
    assert.deepEqual(marker.memoirs,{[m.memoir]:{renamed:1,retitled:0,linksRewritten:2,pagesRelinked:2,drafts:1}});
    const current=(id:string)=>store!.get<Page>(id)!.data;
    // The page keeps its ID, title, content time and text under the derived name.
    const renamed=current(vault);
    assert.deepEqual({...renamed,revision:''},{...legacy.vault,name,revision:''});
    assert.equal(renamed.revision,contentRevision(renamed));assert.notEqual(renamed.revision,legacy.vault.revision);
    // Links stored by ID only because of the colon are spelled by name again.
    assert.equal(current(m.index).body,`${workshopOpening}\n\nWorkshop memory.\n\n[[${name}]] explains earlier systems.\n[[tools]] lists the tools.`);
    assert.match(current(tools).body,new RegExp(`→ \\[\\[${name}\\]\\]`));
    // Each change is a new revision; recorded history and model input are untouched.
    const added=store.db.prepare('SELECT page FROM history_order WHERE reason=? ORDER BY page').all(pageNamesReason).map((r:any)=>r.page);
    assert.deepEqual(added,[vault,tools,m.index].sort());
    const after=historical(store.db) as {id:string;data:string}[],kept=new Set(after.map(r=>JSON.stringify(r)));
    assert.ok((legacy.history as any[]).every(r=>kept.has(JSON.stringify(r))));
    assert.equal(after.length,legacy.history.length+3);
    validateModelInputs(store.db);
    // Reading credit and the held draft follow the renamed version.
    assert.ok(store.db.prepare('SELECT 1 FROM credits WHERE session=? AND page=? AND revision=?').get(legacy.reader,vault,renamed.revision));
    const draft=store.list<Page>('draft',{state:'active'})[0].data;
    assert.match(draft.body,new RegExp(`→ \\[\\[${name}\\]\\]`));
    assert.equal(store.get(`${heldSession}:draft-credit:${tools}`)!.data.revision,draft.revision);
    // Once: it ran with the conversion to the content store, which does not repeat.
    assert.throws(()=>convertVersion2(input),{code:'storage_change'});
    assert.equal(editorHealth(store,m.memoir).integrityFailureCount,0);
    store.close();store=undefined;
    assert.equal(checkDatabase(input).integrity,'ok');

    // Independent native counterpart: projection/conversion left the admitted
    // original unchanged. Current native name syntax is not raw writer admission.
    engine=new Engine(f.path,undefined,{unit:f.unit});
    assert.deepEqual(engine.store.db.prepare('SELECT * FROM records ORDER BY id').all(),admittedBefore);
    assert.ok(engine.preparationStatus(s.token,name).every(p=>p.delivered));
    const scribe=worker(engine,m.memoir);prepare(engine,scribe.token,m.index);
    assert.throws(()=>engine!.draft(scribe.token,null,workshopMarkdown('Kiln','The kiln is fictional.\n\n→ [[previous-systems:-skills-and-knowledge-vault]] explains what came before.'),key()),
      (error:any)=>error.code==='link_target'&&error.message.includes(`[[${name}]]`));
  }finally{store?.close();engine?.close();rmSync(f.dir,{recursive:true,force:true});}
});

test('a derived name another page of the memoir already has numbers the colon title instead',()=>{
  const f=setup(),{e,m}=f,input=join(f.root,'synthetic-name-input.sqlite');let store:Store|undefined;
  try{
    const w=worker(e,m.memoir);prepare(e,w.token,m.index);
    e.prepareEdit(w.token,e.store.unit.ordinary.root);const colon=e.draft(w.token,null,workshopMarkdown('Kiln: firing','Fictional firing notes.'),key()).page;
    e.prepareEdit(w.token,e.store.unit.ordinary.root);const plain=e.draft(w.token,null,workshopMarkdown('Kiln glazing','Fictional glazing notes.'),key()).page;
    e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,workshopMarkdown('Index','Workshop memory.\n\n[[kiln-firing]] explains firing.\n[[kiln-glazing]] explains glazing.'),key());
    e.prepareEdit(w.token,colon);e.prepareEdit(w.token,plain);
    e.publish(w.token,e.review(w.token,'Seed','Fictional pages.',[],key()).token,key());e.tasks.finish(w.token,'success','Saved.',key());
    historicalNameInput(e.store.db,input);e.close();const raw=new DatabaseSync(input);
    // Before, "Kiln: firing" (kiln:-firing) and "Kiln firing" (kiln-firing) were distinct.
    const stored=(id:string)=>JSON.parse(String(raw.prepare('SELECT data FROM records WHERE id=?').get(id)!.data)) as Page;
    const p=stored(plain),retitled={...p,title:'Kiln firing',name:'kiln-firing'};retitled.revision=contentRevision(retitled);
    raw.prepare('UPDATE records SET data=? WHERE id=?').run(JSON.stringify(retitled),plain);
    const index=stored(m.index);index.body=index.body.replace('[[kiln-glazing]]','[[kiln-firing]]');
    raw.prepare('UPDATE records SET data=? WHERE id=?').run(JSON.stringify(index),m.index);
    raw.close();convertVersion2(input);

    store=new Store(input);
    const page=(id:string)=>store!.get<Page>(id)!.data;
    assert.deepEqual([page(colon).title,page(colon).name],['Kiln: firing (2)','kiln-firing-(2)']);
    assert.deepEqual([page(plain).title,page(plain).name],['Kiln firing','kiln-firing']);
    assert.equal(page(m.index).body,`${workshopOpening}\n\nWorkshop memory.\n\n[[kiln-firing-(2)]] explains firing.\n[[kiln-firing]] explains glazing.`);
    assert.equal(JSON.parse(String(store.db.prepare("SELECT value FROM config WHERE key='page-names'").get()!.value)).memoirs[m.memoir].retitled,1);
    assert.equal(editorHealth(store,m.memoir).integrityFailureCount,0);
  }finally{store?.close();rmSync(f.dir,{recursive:true,force:true});}
});
