import assert from 'node:assert/strict';
import {test} from 'node:test';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {snapshotLocation} from './macos-open.mjs';

test('macOS opens the matching cached Orb before refresh and preserves it on failure',{skip:!['darwin','linux'].includes(process.platform)},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'orb-menu-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  let reject=false,openedBeforeRefresh=false;
  const opened=join(dir,'opened'),hook=join(dir,'open-hook.mjs'),connection=join(dir,'connection');
  const server=createServer(async(req,res)=>{
    let text='';for await(const chunk of req)text+=chunk;
    const {operation,input}=JSON.parse(text);
    if(reject&&operation==='current_pages'){
      openedBeforeRefresh=(await readFile(opened,'utf8').catch(()=>''))===snapshotLocation(connection,dir).path;
      res.writeHead(503).end();return;
    }
    let result;
    if(operation==='current_pages')result={format:'memoir-current-pages-1',memoir:{name:'Example',index:'root'},pages:[{id:'root',name:'index',title:'Index',body:'A fictional opening.',links:[]}]};
    else if(operation==='contract')result={api:'fiction',teaching:'fiction',version:1};
    else if(operation==='reading_history')result={format:'memoir-reading-history-1',sessions:[]};
    else {
      const data=input.command==='memoirs'?{format:'memoir-catalog-1',items:[]}:
        input.command==='reading_sample'?{format:'memoir-reading-sample-1',scope:'mine',nodes:[]}:{readActivity:{available:false}};
      result={result:{content:[{type:'text',text:JSON.stringify(data)}]}};
    }
    res.end(JSON.stringify({result}));
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(resolve=>server.close(resolve)));
  const setToken=token=>writeFile(connection,JSON.stringify({endpoint:'http://127.0.0.1:'+server.address().port+'/v1/commands',token}),{mode:0o600});
  await setToken('fictional-first');
  await writeFile(hook,`import cp from 'node:child_process';import {syncBuiltinESMExports} from 'node:module';import {writeFileSync} from 'node:fs';
const run=cp.spawnSync;cp.spawnSync=(cmd,args,opts)=>{if(cmd==='/usr/bin/open'){writeFileSync(process.env.ORB_TEST_OPEN,args[0]);return {status:0};}
if(cmd==='/usr/bin/lockf'&&process.platform==='linux')return run('flock',['-w',args[2],...args.slice(3)],opts);
return run(cmd,args,opts);};syncBuiltinESMExports();`);
  const cli=fileURLToPath(new URL('macos-open.mjs',import.meta.url));
  const launch=(...args)=>promisify(execFile)(process.execPath,[cli,'--connection',connection,'--directory',dir,...args],{
    env:{...process.env,NODE_OPTIONS:'--import='+pathToFileURL(hook).href,ORB_TEST_OPEN:opened},
  });
  const first=(await launch('--refresh-only')).stdout.trim(),bytes=await readFile(first);
  assert.equal(first,snapshotLocation(connection,dir).path);
  reject=true;
  await assert.rejects(launch());assert.ok(openedBeforeRefresh);assert.deepEqual(await readFile(first),bytes);
  await rm(opened);await setToken('fictional-second');
  assert.notEqual(snapshotLocation(connection,dir).path,first);
  await assert.rejects(launch());await assert.rejects(readFile(opened),{code:'ENOENT'});
});
