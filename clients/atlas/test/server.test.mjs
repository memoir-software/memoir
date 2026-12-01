import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { request } from "node:http";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAtlasServer, loadConnection } from "../server.mjs";

async function start(t, options) {
  const server = createAtlasServer(options);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(
    () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  );
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    base,
    call: (command, args = {}) =>
      fetch(`${base}/api/command`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ command, arguments: args }),
      }),
  };
}
// A fictional v0.4 command surface: `contract`, then `command` with that contract.
const CONTRACT = { api: "fictional-api", teaching: "0".repeat(64), version: null, identity: "m_fictional" };
function surface(answer, calls = []) {
  return async (url, options) => {
    const body = JSON.parse(options.body);
    calls.push({ url, options, body });
    if (body.operation === "contract") return Response.json({ result: CONTRACT });
    const value = await answer(body.input, url, options);
    if (value instanceof Response) return value;
    return Response.json({ result: { result: { content: [{ type: "text", text: JSON.stringify(value) }] } } });
  };
}
test("the demo loads bounded metadata before any requested page text", async (t) => {
  const f = await start(t, { demo: true, shape: "life" }),
    tree = await (await f.call("structure", { depth: 3, limit: 24 })).json();
  assert.equal(tree.nodes.length, 24);
  assert.equal(tree.root.descendantCount, 324);
  assert.equal(JSON.stringify(tree).includes("markdown"), false);
  assert.equal(JSON.stringify(tree).includes("body"), false);
  assert.ok(tree.next);
  const page = await (
    await f.call("page_view", { page: tree.nodes[1].id })
  ).json();
  assert.match(page.markdown, /A life takes its shape/);
  assert.ok(
    page.links.every((l) =>
      page.markdown.slice(l.start, l.end).startsWith("[["),
    ),
  );
  const conf = await (await fetch(f.base + "/api/config")).json();
  assert.equal(conf.demo, true);
  assert.equal(JSON.stringify(conf).includes("credential"), false);
});
test("the proxy only permits browsing, pins origin and never sends a token to the browser", async (t) => {
  const calls = [];
  const f = await start(t, {
    connection: {
      endpoint: "https://memoir.example/m/team/v1/commands",
      token: "FICTIONAL_TOKEN",
      memoirs: [{ name: null, label: "Team" }],
    },
    fetchImpl: surface(() => ({ format: "memoir-structure-1", nodes: [] }), calls),
  });
  const r = await f.call("structure", { limit: 4 });
  assert.equal(r.status, 200);
  assert.doesNotMatch(await r.text(), /FICTIONAL_TOKEN/);
  assert.deepEqual(calls.map((c) => c.body.operation), ["contract", "command"]);
  for (const c of calls) {
    assert.equal(c.url, "https://memoir.example/m/team/v1/commands");
    assert.equal(c.options.headers.authorization, "Bearer FICTIONAL_TOKEN");
    assert.equal(c.options.redirect, "error");
  }
  assert.deepEqual(calls[1].body.contract, { api: "fictional-api", teaching: "0".repeat(64), version: null });
  assert.equal(calls[1].body.alias, "memoir");
  assert.deepEqual(calls[1].body.input, { command: "structure", arguments: { limit: 4 } });
  assert.equal(calls[1].body.input.context, undefined);
  // The contract is reused; only the command travels again.
  assert.equal((await f.call("structure", { limit: 4 })).status, 200);
  assert.equal(calls.length, 3);
  assert.equal((await f.call("send")).status, 400);
  assert.equal(calls.length, 3);
  assert.equal(
    (
      await fetch(f.base + "/api/config", {
        headers: { Origin: "https://attacker.example" },
      })
    ).status,
    403,
  );
  const forgedHost = await new Promise((resolve, reject) => {
    const r = request(
      f.base + "/api/config",
      { headers: { Host: "attacker.example" } },
      (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode));
      },
    );
    r.on("error", reject);
    r.end();
  });
  assert.equal(forgedHost, 403);
  assert.equal(
    (
      await fetch(f.base + "/api/command", {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: "{}",
      })
    ).status,
    415,
  );
  assert.equal(
    (
      await fetch(f.base + "/api/command", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "x".repeat(17000),
      })
    ).status,
    413,
  );
  assert.equal((await fetch(f.base + "/../server.mjs")).status, 404);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.match(
    r.headers.get("content-security-policy"),
    /frame-ancestors 'none'/,
  );
});
test("upstream refusals and failures stay actionable without leaking errors or credentials", async (t) => {
  const fixture = {
    endpoint: "https://memoir.example/v1/commands",
    token: "FICTIONAL_TOKEN",
    memoirs: [{ name: null, label: "My memoir" }],
  };
  let mode = "auth";
  const inner = surface(() => ({ format: "memoir-structure-1" }));
  const f = await start(t, {
    connection: fixture,
    fetchImpl: async (url, options) => {
      if (mode === "auth")
        return Response.json({ error: "unauthorized", message: "FICTIONAL_TOKEN" }, { status: 401 });
      if (mode === "stale")
        return JSON.parse(options.body).operation === "contract"
          ? inner(url, options)
          : Response.json({ result: { result: {
              isError: true,
              content: [{ type: "text", text: '{"error":"stale_cursor","message":"PRIVATE_DETAIL"}' }],
            } } });
      if (mode === "down")
        return Response.json({ error: "memoir_unavailable", message: "PRIVATE_DETAIL" }, { status: 503 });
      throw Error("FICTIONAL_TOKEN");
    },
  });
  assert.deepEqual(await (await f.call("structure")).json(), {
    error: "unauthorized",
    message: "Memoir did not accept this connection. Sign in again from the menu.",
  });
  mode = "stale";
  assert.equal(
    (await (await f.call("structure")).json()).error,
    "stale_cursor",
  );
  mode = "down";
  const down = await f.call("structure");
  assert.equal(down.status, 502);
  assert.doesNotMatch(await down.text(), /PRIVATE_DETAIL/);
  mode = "network";
  const r = await f.call("structure");
  assert.equal(r.status, 502);
  assert.doesNotMatch(await r.text(), /FICTIONAL_TOKEN|PRIVATE_DETAIL/);
});
test("a contract mismatch refetches the contract once, then retries the command", async (t) => {
  let mismatches = 1;
  const calls = [];
  const f = await start(t, {
    connection: { endpoint: "https://memoir.example/v1/commands", token: "T", memoirs: [{ name: null, label: "M" }] },
    fetchImpl: surface(() => {
      if (mismatches-- > 0) return Response.json({ error: "contract_mismatch", message: "x" }, { status: 409 });
      return { format: "memoir-structure-1" };
    }, calls),
  });
  assert.equal((await f.call("structure")).status, 200);
  assert.deepEqual(calls.map((c) => c.body.operation), ["contract", "command", "contract", "command"]);
});
test("connection files are private, remote-only and preserve separate named account routes", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-config-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const save = (name, value, mode = 0o600) => {
    const p = join(dir, name);
    writeFileSync(p, JSON.stringify(value), { mode });
    return p;
  };
  const a = save("a.json", {
      endpoint: "https://memoir.example/m/a/v1/commands",
      token: "fixture-a",
    }),
    b = save("b.json", {
      endpoint: "https://memoir.example/v1/commands",
      token: "fixture-b",
    });
  const placedEndpoint = "http://127.0.0.1:4319/v1/commands";
  const placement = { memoir: "fictional-a", address: { endpoint: placedEndpoint } };
  const accounts = [
    { name: "a", token: "fixture-a", endpoint: placedEndpoint, identity: "fictional-a", placement },
    { name: "b", token: "fixture-b", endpoint: "https://memoir.example/v1/commands", startup: false },
  ];
  save("stdio.json", { connections: accounts });
  const menu = save("installed.json", { connections: { a, b }, stdioConfiguration: "stdio.json" });
  assert.deepEqual(loadConnection(menu).routes.get("a"), { endpoint: placedEndpoint, token: "fixture-a", placement });
  save("stdio.json", { connections: [{ ...accounts[0], token: "other-account" }, accounts[1]] });
  assert.throws(() => loadConnection(menu), /sign-in differs/);
  const combined = loadConnection(
    save("combined.json", {
      connections: { a: "a.json", b: "b.json" },
      startup: ["a"],
    }),
  );
  assert.equal(combined.memoirs.length, 2);
  assert.equal(combined.token, undefined);
  assert.deepEqual(combined.routes.get("a"), {
    endpoint: "https://memoir.example/m/a/v1/commands", token: "fixture-a",
  });
  assert.deepEqual(combined.routes.get("b"), {
    endpoint: "https://memoir.example/v1/commands", token: "fixture-b",
  });
  assert.throws(
    () =>
      loadConnection(
        save(
          "public.json",
          {
            endpoint: "https://memoir.example/v1/commands",
            token: "fixture",
          },
          0o644,
        ),
      ),
    /private/,
  );
  assert.throws(
    () =>
      loadConnection(
        save("local.json", {
          database: "private.sqlite",
          token: "fixture",
        }),
      ),
    /database access/,
  );
  assert.throws(
    () =>
      loadConnection(
        save("insecure.json", {
          endpoint: "http://memoir.example/v1/commands",
          token: "fixture",
        }),
      ),
    /HTTPS/,
  );
  assert.throws(
    () =>
      loadConnection(
        save("query.json", {
          endpoint: "https://memoir.example/v1/commands?token=x",
          token: "fixture",
        }),
      ),
    /HTTPS/,
  );
  // Retired v0.3 connections are refused with a clear message, not silently used.
  assert.throws(
    () => loadConnection(save("old.json", { endpoint: "https://memoir.example/v1/mcp", credential: "fixture" })),
    /endpoint, token/,
  );
  assert.throws(
    () => loadConnection(save("old-path.json", { endpoint: "https://memoir.example/v1/mcp", token: "fixture" })),
    /v1\/commands/,
  );
  assert.equal(loadConnection(a).memoirs.length, 1);
  assert.equal(loadConnection(b).memoirs.length, 1);
});

test("named memoirs on independent servers keep credentials and local selectors isolated", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-independent-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, endpoint] of [
    ["personal", "https://personal.example/m/personal/v1/commands"],
    ["shared", "http://127.0.0.1:41001/v1/commands"],
  ]) writeFileSync(join(dir, `${name}.json`), JSON.stringify({
    endpoint, token: `FICTIONAL_${name}_SECRET`,
  }), { mode: 0o600 });
  const selection = join(dir, "connections.json");
  writeFileSync(selection, JSON.stringify({ connections: {
    personal: "personal.json", shared: "shared.json",
  } }), { mode: 0o600 });
  const calls = [];
  const f = await start(t, {
    connection: loadConnection(selection),
    fetchImpl: surface((input, url, options) => {
      calls.push({ url, authorization: options.headers.authorization, ...input });
      return { format: input.command === "structure" ? "memoir-structure-1" : "memoir-page-view-1" };
    }),
  });
  for (const memoir of ["personal", "shared"]) {
    for (const command of ["structure", "page_view"]) {
      const args = { memoir, ids: true, ...(command === "page_view" ? { page: "page-1" } : { depth: 1 }) };
      assert.equal((await f.call(command, args)).status, 200);
      const actual = calls.at(-1);
      assert.equal(actual.url, memoir === "personal" ? "https://personal.example/m/personal/v1/commands" : "http://127.0.0.1:41001/v1/commands");
      assert.equal(actual.authorization, `Bearer FICTIONAL_${memoir}_SECRET`);
      const { memoir: unused, ...expected } = args;
      assert.deepEqual(actual.arguments, expected);
    }
  }
  const count = calls.length;
  for (const memoir of [undefined, null, "unknown", "toString", "__proto__", { personal: true }]) {
    const response = await f.call("structure", { memoir });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error, "invalid_connection");
  }
  assert.equal(calls.length, count, "invalid selectors must not contact any backend");
  const config = await (await fetch(f.base + "/api/config")).json();
  assert.deepEqual(config.memoirs, [{ name: "personal", label: "personal" }, { name: "shared", label: "shared" }]);
  assert.doesNotMatch(JSON.stringify(config), /SECRET|endpoint|routes|token/);
});

test("Atlas checks owner access on each monitor call and keeps the library distinct from the local connection", async t => {
  let role = "owner";
  const calls = [];
  const endpoint = "https://example.invalid/v1/commands";
  const f = await start(t, {
    connection: { routes: new Map([["desk", {endpoint,token:"FICTIONAL_TOKEN"}]]),memoirs:[{name:"desk",label:"Desk"}] },
    fetchImpl: surface(input => {
      if (input.command === "memoirs") return {format:"memoir-catalog-1", access:role, items:[], next:null};
      if (input.command === "monitor") return {format:"memoir-monitor-1", requests:[]};
      if (input.command === "structure") return {format:"memoir-structure-1"};
      throw Error("Unexpected command");
    },calls),
  });
  const catalogArgs = {memoir:"desk",ids:true,view:"open"};
  assert.equal((await f.call("monitor",catalogArgs)).status,200);
  role = "member";
  assert.equal((await f.call("monitor",catalogArgs)).status,403);
  assert.equal(calls.filter(c=>c.body.input?.command === "monitor").length,1);
  const tree = await fetch(f.base + "/api/command", {method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({command:"structure",arguments:{memoir:"desk",ids:true},library:"team-editor-memory"})});
  assert.equal(tree.status,200);
  assert.deepEqual(calls.at(-1).body.input.arguments,{memoir:"team-editor-memory",ids:true});
});
