import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,prepare} from './helpers.ts';
import {digest,row,id} from '../src/store.ts';
import {MemoryBridge} from '../src/memory-bridge.ts';
import {runAccountCommand} from '../src/account-commands.ts';

test('catalog pages only authorized memories and respects revocation and server-held scope without reading credit',()=>{
 const {e,m,a}=setup();try{
 const other={memoir:"absent-ordinary",editor:"absent-editor"},ordinary=e.createAccount(m.memoir,'Reader');
 const before={writes:e.store.writes,sessions:e.store.list('session').length,credits:e.store.db.prepare('SELECT count(*) n FROM credits').get()};
 const items=[];let after: string|undefined;
 do{const r=e.memoirsForAccount(a.token,{after,limit:1});items.push(...r.items);after=r.next??undefined;}while(after);
 assert.deepEqual(new Set(items.map(i=>i.id)),new Set([m.memoir,m.editor,'system']));
 assert.deepEqual({writes:e.store.writes,sessions:e.store.list('session').length,credits:e.store.db.prepare('SELECT count(*) n FROM credits').get()},before);
 assert.equal(items.find(i=>i.id==='system')!.tree,false);
 const publicIds=e.memoirsForAccount(ordinary.token).items.map(i=>i.id);
 assert.ok(!publicIds.includes(m.editor));assert.ok(!publicIds.includes(other.memoir));
 assert.throws(()=>e.structureForAccount(a.token,{},other.memoir),/unavailable/);assert.throws(()=>e.currentPagesForAccount(a.token,other.editor),/unavailable/);
 const credential=e.store.get(digest(a.token))!;credential.data.memoirs=[m.memoir];e.store.put(credential);
 assert.deepEqual(new Set(e.memoirsForAccount(a.token).items.map(i=>i.id)),new Set([m.memoir,'system']));
 assert.throws(()=>e.currentPagesForAccount(a.token,m.editor),/unavailable/);
 credential.state='revoked';e.store.put(credential);assert.throws(()=>e.memoirsForAccount(a.token),/unavailable/);
 }finally{e.close();}
});

test('catalog, private editor browsing and copies share account authorization; teaching stays a graph',()=>{
 const {e,m,a}=setup();try{
 const call=(command:string,args:any={})=>{const r=runAccountCommand(e,{name:'memoir',credential:a.token},command,args);assert.ok(!('isError' in r&&r.isError),JSON.stringify(r));return JSON.parse(r.content[0].text);};
 // A UI's catalog keeps each stable ID beside the name structure and page_view take.
 const catalog=call('memoirs',{ids:true}),editor=e.memoirsForAccount(a.token).items.find(i=>i.kind==='editor')!;
 assert.deepEqual(catalog.items.map((i:any)=>i.id),e.memoirsForAccount(a.token).items.map(i=>i.id));
 assert.deepEqual(catalog.items.find((i:any)=>i.id===editor.id),{...editor,name:'memoir-editor-memory'});
 for(const item of catalog.items.filter((i:any)=>i.tree))assert.equal(call('structure',{memoir:item.name,ids:true}).memoir.id,item.id,item.name);
 const tree=call('structure',{memoir:catalog.items.find((i:any)=>i.id===editor.id).name,ids:true});assert.equal(tree.root.id,editor.index);
 const page=call('page_view',{memoir:'memoir-editor-memory',page:editor.index,ids:true});assert.match(page.markdown,/private editor memory|editor/i);
 // An AI reads the names its other commands use and passes them back; no
 // m_ or p_ ID reaches it, and a memoir's title selects nothing (#742).
 const named=call('memoirs').items.find((i:any)=>i.kind==='editor'),index=e.store.get(editor.index)!.data.name;
 assert.deepEqual(named,{name:'memoir-editor-memory',kind:'editor',index,home:false,tree:true});
 assert.deepEqual(call('memoirs').items.map((i:any)=>i.name).sort(),['memoir','memoir-editor-memory','system']);
 const aiTree=call('structure',{memoir:named.name});assert.equal(aiTree.root.name,index);assert.equal(aiTree.root.parent,null);
 assert.deepEqual(aiTree.memoir,{name:'memoir-editor-memory',index});
 assert.equal(call('structure',{memoir:'memoir'}).memoir.name,'memoir');
 const titled=runAccountCommand(e,{name:'memoir',credential:a.token},'structure',{memoir:editor.name}) as any;
 assert.equal(titled.isError,true);assert.equal(JSON.parse(titled.content[0].text).error,'memoir_unavailable');assert.doesNotMatch(JSON.stringify([call('memoirs'),aiTree]),/\b[mp]_[0-9a-f]{32}\b/);
 const aiPage=call('page_view',{memoir:named.name,page:index});assert.equal(aiPage.markdown,page.markdown);assert.doesNotMatch(JSON.stringify(aiPage),/\b[mp]_[0-9a-f]{32}\b/);
 assert.equal(e.currentPagesForAccount(a.token,editor.id).pages[0].id,editor.index);
 const teaching=e.currentPagesForAccount(a.token,'system');assert.ok(teaching.pages.length>1);assert.equal(teaching.memoir.index,'sys_index');
 assert.throws(()=>e.structureForAccount(a.token,{},'system'),/unavailable/);
 const ordinary=e.createAccount(m.memoir,'Reader');assert.throws(()=>e.currentPagesForAccount(ordinary.token,editor.id),/unavailable/);
 for(const scope of ["workshop-report-guidance","workshop-writing-guidance"])assert.throws(()=>e.currentPagesForAccount(ordinary.token,scope),/unavailable/);
 }finally{e.close();}
});

test('editor exploration uses Atlas topology and preserves a chosen readership reference',()=>{
 const {e,m,a,s}=setup();try{
 const add=(parent:string,title:string)=>{const p=e.store.get(parent)!;const key=id('p');e.store.put(row('page',key,m.memoir,{...p.data,id:key,title,name:title,parent,links:[],requires:[]}));return key;};
 const branch=add(m.index,'branch'),leaf=add(branch,'leaf');prepare(e,s.token,m.index);
 const view=e.structureForAccount(a.token,{depth:2});
 const exploration=e.editor.explore(s.token,{page:branch,reference:m.index});
 assert.equal(exploration.target.childCount,1);assert.equal(exploration.target.descendantCount,1);
 assert.equal(exploration.pages[0].page,leaf);assert.equal(exploration.pages[0].descendantCount,view.nodes.find(n=>n.id===leaf)!.descendantCount);
 assert.equal(exploration.readActivity.reference,m.index);
 const credential=e.store.get(digest(a.token))!;credential.data.memoirs=[m.memoir];e.store.put(credential);
 const editorIndex=e.store.get(m.editor)!.data.index;
 assert.throws(()=>e.editor.explore(s.token,{page:editorIndex}),/unavailable/);
 assert.throws(()=>e.editor.pageUsage(s.token,editorIndex),/unavailable/);
 }finally{e.close();}
});
