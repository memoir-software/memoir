/** Explicit fictional editorial work for tests whose subject is publication,
 * history or recovery, rather than trigger production. The ordinary editor
 * launcher claims a rules-maintenance condition in the selected native tree.
 * There is no commissioned writer, child hierarchy or alternate publication. */
import {randomUUID} from 'node:crypto';
import {row} from '../src/store.ts';
import type {Engine} from '../src/engine/core.ts';

export function fixtureEditor(e:Engine,memoir:string,assignment='Inspect the fictional editorial scope.',required:string[]=[],key=randomUUID()) {
  const page=e.memoir(memoir).data.index as string,trigger=`fixture-editor:${key}`;
  e.store.put(row('maintenance',trigger,memoir,{page,reason:'rules',fingerprint:key},'',page,'pending'));
  const result=e.editor.launch(e.budgetMemoir(memoir),{trigger,required},key);
  if(!result.task)throw new Error(`Fictional editor was not admitted: ${result.status}`);
  const task=e.store.get(result.task)!;task.data.assignment=assignment;e.store.put(task);
  return {...result,task:result.task};
}
