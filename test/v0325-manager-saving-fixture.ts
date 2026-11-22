/** Source-bound inert private-saving history; restoration executes no Engine. */
import {readFileSync} from 'node:fs';
export {restoreV0325DraftFixture as restoreV0325ManagerSavingFixture,draftReleasedCommit as managerSavingReleasedCommit} from './v0325-drafts-fixture.ts';
export const managerSavingFixtures:Record<string,any>=Object.fromEntries(['two-saves','nonmonotone-clock','unsent','unfinished','unread'].map(name=>[name,JSON.parse(readFileSync(new URL(`./fixtures/v0325-manager-saving/${name}.json`,import.meta.url),'utf8'))]));
