/** Explicit host operation: install pinned public model artifacts; never accepts memory text. */
import {mkdirSync,writeFileSync} from 'node:fs';
import {isAbsolute,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {modelFiles,modelRevision} from './local-embeddings.ts';
const hashes=['7472dfdbfafa39df639cc5e8a23a15f2bd7d26adfde3eb2d6da3612435c39f8e','e9f999ac74497843ed9f4303246a8f43d9f100ee8aab8e133667903f447ceb48','63d41f24b6076d8f189a9f6e7017655a8596f4f536a06bac5cc4da2c79f2b49d','70eff78f8bf60e10edfeab16a87eaf63a7e4f658aea21b456097224427c0caef'];
export async function installSearchModel(directory:string){
  if(!isAbsolute(directory))throw Error('Use an absolute, new model directory.');
  mkdirSync(directory,{mode:0o700});mkdirSync(join(directory,'onnx'),{mode:0o700});
  for(let i=0;i<modelFiles.length;i++){
    const file=modelFiles[i];
    const response=await fetch(`https://huggingface.co/Xenova/jina-embeddings-v2-small-en/resolve/${modelRevision}/${file}`,{signal:AbortSignal.timeout(120_000)});
    if(!response.ok)throw Error('Public model download failed; the partial directory remains for inspection. Use a fresh destination for another installation.');
    const bytes=Buffer.from(await response.arrayBuffer());
    if(createHash('sha256').update(bytes).digest('hex')!==hashes[i])throw Error('Model checksum mismatch; no model file installed for this response.');
    writeFileSync(join(directory,file),bytes,{mode:0o600,flag:'wx'});
  }
  return {provider:'local-jina-v2-small-en',modelDirectory:directory,maxTokens:2048};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{if(process.argv.length!==3)throw Error('Usage: node src/search-setup.ts NEW_ABSOLUTE_MODEL_DIRECTORY');console.log(JSON.stringify(await installSearchModel(process.argv[2]),null,2));}
  catch(error){console.error((error as Error).message);process.exitCode=1;}
}
