import test from 'node:test';
import assert from 'node:assert/strict';
import {cpSync,mkdtempSync,readFileSync,realpathSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {prepare,setup} from './helpers.ts';
import {inspectDeveloperFeedback} from '../src/developer-feedback.ts';
import {enrollDogfood,recordDogfoodHost,closeDogfood} from '../src/test-feedback.ts';
const renderScript=fileURLToPath(new URL('../deploy/render-feedback.sh',import.meta.url));

test('installed feedback wrapper fixes its paths, clears runtime selectors and bounds arguments',()=>{
  const dir=mkdtempSync(join(tmpdir(),'memoir-feedback-wrapper-'));
  const script=join(dir,'reader.mjs'),wrapper=join(dir,'feedback');
  writeFileSync(script,'console.log(JSON.stringify({args:process.argv.slice(2),env:process.env}));\n');
  const template=readFileSync(new URL('../deploy/memoir-feedback.sh',import.meta.url),'utf8');
  // Trusted installation substitutions, never caller-provided runtime options.
  writeFileSync(wrapper,template.replace('@TRUSTED_NODE@',process.execPath)
    .replace('@TRUSTED_FEEDBACK@',script).replace('@DATABASE@','/fictional/instance.sqlite'),{mode:0o755});
  const run=(args:string[])=>spawnSync(wrapper,args,{encoding:'utf8',env:{...process.env,
    NODE_OPTIONS:'--require /untrusted/must-not-load.cjs',NODE_PATH:'/untrusted',
    BASH_ENV:'/untrusted/must-not-source',ENV:'/untrusted/must-not-source',
    MEMOIR_DATABASE:'/untrusted/database',MEMOIR_RUNTIME:'/untrusted/runtime'}});
  for(const [args,cursor,limit] of [[[],'0','50'],[['0','100'],'0','100'],[['999999999999999','001'],'999999999999999','001']] as [string[],string,string][]){
    const result=run(args);assert.equal(result.status,0,result.stderr);
    const output=JSON.parse(result.stdout);
    assert.deepEqual(output.args,['/fictional/instance.sqlite',cursor,limit]);
    assert.equal(output.env.PATH,'/usr/bin:/bin');assert.equal(output.env.HOME,'/var/lib/memoir');
    for(const name of ['NODE_OPTIONS','NODE_PATH','BASH_ENV','ENV','MEMOIR_DATABASE','MEMOIR_RUNTIME'])assert.equal(output.env[name],undefined,name);
  }
  for(const args of [[''],['0',''],['-1'],['1e3'],['1;id'],['/other/database'],['1000000000000000'],['0','0'],['0','101'],['0','1','extra']]){
    const result=run(args);assert.equal(result.status,2,JSON.stringify(args));assert.equal(result.stdout,'');
  }
});

test('deploy binds the command to its release: the real inspector distinguishes feedback intake from its own release',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'memoir-feedback-release-')),commit='c'.repeat(40);
  // A fictional staged release: this checkout's package under next/ with its RELEASE.
  const next=join(dir,'releases',commit,'next');
  cpSync(fileURLToPath(new URL('../src',import.meta.url)),join(next,'src'),{recursive:true});
  cpSync(fileURLToPath(new URL('../package.json',import.meta.url)),join(next,'package.json'));
  writeFileSync(join(next,'RELEASE'),`v0.2.99 ${commit}`);
  symlinkSync(join(dir,'releases'),join(dir,'linked'));
  symlinkSync(fileURLToPath(new URL('../node_modules',import.meta.url)),join(next,'node_modules'));
  const {UnsentItems}=await import(join(next,'src/engine/unsent.ts'));
  const {e,a,s,m,hostPath:path}=setup();
  try{
    enrollDogfood(e,s.session,'outside');recordDogfoodHost(e,'outside','Fictional-Host/1.0');
    prepare(e,s.token,s.entry);
    const installed=new UnsentItems(e);
    const input={kind:'feedback' as const,text:'Fictional reflection: startup was clear.'};
    const initial=installed.add(s.token,m.memoir,input,'installed-add');
    assert.deepEqual(e.unsent.add(s.token,m.memoir,input,'installed-add'),initial);
    assert.equal(inspectDeveloperFeedback(path).items.length,0);
    const sent=e.unsent.send(s.token,m.memoir,'checkout-send');
    assert.deepEqual(installed.send(s.token,m.memoir,'checkout-send'),sent);
    e.unsent.add(s.token,m.memoir,{...input,text:'Added from a checkout.'},'checkout-add');
    installed.send(s.token,m.memoir,'installed-send');
    closeDogfood(e,s.session,true);
    const view=inspectDeveloperFeedback(path);
    assert.equal(view.release,null);
    assert.deepEqual(view.items.map(item=>item.intakeRelease),[commit,undefined]);
    const queue=e.feedbackStore.list('feedback-delivery');
    assert.ok(queue.every(record=>!record.data.payload.body.includes('intakeRelease')));
    const first=queue.find(record=>record.parent===view.items[0].id)!;
    assert.match(first.data.payload.body,/"origin":\{"version":null,"release":null\}/);
  }finally{e.close();}
  const render=(...args:string[])=>spawnSync('bash',[renderScript,...args],{encoding:'utf8'});
  // Through a symlinked release directory, which the entry-point check would refuse.
  const rendered=render(process.execPath,join(dir,'linked',commit,'next/src/developer-feedback.ts'),path);
  assert.equal(rendered.status,0,rendered.stderr);
  assert.ok(rendered.stdout.includes(`'${realpathSync(join(next,'src/developer-feedback.ts'))}'`),rendered.stdout);
  assert.equal(/@[A-Z_]+@/.test(rendered.stdout),false,'every placeholder is replaced');
  const wrapper=join(dir,'memoir-feedback');writeFileSync(wrapper,rendered.stdout,{mode:0o755});
  const result=spawnSync(wrapper,['0','1'],{encoding:'utf8'});assert.equal(result.status,0,result.stderr);
  const output=JSON.parse(result.stdout);
  assert.equal(output.release,commit);assert.equal(output.version,'v0.2.99');assert.equal(output.items[0].intakeRelease,commit);
  assert.equal(output.items[0].host,'Fictional-Host/1.0');assert.deepEqual(output.items[0].sender,{account:a.account});assert.equal('final' in output.items[0],false);
  assert.equal(output.recentContexts[0].reflection,'retained');
  for(const args of [[process.execPath,join(next,'src/developer-feedback.ts'),"/fictional/it's.sqlite"],[process.execPath,join(next,'src/missing.ts'),path]])
    assert.notEqual(render(...args).status,0,args.join(' '));
});
