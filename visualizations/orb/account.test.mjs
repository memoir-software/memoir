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
  const run = () => exec(process.execPath, [cli, '--connection', connection, '--out', out]);
  await run();
  const html = await readFile(out, 'utf8');
  const data = JSON.parse(html.match(/window\.MEMOIR_DATA=(.+?);<\/script>/)[1]);
  assert.ok(data.memoirs.personal.pages.length > 0);
  for (const text of [member.token, unit.ordinary.root, unit.memoir, 'Fictional secret workshop']) {
    assert.ok(!html.includes(text));
  }
  await assert.rejects(run(), /EEXIST/);
  const privateOut = join(dir, 'private.html');
  await exec(process.execPath, [cli, '--connection', connection, '--private-details', '--out', privateOut]);
  const detailed = await readFile(privateOut, 'utf8');
  const privateData = JSON.parse(detailed.match(/window\.MEMOIR_DATA=(.+?);<\/script>/)[1]);
  assert.deepEqual(privateData.memoirs.personal.sessions, [{ordered:true, pages:[root]}]);
  assert.ok(!detailed.includes(session));
  assert.equal(privateData.memoirs.personal.pages.find(p=>p.id===root).body, engine.page(root).body);
  assert.ok(!detailed.includes(member.token));
  assert.equal(await readFile(out, 'utf8'), html);
});
