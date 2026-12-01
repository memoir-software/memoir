import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { createDemo } from "../demo.mjs";

const settle = async (fn) => {
  const end = Date.now() + 10000;
  while (!fn()) {
    if (Date.now() > end) throw Error("UI did not settle");
    await new Promise((r) => setTimeout(r, 2));
  }
};
test("all company sections keep names and subtree counts; explicit expansion, focus, cancellation and revision safety", async () => {
  const dom = new JSDOM(
    readFileSync(new URL("../src/index.html", import.meta.url), "utf8"),
    { url: "http://127.0.0.1:9997" },
  );
  for (const key of ["window", "document", "localStorage", "HTMLElement"])
    globalThis[key] = dom.window[key];
  globalThis.CSS = { escape: (s) => s };
  globalThis.matchMedia = () => ({ matches: true });
  dom.window.HTMLElement.prototype.scrollIntoView = () => {};
  const f = createDemo("company"),
    calls = [];
  const root = [...f.pages.values()][0];
  const direct = [...f.pages.values()].filter((p) => p.parent === root.id);
  let hold = null,
    release,
    stale = false,
    deny = false,
    dense = false;
  globalThis.fetch = async (url, options) => {
    if (url === "/api/config")
      return Response.json({
        demo: true,
        memoirs: [
          { name: "company", label: "Northstar Studio" },
          { name: "other", label: "Other team" },
        ],
      });
    const { command, arguments: args } = JSON.parse(options.body);
    calls.push({ command, args });
    if (command === "structure" && args.root === hold)
      await new Promise((r) => (release = r));
    if (deny) return Response.json({ error: "unauthorized" }, { status: 401 });
    const result = f.call(command, args);
    if (dense && command === "structure") {
      if (!args.root || args.root === root.id) {
        result.nodes = result.nodes.map((n) => ({
          ...n,
          childCount: n.id === root.id ? 25 : 50,
          descendantCount: n.id === root.id ? 1275 : 50,
        }));
        result.root = { ...result.root, descendantCount: 1275 };
      } else {
        result.root = { ...result.root, childCount: 50, descendantCount: 50 };
        result.nodes = [
          result.root,
          ...Array.from({ length: 50 }, (_, i) => ({
            id: `${args.root}-leaf-${i}`,
            title: `Finding ${i + 1}`,
            parent: args.root,
            childCount: 0,
            descendantCount: 0,
            depth: 1,
          })),
        ];
        result.next = null;
      }
    }
    if (stale) result.contentRevision++;
    return Response.json(result);
  };
  await import("../src/app.js");
  const titles = () =>
    [
      ...document.querySelectorAll(
        '.graph-node[data-level="1"] .node-label',
      ),
    ].map((n) => n.textContent);
  const rows = () => document.querySelectorAll(".graph-node:not(.root-node)");
  const click = (label) => {
    const b = [...document.querySelectorAll("button")].find(
      (n) => n.getAttribute("aria-label") === label,
    );
    assert.ok(b, label);
    b.focus();
    b.click();
  };
  assert.deepEqual(
    titles(),
    direct.map((n) => n.title),
  );
  assert.equal(rows().length, 25);
  const engineering = [...document.querySelectorAll('.graph-node')].find(el => el.querySelector('.node-label').textContent === 'Engineering');
  assert.equal(engineering.querySelector('.node-count').textContent, '5', 'page plus all four descendants, not three direct children');
  const countBefore = engineering.querySelector('.node-count');
  assert.deepEqual(
    calls.map((c) => c.command),
    ["structure", "memoirs"],
  );
  assert.equal(calls[0].args.depth, 1);
  assert.equal(calls[0].args.ids, true);
  assert.doesNotMatch(
    document.body.textContent,
    /Your life|A life, remembered|tucked into|A world that is yours/,
  );
  click("Expand Engineering");
  await settle(() => rows().length === 28);
  assert.equal(calls.at(-1).args.reference,root.id,'expanded nodes keep the visible center as reference');
  assert.equal(document.querySelector('#readership-legend').hidden,false);
  assert.equal(countBefore.textContent, '5', 'expanding does not replace the total with a minus sign');
  assert.deepEqual(
    titles(),
    direct.map((n) => n.title),
  );
  assert.ok(
    [...document.querySelectorAll(".node-label")].some(
      (n) => n.textContent === "Engineering — research",
    ),
  );
  assert.equal(
    calls.some((c) => c.command === "page_view"),
    false,
  );
  click("Collapse Engineering");
  assert.equal(rows().length, 25);
  assert.equal(document.querySelector('#expand-level'), null, 'no bulk-expansion action');
  click('Expand Engineering');
  await settle(() => rows().length === 28);
  click('Expand Design');
  await settle(() => rows().length === 31);
  click('Expand Engineering — research');
  await settle(() => rows().length === 32);
  assert.deepEqual(titles(), direct.map(n => n.title));
  click('Collapse Engineering');
  assert.equal(rows().length, 28, 'other expanded branches remain open');
  document.querySelector('#collapse-all').click();
  assert.equal(rows().length, 25);
  assert.equal(calls.some(c => c.command === 'page_view'), false);
  click("Focus on Engineering");
  await settle(
    () => document.querySelector("#page-title").textContent === "Engineering",
  );
  assert.equal(rows().length, 3);
  assert.equal(document.querySelector(".root-node").dataset.readReach,"1");
  assert.match(
    document.querySelector("#breadcrumbs").textContent,
    /Northstar Studio.*Engineering/,
  );
  document.querySelector(".root-node .read-page").click();
  await settle(
    () => document.querySelector("#reader h2")?.textContent === "Engineering",
  );
  assert.equal(calls.filter((c) => c.command === "page_view").length, 1);
  await settle(() => document.querySelector(".reader-children"));
  assert.equal(
    document.activeElement,
    document.querySelector("#reader h2"),
    "child navigation must not replace the focused page title",
  );
  document.querySelector(".close-reader").click();
  assert.equal(document.querySelector("#reader").hidden, true);
  document.querySelector("#breadcrumbs button").click();
  await settle(() => rows().length === 25);
  hold = direct[0].id;
  click("Expand Company strategy");
  await settle(() => release);
  click("Collapse Company strategy");
  release();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(
    rows().length,
    25,
    "late expansion must not reopen a collapsed branch",
  );
  hold = direct[1].id;
  release = null;
  click('Expand Product research');
  await settle(() => release);
  click('Expand Design');
  await settle(() => rows().length === 28);
  document.querySelector('#collapse-all').click();
  release();
  await new Promise(r => setTimeout(r, 5));
  assert.equal(rows().length, 25, 'collapse all cancels pending branches');
  hold = null;
  stale = true;
  click("Expand Company strategy");
  await settle(() => !document.querySelector("#notice").hidden);
  assert.equal(
    rows().length,
    0,
    "new and old structure revisions must not be mixed",
  );
  assert.match(document.querySelector("#notice").textContent, /changed/);
  stale = false;
  document.querySelector("#notice button").click();
  await settle(() => rows().length === 25);
  // A delayed result from the previous connection must never repopulate this one.
  release = null;
  hold = direct[1].id;
  click("Expand Product research");
  await settle(() => release);
  const select = document.querySelector("#memoir-select");
  select.value = "other";
  select.onchange();
  await settle(
    () => rows().length === 25 && calls.at(-1).args.memoir === "other",
  );
  release();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(rows().length, 25);
  hold = null;
  deny = true;
  document.querySelector("#refresh").click();
  await settle(() => !document.querySelector("#notice").hidden);
  assert.equal(rows().length, 0);
  assert.equal(document.querySelector("#reader").hidden, true);
  assert.match(
    document.querySelector("#notice").textContent,
    /no longer available/,
  );
  deny = false;
  dense = true;
  document.querySelector("#refresh").click();
  await settle(() => rows().length === 25);
  for (const node of direct.slice(0,12)) {
    click(`Expand ${node.title}`);
    await settle(() => !!document.querySelector(`.graph-node[data-page="${node.id}"][aria-busy="false"]`));
  }
  assert.ok(rows().length <= 600);
  assert.equal(
    titles().length,
    25,
    "capacity must not remove any top-level name",
  );
  assert.match(
    document.querySelector(".branch-error").textContent,
    /Collapse a branch or focus/,
  );
  document.querySelector("#collapse-all").click();
  assert.equal(rows().length, 25);
  dom.window.close();
});

test("fictional shape pagination reaches every direct child without page bodies", () => {
  for (const shape of ["company", "wide", "deep", "empty"]) {
    const f = createDemo(shape),
      ids = new Set();
    let cursor = null;
    do {
      const page = f.call("structure", {
        depth: 1,
        limit: 51,
        ...(cursor ? { cursor } : {}),
      });
      assert.ok(page.nodes.length <= 51);
      assert.equal(JSON.stringify(page).includes('"body"'), false);
      for (const n of page.nodes) {
        assert.ok(!ids.has(n.id));
        ids.add(n.id);
      }
      cursor = page.next;
    } while (cursor);
    assert.equal(ids.size, [...f.pages.values()][0].childCount + 1);
  }
});
