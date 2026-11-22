/** Authentic released local-navigation inputs, never created by candidate code. */
import {readFileSync} from 'node:fs';
import type {DraftFixture,DraftCycle} from './v0325-drafts-fixture.ts';
export {restoreV0325DraftFixture as restoreV0325NavigationFixture,draftReleasedCommit as navigationReleasedCommit} from './v0325-drafts-fixture.ts';
export interface NavigationFixture extends Omit<DraftFixture,'scenario'> {
 scenario:Omit<DraftFixture['scenario'],'cycles'>&{
  reader:{session:string;token:string;entry:string};delivery:string;packing:string;reference:string;gate:string;
  cycles:(DraftCycle&{expectedRefusals?:{code:string;message:string}[]})[];
  readChecks:{page:string;result:any}[];pendingMessages:any[];commissions:NonNullable<NavigationFixture['scenario']['commission']>[];
  commission?:{own:{session:string;token:string;entry:string};input:any;queued:{launch:string};duplicate:any;duplicateContext?:{session:string;token:string;entry:string};launch:{task:string};
   structural:{session:string;token:string;entry:string};assignmentSource:string;review:{token:string;reviewers:string[]};
   reviewer:{session:string;token:string;entry:string};reviewerReuse:any[];writerBranchRead?:any;verdict:any;publication:{publication:string}};
 };
}
export const navigationVariants=['sibling-door','ancestor-doors','self-door','repeated-doors','canonical-door','requirement','requirement-chain','handoff','dependency-change','rebase','discard','remove-navigation','named-requirement-write','removed-requirement','reordered-requirements','duplicate-context','reviewer-reuse','writer-branch-read'] as const;
export const navigationFixtures=Object.fromEntries(navigationVariants.map(v=>[v,JSON.parse(readFileSync(new URL(`./fixtures/v0325-navigation/${v}.json`,import.meta.url),'utf8'))])) as Record<typeof navigationVariants[number],NavigationFixture>;
