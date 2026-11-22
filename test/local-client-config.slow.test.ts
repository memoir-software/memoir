/** Real process-death checks for the private configuration publication boundary. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,realpathSync,readFileSync,readdirSync,rmSync,writeFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {changeClientConfiguration,type ClientConfigurationRequest} from '../src/local-client-config.ts';
import {digest} from '../src/store.ts';
const config={connections:[{name:'work',endpoint:'https://work.example/v1/commands',token:'fictional-private-secret'}]};
for(const action of ['install','replace','retire'])for(const stage of ['bound','staged','renamed','published','complete','cleaned'])test(`SIGKILL ${action} after ${stage} resumes the original operation`,t=>{
  const dir=mkdtempSync(join(realpathSync(tmpdir()),'memoir-config-kill-')),path=join(dir,'client.json'),requestPath=join(dir,'request.json');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  if(action!=='install')writeFileSync(path,JSON.stringify({connections:[{...config.connections[0],token:'old-secret'}]}),{mode:0o600});
  const request:ClientConfigurationRequest={mode:'stdio',expectedHash:existsSync(path)?digest(readFileSync(path,'utf8')):null,configuration:action==='retire'?null:config};
  writeFileSync(requestPath,JSON.stringify(request),{mode:0o600});
  const source=`import {readFileSync} from 'node:fs';import {changeClientConfiguration} from ${JSON.stringify(new URL('../src/local-client-config.ts',import.meta.url).href)};
    changeClientConfiguration(process.argv[1],'one',JSON.parse(readFileSync(process.argv[2],'utf8')),{at:stage=>{if(stage===process.argv[3])process.kill(process.pid,'SIGKILL');}});`;
  const killed=spawnSync(process.execPath,['--input-type=module','-e',source,path,requestPath,stage],{encoding:'utf8',timeout:120_000});
  assert.equal(killed.error,undefined);assert.equal(killed.signal,'SIGKILL',killed.stderr);
  const resumed=changeClientConfiguration(path,'one',request);assert.equal(resumed.configuration,action==='retire'?'retired':'installed');
  assert.deepEqual(changeClientConfiguration(path,'one',request),resumed);
  assert.deepEqual(readdirSync(join(path+'.admin','one')),['receipt.json']);
  assert.equal(readFileSync(join(path+'.admin','one','receipt.json'),'utf8').includes('fictional-private-secret'),false);
});
