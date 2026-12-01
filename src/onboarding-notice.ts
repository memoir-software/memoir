/** The owner's startup points to progressive onboarding while the memoir is
 * young. It derives from the memoir's creation time alone: no stored progress,
 * so a memoir created before this field existed shows nothing. */
import type {Store} from './store.ts';

export const onboardingDays=30;
export function onboardingNotice(store:Store,memoir:string,now:string){
  const created=store.get(memoir)?.data.created;
  if(typeof created!=='string')return undefined;
  const start=Date.parse(created),end=start+onboardingDays*86400000,at=Date.parse(now);
  if(!Number.isFinite(start)||!Number.isFinite(at)||at>=end)return undefined;
  return `This memoir is new. Until ${new Date(end).toISOString().slice(0,10)}, when you have helped with the owner's request, read → [[system:onboarding]] and offer the one next step there that best fits what this session showed, in a sentence or two. Offer at most one step per session.`;
}
