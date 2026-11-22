/** Inert successful structural histories emitted by unchanged v0.3.25 APIs. */
import {readFileSync} from 'node:fs';
import type {DraftFixture} from './v0325-drafts-fixture.ts';
export {restoreV0325DraftFixture as restoreV0325CompletionFixture,draftReleasedCommit as completionReleasedCommit} from './v0325-drafts-fixture.ts';
export interface CompletionFixture extends Omit<DraftFixture,'scenario'|'producer'> {
 producer:DraftFixture['producer']&{baseDriver:{name:string;digest:string}};
 scenario:DraftFixture['scenario']&{variant:string;reader:any;delivery:string;packing:string;lifetimes:any[];commissions:any[];managerCycles:any[];automaticResults:any[];messages:any[];laterGrowth?:any;baseVariant:string;baseDigest:string;baseTrajectoryDigest:string;baseExecution:{composed:boolean;digest:string}};
}
export const completionVariants=["automatic-before", "automatic-after-dispatch", "automatic-after-start", "automatic-handoff", "automatic-repeat", "automatic-mixed", "automatic-later-growth", "automatic-manager", "automatic-published-handoff", "owner-basic", "owner-handoff", "owner-checks", "owner-duplicate"] as const;
export const completionFixtures=Object.fromEntries(completionVariants.map(v=>[v,JSON.parse(readFileSync(new URL(`./fixtures/v0325-structural-completion/${v}.json`,import.meta.url),'utf8'))])) as Record<typeof completionVariants[number],CompletionFixture>;
