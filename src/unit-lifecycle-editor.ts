/** Explicit recipient-side delivery. Routing commits first; the existing local
 * effect receipt makes a crash before delivery acknowledgment safe to repeat. */
import type {Engine} from './engine/core.ts';
import {deliver} from './engine/messages.ts';
import {reservedReadingNames} from './reading-access.ts';
import {fail} from './store.ts';
import {pendingUnitLifecycleConcerns,acknowledgeUnitLifecycleConcern} from './unit-lifecycle.ts';
export function deliverUnitLifecycleConcerns(path:string,engine:Engine){
  const recipient=engine.store.unit?.memoir;if(!recipient)fail('unit_required');
  return pendingUnitLifecycleConcerns(path,recipient).map(concern=>{
    const result=engine.store.effect('unit-lifecycle',concern.key,concern,()=>{
      const labels=[...reservedReadingNames(engine.store,recipient)].filter(([,target])=>target===concern.source).map(([name])=>name).sort().slice(0,8);
      const subject=labels.length?`the connected memoir formerly known here as ${labels.map(name=>JSON.stringify(name)).join(', ')}`:'a connected memoir for which this memoir retains no local reading label';
      return {message:deliver(engine,{
      memoir:recipient,recipient:`editor:${recipient}`,sender:'unit-lifecycle',kind:'lifecycle',
      text:`Authenticated lifecycle evidence confirms that ${subject} was permanently deleted. Review its current doors and recommendations through ordinary scribe work. Preserve useful prose, meaning, historical records and this memoir's independently retained evidence; do not erase every mention of the source.`,
      fields:{replyRequired:true,lifecycle:concern.notice},
    })};});
    acknowledgeUnitLifecycleConcern(path,concern,result.message);
    return {source:concern.source,recipient,message:result.message};
  });
}
