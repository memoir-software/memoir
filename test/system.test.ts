import test from 'node:test';
import assert from 'node:assert/strict';
import {createUnitInstallation} from '../src/unit-creation.ts';
import {mkdtempSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import { loadSystem,systemVisibleCharacters,validateSystemPages,systemReaders,type SystemPage } from '../src/system.ts';
import { prepare } from './helpers.ts';
test('real system memory supplies each role path and stable actionable navigation without editable dependencies',()=>{
 const pages=loadSystem(),e=install(pages);try{
 const m={memoir:e.store.unit!.memoir};const a=e.createAccount(m.memoir,'Reader');const s=e.contexts.open(a.token,'reader');
 for(const name of ['external','report','editor','reviewer']){
   const path=e.preparationStatus(s.token,`sys_${name}`);assert.ok(path.length>=2);assert.ok(path.every(p=>p.id.startsWith('sys_')));
   prepare(e,s.token,`sys_${name}`);
 }
 for(const p of pages){const outsideCode=p.body.split(/(```[\s\S]*?```|`[^`\n]*`)/g).filter((_,i)=>i%2===0).join('');for(const match of outsideCode.matchAll(/\[\[([^\]]+)\]\]/g)){assert.ok(match[1].startsWith('sys_'));assert.ok(e.store.get(match[1]),`Unresolved system link ${match[1]}`);}}
 assert.throws(()=>e.installSystem(pages.map(p=>p.name==='index'?{...p,body:p.body+' Altered teaching.'}:p)),{code:'system_version'});
 }finally{e.close();}
});

const instruction=(name:string,extra:Partial<SystemPage>={}):SystemPage=>({name,title:name,body:'Useful fictional teaching.',parent:null,...extra});
function install(pages:SystemPage[]){const directory=join(mkdtempSync(join(tmpdir(),'system-native-')),'unit');return createUnitInstallation(directory,'Workshop','found',null,{systemPages:pages}).engine;}

test('system release selects sys_index explicitly and optional navigation has no canonical parents',()=>{
 const e=install([instruction('help',{body:'Help links back to [[sys_index]].'}),instruction('index',{body:'Directory links to [[sys_help]].'}),instruction('external',{requires:['help']})]);
 try{
  assert.equal(e.store.get('system')!.data.index,'sys_index');
  assert.equal(e.store.get('sys_help')!.data.parent,null);
  assert.deepEqual(e.store.get('sys_index')!.data.links,[{target:'sys_help',door:true}]);
  const m={memoir:e.store.unit!.memoir,index:e.store.unit!.ordinary.root,editor:e.store.unit!.editor.scope},a=e.createAccount(m.memoir,'Reader'),s=e.contexts.open(a.token,'reader');
  assert.deepEqual(e.preparationStatus(s.token,'sys_external').map(p=>p.id),['sys_help','sys_external']);
 }finally{e.close();}
});

test('invalid system releases fail atomically for identity, authored routes and required cycles',()=>{
 const cases:[SystemPage[],string][]=[
  [[instruction('help')],'system_index'],
  [[instruction('index',{parent:'help'}),instruction('help')],'system_index'],
  [[instruction('index'),instruction('index')],'system_duplicate_name'],
  [[instruction('index',{body:'Read [[sys_absent]].'})],'link_target'],
  [[instruction('index',{body:'Optional help: → [[sys_absent]].'})],'link_target'],
  [[instruction('index',{body:'Outside link: → [[ordinary:private]].'})],'link_target'],
  [[instruction('index',{requires:['absent']})],'requirement_target'],
  [[instruction('index'),instruction('a',{requires:['b']}),instruction('b',{requires:['a']})],'preparation_cycle'],
 ];
 for(const [pages,code] of cases){const directory=join(mkdtempSync(join(tmpdir(),'invalid-system-')),'unit');
  assert.throws(()=>createUnitInstallation(directory,'Workshop','found',null,{systemPages:pages}),{code});assert.equal(existsSync(directory),false,'invalid system input creates no unit or page rows');
 }
 // A native corpus's reserved identity cannot be replaced by an ordinary record.
 const e=install([instruction('index')]);try{
  const before=e.store.get('sys_index');assert.throws(()=>e.store.put({id:'sys_index',kind:'source',memoir:e.store.unit!.memoir,actor:'',parent:'',state:'active',data:{kept:true}}));assert.deepEqual(e.store.get('sys_index'),before);
 }finally{e.close();}
});

test('system authored-link validation ignores code examples and accepts optional cycles',()=>{
 const e=install([instruction('index',{body:'Read [[sys_help]]. Example `[[sys_missing]]`.\n\n~~~text\n[[sys_absent]]\n~~~'}),instruction('help',{body:'Return to [[sys_index]].'})]);
 try{assert.deepEqual(e.store.get('sys_index')!.data.links,[{target:'sys_help',door:true}]);}finally{e.close();}
});

test('system size boundary counts delivered Unicode code points, headings and qualified names',()=>{
 for(const characters of [3999,4000,4001]){
  const p=instruction('index',{title:'A longer authored title',body:''});
  p.body='😀'.repeat(characters-systemVisibleCharacters(p));
  assert.equal(systemVisibleCharacters(p),characters);
  if(characters>4000)assert.throws(()=>install([p]),{code:'system_page_size'});
  else install([p]).close();
 }
 const p=instruction('index',{body:'Text.[^a]\n\n[^a]: s_fictional Citation text.'});
 assert.equal(systemVisibleCharacters(p),[...`# system / index\n\nText.[^a]\n`].length>[...`# index\n\n${p.body}\n`].length?[...`# system / index\n\nText.[^a]\n`].length:[...`# index\n\n${p.body}\n`].length);
 const linked=instruction('index',{body:'See [[sys_long-name]].'});
 assert.equal(systemVisibleCharacters(linked),[...'# system / index\n\nSee [[system:long-name]].\n'].length);
 const expanded=instruction('index',{body:'[[sys_help]]'});
 expanded.body+='x'.repeat(4001-systemVisibleCharacters(expanded));
 assert.ok([...`# index\n\n${expanded.body}\n`].length<4000);
 assert.throws(()=>install([expanded,instruction('help')]),{code:'system_page_size'});
 const titled=instruction('index',{title:'😀'.repeat(3990)});
 assert.throws(()=>install([titled]),{code:'system_page_size'});
});

test('system DAG exception leaves ordinary canonical placement checks in force',()=>{
 const e=install([instruction('index'),instruction('external')]);try{
  const m={memoir:e.store.unit!.memoir,index:e.store.unit!.ordinary.root,editor:e.store.unit!.editor.scope},graph=new Map(e.store.list<any>('page',{state:'active'}).map(r=>[r.id,r.data]));
  graph.set('fictional-unplaced',{...graph.get(m.index),id:'fictional-unplaced',name:'unplaced',parent:null});
  assert.throws(()=>(e as any).validateGraph(graph),{code:'unplaced_page'});
  graph.delete('fictional-unplaced');graph.get(m.index).body='Large ordinary prose. '.repeat(500);
  assert.doesNotThrow(()=>(e as any).validateGraph(graph));
 }finally{e.close();}
});

test('system readers inherit from the parent and must cover each page and its preparation (#582)',()=>{
 const cases:[SystemPage[],string][]=[
  [[instruction('index',{readers:['editor']})],'system_index'],
  [[instruction('index'),instruction('care',{readers:['administrators']})],'system_metadata'],
  [[instruction('index'),instruction('care',{readers:[]})],'system_metadata'],
  [[instruction('index'),instruction('care',{readers:['editor']}),instruction('detail',{parent:'care',readers:['owner']})],'system_readers'],
  [[instruction('index'),instruction('care',{readers:['editor']}),instruction('external',{requires:['care']})],'system_readers'],
  [[instruction('index'),instruction('care',{readers:['editor']}),instruction('owner',{readers:['owner'],requires:['care']})],'system_readers'],
 ];
 for(const [pages,code] of cases)assert.throws(()=>validateSystemPages(pages),{code});
 const pages=[instruction('index'),instruction('care',{readers:['editor','owner']}),instruction('detail',{parent:'care'}),instruction('owner',{readers:['owner'],requires:['detail']})];
 validateSystemPages(pages);
 assert.deepEqual(Object.fromEntries(systemReaders(pages)),{index:undefined,care:['editor','owner'],detail:['editor','owner'],owner:['owner']});
});

test('a reader-specific passage replaces its exact text only for the contexts its readers cover (#701)',()=>{
 const view={readers:['scribe','editor'],replace:'Call `lantern({memoir})`.',with:'Call `lantern()`.'};
 const body='Fictional lantern guidance. Call `lantern({memoir})`.';
 for(const views of [[{...view,readers:['administrators']}],[{...view,replace:'Absent passage.'}],[{...view,with:' '}],[{...view,replace:'lantern'}]])
  assert.throws(()=>validateSystemPages([instruction('index'),instruction('care',{body,views})]),{code:'system_metadata'});
 assert.throws(()=>validateSystemPages([instruction('index'),instruction('care',{body,views:[{...view,with:'See [[sys_absent]].'}]})]),{code:'link_target'});
 const e=install([instruction('index',{body:'Directory: → [[sys_external]], → [[sys_editor]], → [[sys_owner]], → [[sys_care]].'}),
  instruction('external'),instruction('editor',{readers:['editor']}),instruction('owner',{readers:['owner']}),instruction('care',{body,views:[view]})]);
 try{
  const m={memoir:e.store.unit!.memoir,index:e.store.unit!.ordinary.root,editor:e.store.unit!.editor.scope},reader=e.createAccount(m.memoir,'Reader'),owner=e.createAccount(m.memoir,'Owner',true);
  const markdown=(token:string)=>(e.read(token,'sys_care') as any).markdown as string;
  const s=e.contexts.open(reader.token,'reader'),o=e.contexts.open(owner.token,'owner');
  const g=e.contexts.newSession(owner.account,m.editor,'editor',null,'care');
  for(const c of [s,o,g])prepare(e,c.token,c.entry);
  assert.match(markdown(s.token),/Fictional lantern guidance\. Call `lantern\(\{memoir\}\)`\.\n$/);
  assert.equal(markdown(o.token),markdown(s.token));
  assert.match(markdown(g.token),/Fictional lantern guidance\. Call `lantern\(\)`\.\n$/);
  // The stored page and its revision are the authored text for everyone.
  assert.equal(e.store.get<any>('sys_care')!.data.body,body);
 }finally{e.close();}
});

test('find offers system pages within the reader\'s view; an explicit read names who a page is for (#582)',()=>{
 const e=install([instruction('index',{body:'Directory: → [[sys_external]], → [[sys_editor]], → [[sys_owner]].'}),
  instruction('external',{body:'Fictional lantern guidance for assistance.'}),
  instruction('editor',{readers:['editor'],body:'Fictional lantern guidance for continuing care.'}),
  instruction('owner',{readers:['owner','editor'],body:'Fictional lantern guidance for direction.'})]);
 try{
  const m={memoir:e.store.unit!.memoir,index:e.store.unit!.ordinary.root,editor:e.store.unit!.editor.scope},reader=e.createAccount(m.memoir,'Reader'),owner=e.createAccount(m.memoir,'Owner',true);
  const found=(token:string)=>e.find(token,'system','lantern').matches.map((r:any)=>r.id).sort();
  const s=e.contexts.open(reader.token,'reader');prepare(e,s.token,s.entry);
  assert.deepEqual(found(s.token),['sys_external']);
  const o=e.contexts.open(owner.token,'owner');prepare(e,o.token,o.entry);
  assert.deepEqual(found(o.token),['sys_external','sys_owner']);
  const g=e.contexts.newSession(owner.account,m.editor,'editor',null,'care');prepare(e,g.token,g.entry);
  assert.deepEqual(found(g.token),['sys_editor','sys_external','sys_owner']);
  const outside=e.read(s.token,'sys_owner') as any;
  assert.equal(outside.status,'delivered');assert.match(outside.markdown,/^Owner guidance applies on connections with owner permission\. Editor instructions apply in an assigned editor task\.\n\n# /);
  assert.equal((e.read(o.token,'sys_owner') as any).markdown,outside.markdown,'outside applicability does not infer authority from the teaching view');
  assert.doesNotMatch((e.read(s.token,'sys_external') as any).markdown,/This page is for/);
 }finally{e.close();}
});
