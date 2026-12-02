import { selectedAccounts } from '../../src/client-accounts.ts';
import { readPrivateConfiguration } from '../../src/private-configuration.ts';
import { readFileSync, lstatSync } from "node:fs";
import { dirname, resolve } from "node:path";

function privateJSON(path) {
  const s = lstatSync(path);
  if (!s.isFile() || s.isSymbolicLink() || (s.mode & 0o077) !== 0)
    throw Error("Use a private regular connection file (permissions 600).");
  try { return JSON.parse(readFileSync(path, "utf8")); }
  catch { throw Error("Invalid private connection file."); }
}
// A Memoir v0.4 server has one command surface, `…/v1/commands` (for example
// https://memoir.example/v1/commands). Its connection file is the
// one the personal menu writes at sign-in: {"endpoint", "token"}.
function single(value) {
  if (
    typeof value.token !== "string" ||
    !value.token ||
    value.database !== undefined
  )
    throw Error(
      "Atlas needs a Memoir account connection {endpoint, token}, not database access.",
    );
  let endpoint;
  try {
    endpoint = new URL(value.endpoint);
  } catch {
    throw Error("Use an HTTPS Memoir command address ending in /v1/commands.");
  }
  if (
    endpoint.username ||
    endpoint.password ||
    endpoint.hash ||
    endpoint.search ||
    !endpoint.pathname.endsWith("/v1/commands") ||
    !(
      endpoint.protocol === "https:" ||
      (endpoint.protocol === "http:" &&
        ["127.0.0.1", "[::1]", "localhost"].includes(endpoint.hostname))
    )
  )
    throw Error(
      "Use an HTTPS Memoir command address ending in /v1/commands, or HTTP on loopback.",
    );
  if (value.lifecycle !== undefined)
    throw Error("This viewer requires an explicit endpoint and current placement for a routed account.");
  if (Object.hasOwn(value, "placement")) {
    if (!value.placement || value.placement.memoir !== value.identity ||
        value.placement.address?.endpoint !== endpoint.href)
      throw Error("The selected account and placement must name the same memoir and endpoint.");
    return { endpoint: endpoint.href, token: value.token, placement: value.placement };
  }
  // A pin without a placement: the common transport compares it with the memoir that answers.
  if (value.identity !== undefined) {
    if (typeof value.identity !== "string" || !value.identity || value.identity.length > 256)
      throw Error("Invalid memoir identity in the selected account.");
    return { endpoint: endpoint.href, token: value.token, identity: value.identity };
  }
  return { endpoint: endpoint.href, token: value.token };
}
export function loadConnection(path) {
  let v = privateJSON(path);
  if (Object.hasOwn(v, "accountsFile") || Object.hasOwn(v, "accounts")) {
    const settings = readPrivateConfiguration(path);
    if (Object.keys(settings).some(key => !["accountsFile","accounts"].includes(key)))
      throw Error("Invalid viewer settings.");
    v = { connections: selectedAccounts(settings, path) };
  }
  // An installed menu may keep its named sign-in files for selecting an
  // activity link while both viewers follow the same current stdio routes.
  if (Object.hasOwn(v, "stdioConfiguration")) {
    if (typeof v.stdioConfiguration !== "string" || !v.connections || Array.isArray(v.connections))
      throw Error("Invalid installed menu connections.");
    const signedPath = resolve(dirname(path), v.stdioConfiguration);
    const input = privateJSON(signedPath);
    const selected = Object.hasOwn(input, "accountsFile");
    if (selected && Object.keys(input).some(key => !["accountsFile","accounts"].includes(key)))
      throw Error("Invalid installed viewer settings.");
    const signed = selected ? {connections: selectedAccounts(input, signedPath)} : input;
    if (!Array.isArray(signed.connections) || (!selected && signed.connections.length !== Object.keys(v.connections).length))
      throw Error("The installed menu and client account selections differ.");
    for (const account of signed.connections) {
      const old = v.connections[account.name];
      if (selected && !Object.hasOwn(v.connections, account.name)) continue;
      if (typeof old !== "string" || privateJSON(resolve(dirname(path), old)).token !== account.token)
        throw Error("The installed menu sign-in differs from the client. Review the selected accounts.");
    }
    v.connections = signed.connections;
  }
  if (v.connections) {
    if (typeof v.connections !== "object")
      throw Error("Invalid named connections.");
    const entries = Array.isArray(v.connections)
      ? v.connections.map(account => [account?.name, account])
      : Object.entries(v.connections).map(([name, file]) => {
          if (typeof file !== "string") throw Error("Invalid named connections.");
          return [name, privateJSON(resolve(dirname(path), file))];
        });
    const cs = entries.map(([name, account]) => {
      if (typeof name !== "string" || !/^[A-Za-z][\w-]{0,63}$/.test(name) || name === "system")
        throw Error("Invalid named connections.");
      return { name, ...single(account) };
    });
    if (!cs.length || cs.length > 32 || new Set(cs.map(c => c.name)).size !== cs.length)
      throw Error("Choose between one and 32 distinct named connections.");
    return {
      routes: new Map(cs.map(({ name, ...account }) => [name, account])),
      memoirs: cs.map((c) => ({ name: c.name, label: c.name })),
    };
  }
  return { ...single(v), memoirs: [{ name: null, label: "My memoir" }] };
}
