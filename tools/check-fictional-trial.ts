import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {evaluateVenueTrial} from '../src/trial-checks.ts';
export function checkFictionalTrial(directory:string) {
 const memory=JSON.parse(readFileSync(join(directory,'memory.json'),'utf8'));
 const task=JSON.parse(readFileSync(join(directory,'task.json'),'utf8'));
 const manifest=JSON.parse(readFileSync(join(directory,'manifest.json'),'utf8'));
 const acceptance=evaluateVenueTrial(memory,task,manifest);
 writeFileSync(join(directory,'acceptance.json'),JSON.stringify(acceptance,null,2));return acceptance;
}
if(process.argv[1]?.endsWith('/check-fictional-trial.ts')) {
 if(!process.argv[2])throw new Error('Supply a completed fictional trial directory.');
 const result=checkFictionalTrial(process.argv[2]);console.log(JSON.stringify(result,null,2));if(!result.passed)process.exitCode=1;
}
