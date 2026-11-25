import { createServer } from "node:http";
import { readFileSync, lstatSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createExplorerDemo } from "./explorer-demo.mjs";
import { createDemo } from "./demo.mjs";

const project = dirname(fileURLToPath(import.meta.url));
function privateJSON(path) {
  const s = lstatSync(path);
  if (!s.isFile() || s.isSymbolicLink() || (s.mode & 0o077) !== 0)
    throw Error("Use a private regular connection file (permissions 600).");
  return JSON.parse(readFileSync(path, "utf8"));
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
        ["127.0.0.1", "[::1]"].includes(endpoint.hostname))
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
  return { endpoint: endpoint.href, token: value.token };
}
export function loadConnection(path) {
  const v = privateJSON(path);
  // An installed menu may keep its named sign-in files for selecting an
  // activity link while both viewers follow the same current stdio routes.
  if (Object.hasOwn(v, "stdioConfiguration")) {
    if (typeof v.stdioConfiguration !== "string" || !v.connections || Array.isArray(v.connections))
      throw Error("Invalid installed menu connections.");
    const signed = privateJSON(resolve(dirname(path), v.stdioConfiguration));
    if (!Array.isArray(signed.connections) || signed.connections.length !== Object.keys(v.connections).length)
      throw Error("The installed menu and client account selections differ.");
    for (const account of signed.connections) {
      const old = v.connections[account.name];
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
const headers = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy":
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src data:; font-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
};
class Upstream extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}
// The account's command contract, fetched once per connection and refetched
// once when the server reports a mismatch (for example after an update).
const contracts = new WeakMap();
export async function accountResponse(account, body, fetchImpl, signal) {
  if (Object.hasOwn(account, "placement")) {
    const { requireActiveLifecycleRoute, lifecycleEndpoint, proveUnitPlacement } =
      await import("../../src/unit-lifecycle-contract.ts");
    const route = requireActiveLifecycleRoute(account.placement);
    if (lifecycleEndpoint(route) !== account.endpoint) throw Error("Invalid placement endpoint.");
    await proveUnitPlacement(route, signal);
  }
  return fetchImpl(account.endpoint, {
    method: "POST",
    redirect: "error",
    signal,
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${account.token}`,
    },
    body: JSON.stringify(body),
  });
}
async function commandSurface(account, body, fetchImpl, signal) {
  const upstream = await accountResponse(account, body, fetchImpl, signal);
  const text = await readBounded(upstream.body, 4 * 1024 * 1024);
  let answer;
  try {
    answer = JSON.parse(text);
  } catch {
    answer = null;
  }
  if (upstream.ok && answer && "result" in answer) return answer.result;
  const code = typeof answer?.error === "string" ? answer.error : "";
  if (upstream.status === 401 || code === "unauthorized" || code === "delegated_denied")
    throw new Upstream(401, "unauthorized");
  throw new Upstream(upstream.status, code || "upstream_unavailable");
}
export async function accountCommand(account, command, args, fetchImpl, signal) {
  for (let attempt = 0; ; attempt++) {
    let contract = attempt ? undefined : contracts.get(account);
    if (!contract) {
      contract = await commandSurface(account, { operation: "contract" }, fetchImpl, signal);
      if (!contract || typeof contract.api !== "string") throw Error("invalid_response");
      contracts.set(account, contract);
    }
    try {
      const packet = await commandSurface(
        account,
        {
          operation: "command",
          contract: { api: contract.api, teaching: contract.teaching, version: contract.version },
          alias: "memoir",
          input: { command, arguments: args },
        },
        fetchImpl,
        signal,
      );
      return packet?.result;
    } catch (error) {
      if (error.code !== "contract_mismatch" || attempt) throw error;
    }
  }
}
const formats = Object.freeze({
  memoirs: "memoir-catalog-1", structure: "memoir-structure-1", page_view: "memoir-page-view-1",
  monitor: "memoir-monitor-1", reading_sample: "memoir-reading-sample-1", editorial_view: "memoir-editorial-1",
});
async function isOwner(account, fetchImpl, signal) {
  let after;
  do {
    const result = await accountCommand(account, "memoirs", { ids: true, limit: 100, ...(after ? { after } : {}) }, fetchImpl, signal);
    const catalog = JSON.parse(result?.content?.find(c => c.type === "text")?.text || "{}");
    if (catalog.format !== formats.memoirs || !Array.isArray(catalog.items)) return false;
    if (catalog.access) return catalog.access === "owner";
    // On earlier servers this catalog includes the home editor library only for its owner.
    if (catalog.items.some(i => i.kind === "editor" && i.tree)) return true;
    if (catalog.next && catalog.next === after) return false;
    after = catalog.next;
  } while (after);
  return false;
}
async function readBounded(stream, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > limit) throw Error("response_too_large");
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}
export function createAtlasServer({
  connection,
  demo = false,
  shape = "company",
  fetchImpl = fetch,
} = {}) {
  if (!demo && !connection)
    throw Error("Choose --demo or --connection PRIVATE_CONFIG.");
  const fixture = demo ? createExplorerDemo(createDemo(shape)) : null;
  const serve = (res, status, value) => {
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      ...headers,
    });
    res.end(JSON.stringify(value));
  };
  const server = createServer(async (req, res) => {
    const address = server.address(),
      host = `127.0.0.1:${address.port}`,
      origin = `http://${host}`;
    if (
      req.headers.host !== host ||
      (req.headers.origin && req.headers.origin !== origin) ||
      (req.headers["sec-fetch-site"] &&
        !["same-origin", "none"].includes(req.headers["sec-fetch-site"]))
    ) {
      serve(res, 403, {
        error: "origin_refused",
        message: "Open Atlas from its own local address.",
      });
      return;
    }
    try {
      if (req.method === "GET" && req.url === "/api/config") {
        serve(res, 200, {
          demo,
          activityLinks: true,
          memoirs: demo
            ? [{ name: "owner", label: "Owner account" }, { name: "member", label: "Member account" }]
            : connection.memoirs,
        });
        return;
      }
      if (req.method === "POST" && req.url === "/api/command") {
        if (req.headers["content-type"]?.split(";")[0] !== "application/json") {
          serve(res, 415, { error: "invalid_request" });
          return;
        }
        if (Number(req.headers["content-length"] || 0) > 16384) {
          serve(res, 413, { error: "request_too_large" });
          return;
        }
        let call;
        try {
          call = JSON.parse(await readBounded(req, 16384));
        } catch {
          serve(res, 400, { error: "invalid_request" });
          return;
        }
        if (
          !Object.hasOwn(formats, call?.command || "") ||
          !call.arguments ||
          typeof call.arguments !== "object" ||
          Array.isArray(call.arguments)
        ) {
          serve(res, 400, {
            error: "invalid_request",
            message:
              "Atlas supports read-only exploration.",
          });
          return;
        }
        if (demo) {
          const value = fixture.call(call.command, call.arguments, call.library);
          serve(res, value.error ? 400 : 200, value);
          return;
        }
        let upstreamConnection = connection;
        let upstreamArguments = { ...call.arguments };
        if (connection.routes) {
          upstreamConnection = connection.routes.get(call.arguments.memoir);
          if (!upstreamConnection) {
            serve(res, 400, {
              error: "invalid_connection",
              message: "Choose one of the configured memoirs.",
            });
            return;
          }
          // The chooser name is local to Atlas. The selected account owns the
          // ordinary memoir; do not send this alias to an independent server.
          const { memoir, ...args } = call.arguments;
          upstreamArguments = args;
        }
        // A local connection label selects a credential. A library name selects
        // a server-authorized tree reached through that same credential.
        if (call.library !== undefined) {
          if (!["structure", "page_view"].includes(call.command) || typeof call.library !== "string" || !call.library.length) {
            serve(res, 400, { error: "invalid_library" });
            return;
          }
          upstreamArguments.memoir = call.library;
        }
        const controller = new AbortController();
        res.on("close", () => controller.abort());
        let result;
        try {
          const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]);
          if (call.command === "monitor" && !await isOwner(upstreamConnection, fetchImpl, signal)) {
            serve(res, 403, { error: "unavailable", message: "Editorial activity requires an owner connection." });
            return;
          }
          result = await accountCommand(
            upstreamConnection,
            call.command,
            upstreamArguments,
            fetchImpl,
            signal,
          );
        } catch (error) {
          if (!(error instanceof Upstream)) throw error;
          const refused = error.status === 401 || error.status === 403;
          serve(res, refused ? 401 : 502, {
            error: refused ? "unauthorized" : "upstream_unavailable",
            message: refused
              ? "Memoir did not accept this connection. Sign in again from the menu."
              : "Memoir is temporarily unavailable. Please try again.",
          });
          return;
        }
        if (!result || !Array.isArray(result.content))
          throw Error("invalid_response");
        let value;
        try {
          value = JSON.parse(
            result.content.find((c) => c.type === "text").text,
          );
        } catch {
          throw Error("invalid_response");
        }
        if (result.isError || value.error) {
          const code = String(value.error || "unavailable");
          serve(res, 400, {
            error: code,
            message:
              code === "stale_cursor"
                ? "Your memoir changed. Refresh to continue."
                : code === "unknown_command"
                  ? "This server needs the Atlas browsing API update."
                  : "This page or operation is unavailable.",
          });
          return;
        }
        if (
          value.format !== formats[call.command]
        )
          throw Error("invalid_response");
        serve(res, 200, value);
        return;
      }
      const files = {
        "/": ["index.html", "text/html"],
        "/app.js": ["app.js", "text/javascript"],
        "/editorial.css": ["editorial.css", "text/css"],
        "/style.css": ["style.css", "text/css"],
      };
      if (req.method === "GET" && Object.hasOwn(files, req.url)) {
        const [file, type] = files[req.url];
        const body = readFileSync(resolve(project, "dist", file));
        res.writeHead(200, {
          "Content-Type": type + "; charset=utf-8",
          ...headers,
        });
        res.end(body);
        return;
      }
      serve(res, 404, { error: "not_found" });
    } catch {
      if (!res.destroyed && !res.headersSent)
        serve(res, 502, {
          error: "upstream_unavailable",
          message:
            "We couldn’t reach Memoir. Check the connection and try again.",
        });
    }
  });
  server.requestTimeout = 35_000;
  server.headersTimeout = 10_000;
  return server;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    const args = process.argv.slice(2);
    let demo = false,
      connection,
      shape = "company",
      port = 0;
    for (let i = 0; i < args.length; i++) {
      if (args[i] === "--demo") demo = true;
      else if (args[i] === "--connection")
        connection = loadConnection(resolve(args[++i]));
      else if (args[i] === "--port") port = Number(args[++i]);
      else if (args[i] === "--demo-shape") shape = args[++i];
      else
        throw Error(
          "Usage: node server.mjs (--demo | --connection PRIVATE_CONFIG) [--port PORT]",
        );
    }
    if (demo && connection)
      throw Error("Choose a demo or a live connection, never both.");
    if (!Number.isInteger(port) || port < 0 || port > 65535)
      throw Error("Invalid port.");
    const server = createAtlasServer({ demo, connection, shape });
    server.on("error", () => {
      console.error("Atlas could not start on that port.");
      process.exitCode = 1;
    });
    server.listen(port, "127.0.0.1", () =>
      console.log(
        `Memoir Atlas: http://127.0.0.1:${server.address().port}${demo ? " (fictional demo)" : ""}`,
      ),
    );
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
