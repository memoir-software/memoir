/** Authentic released concurrent-writing inputs. No candidate code creates these rows. */
import {readFileSync} from 'node:fs';
import type {DraftFixture,DraftCycle} from './v0325-drafts-fixture.ts';
export {restoreV0325DraftFixture as restoreV0325RebaseFixture,draftReleasedCommit as rebaseReleasedCommit} from './v0325-drafts-fixture.ts';
export interface RebaseFixture extends Omit<DraftFixture,'scenario'> {
 scenario:Omit<DraftFixture['scenario'],'cycles'>&{lateSibling?:{memoir:string;index:string};annex?:string;child?:string;rivalChild?:string;cycles:(DraftCycle&{expectedRefusals?:{code:string;message:string}[]})[]};
}
export const rebaseVariants=['simple','repeated','handoff','edit-after','write-after','discard','conflict-recovery','multipage','list-lines','unchanged-other','source-handles','child-links','late-founding','noop-after'] as const;
export const rebaseFixtures=Object.fromEntries(rebaseVariants.map(v=>[v,JSON.parse(readFileSync(new URL(`./fixtures/v0325-rebase-${v}.json`,import.meta.url),'utf8'))])) as Record<typeof rebaseVariants[number],RebaseFixture>;
