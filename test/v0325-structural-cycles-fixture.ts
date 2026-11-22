/** Multi-publication structural histories produced only by unchanged v0.3.25. */
import {readFileSync} from 'node:fs';
import type {DraftFixture} from './v0325-drafts-fixture.ts';
export {restoreV0325DraftFixture as restoreV0325CycleFixture,draftReleasedCommit as cycleReleasedCommit} from './v0325-drafts-fixture.ts';
type Context={session:string;token:string;entry:string;required:string[]};
type Review={token:string;reviewers:string[];candidate:any[];[key:string]:any};
export interface CycleFixture extends Omit<DraftFixture,'scenario'> {
 scenario:DraftFixture['scenario']&{
  reader:Context;delivery:string;packing:string;reference:string;gate:string;newPage?:string;
  readChecks:{page:string;result:any}[];pendingMessages:any[];automaticResults:any[];automaticChildren:string[];
  own:Context;input:any;queued?:{launch:string};launch:{task:string};structural:Context;assignmentSource?:string;
  writerSessions:Context[];reviewerSessions:Context[];writerHandoffs:{session:string;result:any}[];reviewerHandoffs:{session:string;result:any}[];
  expectedRefusals:{operation:string;code:string;message:string}[];
  stages:{number:number;plan:string;checks:{original:string;preservation:string;connections:string};target:string;protection:any;writerSession:string;
   reviews:Review[];packets:any[];verdicts:any[];reviewerSessions:Context[];reviewerHandoffs:{session:string;result:any}[];
   drafts:{session:string;page:string|null;text:string;result:{page:string;revision:string}}[];
   publication:{publication:string;status:string;protectionReleased:number;protectionHeld:number;pageSizes:{page:string;prose:number}[]};publishedSession:string;publishedTarget:any;publishedState:any;
  }[];
 };
}
export const cycleVariants=['same-page','same-content','new-page-repeat-derived','disjoint-pages','new-page','writer-between-stages','later-publisher-context','corrections-each-stage','later-reviewer-handoff','three-stages','ordinary-between-stages','ordinary-after-stages','automatic-partial','automatic-handoff'] as const;
export const cycleFixtures=Object.fromEntries(cycleVariants.map(v=>[v,JSON.parse(readFileSync(new URL(`./fixtures/v0325-structural-cycles/${v}.json`,import.meta.url),'utf8'))])) as Record<typeof cycleVariants[number],CycleFixture>;
