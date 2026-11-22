/** Raw historical input. No operational Engine, credential mutation or founding.
 * Positive records are exact released rows; callers label deliberate mutations. */
import {mkdtempSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.ts';
import {restoreV0325Fixture} from './v0325-fixture.ts';
import type {LegacyUnitMapping} from '../src/legacy-unit-conversion.ts';

export function reviewedReleasedMemory(scenario:ReturnType<typeof restoreV0325Fixture>):LegacyUnitMapping {
  return {
    format:'memoir-memory-import-1',memoir:scenario.memoir.memoir,
    reviewedBy:'Fictional storage reviewer',reviewedAt:scenario.at,
    rationale:'Retain ordinary and editor memory and exact source material.',
    history:{mode:'preserve',rationale:'The released fictional page history maps reliably.'},
    guidanceDisposition:'The old generic guidance stays in the protected original. Use current fixed teaching.',
    companions:[],owner:{name:'New fictional owner',endpoint:'http://127.0.0.1:4321/v1/commands'},
  };
}
export function releasedStorage(){
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'memoir-released-storage-'))),path=join(dir,'source.sqlite');
  const scenario=restoreV0325Fixture(path),store=new Store(path);
  return {dir,path,store,...scenario,m:scenario.memoir};
}
