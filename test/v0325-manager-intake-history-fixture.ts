/** Inert, separately source-bound completed manager histories. */
import {readFileSync} from 'node:fs';
import type {DraftFixture} from './v0325-drafts-fixture.ts';
export {restoreV0325DraftFixture as restoreV0325ManagerIntakeFixture,draftReleasedCommit as managerIntakeReleasedCommit} from './v0325-drafts-fixture.ts';
export interface ManagerIntakeFixture extends Omit<DraftFixture,'scenario'|'producer'> {
 producer:DraftFixture['producer']&{baseDriver:{name:string;digest:string}};
 scenario:DraftFixture['scenario']&{
  baseVariant:string;baseDigest:string;baseTrajectoryDigest:string;managerCycles:any[];reportCycles:any[];
  messages:any[];automaticResults:any[];maintenance:any[];refusals:any[];reader:any;lifetimes?:any[];
 };
}
export const managerIntakeVariants=['attention','mixed','handled-volume','paged-inbox','late-arrival','two-cycles','handoff','fixed-clock','automatic-success','automatic-inspected','automatic-mixed','required-private','reread','owner-recipient','automatic-late-result'] as const;
export const managerIntakeFixtures=Object.fromEntries(managerIntakeVariants.map(v=>[v,JSON.parse(readFileSync(new URL(`./fixtures/v0325-manager-intake-history/${v}.json`,import.meta.url),'utf8'))])) as Record<typeof managerIntakeVariants[number],ManagerIntakeFixture>;

/** Authentic initial actor omitted its second batch part; it remains refused. */
export const managerIntakeDiagnosticFixtures={'partial-batch':JSON.parse(readFileSync(new URL('./fixtures/v0325-manager-intake-history/partial-batch.json',import.meta.url),'utf8'))} as Record<'partial-batch',ManagerIntakeFixture>;
