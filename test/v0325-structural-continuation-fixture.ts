/** Authentic released correction histories; no candidate code creates these rows. */
import {readFileSync} from 'node:fs';
import type {DraftFixture} from './v0325-drafts-fixture.ts';
export {restoreV0325DraftFixture as restoreV0325ContinuationFixture,draftReleasedCommit as continuationReleasedCommit} from './v0325-drafts-fixture.ts';
type Context={session:string;token:string;entry:string;required?:string[]};
export interface ContinuationFixture extends Omit<DraftFixture,'scenario'> {
 scenario:DraftFixture['scenario']&{
  reader:Context;delivery:string;packing:string;reference:string;gate:string;newPage?:string;
  readChecks:{page:string;result:any}[];pendingMessages:any[];
  own:Context;input:any;queued:{launch:string};launch:{task:string};structural:Context;
  assignmentSource?:string;reviewer:Context;
  writerSessions:Context[];reviewerSessions:Context[];writerHandoffs:{session:string;result:any}[];reviewerHandoffs:{session:string;result:any}[];automaticResults:any[];automaticChildren?:string[];
  reviews:{token:string;reviewers:string[];candidate:any[];[key:string]:any}[];
  packets:any[];verdicts:any[];expectedRefusals:{operation:string;code:string;message:string}[];
  writerPlans:string[];writerChecks:{original:string;preservation:string;connections:string}[];
  publication:{publication:string};
 };
}
export const continuationVariants=['writer-before-draft', 'writer-after-draft', 'writer-after-review', 'writer-after-approval', 'writer-after-publication', 'reviewer-before-packet', 'reviewer-partial-reading', 'reviewer-complete-reading', 'reviewer-waiting-revision', 'reviewer-after-verdict', 'combined-corrections', 'repeated-continuations', 'new-page-continuation', 'changed-preparation-continuation', 'reviewer-resumed-correction', 'automatic-split-continuation'] as const;
export const continuationFixtures=Object.fromEntries(continuationVariants.map(v=>[v,JSON.parse(readFileSync(new URL(`./fixtures/v0325-structural-continuation/${v}.json`,import.meta.url),'utf8'))])) as Record<typeof continuationVariants[number],ContinuationFixture>;
