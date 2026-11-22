import {openUnitEngine} from '../src/unit-engine.ts';
import {dirname} from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { setup,sendReport } from './helpers.ts';
import { Engine } from '../src/engine/core.ts';
const exec=promisify(execFile);
test('two processes cannot claim one batch or double-allocate its task',async()=>{
 const {e,m,s,path,directory,hostPath}=setup();const request={request:sendReport(e,s.token,'Clarify this fictional scope.').batch};e.close();
 const child=fileURLToPath(new URL('./claim-child.ts',import.meta.url));
 const results=await Promise.all(['one','two'].map(key=>exec(process.execPath,[child,directory,hostPath,m.memoir,request.request,key])));
 const outcomes=results.map(r=>JSON.parse(r.stdout));assert.equal(outcomes.filter(o=>o.task).length,1);assert.equal(outcomes.filter(o=>o.error==='batch_unavailable').length,1);
 const resumed=openUnitEngine(dirname(path));try{assert.equal(resumed.store.list('task').length,1);}finally{resumed.close();}
});
