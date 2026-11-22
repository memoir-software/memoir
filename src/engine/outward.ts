/** Refuse identifiable local private references before outward admission.
 * This is not semantic privacy checking: names, paraphrases and unknown IDs
 * remain the sender's responsibility. Original text is never sanitized. */
import {fail,MemoirError,type RecordRow} from '../store.ts';
import {resolveHandle} from '../handles.ts';
import type {Engine,Context,Task} from './core.ts';

export function checkOutwardReferences(e:Engine,s:RecordRow<Context>,memoir:string,texts:string[]) {
  if(e.memoir(memoir).data.kind!=='ordinary')return;
  const refs=new Set(texts.flatMap(text=>text.match(/(?<![\w:/-])(?:[a-z]-[a-z0-9]{6}|[a-z]+_(?:[a-f0-9]{64}|[a-f0-9]{32})|[a-f0-9]{64})\b/g)??[]));
  const privateScope=(scope:string)=>e.store.get(scope)?.data.kind==='editor';
  let privateVersions:Set<string>|undefined;
  const knownPrivateVersion=(version:string)=>{
    if(!privateVersions){
      // Only this context and its task's retained reading, never all history.
      const sessions=s.data.task?e.store.list('session',{parent:s.data.task}).map(r=>r.id):[s.id];
      privateVersions=new Set();
      const credits=e.store.db.prepare('SELECT page,revision FROM credits WHERE session=?');
      for(const session of sessions)for(const credit of credits.all(session)){
        const page=e.store.get(String(credit.page));
        if(page&&privateScope(page.memoir))privateVersions.add(String(credit.revision));
      }
    }
    return privateVersions.has(version);
  };
  for(const ref of refs){
    const target=resolveHandle(e.store,ref) as string,r=e.store.get(target);
    // Never turn a guessed ID into a private-record existence oracle.
    let privateRecord=!!r&&privateScope(r.memoir)&&e.allowed(s,r.memoir);
    if(r?.kind==='task'&&r.data.role==='editor'){
      try{e.tasks.inspectionAccess(s,r as RecordRow<Task>);privateRecord=true;}
      catch(error){if(!(error instanceof MemoirError)||error.code!=='unavailable')throw error;}
    }
    if(privateRecord||/^[a-f0-9]{64}$/.test(target)&&knownPrivateVersion(target))
      fail('private_reference',{message:'Nothing was admitted: this material references private editorial records. Supply only content and references suitable for the destination’s readers. Keep private reasoning in editor memory or task working state; no text was rewritten.'});
  }
}
