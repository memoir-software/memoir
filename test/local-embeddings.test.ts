import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {LocalEmbeddings,modelFiles} from '../src/local-embeddings.ts';

test('late IPC from a stopped child cannot resolve the next input with a stale vector',async()=>{
 // These deliberately invalid model files only satisfy local artifact hashing.
 // Deliver IPC events explicitly before model loading; no network or real inference.
 const directory=mkdtempSync(join(tmpdir(),'memoir-embedding-race-'));
 mkdirSync(join(directory,'onnx'));
 for(const name of modelFiles)writeFileSync(join(directory,name),'{}');
 const provider=new LocalEmbeddings({provider:'local-jina-v2-small-en',modelDirectory:directory});
 try {
  const first=provider.embed('First fictional input').catch(error=>error.message);
  const second=provider.embed('Second fictional input');
  await Promise.resolve();
  const oldChild=(provider as any).child;
  (provider as any).stop();
  assert.equal(await first,'search_unavailable');
  await new Promise(resolve=>setImmediate(resolve));
  const currentChild=(provider as any).child;
  assert.notEqual(currentChild,oldChild);
  const firstVector=Array.from({length:512},(_,i)=>i===0?1:0);
  const secondVector=Array.from({length:512},(_,i)=>i===1?1:0);
  oldChild.emit('message',{tokens:7,vector:firstVector});
  currentChild.emit('message',{tokens:9,vector:secondVector});
  assert.deepEqual(await second,{tokens:9,vector:secondVector});
 }finally{provider.close();rmSync(directory,{recursive:true,force:true});}
});
