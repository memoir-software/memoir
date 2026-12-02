/** Real account command-surface acceptance with two fictional independent servers.
 * node test/independent-core.mjs /absolute/path/to/memoir/checkout
 * No provider, private connection or live database is used. */
import assert from "node:assert/strict";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { once } from "node:events";
import { createAtlasServer, loadConnection } from "../server.mjs";

assert.ok(process.argv[2], "Pass a current Memoir source checkout.");
const source = resolve(process.argv[2]);
const mod = (path) => import(pathToFileURL(resolve(source, path)));
const [{ createUnitEngine }, { createMemoryService }] = await Promise.all([
  mod("src/unit.ts"), mod("src/memory-service.ts"),
]);
const dir = mkdtempSync(join(tmpdir(), "atlas-independent-core-"));
const engines = [], servers = [], pages = new Map();
try {
  for (const name of ["personal", "shared"]) {
    const { engine, unit } = createUnitEngine(join(dir, name), `fictional-${name}`, crypto.randomUUID());
    engines.push(engine);
    const account = engine.createAccount(unit.memoir, `Fictional ${name} reader`, true);
    pages.set(name, unit.ordinary.root);
    const server = createMemoryService(engine);
    servers.push(server);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    writeFileSync(join(dir, `${name}.json`), JSON.stringify({
      endpoint: `http://127.0.0.1:${server.address().port}/v1/commands`,
      token: account.token,
    }), { mode: 0o600 });
  }
  const config = join(dir, "connections.json");
  writeFileSync(config, JSON.stringify({ connections: {
    personal: "personal.json", shared: "shared.json",
  } }), { mode: 0o600 });
  const atlas = createAtlasServer({ connection: loadConnection(config) });
  servers.push(atlas);
  atlas.listen(0, "127.0.0.1");
  await once(atlas, "listening");
  const call = async (command, args) => {
    const r = await fetch(`http://127.0.0.1:${atlas.address().port}/api/command`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ command, arguments: { ids: true, ...args } }),
    });
    return { status: r.status, value: await r.json() };
  };
  for (const memoir of pages.keys()) {
    const tree = await call("structure", { memoir, depth: 1, limit: 2 });
    assert.equal(tree.status, 200);
    assert.equal(tree.value.format, "memoir-structure-1");
    assert.equal(tree.value.root.id, pages.get(memoir));
    const page = await call("page_view", { memoir, page: tree.value.root.id });
    assert.equal(page.status, 200);
    assert.equal(page.value.format, "memoir-page-view-1");
    assert.equal(page.value.page.id, tree.value.root.id);
    assert.equal(typeof page.value.markdown, "string");
    const foreign = await call("page_view", {
      memoir, page: pages.get(memoir === "personal" ? "shared" : "personal"),
    });
    assert.equal(foreign.status, 400);
  }
  assert.equal((await call("structure", { memoir: "unknown" })).status, 400);
  console.log("PASS: two real independent Memoir servers; structure, page_view and cross-server page refusal.");
} finally {
  for (const server of servers.reverse()) {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
  for (const engine of engines) engine.close();
  rmSync(dir, { recursive: true, force: true });
}
