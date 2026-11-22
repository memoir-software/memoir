/** Ordinary engine fixture: one real native unit, no listener, worker or provider.
 * Process fixtures add their explicit host state outside this directory. */
import {mkdtempSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createUnitInstallation} from '../src/unit-creation.ts';
import type {SystemPage} from '../src/system.ts';
import {fixtureTeaching} from './fixture-teaching.ts';
import {prepare} from './preparation.ts';

export {prepare,fixtureTeaching};
export function setupUnit(now?:()=>string,options:{systemPages?:SystemPage[];title?:string;funds?:number}={}) {
  const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-native-test-'))),directory=join(root,'unit');
  const {engine:e,unit}=createUnitInstallation(directory,options.title??'Workshop','found',null,{now,systemPages:options.systemPages??fixtureTeaching});
  const owner=e.createCredential(unit.memoir,'Owner','owner');
  e.fund(unit.memoir,options.funds??100000,'fund');
  const s=e.contexts.open(owner.token,'reader');prepare(e,s.token,s.entry);
  const m={memoir:unit.memoir,index:unit.ordinary.root,editor:unit.editor.scope};
  return {e,unit,m,a:owner,owner,s,root,directory,dir:directory,path:join(directory,'unit.sqlite')};
}
