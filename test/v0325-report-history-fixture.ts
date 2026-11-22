/** Immutable released report histories; restoration never runs the candidate. */
import {readFileSync} from 'node:fs';
import {restoreV0325DraftFixture,type DraftCycle,type DraftFixture} from './v0325-drafts-fixture.ts';
export {draftReleasedCommit as reportReleasedCommit} from './v0325-drafts-fixture.ts';
export interface ReportCycle extends Omit<DraftCycle,'confirmations'|'source'> {
 kind:'report'|'report';source?:string;sources:string[];
 confirmations:{session:string;input:{item:number;result:string;pages?:string[];reason?:string;unsupported?:string[];outcome?:{disposition:'handled'|'attention';text:string}};result:{item:number;result:string;unconfirmed:number[];managerNotBefore?:string|null}}[];
}
export interface ReportFixture extends Omit<DraftFixture,'scenario'> {
 scenario:Omit<DraftFixture['scenario'],'cycles'>&{cycles:ReportCycle[];report:ReportCycle;sharedMemory?:ReportCycle;reader:DraftFixture['scenario']['outside'];secondPage?:string;pendingOutcomes:any[]};
}
export const reportVariants=['changed-handled','unchanged-handled','unchanged-attention','changed-attention','mixed-items','reconfirmed','reconfirmed-fixed-clock','handoff-draft','handoff-published','publication-cycles','rebase','shared-send-source','unchanged-unable','outcome-matching'] as const;
export const reportFixtures=Object.fromEntries(reportVariants.map(v=>[v,JSON.parse(readFileSync(new URL(`./fixtures/v0325-report-history/${v}.json`,import.meta.url),'utf8'))])) as Record<typeof reportVariants[number],ReportFixture>;
export function restoreV0325ReportFixture(path:string,f=reportFixtures['changed-handled']){
 restoreV0325DraftFixture(path,f as unknown as DraftFixture);return structuredClone(f.scenario);
}
