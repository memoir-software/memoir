// Memoir Menu's whole connection to Memoir: one read-only status report for
// the app's window. It selects accounts and calls the server exactly as Orb,
// Atlas and the Obsidian export do (a private settings file naming accounts
// in the shared private accounts file, the common transport with its
// placement proof), and prints one JSON object. The report never contains a
// credential, and every problem is a fixed code, never text chosen by a server.
import {existsSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {readPrivateConfiguration} from '../../src/private-configuration.ts';
import {selectedAccounts} from '../../src/client-accounts.ts';
import {accountCommand, accountResponse, readBounded, Upstream} from '../common/transport.mjs';

const format = 'memoir-menu-status-1';
const code = value => typeof value === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(value) ? value : null;
// A code a server chose. The `lifecycle_` codes are this client's own: they mean a
// route failed its proof here, before any credential was sent. A server cannot claim them.
const serverCode = value => code(value) && !value.startsWith('lifecycle_') ? value : null;
// One account's whole check ends within this time, so one slow server cannot
// cost the report of the others (the app waits 90 seconds for the report).
const accountSeconds = 60;
const within = (seconds, overall) => AbortSignal.any([AbortSignal.timeout(seconds * 1000), overall]);

// Is a Memoir command endpoint answering? Asked without any credential: a
// v0.4 server refuses a GET with 400 and a JSON error before it looks at one.
async function probe(endpoint, overall) {
  try {
    const response = await fetch(endpoint, {redirect: 'error', signal: within(8, overall)});
    let error = null;
    try { error = code(JSON.parse(await readBounded(response.body, 16 * 1024)).error); } catch {}
    if (response.status === 400 && error) return {reachable: true, reach: 'memoir'};
    if (response.status === 503 && error) return {reachable: true, reach: 'memoir_unavailable'};
    return {reachable: false, reach: 'not_memoir', httpStatus: response.status};
  } catch {
    return {reachable: false, reach: 'no_answer'};
  }
}

function failure(error) {
  if (error?.name === 'ConnectionTimeout' || error?.name === 'TimeoutError' || error?.name === 'AbortError') return 'timeout';
  if (error?.code === 'connection_identity') return 'identity_changed';   // the common transport's pin, in this report's word
  if (error instanceof Upstream || error?.server) return serverCode(error.code) ?? 'invalid_response';
  if (code(error?.code)) return error.code;                       // a local refusal such as lifecycle_endpoint_unavailable
  if (code(error?.message)) return error.message;
  return 'unreachable';
}

async function operation(account, body, signal) {
  const response = await accountResponse(account, body, fetch, signal);
  let answer = null;
  try { answer = JSON.parse(await readBounded(response.body, 4 * 1024 * 1024)); } catch {}
  if (response.ok && answer && typeof answer.result === 'object' && answer.result) return answer.result;
  const error = Object.assign(new Error('refused'), {server: true});
  error.code = response.status === 401 ? 'unauthorized' : serverCode(answer?.error) ?? (response.ok ? 'invalid_response' : 'http_' + response.status);
  throw error;
}

// The parsed JSON text of one account command, or a thrown fixed code.
async function command(account, name, args, signal) {
  const result = await accountCommand(account, name, {...args, ids: true}, fetch, signal);
  const text = result?.content?.find(part => part?.type === 'text')?.text;
  let parsed = null;
  try { parsed = JSON.parse(text); } catch {}
  if (result?.isError || !parsed || typeof parsed !== 'object') {
    const error = Object.assign(new Error('refused'), {server: true});
    error.code = serverCode(parsed?.error) ?? 'invalid_response';
    throw error;
  }
  return parsed;
}

async function check(account) {
  const report = {
    name: account.name, endpoint: account.endpoint, host: new URL(account.endpoint).host,
    placementProof: account.placement !== undefined,
    reachable: null, reach: null, contract: null, signInError: null, monitor: null, monitorError: null,
    aiSessions: null, lastAISession: null, completedSaves: null, checkedAt: new Date().toISOString(),
  };
  const overall = AbortSignal.timeout(accountSeconds * 1000);
  Object.assign(report, await probe(account.endpoint, overall));
  if (!report.reachable) return report;
  try {
    const contract = await operation(account, {operation: 'contract'}, within(20, overall));
    if (contract.api !== '0.4') throw Object.assign(new Error('refused'), {code: 'unsupported_api'});
    // A placed account was proved by signature before its token left. Its
    // operator-supplied identity must also be the memoir that answers.
    if (account.identity !== undefined && contract.identity !== account.identity)
      throw Object.assign(new Error('refused'), {code: 'identity_changed'});
    const text = value => typeof value === 'string' && value.length <= 256 ? value : null;
    report.contract = {identity: text(contract.identity), view: code(contract.view), participant: text(contract.participant),
      version: text(contract.version)};
  } catch (error) {
    report.signInError = failure(error);
    return report;
  }
  try { report.monitor = await command(account, 'monitor', {view: 'open'}, within(30, overall)); }
  catch (error) { report.monitorError = failure(error); }
  try {
    const history = await operation(account, {operation: 'reading_history', limit: 1}, within(20, overall));
    if (Array.isArray(history.sessions)) {
      report.aiSessions = history.sessions.length;
      const started = history.sessions[0]?.startedAt;
      report.lastAISession = typeof started === 'string' && !Number.isNaN(Date.parse(started)) ? started : null;
    }
  } catch {}
  if (report.monitor && report.monitor.processingHealth?.processor !== 'running') {
    try {
      const done = await command(account, 'monitor', {view: 'done'}, within(30, overall));
      if (Array.isArray(done.requests)) report.completedSaves = done.requests.filter(r => r?.status === 'completed').length;
    } catch {}
  }
  return report;
}

async function main() {
  const {values} = parseArgs({options: {settings: {type: 'string'}}});
  if (!values.settings) throw Error('Supply --settings PRIVATE_FILE.');
  const path = resolve(values.settings);
  const report = {format, settings: path, accountsFile: null, error: null, accounts: []};
  let accounts = [];
  if (!existsSync(path)) report.error = 'settings_missing';
  else try {
    const settings = readPrivateConfiguration(path);
    if (!settings || Object.keys(settings).some(key => !['accountsFile', 'accounts'].includes(key))) throw Error();
    if (typeof settings.accountsFile === 'string') report.accountsFile = resolve(dirname(path), settings.accountsFile);
    accounts = selectedAccounts(settings, path);
  } catch {
    report.error = 'settings_invalid';
  }
  // An account whose check fails unexpectedly is reported as such; the others keep their report.
  report.accounts = await Promise.all(accounts.map(account => check(account).catch(() => ({
    name: account.name, endpoint: account.endpoint, host: null, placementProof: account.placement !== undefined,
    reachable: null, reach: null, contract: null, signInError: 'check_failed', monitor: null, monitorError: null,
    aiSessions: null, lastAISession: null, completedSaves: null, checkedAt: new Date().toISOString(),
  }))));
  console.log(JSON.stringify(report));
  if (report.error) process.exitCode = 1;
}
main().catch(error => { console.error(error.message); process.exitCode = 2; });
