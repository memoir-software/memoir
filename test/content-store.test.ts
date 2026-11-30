/** The content store (storage version 3, src/content.ts): each long text is
 * kept once, rows read back exactly as written, and every reader goes through
 * the one resolver. Fictional data only. */
import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import {copyFileSync,readdirSync,readFileSync,realpathSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {zstdCompressSync} from 'node:zlib';
import {addressOf,contentUsage,encodeJson,eraseUnreferencedContent,inlineLimit,readText,refsCell,resolveJson,sqlKeys,storeText,validateContent,validateContentReferences} from '../src/content.ts';
import {convertToContentStore} from '../src/content-migration.ts';
import {Store,row,digest} from '../src/store.ts';
import {checkDatabase} from '../src/backup.ts';
import {backupDatabase} from '../src/local-update.ts';
import {checkUnitDatabase} from '../src/unit-backup.ts';
import {releasedStorage} from './released-storage.ts';
import {logicalNode} from '../src/model-input.ts';
import {asVersion2,setup,prepare,fixtureScribe,worker} from './helpers.ts';
import {instance} from './e2e-fixture.ts';

const long=(seed:string)=>`${seed} `.repeat(Math.ceil(inlineLimit/seed.length)+1);
const tables=[['records','data'],['events','data'],['receipts','input'],['receipts','output']] as const;
/** Every string of inlineLimit characters or more stored inline, by table and JSON path. */
function inlineLong(db:DatabaseSync) {
  const found:string[]=[];
  const visit=(v:any,path:string,key:string|null)=>{
    if(typeof v==='string'){if(v.length>=inlineLimit&&!(key!==null&&sqlKeys.has(key)))found.push(path);return;}
    if(Array.isArray(v))v.forEach((x,i)=>visit(x,`${path}/${i}`,null));
    else if(v&&typeof v==='object')for(const k of Object.keys(v))visit(v[k],`${path}/${k}`,k);
  };
  for(const [table,column] of tables)for(const r of db.prepare(`SELECT ${column} AS v FROM ${table}`).iterate())visit(JSON.parse(String(r.v)),`${table}.${column}`,null);
  return found;
}
/** Every stored row as its logical text, for exact comparisons. */
function logical(db:DatabaseSync,refs:boolean) {
  const out:string[]=[];
  for(const [table,column] of tables)for(const r of db.prepare(`SELECT *,rowid AS k FROM ${table} ORDER BY rowid`).iterate()){
    const value=refs?resolveJson(db,r,column):JSON.parse(String(r[column]));
    out.push(`${table}:${r.k}:${JSON.stringify(table==='records'&&r.kind==='model-input'&&refs?logicalNode(value):value)}`);
  }
  return out;
}

test('values round-trip exactly; long strings are stored once, by address, wherever they sit',()=>{
  const s=new Store(':memory:');
  try{
    const text=long('Fictional harbor ledger é🙂'),other=long('Another fictional note');
    const value={a:text,'we/ird~key':[text,{deep:other,short:'kept'}],__proto__x:1,title:text,n:[1,2.5,null,true],lone:'\ud800'+long('x')};
    // A text is stored only inside the transaction that writes its row.
    assert.throws(()=>encodeJson(s.db,value),{code:'content_transaction'});
    const {json,refs}=s.transaction(()=>encodeJson(s.db,value));
    assert.deepEqual(refs.sort(),['/a','/we~1ird~0key/0','/we~1ird~0key/1/deep'].sort());
    // A key SQL filters on keeps its text, and a string without a UTF-8 form stays inline.
    assert.equal(JSON.parse(json).title,text);assert.equal(JSON.parse(json).lone,value.lone);
    assert.equal(JSON.stringify(resolveJson(s.db,{data:json,refs:refsCell(refs)})),JSON.stringify(value));
    assert.equal(Number(s.db.prepare('SELECT count(*) AS n FROM content').get()!.n),2);
    assert.equal(readText(s.db,addressOf(text)),text);
    // A whole long string, and a receipt's two columns, by column.
    const root=s.transaction(()=>encodeJson(s.db,text,'output')),input=s.transaction(()=>encodeJson(s.db,{q:other},'input'));
    assert.deepEqual([root.refs,input.refs],[['/output'],['/input/q']]);
    const receipt={input:input.json,output:root.json,refs:refsCell([...input.refs,...root.refs])};
    assert.deepEqual([resolveJson(s.db,receipt,'input'),resolveJson(s.db,receipt,'output')],[{q:other},text]);
    // Short rows are untouched and carry no refs.
    assert.deepEqual(encodeJson(s.db,{a:'short'}),{json:'{"a":"short"}',refs:[]});
    // Store primitives hide all of it.
    s.put(row('note','n1','m',{body:text}));s.event('m','a','private','n1','noted',{body:text},'2026-10-24T00:00:00Z');
    assert.equal(s.effect('a','k',{body:other},()=>({body:text})).body,text);
    assert.deepEqual(s.get('n1')!.data,{body:text});assert.deepEqual(s.effect('a','k',{body:other},()=>({body:'never'})),{body:text});
    assert.throws(()=>s.effect('a','k',{body:text},()=>0),{code:'operation_key_reused'});
    assert.equal(Number(s.db.prepare('SELECT count(*) AS n FROM content').get()!.n),2);
    assert.deepEqual(inlineLong(s.db),[]);
    // A row read without its refs is refused, never returned half-resolved.
    assert.throws(()=>resolveJson(s.db,{data:s.db.prepare("SELECT data FROM records WHERE id='n1'").get()!.data}),{code:'content_integrity'});
  }finally{s.close();}
});

test('SQL projections resolve retained batch text and obsolete inline keys preserve exact logical values',()=>{
  const {e,m,s}=setup();
  try{
    prepare(e,s.token,m.index);
    // A storage-boundary fixture, not a claim that native batch IDs are long.
    // This representation was already valid before SQL started projecting batch.
    const data={batch:long('Fictional retained batch field é🙂'),created:'2026-10-20T09:00:00.000Z',
      allowance:long('Fictional old allowance'),maintenance:long('Fictional old maintenance'),spent:long('Fictional old spent')};
    const before=digest(JSON.stringify(data));
    e.store.put(row('curation-issue','issue-a',m.memoir,data,s.session,m.index,'open'));
    e.store.put(row('curation-issue','issue-b',m.memoir,{batch:'b-short',created:data.created},s.session,m.index,'open'));
    const raw=e.store.db.prepare("SELECT data,refs FROM records WHERE id='issue-a'").get()!;
    assert.deepEqual(JSON.parse(String(raw.refs)).sort(),['/allowance','/batch','/maintenance','/spent']);
    assert.equal(validateContentReferences(raw as {refs:unknown},a=>readText(e.store.db,a)).length,4);
    assert.deepEqual(resolveJson(e.store.db,raw),data);assert.equal(digest(JSON.stringify(resolveJson(e.store.db,raw))),before);
    // Old inline rows remain readable and validate without a rewrite.
    const old={data:JSON.stringify(data),refs:null};
    assert.deepEqual(validateContentReferences(old,()=>{throw Error('inline record must not fetch content');}),[]);
    assert.deepEqual(resolveJson(e.store.db,old),data);assert.equal(digest(JSON.stringify(resolveJson(e.store.db,old))),before);
    const retained={data:JSON.stringify({...data,batch:addressOf(data.batch)}),refs:'["/batch"]'};
    assert.deepEqual(validateContentReferences(retained,a=>readText(e.store.db,a)),[addressOf(data.batch)]);
    assert.deepEqual(resolveJson(e.store.db,retained),data);
    const receipt={input:retained.data,output:retained.data,refs:'["/input/batch","/output/batch"]'};
    assert.equal(validateContentReferences(receipt,a=>readText(e.store.db,a)).length,2);
    for(const column of ['input','output'] as const)assert.deepEqual(resolveJson(e.store.db,receipt,column),data);
    assert.throws(()=>validateContentReferences({data:JSON.stringify({title:addressOf(data.batch)}),refs:'["/title"]'},a=>readText(e.store.db,a)),{code:'content_integrity'});
    const w=worker(e,m.memoir);prepare(e,w.token,m.index);
    const first=e.batches.issueList(w.token,m.index,'',1);
    assert.deepEqual(first,{issues:[{issue:'issue-a',state:'open',created:data.created,batch:data.batch}],next:'issue-a'});
    assert.deepEqual(e.batches.issueList(w.token,m.index,first.next!,1),{issues:[{issue:'issue-b',state:'open',created:data.created,batch:'b-short'}],next:null});
    assert.deepEqual(e.batches.issueList(s.token,m.index).issues,[
      {issue:'issue-a',state:'open',created:data.created},{issue:'issue-b',state:'open',created:data.created}
    ],'unbound historical origin identifiers are internal');
    validateContent(e.store.db);
  }finally{e.close();}
});

test('a raw text altered in place, even at the same length, is refused on reading and by validation (review 3)',()=>{
  const s=new Store(':memory:');
  try{
    const text=long('Fictional harbor ledger entry');s.put(row('note','n','m',{body:text}));
    s.db.prepare('UPDATE content SET body=? WHERE hash=?').run(Buffer.from(text.replace('harbor','HARBOR')),Buffer.from(addressOf(text),'hex'));
    assert.throws(()=>s.get('n'),{code:'content_integrity'});assert.throws(()=>validateContent(s.db),{code:'content_integrity'});
  }finally{s.close();}
});

test('compressed and packed texts read back exactly and are checked against their address',()=>{
  const s=new Store(':memory:');
  try{
    const a=long('Fictional packed text one'),b=long('Fictional packed text two'),c=long('Fictional framed text');
    const put=s.db.prepare('INSERT INTO content(hash,size,codec,body,pack,start) VALUES(?,?,?,?,?,?)');
    put.run(Buffer.from(addressOf(c),'hex'),Buffer.byteLength(c),1,zstdCompressSync(Buffer.from(c)),null,null);
    const pack=Buffer.concat([Buffer.from(a),Buffer.from(b)]);
    const id=Number(s.db.prepare('INSERT INTO content_pack(size,body) VALUES(?,?)').run(pack.length,zstdCompressSync(pack)).lastInsertRowid);
    put.run(Buffer.from(addressOf(a),'hex'),Buffer.byteLength(a),2,null,id,0);
    put.run(Buffer.from(addressOf(b),'hex'),Buffer.byteLength(b),2,null,id,Buffer.byteLength(a));
    assert.deepEqual([a,b,c].map(t=>readText(s.db,addressOf(t))),[a,b,c]);
    validateContent(s.db);
    const usage=contentUsage(s.db);
    assert.deepEqual([usage.zstd.texts,usage.packed.texts,usage.packed.bytes],[1,2,pack.length]);
    assert.ok(usage.zstd.storedBytes<usage.zstd.bytes&&usage.packed.storedBytes<usage.packed.bytes);
    // A wrong offset decodes text that does not match its address.
    s.db.prepare('UPDATE content SET start=1 WHERE hash=?').run(Buffer.from(addressOf(b),'hex'));
    assert.throws(()=>readText(s.db,addressOf(b)),{code:'content_integrity'});
  }finally{s.close();}
});

test('mark and sweep erases only text no row holds any longer',()=>{
  const s=new Store(':memory:');
  try{
    const shared=long('Fictional shared teaching'),own=long('Fictional private note');
    s.put(row('note','a','m1',{body:shared,mine:own}));s.put(row('note','b','m2',{body:shared}));
    // Only under the write lock: a row stored between mark and sweep would lose its text (review 6).
    assert.throws(()=>eraseUnreferencedContent(s.db),{code:'erasure_transaction'});
    const none={rewritten:0,removed:0};
    assert.deepEqual(s.transaction(()=>eraseUnreferencedContent(s.db)),{texts:0,bytes:0,packs:none});
    assert.deepEqual(s.transaction(()=>{s.db.prepare("DELETE FROM records WHERE memoir='m1'").run();return eraseUnreferencedContent(s.db);}),{texts:1,bytes:Buffer.byteLength(own),packs:none});
    assert.deepEqual(s.get('b')!.data,{body:shared});validateContent(s.db);
  }finally{s.close();}
});

test('a scripted session stores each long text once: no long string inline, a teaching page and a published finding once each',async()=>{
  const x=await instance({choices:{saveItem:()=>true}});
  try{
    const owner=x.outside();await owner.startup();
    const finding='The fictional harbor bakery proofs its café rye dough overnight in the cold room. '.repeat(20).trim();
    await owner.call('source',{memoir:'memoir',title:'Fictional baker notes, October 2026',excerpt:finding});
    await owner.call('contribute',{memoir:'memoir',text:finding,pages:['index'],sources:[1]});
    const sent=await owner.call('send',{memoir:'memoir'});await x.settle();assert.deepEqual(x.errors,[]);
    const batch=sent.batches[0].batch,reply=await owner.call('wait',{batch});
    assert.equal(reply.progress,'completed');assert.match(reply.reply,/Item 1: saved/);
    const task=x.e.store.list('task').find(t=>t.data.batch===batch)!;assert.ok(task);
    assert.equal(x.e.store.list('publication',{parent:task.id}).length,1);
    const published=x.e.store.get(x.m.index)!.data.body as string;assert.ok(published.includes(finding));
    assert.deepEqual(await owner.call('wait',{batch}),reply,'reading the reply does not republish or duplicate it');
    assert.equal(x.e.store.list('publication',{parent:task.id}).length,1);
    // A second context reads the same teaching again.
    await x.outside().startup();
    const db=x.e.store.db;
    assert.deepEqual(inlineLong(db),[]);
    const teaching=x.e.store.get('sys_index')!.data.body as string;assert.ok(teaching.length>=inlineLimit,'the system index every startup reads is long enough to be stored once');
    const once=(text:string)=>Number(db.prepare('SELECT count(*) AS n FROM content WHERE hash=?').get(Buffer.from(addressOf(text),'hex'))!.n);
    assert.equal(once(teaching),1);assert.equal(once(finding),1);
    // The teaching page was delivered several times and is held by many rows.
    const holders=Number(db.prepare("SELECT count(*) AS n FROM events WHERE refs IS NOT NULL AND type='page_delivered'").get()!.n);
    assert.ok(holders>=2);
    validateContent(db);
    // Task history reports an event's size as written, text in the content store included (review 8).
    const denied=await owner.raw('task_history',{task:task.id,type:'tool_result'});
    assert.equal(denied.json.error,'unavailable');
    const visible=fixtureScribe(x.e,x.m.memoir,{assignment:'Fictional public tool result for history-size inspection.'}).task;
    const toolResult=db.prepare("SELECT data,refs FROM events WHERE subject=? AND type='tool_result' AND refs IS NOT NULL LIMIT 1").get(task.id)!;
    x.e.event(x.m.memoir,'fixture','memoir',visible,'tool_result',resolveJson(db,toolResult));
    const listed=(await owner.call('task_history',{task:visible,type:'tool_result'})).events as {seq:number;storedCharacters:number}[];
    for(const e of listed){
      const r=db.prepare('SELECT data,refs FROM events WHERE seq=?').get(e.seq)!;
      assert.equal(e.storedCharacters,[...JSON.stringify(resolveJson(db,r))].length);
    }
    assert.ok(listed.some(e=>e.storedCharacters>=inlineLimit));
    // Native data capture preserves each text and exact logical rows. This is
    // not writer restoration; the retained artifact is inspected through a copy.
    const backup=backupDatabase(x.e.databasePath,join(realpathSync(x.dir),'kept-content'),1),retained=readFileSync(backup.file),restored=join(realpathSync(x.dir),'disposable-content.sqlite');
    copyFileSync(backup.file,restored);assert.equal(checkUnitDatabase(restored).integrity,'ok');
    const copy=new DatabaseSync(restored,{readOnly:true});
    try{
      const hashes=copy.prepare('SELECT hex(hash) hash FROM content').all().map(r=>r.hash);
      assert.equal(new Set(hashes).size,hashes.length);
      assert.equal(copy.prepare('SELECT count(*) n FROM content WHERE hash=?').get(Buffer.from(addressOf(teaching),'hex'))!.n,1);
      assert.deepEqual(logical(copy,true),logical(db,true));
    }finally{copy.close();}
    assert.deepEqual(readFileSync(backup.file),retained);
  }finally{await x.close();}
});

test('converting version 2 keeps every row exactly, stores each text once, and leaves a refused conversion untouched',()=>{
  // Exact released logical rows, with an explicitly synthetic version-2
  // representation. Generic conversion grants no native writer admission.
  const f=releasedStorage(),path=f.path;
  try{asVersion2(f.store.db);}finally{f.store.close();}
  const v2=new DatabaseSync(path),expected=logical(v2,false);v2.close();
  const bytes=readFileSync(path);
  // A failing check after the copy leaves the version 2 file byte for byte.
  assert.throws(()=>convertToContentStore(path,{check:()=>{throw Object.assign(Error('refused'),{code:'fictional_refusal'});}}),{code:'fictional_refusal'});
  assert.deepEqual(readFileSync(path),bytes);
  assert.ok(!readdirSync(join(path,'..')).some(f=>f.includes('.content-store')));
  const stats=convertToContentStore(path);
  assert.ok(stats.converted>0&&stats.texts>0&&stats.afterBytes<stats.beforeBytes,JSON.stringify(stats));
  assert.equal(statSync(path).mode&0o777,0o600);
  const db=new DatabaseSync(path);
  try{
    assert.deepEqual(logical(db,true),expected);
    assert.deepEqual(inlineLong(db),[]);
    assert.equal(db.prepare("SELECT value FROM config WHERE key='schema'").get()!.value,'3');
  }finally{db.close();}
  // The converted file has exactly this release's schema, so every check accepts it.
  assert.equal(checkDatabase(path).integrity,'ok');
  assert.throws(()=>convertToContentStore(path),{code:'storage_change'});
});

/** Source files that may read stored rows without the resolver: the store
 * itself, conversions that read version 2 rows, a cache with its own table,
 * and the 0.1 converter. */
const exempt=new Set(['src/content.ts','src/content-migration.ts','src/report-names.ts','src/page-names.ts','src/auxiliary-memories.ts',
  'src/semantic-search.ts','tools/migrate-0.2.ts']);
function sources() {
  const root=join(import.meta.dirname,'..'),files:string[]=[];
  const walk=(dir:string)=>{for(const f of readdirSync(join(root,dir),{withFileTypes:true}))
    if(f.isDirectory())walk(`${dir}/${f.name}`);else if(f.name.endsWith('.ts'))files.push(`${dir}/${f.name}`);};
  walk('src');walk('tools');
  return files.map(file=>({file,text:readFileSync(join(root,file),'utf8')}));
}

/** Inspect the value passed to JSON.parse, not a property-name prefix. A
 * method or wrapper still consumes its raw receiver/argument; a nested logical
 * field is a different value. This is syntax inspection, not alias/data-flow proof. */
function directContentParses(text:string){
  const source=ts.createSourceFile('content-guard.ts',text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS),found:string[]=[];
  const property=(node:ts.PropertyAccessExpression|ts.ElementAccessExpression)=>ts.isPropertyAccessExpression(node)?node.name.text:
    node.argumentExpression&&ts.isStringLiteralLike(node.argumentExpression)?node.argumentExpression.text:undefined;
  const rawValue=(node:ts.Node):boolean=>{
    if(ts.isPropertyAccessExpression(node)||ts.isElementAccessExpression(node))return ['data','input','output'].includes(property(node)??'');
    if(ts.isCallExpression(node)){
      const target=node.expression,receiver=ts.isPropertyAccessExpression(target)||ts.isElementAccessExpression(target)?target.expression:target;
      return rawValue(receiver)||node.arguments.some(rawValue);
    }
    return ts.forEachChild(node,child=>rawValue(child)||undefined)===true;
  };
  const visit=(node:ts.Node)=>{
    if(ts.isCallExpression(node)&&(ts.isPropertyAccessExpression(node.expression)||ts.isElementAccessExpression(node.expression))&&
      ts.isIdentifier(node.expression.expression)&&node.expression.expression.text==='JSON'&&property(node.expression)==='parse'&&node.arguments[0]&&rawValue(node.arguments[0]))found.push(node.getText(source));
    ts.forEachChild(node,visit);
  };
  visit(source);return found;
}

test('content-column guard distinguishes raw values and transformations from nested logical fields',()=>{
  const raw=[
    'JSON.parse(row.data)', 'JSON.parse(row.input)', 'JSON.parse(row.output)',
    'JSON.parse(String(row.data))', 'JSON.parse(String(row.input))', 'JSON.parse(String(row.output))',
    'JSON.parse(row.data.trim())', 'JSON.parse(String(row.input).trim())', 'JSON.parse(row.output.toString())',
    'JSON.parse((row.data))', 'JSON.parse(row!.data!)', 'JSON.parse(row.data as string)',
    "JSON.parse(row['data'])", "JSON.parse(String(row['input']).trim())", 'JSON.parse(row?.output)',
    "JSON.parse(row.data ?? '{}')", 'JSON . parse ( String ( row.data ) )',
  ];
  const logical=[
    'JSON.parse(source.data.content)', 'JSON.parse(String(source.data.content))', 'JSON.parse(source.data.content.trim())',
    "JSON.parse(source.data['content'])", 'JSON.parse(source!.data!.content)', 'JSON.parse(source.data?.content)',
    'JSON.parse(row.database)', 'JSON.parse(resolveJson(db,row).content)',
    '// JSON.parse(row.data)\nconst explanation = "JSON.parse(row.input)";',
  ];
  for(const expression of raw)assert.equal(directContentParses(expression).length,1,expression);
  for(const expression of logical)assert.deepEqual(directContentParses(expression),[],expression);
});

test('stored rows are read only through the resolver, and SQL inspects only keys kept inline',()=>{
  const direct:string[]=[],keys=new Set<string>();
  for(const {file,text} of sources()){
    if(exempt.has(file))continue;
    // Parsing a content column directly would read addresses as text.
    for(const expression of directContentParses(text))direct.push(`${file}: ${expression}`);
    for(const m of text.matchAll(/json_(?:extract|type|each|tree)\(\s*(?:\w+\.)?(?:data|input|output)\s*,\s*'\$([^']*)'/g))
      keys.add(m[1].replace(/\[\d+\]/g,'').split('.').filter(Boolean).at(-1)!);
  }
  assert.deepEqual(direct,[]);
  // A select of a content column also selects refs, which the resolver needs;
  // a column only json_extract reads under its alias is SQL inspection.
  const unresolvable:string[]=[];
  for(const {file,text} of sources()){
    if(exempt.has(file))continue;
    for(const m of text.matchAll(/SELECT\s((?:(?!SELECT\s)[\s\S])*?)\sFROM\s+(?:records|events|receipts)\b/g)){
      let list=m[1];for(let i=0;i<5;i++)list=list.replace(/\w+\([^()]*\)/g,'f');
      const columns=list.split(',').map(c=>c.trim());
      const bare=columns.filter(c=>/^(?:\w+\.)?(?:data|input|output)(?:\s+AS\s+(\w+))?$/i.test(c))
        .filter(c=>{const alias=/\s+AS\s+(\w+)$/i.exec(c)?.[1];return !alias||!text.includes(`json_extract(${alias},`);});
      if(bare.length&&!columns.some(c=>/\brefs\b/.test(c)||/^(?:\w+\.)?\*$/.test(c)))unresolvable.push(`${file}: SELECT ${m[1].slice(0,80)}`);
    }
  }
  assert.deepEqual(unresolvable,[]);
  // A key SQL reads must stay inline at any length; one SQL no longer reads should not.
  assert.deepEqual([...keys].sort(),[...sqlKeys].sort());
});

test('a stored text is addressed by the SHA-256 of its exact UTF-8, as digest() and the v0.3 presentation digest',()=>{
  const s=new Store(':memory:');try{
    const text=long('Fictional naïve café ☕');
    assert.equal(s.transaction(()=>storeText(s.db,text)),addressOf(text));
    assert.equal(Buffer.from(s.db.prepare('SELECT hash FROM content').get()!.hash as Uint8Array).toString('hex'),addressOf(text));
  }finally{s.close();}
});
