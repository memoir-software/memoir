import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { seedRead } from '../../test/readership-fixture.ts';
import { createUnitEngine } from '../../src/unit.ts';
import { createMemoryService } from '../../src/memory-service.ts';

const exec = promisify(execFile);
const cli = fileURLToPath(new URL('orb.mjs', import.meta.url));

test('a member generates an offline snapshot through the real account endpoint', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'fictional-orb-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const { engine, unit } = createUnitEngine(join(dir, 'unit'), 'Fictional secret workshop', crypto.randomUUID());
  t.after(() => engine.close());
  const member = engine.createAccount(unit.memoir, 'Fictional Orb member', false);
  const session = engine.contexts.open(member.token, 'fictional-orb-reader').session;
  const root = unit.ordinary.root;
  seedRead(engine.store, unit.memoir, root, session, engine.now());
  engine.store.event(unit.memoir, 'fictional', 'private', session, 'page_delivered', {session, page:root}, engine.now());
  const service = createMemoryService(engine);
  service.listen(0, '127.0.0.1');
  await once(service, 'listening');
  t.after(() => new Promise(resolve => service.close(resolve)));
  const connection = join(dir, 'connection.json'), out = join(dir, 'orb.html');
  await writeFile(connection, JSON.stringify({
    endpoint: 'http://127.0.0.1:' + service.address().port + '/v1/commands',
    token: member.token,
  }), {mode:0o600});
  const second = engine.createAccount(unit.memoir, 'Another fictional reader', false);
  const history = (token, args={}) => fetch('http://127.0.0.1:'+service.address().port+'/v1/commands',{
    method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({operation:'reading_history',...args}),
  });
  assert.deepEqual((await (await history(second.token)).json()).result.sessions,[]);
  for (const args of [{account:engine.accountCredential(member.token).id},{memoir:unit.memoir},{scope:'memoir'}]) {
    const response=await history(second.token,args);
    assert.equal(response.ok,false);
    assert.ok(!(await response.text()).includes(root));
  }
  const run = () => exec(process.execPath, [cli, '--connection', connection, '--out', out]);
  await run();
  const html = await readFile(out, 'utf8');
  const data = JSON.parse(html.match(/window\.MEMOIR_DATA=(.+?);<\/script>/)[1]);
  assert.ok(Object.values(data.memoirs)[0].pages.length > 0);
  for (const text of [member.token, unit.ordinary.root, unit.memoir, 'Fictional secret workshop']) {
    assert.ok(!html.includes(text));
  }
  await assert.rejects(run(), /EEXIST/);
  const privateOut = join(dir, 'private.html');
  await exec(process.execPath, [cli, '--connection', connection, '--private-details', '--out', privateOut]);
  const detailed = await readFile(privateOut, 'utf8');
  const privateData = JSON.parse(detailed.match(/window\.MEMOIR_DATA=(.+?);<\/script>/)[1]);
  const [replay] = privateData.memoirs.personal.sessions;
  assert.ok(Number.isFinite(Date.parse(replay.startedAt)));
  assert.deepEqual(replay.pages,[root]);
  assert.equal(replay.ordered,true);
  assert.ok(!detailed.includes(session));
  assert.equal(privateData.memoirs.personal.pages.find(p=>p.id===root).body, engine.page(root).body);
  assert.ok(!detailed.includes(member.token));
  assert.equal(await readFile(out, 'utf8'), html);
  // The share export reads the same endpoint and keeps only the shape. (The page name
  // 'index' is skipped: it is also a key of the drawing format.)
  const shareOut = join(dir, 'share.html');
  await exec(process.execPath, [cli, '--share', '--connection', connection, '--out', shareOut]);
  const shared = await readFile(shareOut, 'utf8');
  const shareJSON = shared.match(/window\.MEMOIR_DATA=(.+?);<\/script>/)[1], shareData = JSON.parse(shareJSON);
  assert.equal(shareData.memoirs.share.pages.length, privateData.memoirs.personal.pages.length);
  for (const text of [member.token, unit.memoir, session, 'Fictional secret workshop',
    ...privateData.memoirs.personal.pages.flatMap(p => [p.id, p.t, p.nm])].filter(text => text !== 'index')) assert.ok(!shareJSON.includes(text), text);
});

test('a named connection catalog offers ordinary memoirs separately and samples only its home', async t => {
  const {createServer} = await import('node:http');
  const dir = await mkdtemp(join(tmpdir(), 'orb-chooser-'));
  t.after(() => rm(dir, {recursive:true, force:true}));
  const requests = [];
  const server = createServer(async (req,res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const {operation, input, memoir} = JSON.parse(body);
    const account = req.headers.authorization.slice(7);
    requests.push({operation, command:input?.command, args:input?.arguments, memoir, account});
    let result;
    if (operation === 'current_pages') {
      const id = memoir || account;
      result = {format:'memoir-current-pages-1',memoir:{id,name:id,index:'root'},pages:[
        {id:'root',title:id+' index',name:'index',parent:null,body:'Opening of '+id,links:[]},
      ]};
    } else if (operation === 'reading_history' && account === 'north') {
      res.writeHead(400).end(JSON.stringify({error:'invalid_request'}));return;
    } else if (operation === 'reading_history') result = {format:'memoir-reading-history-1',sessions:[]};
    else if (operation === 'contract') result = {api:'fiction',teaching:'fiction',version:1};
    else {
      const catalog = {format:'memoir-catalog-1',items:[
        {id:account,home:true,tree:true,kind:'ordinary'},
        {id:'editor',tree:true,kind:'editor'},
        {id:'system',tree:false,kind:'system'},
        ...(account==='north'?[{id:'field',tree:true,kind:'ordinary'}]:[]),
      ]};
      const packet = input.command==='memoirs'?catalog:input.command==='structure'
        ?{readActivity:{available:false}}:{format:'memoir-reading-sample-1',scope:'mine',nodes:account==='north'?[{id:'ancestor',delivered:false},{id:'root',delivered:true}]:[],truncated:true};
      result={result:{content:[{type:'text',text:JSON.stringify(packet)}]}};
    }
    res.setHeader('content-type','application/json');
    res.end(JSON.stringify({result}));
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  for (const name of ['north','south']) {
    await writeFile(join(dir,name),JSON.stringify({endpoint:'http://127.0.0.1:'+server.address().port+'/v1/commands',token:name}),{mode:0o600});
  }
  const config=join(dir,'routes'),out=join(dir,'index.html');
  await writeFile(config,JSON.stringify({connections:{north:'north',south:'south'}}),{mode:0o600});
  await exec(process.execPath,[cli,'--connection',config,'--private-details','--out',out]);
  const html=await readFile(out,'utf8');
  const data=JSON.parse(html.match(/window\.MEMOIR_DATA=(.+?);<\/script>/)[1]);
  assert.deepEqual(Object.values(data.memoirs).map(m=>m.name),['north','field','south']);
  assert.deepEqual(requests.filter(r=>r.operation==='current_pages').sort((a,b)=>a.account.localeCompare(b.account)).map(r=>[r.account,r.memoir]),[
    ['north',undefined],['north','field'],['south',undefined],
  ]);
  assert.equal(requests.filter(r=>r.operation==='reading_history').length,2);
  assert.deepEqual(data.memoirs.north.sessions,[{sampled:true,ordered:false,pages:['root'],truncated:true}]);
  assert.deepEqual(data.memoirs.south.sessions,[]);
  const samples=requests.filter(r=>r.command==='reading_sample');
  assert.deepEqual(samples.map(r=>r.account).sort(),['north','north','north','north','south']);
  assert.ok(samples.every(r=>r.args.scope==='mine' && r.args.ids===true));
  assert.ok(!html.includes('data-scene="both"'));
});
