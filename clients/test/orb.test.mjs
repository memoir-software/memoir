import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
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

test('the independent Orb package uses only selected accounts and verifies each signed route before releasing its token', async t => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'memoir-client-')));
  t.after(() => rm(directory, {recursive: true, force: true}));
  const pkg = join(directory, 'orb');
  await exec(process.execPath, [builder, 'orb', pkg]);
  const { engine, unit } = createUnitEngine(join(directory, 'fiction'), 'Fictional workshop', crypto.randomUUID());
  t.after(() => engine.close());
  const member = engine.createAccount(unit.memoir, 'Reader', false);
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
  const proxy = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const request = JSON.parse(body);
    calls.push({operation: request.operation, authorization: req.headers.authorization});
    if (request.operation === 'unit_placement_proof') {
      const proof = placementProofBody(request);
      res.end(JSON.stringify({...proof, signature: prove ? signLifecycle(proof, privateKey) : ''}));
    } else {
      const reply = await fetch(backendUrl, {method: 'POST', headers: {
        'content-type': 'application/json', authorization: req.headers.authorization,
      }, body});
      res.writeHead(reply.status);
      res.end(await reply.text());
    }
  });
  proxy.listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  t.after(() => new Promise(resolve => proxy.close(resolve)));
  const endpoint = 'http://127.0.0.1:' + proxy.address().port + '/v1/commands';
  const placement = {memoir: unit.memoir, generation: 1, placement: 'a'.repeat(64), publicKey,
    address: {sequence: 1, endpoint}};
  const privateJSON = (name, object) => writeFile(join(directory, name), JSON.stringify(object), {mode: 0o600});
  await privateJSON('accounts.json', {connections: [
    {name: 'unselected', endpoint, token: 'another-account'},
    {name: 'workshop', endpoint, token: member.token, identity: unit.memoir, placement},
  ]});
  await privateJSON('orb.json', {accountsFile: 'accounts.json', accounts: ['workshop']});
  const run = out => exec('npm', ['--silent', 'start', '--', '--settings', join(directory, 'orb.json'),
    '--private-details', '--out', join(directory, out)], {cwd: pkg, env: {...process.env, NODE_PATH: ''}});
  await run('snapshot.html');
  const snapshot = await readFile(join(directory, 'snapshot.html'), 'utf8');
  const data = JSON.parse(snapshot.match(/window\.MEMOIR_DATA=(.+?);<\/script>/)[1]);
  assert.deepEqual(Object.keys(data.memoirs), ['workshop']);
  assert.equal(data.memoirs.workshop.name, 'Fictional workshop');
  assert.ok(!snapshot.includes(member.token));
  assert.equal((await stat(join(directory, 'snapshot.html'))).mode & 0o777, 0o600);
  const requests = calls.filter(call => call.operation !== 'unit_placement_proof');
  assert.ok(requests.some(call => call.operation === 'current_pages'));
  assert.ok(requests.some(call => call.operation === 'contract'));
  assert.ok(requests.every(call => call.authorization === 'Bearer ' + member.token));
  const proofs = calls.filter(call => call.operation === 'unit_placement_proof');
  assert.ok(proofs.every(call => call.authorization === undefined));
  assert.equal(proofs.length, requests.length);
  prove = false;
  calls.length = 0;
  await assert.rejects(run('new.html'));
  assert.ok(calls.length > 0 && calls.every(call => call.operation === 'unit_placement_proof' && !call.authorization));
  await assert.rejects(stat(join(directory, 'new.html')), {code: 'ENOENT'});
  assert.equal(await readFile(join(directory, 'snapshot.html'), 'utf8'), snapshot);
  calls.length = 0;
  // A new memoir has no placement signing key: its account names the memoir without a
  // placement. That name is a pin. Nothing is proved before the token leaves, and the
  // memoir that answers the contract must be the one named before anything is asked of it.
  await privateJSON('accounts.json', {connections: [{name:'workshop', endpoint, token:member.token, identity:unit.memoir}]});
  await run('pinned.html');
  assert.equal(calls.filter(call => call.operation === 'unit_placement_proof').length, 0);
  assert.equal(calls[0].operation, 'contract');
  assert.ok(calls.some(call => call.operation === 'current_pages'));
  assert.ok((await readFile(join(directory, 'pinned.html'), 'utf8')).includes('Fictional workshop'));
  calls.length = 0;
  await privateJSON('accounts.json', {connections: [{name:'workshop', endpoint, token:member.token, identity:'m_'+'0'.repeat(32)}]});
  await assert.rejects(run('another-memoir.html'));
  assert.deepEqual(calls.map(call => call.operation), ['contract']);
  await assert.rejects(stat(join(directory, 'another-memoir.html')), {code:'ENOENT'});
});
