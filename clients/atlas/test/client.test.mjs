import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { createDemo } from "../demo.mjs";

const settle = async (predicate) => {
  const until = Date.now() + 2000;
  while (!predicate()) {
    if (Date.now() > until) throw Error("UI did not settle");
    await new Promise((r) => setTimeout(r, 2));
  }
};
test("client loads only structure, reads on demand, follows links, rejects late results and rechecks access", async () => {
  const dom = new JSDOM(
    readFileSync(new URL("../src/index.html", import.meta.url), "utf8"),
    { url: "http://127.0.0.1:9999" },
  );
  for (const key of ["window", "document", "localStorage", "HTMLElement"])
    globalThis[key] = dom.window[key];
  globalThis.CSS = { escape: (s) => s };
  globalThis.matchMedia = () => ({ matches: true });
  globalThis.ResizeObserver = class {
    observe() {}
  };
  globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);
  globalThis.cancelAnimationFrame = clearTimeout;
  dom.window.HTMLElement.prototype.scrollIntoView = () => {};
  Object.defineProperty(dom.window.HTMLElement.prototype, "clientWidth", {
    get() {
      return 1000;
    },
  });
  Object.defineProperty(dom.window.HTMLElement.prototype, "clientHeight", {
    get() {
      return 580;
    },
  });
  const fixture = createDemo("life"),
    calls = [];
  let heldPage = null,
    release,
    denied = false;
  globalThis.fetch = async (url, options) => {
    if (url === "/api/config")
      return Response.json({
        demo: true,
        memoirs: [{ name: null, label: "Alex" }],
      });
    const call = JSON.parse(options.body);
    calls.push(call);
    if (call.command === "page_view" && denied)
      return Response.json({ error: "unavailable" }, { status: 400 });
    if (call.command === "page_view" && call.arguments.page === heldPage)
      await new Promise((r) => (release = r));
    return Response.json(fixture.call(call.command, call.arguments));
  };
  await import("../src/app.js");
  assert.deepEqual(
    calls.map((c) => c.command),
    ["structure", "memoirs"],
  );
  assert.ok(document.querySelectorAll(".graph-node:not(.root-node)").length === 6);
  assert.equal(document.querySelector("#reader").hidden, true);
  const read = (text) =>
    [...document.querySelectorAll("#constellation button")]
      .find((b) => b.getAttribute("aria-label") === `Read ${text}`)
      .click();
  read("People & belonging");
  await settle(() => document.querySelector(".reader-children"));
  assert.equal(calls.filter((c) => c.command === "page_view").length, 1);
  assert.equal(
    document.querySelector("#reader h2").textContent,
    "People & belonging",
  );
  document.querySelector("#reader a[data-page]").click();
  await settle(
    () =>
      document.querySelector("#reader h2")?.textContent === "Family" &&
      document.querySelector(".reader-children"),
  );
  assert.match(
    document.querySelector(".reader-path").textContent,
    /People & belonging/,
  );
  document.querySelector("#reader a[data-page]").click();
  await settle(
    () =>
      document.querySelector("#reader h2")?.textContent === "Sunday lunches",
  );
  assert.match(
    document.querySelector(".body").textContent,
    /Music in the kitchen/,
  );
  document.querySelector(".explore-button").click();
  await settle(() =>
    document
      .querySelector("#breadcrumbs")
      .textContent.includes("Sunday lunches"),
  );
  assert.equal(document.querySelector("#reader").hidden, true);
  assert.match(
    document.querySelector("#breadcrumbs").textContent,
    /Family.*Sunday lunches/,
  );
  document.querySelector("#breadcrumbs button").click();
  await settle(
    () => document.querySelectorAll('.graph-node[data-level="1"]').length === 6,
  );
  heldPage = [...fixture.pages.values()].find(
    (p) => p.title === "People & belonging",
  ).id;
  read("People & belonging");
  await settle(() => release);
  read("Work & purpose");
  await settle(
    () =>
      document.querySelector("#reader h2")?.textContent === "Work & purpose",
  );
  release();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(
    document.querySelector("#reader h2").textContent,
    "Work & purpose",
  );
  heldPage = null;
  const before = calls.filter((c) => c.command === "page_view").length;
  denied = true;
  read("Work & purpose");
  await settle(
    () =>
      document.querySelector("#reader h2")?.textContent === "Page unavailable",
  );
  assert.equal(
    calls.filter((c) => c.command === "page_view").length,
    before + 1,
  );
  assert.doesNotMatch(
    document.querySelector("#reader").textContent,
    /A place for the stories/,
  );
  dom.window.close();
});
