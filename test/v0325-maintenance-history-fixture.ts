/** Inert histories generated solely by the unchanged released producer. */
import {readFileSync} from 'node:fs';
import type {DraftFixture} from './v0325-drafts-fixture.ts';
export {restoreV0325DraftFixture as restoreV0325MaintenanceFixture,draftReleasedCommit as maintenanceReleasedCommit} from './v0325-drafts-fixture.ts';
type Context={session:string;token:string;entry:string;required:string[]};
export interface MaintenanceFixture extends Omit<DraftFixture,'scenario'> {
 scenario:DraftFixture['scenario']&{
  reader:Context;delivery:string;packing:string;reference?:string;pendingGrowth?:any;lifetimes:any[];laterGrowth?:any;
  expectedRefusals:{operation:string;code:string;message:string}[];automaticResults:any[];
 };
}
export const maintenanceVariants=['post-completion-growth','repeat-two','repeat-seven','fixed-clock','window-inclusive','window-excluded','shrink-before-dispatch','growth-before-dispatch','growth-after-dispatch','finish-growth-repair','two-targets','skip-protected','append-before-dispatch','append-after-dispatch','bounded-warning','structural-warning'] as const;
export const maintenanceDiagnosticVariants=['pending-first','pending-second'] as const;
export const maintenanceFixtures=Object.fromEntries(maintenanceVariants.map(v=>[v,JSON.parse(readFileSync(new URL(`./fixtures/v0325-maintenance-history/${v}.json`,import.meta.url),'utf8'))])) as Record<typeof maintenanceVariants[number],MaintenanceFixture>;

export const maintenanceDiagnosticFixtures=Object.fromEntries(maintenanceDiagnosticVariants.map(v=>[v,JSON.parse(readFileSync(new URL(`./fixtures/v0325-maintenance-history/${v}.json`,import.meta.url),'utf8'))])) as Record<typeof maintenanceDiagnosticVariants[number],MaintenanceFixture>;
