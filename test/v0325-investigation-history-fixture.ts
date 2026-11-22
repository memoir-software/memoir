/** Inert fictional investigative histories produced by unchanged v0.3.25 APIs. */
import {readFileSync} from 'node:fs';
import type {DraftFixture} from './v0325-drafts-fixture.ts';
export {restoreV0325DraftFixture as restoreV0325InvestigationFixture,draftReleasedCommit as investigationReleasedCommit} from './v0325-drafts-fixture.ts';
export interface InvestigationFixture extends Omit<DraftFixture,'scenario'|'producer'> {
 producer:DraftFixture['producer']&{baseDriver:{name:string;digest:string}};
 scenario:DraftFixture['scenario']&{
  baseVariant:string;baseDigest:string;baseTrajectoryDigest:string;baseExecution:{composed:boolean;digest:string};
  investigations:{tag:string;session:string;role:string;source?:string;operations:{operation:string;input:any;result:any}[];histories:{page:string;snapshot:string;seen:{page:string;result:any}[]}[]}[];
  managerCycles:any[];presentations:{session:string;memoir:string;raw:any;shown:any}[];reader:any;report?:any;commission?:any;commissions?:any[];delivery?:string;packing?:string;reference?:string;gate?:string;
 };
}
export const investigationVariants=['external-source','memory-parts','report-parts','report-partial','report-passages','manager-sources','manager-handoff','external-history','report-history','manager-history','history-ancestry','history-requires','structural-investigation','reviewer-investigation','shared-system-handles','external-revocation'] as const;
export const investigationFixtures=Object.fromEntries(investigationVariants.map(v=>[v,JSON.parse(readFileSync(new URL(`./fixtures/v0325-investigation-history/${v}.json`,import.meta.url),'utf8'))])) as Record<typeof investigationVariants[number],InvestigationFixture>;
