/** Authentic released correction histories; no candidate code creates these rows. */
import {readFileSync} from 'node:fs';
import type {DraftFixture} from './v0325-drafts-fixture.ts';
export {restoreV0325DraftFixture as restoreV0325CorrectionsFixture,draftReleasedCommit as correctionsReleasedCommit} from './v0325-drafts-fixture.ts';
type Context={session:string;token:string;entry:string;required?:string[]};
export interface CorrectionsFixture extends Omit<DraftFixture,'scenario'> {
 scenario:DraftFixture['scenario']&{
  reader:Context;delivery:string;packing:string;reference:string;gate:string;newPage?:string;
  readChecks:{page:string;result:any}[];pendingMessages:any[];
  own:Context;input:any;queued:{launch:string};launch:{task:string};structural:Context;
  assignmentSource:string;reviewer:Context;
  reviews:{token:string;reviewers:string[];candidate:any[];[key:string]:any}[];
  packets:any[];verdicts:any[];expectedRefusals:{operation:string;code:string;message:string}[];
  writerPlans:string[];writerChecks:{original:string;preservation:string;connections:string}[];
  publication:{publication:string};
 };
}
export const correctionsVariants=['changed-candidate','unchanged-candidate','repeated-corrections','partial-reading','plan-checks','new-page','changed-preparation','repeated-stage','post-rejection-read','post-review-plan-checks','post-publication-plan','approval-settlement','rewritten-new-page'] as const;
export const correctionsFixtures=Object.fromEntries(correctionsVariants.map(v=>[v,JSON.parse(readFileSync(new URL(`./fixtures/v0325-corrections/${v}.json`,import.meta.url),'utf8'))])) as Record<typeof correctionsVariants[number],CorrectionsFixture>;
