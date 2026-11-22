/** Scripted actors name pages and memoirs as every AI does, by name
 * (src/presentation.ts): a fixture's engine ID in a scripted argument, or in
 * scripted draft markdown, becomes the name the actor's memoir uses. */
import type {Engine} from '../src/engine/core.ts';
import type {Page} from '../src/pages.ts';

const ids=/\b[pm]_[0-9a-f]{32}\b/g;
export function scriptedNames(e:Engine,memoir:string,value:any,key=''):any {
  if(Array.isArray(value))return value.map(v=>scriptedNames(e,memoir,v,key));
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,scriptedNames(e,memoir,v,k)]));
  if(typeof value!=='string'||['text','content'].includes(key))return value;
  return value.replace(ids,id=>{
    if(id.startsWith('m_'))return e.memoirLabel(memoir,id);
    const record=e.store.get<Page>(id),p=record?.kind==='page'?record.data:e.store.list<Page>('draft',{parent:id}).at(-1)?.data;
    return !p?id:p.memoir===memoir?p.name:`${e.memoirLabel(memoir,p.memoir)}:${p.name}`;
  });
}
