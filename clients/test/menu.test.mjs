import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createMemoryService } from '../../src/memory-service.ts';
import { createUnitEngine } from '../../src/unit.ts';
import { placementProofBody, signLifecycle } from '../../src/unit-lifecycle-contract.ts';

const exec = promisify(execFile);
const builder = fileURLToPath(new URL('../build.mjs', import.meta.url));

test('the Memoir Menu status package reports only selected accounts, proves a signed route before releasing its token, and never prints a credential', async t => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'memoir-menu-')));
  t.after(() => rm(directory, {recursive: true, force: true}));
  const pkg = join(directory, 'menu');
  await exec(process.execPath, [builder, 'menu', pkg]);
  const { engine, unit } = createUnitEngine(join(directory, 'fiction'), 'Fictional lighthouse log', crypto.randomUUID());
  t.after(() => engine.close());
  const member = engine.createAccount(unit.memoir, 'Keeper', false);
  const backend = createMemoryService(engine);
  backend.listen(0, '127.0.0.1');
  await once(backend, 'listening');
  t.after(() => new Promise(resolve => backend.close(resolve)));
  const backendUrl = 'http://127.0.0.1:' + backend.address().port + '/v1/commands';
  const pair = generateKeyPairSync('ec', {namedCurve: 'P-256'});
  const publicKey = pair.publicKey.export({format: 'jwk'});
  const privateKey = pair.privateKey.export({format: 'jwk'});
  const calls = [];
  let prove = true;
  // The signed route: answers the placement challenge itself and passes everything else on.
  const proxy = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    if (req.method !== 'POST') {
      calls.push({operation: 'GET', authorization: req.headers.authorization});
      const reply = await fetch(backendUrl);
      res.writeHead(reply.status);
      return res.end(await reply.text());
    }
    const request = JSON.parse(body);
    calls.push({operation: request.operation, authorization: req.headers.authorization});
    if (request.operation === 'unit_placement_proof') {
      const proof = placementProofBody(request);
      return res.end(JSON.stringify({...proof, signature: prove ? signLifecycle(proof, privateKey) : ''}));
    }
    const reply = await fetch(backendUrl, {method: 'POST', headers: {
      'content-type': 'application/json', authorization: req.headers.authorization,
    }, body});
    res.writeHead(reply.status);
    res.end(await reply.text());
  });
  proxy.listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  t.after(() => new Promise(resolve => proxy.close(resolve)));
  // Something that answers at an address without being Memoir.
  const stranger = createServer((req, res) => { res.writeHead(200); res.end('<html>hello</html>'); });
  stranger.listen(0, '127.0.0.1');
  await once(stranger, 'listening');
  t.after(() => new Promise(resolve => stranger.close(resolve)));
  const endpoint = 'http://127.0.0.1:' + proxy.address().port + '/v1/commands';
  const placement = {memoir: unit.memoir, generation: 1, placement: 'a'.repeat(64), publicKey,
    address: {sequence: 1, endpoint}};
  const privateJSON = (name, object) => writeFile(join(directory, name), JSON.stringify(object), {mode: 0o600});
  await privateJSON('accounts.json', {connections: [
    {name: 'unselected', endpoint, token: 'another-account'},
    {name: 'lighthouse', endpoint, token: member.token, identity: unit.memoir, placement},
    {name: 'refused', endpoint: backendUrl, token: 'not-a-real-credential'},
    {name: 'elsewhere', endpoint: 'http://127.0.0.1:' + stranger.address().port + '/v1/commands', token: 'kept-at-home'},
    {name: 'pinned', endpoint: backendUrl, token: member.token, identity: unit.memoir},
    {name: 'mispinned', endpoint: backendUrl, token: member.token, identity: 'm_' + '0'.repeat(32)},
  ]});
  await privateJSON('menu.json', {accountsFile: 'accounts.json', accounts: ['lighthouse', 'refused', 'elsewhere']});
  const run = async (settings = 'menu.json') => {
    const done = await exec('npm', ['--silent', 'start', '--', '--settings', join(directory, settings)],
      {cwd: pkg, env: {...process.env, NODE_PATH: ''}}).catch(error => error);
    return {code: done.code ?? 0, stdout: done.stdout, report: JSON.parse(done.stdout)};
  };

  const first = await run();
  assert.equal(first.code, 0);
  assert.equal(first.report.format, 'memoir-menu-status-1');
  assert.equal(first.report.error, null);
  assert.equal(first.report.accountsFile, join(directory, 'accounts.json'));
  assert.deepEqual(first.report.accounts.map(account => account.name), ['lighthouse', 'refused', 'elsewhere']);
  for (const secret of [member.token, 'another-account', 'not-a-real-credential', 'kept-at-home'])
    assert.ok(!first.stdout.includes(secret));
  const [lighthouse, refused, elsewhere] = first.report.accounts;
  assert.equal(lighthouse.reach, 'memoir');
  assert.equal(lighthouse.placementProof, true);
  assert.match(lighthouse.contract.participant, /^a_[0-9a-f]{32}$/);
  assert.deepEqual({...lighthouse.contract, participant: null}, {identity: unit.memoir, view: 'external', participant: null, version: null});
  assert.equal(lighthouse.signInError, null);
  assert.equal(lighthouse.monitor.memoir.name, 'Fictional lighthouse log');
  assert.equal(lighthouse.monitor.processingHealth.processor, 'stopped');
  assert.equal(lighthouse.monitorError, null);
  assert.equal(lighthouse.aiSessions, 0);
  assert.equal(lighthouse.completedSaves, 0);
  assert.equal(refused.reach, 'memoir');
  assert.equal(refused.contract, null);
  assert.equal(refused.signInError, 'unauthorized');
  assert.equal(refused.monitor, null);
  assert.deepEqual([elsewhere.reachable, elsewhere.reach, elsewhere.httpStatus, elsewhere.signInError], [false, 'not_memoir', 200, null]);
  // Through the signed route: every authenticated request follows a fresh proof, and neither the
  // unauthenticated probe nor a proof carries a credential.
  const authenticated = calls.filter(call => !['GET', 'unit_placement_proof'].includes(call.operation));
  assert.ok(authenticated.length >= 3 && authenticated.every(call => call.authorization === 'Bearer ' + member.token));
  assert.ok(authenticated.some(call => call.operation === 'contract'));
  assert.ok(authenticated.some(call => call.operation === 'reading_history'));
  const unauthenticated = calls.filter(call => ['GET', 'unit_placement_proof'].includes(call.operation));
  assert.ok(unauthenticated.every(call => call.authorization === undefined));
  assert.equal(calls.filter(call => call.operation === 'unit_placement_proof').length, authenticated.length);

  // A new memoir's account names its memoir without a placement. The name is compared with the
  // memoir that answers; nothing more is asked of an address that answers for another one.
  await privateJSON('pins.json', {accountsFile: 'accounts.json', accounts: ['pinned', 'mispinned']});
  const [pinned, mispinned] = (await run('pins.json')).report.accounts;
  assert.deepEqual([pinned.placementProof, pinned.signInError, pinned.contract.identity], [false, null, unit.memoir]);
  assert.equal(pinned.monitor.memoir.name, 'Fictional lighthouse log');
  assert.deepEqual([mispinned.signInError, mispinned.contract, mispinned.monitor], ['identity_changed', null, null]);

  // A route that cannot prove itself receives no credential, and the report says why in a fixed code.
  prove = false;
  calls.length = 0;
  const unproved = await run();
  assert.equal(unproved.report.accounts[0].signInError, 'lifecycle_endpoint_unavailable');
  assert.equal(unproved.report.accounts[0].monitor, null);
  assert.ok(calls.length > 0 && calls.every(call => call.authorization === undefined));
  assert.ok(!unproved.stdout.includes(member.token));

  // Without settings the app has nothing to show: one fixed code, exit 1, no account.
  const missing = await run('absent.json');
  assert.deepEqual([missing.code, missing.report.error, missing.report.accounts], [1, 'settings_missing', []]);
  await privateJSON('extra.json', {accountsFile: 'accounts.json', accounts: ['lighthouse'], vault: 'x'});
  const invalid = await run('extra.json');
  assert.deepEqual([invalid.code, invalid.report.error, invalid.report.accounts], [1, 'settings_invalid', []]);
});
