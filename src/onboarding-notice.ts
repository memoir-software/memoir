/** The owner's startup points to progressive onboarding until the owner says
 * they do not need it. That choice is one field on the ordinary memoir's
 * record: absent means the offers are on, so every memoir starts with them
 * and no progress is stored. Only the designated owner's connection carries
 * the line or the command; nothing here is for another account or for
 * Memoir's internal AIs. */
import type {Engine} from './engine/core.ts';
import type {Store} from './store.ts';
import {fail} from './store.ts';

export const onboardingChoices=['on','off'] as const;
export type OnboardingOffers=typeof onboardingChoices[number];
/** Startup's one line for the owner while the offers are on; `name` is the
 * name this connection gives the memoir, as the command takes it. */
export function onboardingNotice(store:Store,memoir:string,name:string){
  const record=store.get(memoir);
  if(record?.kind!=='memoir'||record.data.kind!=='ordinary'||record.data.onboardingOffers===false)return undefined;
  return `Onboarding: in a conversation with the owner, read → [[system:onboarding]] and end your first reply, and only that one, with a sentence or two offering the one next step there that best fits, saying they can tell you to stop these offers. When they do, call onboarding({memoir:${JSON.stringify(name)},offers:"off"}).`;
}
/** The owner's choice, set by the owner's own account. Repeating a choice
 * changes nothing and records nothing. */
export function setOnboardingOffers(engine:Engine,account:string,memoir:string,offers:OnboardingOffers){
  return engine.store.transaction(()=>{
    const record=engine.memoir(memoir);
    if(record.data.kind!=='ordinary'||engine.designatedOwner(memoir).id!==account)fail('owner_required');
    const now:OnboardingOffers=record.data.onboardingOffers===false?'off':'on';
    if(now!==offers){
      if(offers==='off')record.data.onboardingOffers=false;else delete record.data.onboardingOffers;
      engine.store.put(record);
      engine.event(memoir,account,'memoir',memoir,'onboarding_offers',{offers});
    }
    return {offers,message:offers==='off'
      ?'Onboarding offers are off for this memoir: startup no longer asks for them. The pages stay readable, and offers:"on" brings the line back.'
      :'Onboarding offers are on for this memoir: the owner\'s startup asks for one fitting step, in the first reply of a conversation with the owner.'};
  });
}
