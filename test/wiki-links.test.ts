import test from 'node:test';
import assert from 'node:assert/strict';
import {wikiLinks,replaceWikiLinks} from '../src/wiki-links.ts';
import {contentRevision,refreshLinkNames,type Page} from '../src/pages.ts';
import {digest} from '../src/store.ts';
import {setup,worker,prepare,markdown} from './helpers.ts';
const key=()=>crypto.randomUUID();
const command=`printf '%s\\n' '[["north","south"]]'`;
const commandOpening='Command examples keep the exact input that a reader may need to inspect or reproduce. Punctuation inside shell and JSON samples is part of that input, even when it resembles the brackets used for links elsewhere in the workshop record. Treating those samples as navigation would change their meaning and could send a reader toward a page that the author never intended to name. This page keeps the example separate from explanatory prose, so later readers can compare the literal characters with their own input while using ordinary page links for any surrounding context they need.';
const indexOpening='This workshop record provides a route to practical examples while distinguishing explanation from text that must remain exact. A page link in ordinary prose leads to related knowledge, whereas punctuation in a command or a data sample belongs to the example itself. Keeping that distinction visible lets a reader navigate the record without treating every pair of brackets as a request to open another page. The material below pairs an illustrative data sample with the route to command guidance, where the exact input and its interpretation can be inspected together before it is reused.';


test('fenced shell JSON saves, publishes and reads unchanged beside a real graph link',()=>{
 const {e,m,a}=setup();try{
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
  const childBody=commandOpening+'\n\n```sh\n'+command+'\n```\n\nInline `[[unknown]]` is literal too.';
  const child=e.draft(w.token,null,markdown('Commands',childBody),key()).page;
  const body=indexOpening+'\n\n```json\n[["not-a-page"]]\n```\n\n[[commands]] explains the input format.';
  e.draft(w.token,m.index,markdown('Index',body),key());
  e.prepareEdit(w.token,child);
  const r=e.review(w.token,'Keep command examples','Retain literal shell input with a discoverable child.',[],key());e.publish(w.token,r.token,key());
  assert.equal(e.page(m.index).body,body);assert.equal(e.page(child).body,childBody);
  assert.deepEqual(e.store.get(m.index)!.data.links,[{target:child,door:false}]);assert.deepEqual(e.store.get(child)!.data.links,[]);
  const fresh=e.contexts.open(a.token,key());prepare(e,fresh.token,fresh.entry);prepare(e,fresh.token,m.index);
  const read=e.read(fresh.token,'commands');assert.equal(read.status,'delivered');assert.ok(read.markdown!.includes(childBody));assert.ok(read.markdown!.includes(command));
  assert.throws(()=>e.read(fresh.token,'unknown'),{code:'unavailable'});
  const retained=e.store.get(m.index)!;retained.data.body='Workshop guidance preserves useful commands.\n\n```sh\n→ [[commands]]\n```\n\n[[commands]] explains commands.';retained.data.links=[{target:child,door:true},{target:child,door:false}];e.store.put(retained);
  assert.equal(e.auditIntegrity(m.memoir).integrityFailureCount,0,'Historical code bindings must not halt the instance');
  const next=worker(e,m.memoir);prepare(e,next.token,child);e.prepareEdit(next.token,child);assert.throws(()=>e.draft(next.token,child,markdown('Commands',commandOpening+'\n\n[[Unknown page]]'),key()),{code:'link_target'});
 }finally{e.close();}
});

test('fence kind, width, indentation and inline run lengths determine literals',()=>{
 const body=[
  '[[before]]','   ````sh','[[hidden]]','```','[[still-hidden]]','```` extra','[[also-hidden]]','   ````',
  '~~~json','[[tilde-hidden]]','```','[[tilde-still-hidden]]','~~~~','[[after]]',
  '``literal ` [[inline-hidden]] `` and [[visible]]','`wrapped','[[wrapped-hidden]]`',
  '```bad`info','[[bad-info-visible]]',
 ].join('\n');
 assert.deepEqual(wikiLinks(body).map(m=>m[2]),['before','after','visible','bad-info-visible']);
 assert.deepEqual(wikiLinks('`unclosed [[unclosed-visible]]').map(m=>m[2]),['unclosed-visible']);
 assert.deepEqual(wikiLinks('```\n[[unfinished]]').map(m=>m[2]),[]);
 assert.deepEqual(wikiLinks('    ```\n[[not-a-fence]]').map(m=>m[2]),['not-a-fence']);
 assert.deepEqual(wikiLinks('~~~\r\n[[hidden]]\r\n~~~\r\n[[shown]]').map(m=>m[2]),['shown']);
 assert.equal(replaceWikiLinks('`[[x]]` → [[y]]',(text,arrow,raw)=>`${arrow}[[${raw.toUpperCase()}]]`),'`[[x]]` → [[Y]]');
});

test('rename and hashes use the real link after literals and preserve historical binding positions',()=>{
 const body='Useful command guidance.\n\n```sh\n[[commands]]\n```\n\n→ [[commands]]';
 const page:Page={id:'p_parent',memoir:'m',name:'index',title:'Index',body,parent:null,requires:[],links:[{target:'p_real',door:true}],revision:'',updated:''};
 const target={...page,id:'p_real',name:'renamed'};
 const renamed=refreshLinkNames(page,new Map([['p_real',target]]));
 assert.ok(renamed.includes('```sh\n[[commands]]\n```'));assert.ok(renamed.endsWith('→ [[renamed]]'));
 assert.equal(contentRevision(page),contentRevision({...page,body:renamed}));
 const legacy={...page,links:[{target:'p_literal',door:false},{target:'p_real',door:true}]};
 const legacyRenamed=refreshLinkNames(legacy,new Map([['p_real',target],['p_literal',{...target,name:'wrong'}]]));
 let i=0;const oldBody=legacy.body.replace(/(→\s*)?\[\[([^\]]+)\]\]/g,(_text,arrow)=>`${arrow??''}[[${legacy.links[i++].target}]]`);
 const oldDigest=digest(JSON.stringify({id:legacy.id,memoir:legacy.memoir,title:legacy.title,name:legacy.name,body:oldBody,parent:legacy.parent,requires:legacy.requires,links:legacy.links}));
 assert.equal(contentRevision(legacy),oldDigest);assert.equal(contentRevision({...legacy,body:legacyRenamed}),oldDigest);
 assert.equal(legacyRenamed,renamed);assert.equal(wikiLinks(legacy.body,legacy.links.length)[0].binding,1);
});

test('literal open brackets and unmatched backticks never swallow later prose links',()=>{
 for(const body of ['```sh\n[[\n```\n\n[[real-page]]','Literal `[[` then [[real-page]].',
  'Unmatched ` tick.\n\n[[real-page]]\n\nLater `code`.',
  'Before ` tick.\n```sh\nexample\n```\n[[real-page]] then `code`.',
  '# Heading `\n[[real-page]] then `code`.', 'Heading `\n---\n[[real-page]] then `code`.',
  'Text `\n***\n[[real-page]] then `code`.', 'Escaped \\` then [[real-page]] and \\`'])assert.deepEqual(wikiLinks(body).map(m=>m[2]),['real-page']);
 const gap='→\n```sh\ncommand\n```\n[[real-page]]';
 assert.equal(wikiLinks('Literal `[[` then [[real-page]].',1)[0].binding,0);
 assert.equal(replaceWikiLinks(gap,()=> '[[renamed]]'),'→\n```sh\ncommand\n```\n[[renamed]]');
});
