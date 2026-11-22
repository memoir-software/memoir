import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { createDemo } from "../demo.mjs";
const settle = async (fn) => {
  const end = Date.now() + 2000;
  while (!fn()) {
    if (Date.now() > end) throw Error("UI did not settle");
    await new Promise((r) => setTimeout(r, 2));
  }
};
test("a thousand branches paginate with bounded DOM, back navigation and a stale-cursor recovery", async () => {
  const dom = new JSDOM(
    readFileSync(new URL("../src/index.html", import.meta.url), "utf8"),
    { url: "http://127.0.0.1:9998" },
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
    get: () => 390,
  });
  Object.defineProperty(dom.window.HTMLElement.prototype, "clientHeight", {
    get: () => 355,
  });
  const fixture = createDemo("wide");
  let stale = false;
  globalThis.fetch = async (url, options) => {
    if (url === "/api/config")
      return Response.json({
        demo: true,
        memoirs: [{ name: null, label: "Alex" }],
      });
    const { command, arguments: args } = JSON.parse(options.body);
    return args.cursor && stale
      ? Response.json({ error: "stale_cursor" }, { status: 400 })
      : Response.json(fixture.call(command, args));
  };
  await import("../src/app.js");
  const rows = () =>
    document.querySelectorAll('.graph-node[data-level="1"]');
  assert.equal(rows().length, 50);
  assert.match(rows()[0].textContent, /Team 0001/);
  document.querySelector('[data-key="next:p0"]').focus();
  document.querySelector('[data-key="next:p0"]').click();
  await settle(() => /Team 0051/.test(rows()[0]?.textContent));
  assert.match(rows()[0].textContent, /Team 0051/);
  assert.equal(document.activeElement.dataset.key, "next:p0", "pagination keeps keyboard focus after loading");
  assert.ok(document.querySelector('[data-key="previous:p0"]'));
  document.querySelector('[data-key="previous:p0"]').click();
  await settle(() => /Team 0001/.test(rows()[0]?.textContent));
  assert.match(rows()[0].textContent, /Team 0001/);
  stale = true;
  document.querySelector('[data-key="next:p0"]').click();
  await settle(() => !document.querySelector("#notice").hidden);
  assert.match(document.querySelector("#notice").textContent, /changed/);
  document.querySelector("#notice button").click();
  await settle(
    () =>
      document.querySelector("#notice").hidden &&
      !document.querySelector("#map").hasAttribute("aria-busy"),
  );
  assert.equal(rows().length, 50);
  assert.equal(document.querySelectorAll(".graph-node:not(.root-node)").length, 50);
  assert.match(
    document.querySelector("#status").textContent,
    /50 child pages shown/,
  );
  dom.window.close();
});
