import type {Engine} from '../src/engine/core.ts';

export function prepare(e:Engine,token:string,page:string) {
  for(const p of e.preparationStatus(token,page)) if(!p.delivered) {
    const out=e.read(token,p.id);if(out.status!=='delivered')throw new Error(`Withheld ${p.id}`);
  }
  // Preserve the fixed instruction for private editor-memory fixtures.
  // Ordinary task requirements and companion edit paths are prepared explicitly.
  const s=e.session(token,false);
  if(page===s.data.entry&&s.data.task)for(const required of e.store.get(s.data.task)!.data.required as string[])
    if(required==='sys_editor-memory-writing')prepare(e,token,required);
}
