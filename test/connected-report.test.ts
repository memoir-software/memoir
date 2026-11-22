import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {connectedReportTrial} from '../tools/connected-report-trial.ts';

test('canonical passage intake preserves qualified originals and isolates the private sibling before dispatch',async()=>{
 const directory=join(mkdtempSync(join(realpathSync(tmpdir()),'memoir-connected-report-')),'fresh');
 const result=await connectedReportTrial(directory);
 assert.equal(result.state,'prepared');
 const intake=JSON.parse(readFileSync(join(directory,'intake.json'),'utf8'));
 assert.equal(intake.batch.data.items.length,2);assert.equal(intake.batch.data.trail.length,2);
 assert.match(intake.passage.text,/Saturday applicability is unconfirmed/);
 assert.match(intake.passage.text,/escort remains required/);
 assert.equal(intake.feedback.length,1);
 assert.equal(JSON.parse(readFileSync(join(directory,'closed.json'),'utf8')).closed,true);
});
