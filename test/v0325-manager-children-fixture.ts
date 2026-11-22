/** Inert manager-child histories emitted by unchanged v0.3.25 APIs. */
import {readFileSync} from 'node:fs';
import type {DraftFixture} from './v0325-drafts-fixture.ts';
export {restoreV0325DraftFixture as restoreV0325ManagerChildrenFixture,draftReleasedCommit as managerChildrenReleasedCommit} from './v0325-drafts-fixture.ts';
export interface ManagerChildrenFixture extends Omit<DraftFixture,'scenario'|'producer'> {
 producer:DraftFixture['producer']&{baseDriver:{name:string;digest:string}};
 scenario:DraftFixture['scenario']&{variant:string;reader:any;delivery:string;packing:string;lifetimes:any[];commissions:any[];managerCycles:any[];childResults:any[];automaticResults:any[];messages:any[];refusals:any[];diagnostic:boolean;baseVariant:string;baseDigest:string;baseTrajectoryDigest:string;baseExecution:{composed:boolean;digest:string}};
}
export const managerChildrenVariants=['no-write','published','child-handoff','manager-handoff','pending-at-handoff','published-handoff','two-children','explicit-target','required-read','inspection-repeat','inspection-full','fixed-clock','concurrent-children','child-during-parent-handoff','approved-review-handoff'] as const;
export const managerChildrenDiagnostics=['unread-result','unfinished-child'] as const;
export const managerChildrenFixtures=Object.fromEntries([...managerChildrenVariants,...managerChildrenDiagnostics].map(v=>[v,JSON.parse(readFileSync(new URL(`./fixtures/v0325-manager-children/${v}.json`,import.meta.url),'utf8'))])) as Record<typeof managerChildrenVariants[number]|typeof managerChildrenDiagnostics[number],ManagerChildrenFixture>;
