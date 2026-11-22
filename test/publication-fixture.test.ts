import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createUnitEngine,openUnitEngine} from '../src/unit.ts';
import {HostState} from '../src/host-state.ts';
import {seedPublication,type PublicationInput} from '../tools/publication-fixture.ts';
import {prepare} from './preparation.ts';
import {markdown,workshopOpening} from './helpers.ts';

test('publication replay preserves fictional wording and sources in a native unit with real publication history',()=>{
 const root=mkdtempSync(join(tmpdir(),'memoir-publication-fixture-')),directory=join(root,'unit');
 const {engine:e,unit}=createUnitEngine(directory,'Fictional reader fixture','found'),host=new HostState(join(root,'host.sqlite'));
 e.attachResourceState(host);e.setResource('simulation',true);
 try{
  const page=(id:string,title:string,body:string,links:{target:string;door:boolean}[]=[])=>{
   const content=workshopOpening+'\n\n'+body;
   return {...e.page(unit.ordinary.root),id,title,body:content,links,requires:[],markdown:markdown(title,content)};
  };
  const original:PublicationInput={memoir:{name:'Fictional print workshop',index:'old-index'},sources:[{id:'old-source',data:{description:'Fictional coordinator note',content:'The exhibition is at Cedar Gallery. Deliveries end at 17:00.'}}],pages:[
   page('old-index','Index','The workshop has a planned exhibition.\n\n[[old-exhibition]] explains its venue and delivery deadline.',[{target:'old-exhibition',door:false}]),
   page('old-exhibition','Exhibition','The exhibition is at Cedar Gallery. Deliveries end at 17:00.[^note]\n\n[^note]: old-source')
  ]};
  const input=JSON.stringify(original),{m,a,s,pages,sources}=seedPublication(e,original);
  assert.equal(JSON.stringify(original),input,'input remains frozen');
  assert.equal(m.memoir,unit.memoir);assert.equal(m.index,unit.ordinary.root);
  assert.deepEqual(e.store.list('memoir').filter(r=>r.id!=='system').map(r=>r.data.kind).sort(),['editor','ordinary']);
  const child=pages.get('old-exhibition')!,source=sources.get('old-source')!;
  assert.equal(e.page(child).body,original.pages[1].body.replaceAll('old-source',source));
  assert.equal(e.page(m.index).body,original.pages[0].body.replaceAll('old-exhibition','exhibition'));
  assert.deepEqual(e.page(m.index).links,[{target:child,door:false}]);
  assert.equal(e.store.get(source)!.data.content,original.sources[0].data.content);
  assert.equal(e.connectionAccess(a.token).permission,'owner');
  prepare(e,s.token,m.index);
  assert.ok(e.pageHistory(s.token,m.index).revisions.length>=2,'founding and actual publication remain');
  const publication=e.store.list('publication',{memoir:m.memoir});assert.equal(publication.length,1);
  assert.ok(e.store.list('edit-preparation').length>=2,'actual companion paths were inspected');
  const reader=e.createCredential(m.memoir,'Fresh ordinary reader'),context=e.contexts.open(reader.token,'read');
  prepare(e,context.token,context.entry);prepare(e,context.token,child);
  assert.throws(()=>e.read(context.token,unit.editor.root),{code:'unavailable'});
 }finally{e.close();host.close();}
 const reopened=openUnitEngine(directory);
 try{assert.equal(reopened.store.list('publication',{memoir:unit.memoir}).length,1);assert.equal(reopened.store.unit!.memoir,unit.memoir);}finally{reopened.close();}
});
