import {readFileSync} from 'node:fs';
import {changeUnitAccess} from '../../src/unit-access.ts';
import {type AccessRequest} from '../../src/access-operation.ts';
const [directory,stage,requestPath]=process.argv.slice(2);
const request=JSON.parse(readFileSync(requestPath,'utf8')) as AccessRequest;
changeUnitAccess(directory,'requested',request,{at:current=>{if(current===stage)process.kill(process.pid,'SIGKILL');}});
