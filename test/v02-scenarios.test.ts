/** The real-AI scenario harness (#552), dry: a scripted assistant and scripted
 * scribes drive every scenario through `/v1/mcp` and the dispatcher, so the
 * harness and its checks keep working between real runs. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {main,compare} from '../tools/v02-scenarios.ts';

test('every scenario runs scripted end to end, writing its evidence',async()=>{
  const output=mkdtempSync(join(tmpdir(),'memoir-552-'));
  const results=await main(['scripted',output]);
  assert.deepEqual(results.map(r=>r.scenario).sort(),[
    'auto-session','compaction','memory-boundary','owner-reorganization','report-outcome','test-reflection'
  ]);
  for(const r of results){
    assert.equal(r.failure,null,r.scenario);assert.deepEqual(r.errors,[],r.scenario);assert.deepEqual(r.faults,[],r.scenario);
    assert.deepEqual(r.checks.filter(c=>c.pass===false).map(c=>c.name),[],r.scenario);
    assert.match(readFileSync(join(output,r.scenario,'summary.md'),'utf8'),/^# /);
  }
  const compaction=results.find(r=>r.scenario==='compaction')!;
  assert.equal(compaction.checks.find(c=>c.name==='two contexts')!.pass,true);
  // The comparison table counts each check's passes over the runs of a configuration.
  const table=compare([output]);
  assert.match(table,/^### compaction\n\n\| Check \| 0\.4 scripted \|$/m);
  assert.match(table,/^\| two contexts \| 1\/1 \|$/m);
});
