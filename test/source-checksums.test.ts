import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {Engine} from '../src/engine/core.ts';
import {MemoryBridge} from '../src/memory-bridge.ts';
import {setup,prepare,worker,workshopMarkdown} from './helpers.ts';

const content='  Fictional café — e\u0301, 漢字, 🧪, ✈️, 𝄞; C:\\notes\\file\r\nTrailing spaces  \r\n\r\n\n\n';
function localChecksum(path:string){
 const hash=spawnSync('shasum',['-a','256',path],{encoding:'utf8'});
 assert.equal(hash.status,0,hash.stderr);
 const bytes=spawnSync('wc',['-c',path],{encoding:'utf8'});
 assert.equal(bytes.status,0,bytes.stderr);
 return {contentSha256:hash.stdout.split(/\s/)[0],contentUtf8Bytes:Number(bytes.stdout.trim().split(/\s/)[0])};
}
function metadata(result:any){return {contentSha256:result.contentSha256,contentUtf8Bytes:result.contentUtf8Bytes};}

function publishSource(e:Engine,m:{memoir:string;index:string},batch:string){
 const source=e.store.get(batch)!.data.sources[0] as string,w=worker(e,m.memoir,batch);
 e.batches.read(w.token);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
 e.draft(w.token,m.index,workshopMarkdown('Index',`The fictional source retains its submitted bytes.[^record]\n\n[^record]: ${source}`),crypto.randomUUID());
 e.publish(w.token,e.review(w.token,'Retain the fictional evidence','Check its original bytes.',[source],crypto.randomUUID()).token,crypto.randomUUID());
 e.batches.confirm(w.token,{item:1,result:'saved',pages:['index']},crypto.randomUUID());
 e.tasks.finish(w.token,'success','Saved the evidence.',crypto.randomUUID());return source;
}

test('source checksums match independent UTF-8 file tools without trimming or normalization',()=>{
 const {e,s,m,dir}=setup();try{
  prepare(e,s.token,m.index);
  const file=join(dir,'fictional.txt');writeFileSync(file,content,'utf8');const expected=localChecksum(file);
  assert.deepEqual(e.unsent.source(s.token,m.memoir,{title:'Fictional Unicode source',content},'once'),{source:1});
  assert.deepEqual(e.unsent.source(s.token,m.memoir,{title:'Fictional Unicode source',content},'once'),{source:1});
  assert.throws(()=>e.unsent.source(s.token,m.memoir,{title:'Fictional Unicode source',content:content+'\n'},'once'),/operation_key_reused/);
  assert.throws(()=>e.unsent.source(s.token,m.memoir,{title:'Empty',content:' \r\n'},'empty'),/text_required/);
  e.unsent.add(s.token,m.memoir,{kind:'report',text:'Retain the supplied fictional source.'},'item');
  const batch=e.unsent.send(s.token,m.memoir,'send').batches[0].batch,admitted=publishSource(e,m,batch);
  const read=e.sourceRead(s.token,admitted);assert.equal(read.content,content);assert.deepEqual(metadata(read),expected);assert.ok(expected.contentUtf8Bytes>content.length);
  assert.equal(e.store.get(admitted)!.data.contentSha256,undefined);
  assert.equal(e.store.list('source').length,1);assert.equal(e.store.list('report-source',{parent:batch}).length,1);
  const modified=e.sourceRead(s.token,e.admitSource(m.memoir,e.session(s.token).actor,'Distinct trailing newline',content+'\n'));
  assert.notEqual(modified.contentSha256,read.contentSha256);assert.equal(modified.contentUtf8Bytes,read.contentUtf8Bytes+1);
 }finally{e.close();}
});

test('retained sources gain checksum metadata on read after reopen, without being rewritten',()=>{
 const {e,s,m,path}=setup();
 prepare(e,s.token,m.index);
 const admitted=e.admitSource(m.memoir,e.session(s.token).actor,'Old fictional source',content),expected=e.sourceRead(s.token,admitted).contentSha256;
 const original=e.store.get(admitted);e.close();const reopened=new Engine(path,undefined,{unit:e.store.unit});
 try{
  assert.deepEqual(reopened.store.get(admitted),original);
  assert.equal(reopened.sourceRead(s.token,admitted).contentSha256,expected);
  assert.equal(reopened.sourceRead(s.token,admitted).content,content);
  assert.equal(reopened.store.list('source').length,1);
 }finally{reopened.close();}
});

test('local bridge exposes checksum fields and denies foreign metadata exactly like unknown sources',()=>{
 const {e,m,a,dir}=setup();try{
  const b=new MemoryBridge(e,a.token);
  const call=(name:string,args:any,key=crypto.randomUUID())=>b.call(name,{memoir:'memoir',...args},'checksum',key);
  const decode=(r:any)=>JSON.parse(r.content[0].text.split('\n')[0]);
  call('read',{memoir:'system',page:'index'});call('read',{memoir:'system',page:'external'});call('read',{page:'index'});
  assert.deepEqual(decode(call('source',{title:'Fictional bridged source',excerpt:content})),{source:1});
  assert.deepEqual(decode(call('contribute',{text:'Retain the bridged fictional source.',sources:[1]})),{item:1,sources:[1]});
  const sent=decode(call('send',{})),admitted=publishSource(e,m,sent.batches[0].batch);
  const file=join(dir,'bridged.txt');writeFileSync(file,content,'utf8');
  const read=decode(call('source_read',{source:admitted}));assert.equal(read.content,content);assert.deepEqual(metadata(read),localChecksum(file));
  assert.match(b.list().find(t=>t.name==='source_read')!.description,/contentSha256/);
  const independent=setup(),other=independent.m;
  const source=independent.e.admitSource(other.memoir,'fictional-actor','Private fictional content','Do not disclose.');independent.e.close();
  const denied=call('source_read',{source}),unknown=call('source_read',{source:'s_unknown'});
  assert.deepEqual(denied,unknown);assert.equal(decode(denied).error,'unavailable');
  assert.equal(JSON.stringify(denied).includes('contentSha256'),false);
  const privateTitle='PRIVATE-CHECKSUM-TITLE',privateContent='PRIVATE-CHECKSUM-CONTENT';
  const privateSource=e.admitSource(m.editor,'fictional-editor',privateTitle,privateContent);
  assert.equal(e.store.get(privateSource)!.memoir,m.editor,'This source exists locally in the restricted audience.');
  const privateName=e.contexts.hostEditorMemoryNames(b.hostReader('checksum').token,'memoir').find(x=>x.memoir===m.editor)!.name;
  assert.equal(decode(call('source_read',{memoir:privateName,source:privateSource})).content,privateContent,'The owner can read its private source when selecting that audience.');
  const ordinary=new MemoryBridge(e,e.createCredential(m.memoir,'Ordinary checksum reader').token);
  const ordinaryCall=(name:string,args:any)=>ordinary.call(name,{memoir:'memoir',...args},'ordinary-checksum',crypto.randomUUID());
  ordinaryCall('read',{memoir:'system',page:'index'});ordinaryCall('read',{memoir:'system',page:'external'});ordinaryCall('read',{page:'index'});
  assert.deepEqual(metadata(decode(ordinaryCall('source_read',{source:admitted}))),localChecksum(file),'The ordinary reader is prepared and can inspect admitted public evidence.');
  const privateDenied=ordinaryCall('source_read',{source:privateSource});assert.deepEqual(privateDenied,ordinaryCall('source_read',{source:'s_unknown'}));
  for(const canary of [privateTitle,privateContent,privateSource,'contentSha256','contentUtf8Bytes'])assert.equal(JSON.stringify(privateDenied).includes(canary),false);
  // The bridge refuses a source outside the selected memoir before sourceRead.
  // Check the engine's actual permission boundary separately, with the same reader.
  const ordinaryToken=ordinary.hostReader('ordinary-checksum').token;
  assert.equal(e.sourceRead(ordinaryToken,admitted).content,content);
  const refusal=(source:string)=>{try{e.sourceRead(ordinaryToken,source);assert.fail('Restricted source was exposed.');}catch(error){assert.equal((error as any).code,'unavailable');return String(error);}};
  assert.equal(refusal(privateSource),refusal('s_unknown'));
  assert.equal(decode(call('source',{memoir:'Other fictional memoir',title:'Wrong destination',excerpt:content})).error,'memoir_unavailable');
 }finally{e.close();}
});
