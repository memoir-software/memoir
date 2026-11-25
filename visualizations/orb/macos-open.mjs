// Open a private local Orb snapshot immediately, then atomically refresh the
// same URL for the next reload. Only the signed-in connection can select it.
import {createHash, randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {loadConnection} from '../../clients/common/accounts.mjs';
import {accountDrawing, renderDrawing} from './orb.mjs';

export function snapshotLocation(connection, directory) {
  const config=loadConnection(resolve(connection));
  const accounts=config.routes??new Map([['personal',config]]);
  const identity=[...accounts].map(([name,{endpoint,token,placement}])=>[name,endpoint,token,...(placement?[placement]:[])]);
  const key=createHash('sha256').update(JSON.stringify(identity)).digest('hex');
  return {accounts,path:join(resolve(directory),key,'index.html')};
}

function openFile(path) {
  const run=spawnSync('/usr/bin/open',[path]);
  if(run.error||run.status!==0)throw Error('Could not open the Orb snapshot.');
}

async function main() {
  const {values}=parseArgs({options:{
    connection:{type:'string'},directory:{type:'string'},'refresh-only':{type:'boolean'},
    'refresh-path':{type:'string'},'requested-at':{type:'string'},
  }});
  if(!values.connection||!values.directory)throw Error('Supply --connection FILE and --directory PRIVATE_DIRECTORY.');
  const {accounts,path}=snapshotLocation(values.connection,values.directory);
  const folder=dirname(path);mkdirSync(folder,{recursive:true,mode:0o700});
  if(values['refresh-path']){
    // Recheck the identity under the lock in case sign-in changed meanwhile.
    if(values['refresh-path']!==path)throw Error('The selected account changed. Reopen Orb.');
    if(existsSync(path)&&statSync(path).mtimeMs>Number(values['requested-at']))return;
    const staged=join(folder,randomUUID()+'.tmp');
    try {
      const html=await renderDrawing(await accountDrawing(accounts,true));
      writeFileSync(staged,html,{mode:0o600,flag:'wx'});renameSync(staged,path);
    } finally {rmSync(staged,{force:true});}
    return;
  }
  const requested=Date.now(),warm=existsSync(path);
  if(warm&&!values['refresh-only'])openFile(path);
  // macOS releases this kernel lock even if an in-flight export is interrupted.
  const run=spawnSync('/usr/bin/lockf',['-k','-t','180',join(folder,'refresh.lock'),process.execPath,
    fileURLToPath(import.meta.url),'--connection',values.connection,'--directory',values.directory,
    '--refresh-path',path,'--requested-at',String(requested)],{encoding:'utf8',timeout:240000});
  if(run.error||run.status!==0)throw Error(run.stderr?.trim()||'Orb could not refresh its snapshot.');
  if(!warm&&!values['refresh-only'])openFile(path);
  console.log(path);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)
  main().catch(e=>{console.error(e.message);process.exitCode=1;});
