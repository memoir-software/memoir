import assert from "node:assert/strict";
import test from "node:test";
import {JSDOM} from "jsdom";
import {createEditorial} from "../src/editorial.js";
import {editorialDemo} from "../editorial-demo.mjs";
import {createDemo} from "../demo.mjs";

function setup(intercept, supportsEditorial) {
  const doc = new JSDOM("<main></main>").window.document;
  const container = doc.querySelector("main");
  const {pages} = createDemo();
  const calls = [], opened = [];
  const controller = createEditorial({
    container, supportsEditorial,
    async call(command,args,signal) {
      calls.push({command,args,signal});
      const value = intercept?.(command,args,signal) ?? editorialDemo(command,args,pages);
      if (value?.error) throw Error(value.message);
      return value;
    },
    openPage:(...args) => opened.push(args),
  });
  const click = async (text, region = container) => {
    const node = [...region.querySelectorAll("button")].find(b => b.textContent.includes(text));
    assert.ok(node, `Control visible: ${text}`);
    node.click();
    await new Promise(resolve => setImmediate(resolve));
  };
  return {doc,container,controller,pages,calls,opened,click};
}

test("editor investigations open first; submissions, outcomes, work and paged records open on demand", async () => {
  const {container,controller,calls,click,opened} = setup();
  await controller.show("activity");
  assert.deepEqual(calls.map(c => c.args.view), ["runs","open"]);
  assert.match(container.textContent,/What prompted itReaders looked/);
  assert.match(container.textContent,/Editor’s decisionThe clearer route/);
  assert.match(container.textContent,/Published by this runNo page or rule change/);
  await click("Scribe requests");
  assert.deepEqual(calls.slice(-2).map(c => c.args.view), ["open","done"]);
  assert.ok(calls.every(c => c.args.ids));
  await click("Your session report");
  assert.match(container.textContent, /Item 1 · Saved/);
  assert.match(container.textContent, /original submission and reply are restricted/);
  await click("Open published page");
  assert.equal(opened[0][1], "fictional-northstar");
  await click("Scribe requests");
  await click("Clarify how readers");
  assert.match(container.textContent, /I added a direct route/);
  const work = [...container.querySelectorAll("section")].find(section => section.querySelector("h3")?.textContent === "Scribe work");
  await click("Scribe", work);
  await click("Browse recorded events");
  assert.doesNotMatch(container.textContent, /Review the fictional/);
  await click("Include model inputs");
  await click("Model input");
  assert.match(container.textContent, /Review the fictional field-note page/);
  await click("Recorded events");
  assert.ok(container.querySelector("button[aria-pressed=true]").textContent.includes("Include"));
});

test("page rules, issues, associated requests and editor sessions preserve their distinct meanings", async () => {
  const {container,controller,pages,calls,click,opened} = setup();
  const page = [...pages.values()].find(p => p.title === "Product research");
  await controller.show("page", page);
  assert.equal(calls.at(-1).args.page, page.id);
  assert.match(container.textContent, /Northstar StudioInherited/);
  await click("Open Northstar Studio");
  assert.equal(opened[0][0], "p0");
  await click("Page issues");
  assert.match(container.textContent, /Considered.*Reported outcome/);
  await click("Open originating request");
  assert.match(container.textContent, /Scribe’s reply/);
  await click("Product research");
  await click("Open editor run");
  assert.match(container.textContent, /Working sessions/);
  await click("Product research");
  assert.ok(container.textContent.includes("Page issues") || opened.some(([id]) => id === page.id));
});

test("a refused editor operation keeps navigation and retry available", async () => {
  const {container,controller,click} = setup((command,args) => {
    if (command === "editorial_view" && args.view === "runs") throw Error("Update this server to inspect editor runs.");
  });
  await controller.show("activity");
  assert.match(container.textContent, /Update this server/);
  await click("Scribe requests");
  assert.match(container.textContent, /Open requests/);
});

test("reset cancels outstanding operations and rejects stale responses even when upstream ignores abort", async () => {
  let finish;
  const {container,controller,calls} = setup((command,args) => {
    if (args.view === "runs") return new Promise(resolve => {finish=resolve;});
  });
  const pending = controller.show("activity");
  controller.reset();
  assert.ok(calls.every(c => c.signal.aborted));
  finish({runs:[]});
  await pending;
  assert.equal(container.textContent, "");
});

test("opens a published page in the memoir returned by the server", async () => {
  const {controller,container,click,opened} = setup();
  await controller.show("activity");
  await click("Scribe requests");
  await click("Clarify how readers");
  await click("Published changes");
  await click("Product research");
  assert.equal(opened[0][1], "fictional-northstar");
  assert.equal(container.querySelector("h2").textContent, "Published changes");
});

test("an older server keeps request and event browsing without unsupported links or calls", async () => {
  const {container,controller,click,calls} = setup(undefined, () => false);
  await controller.show("activity");
  assert.doesNotMatch(container.textContent, /Editor runs/);
  await click("Clarify how readers");
  assert.doesNotMatch(container.textContent, /Published changes/);
  const work = [...container.querySelectorAll("section")].find(section => section.querySelector("h3")?.textContent === "Scribe work");
  await click("Scribe", work);
  assert.doesNotMatch(container.textContent, /Published changes/);
  await click("Browse recorded events");
  await click("Published changes");
  assert.ok(calls.every(c => c.command === "monitor"));
  await controller.show("page",{id:"fictional",title:"Fictional guide"});
  assert.match(container.textContent, /Update Memoir/);
  assert.ok(calls.every(c => c.command === "monitor"));
});

test("the editor-memory demo returns rules and issues from its own tree", () => {
  const library = new Map([["e0",{id:"e0",title:"Editor’s memoir",parent:null}],
    ["e1",{id:"e1",title:"Editorial decisions",parent:"e0"}]]);
  const {rules} = editorialDemo("editorial_view", {view:"rules",page:"e1"}, library);
  assert.deepEqual(rules.map(r => r.page), ["e0","e1"]);
  const {issues} = editorialDemo("editorial_view", {view:"issues",page:"e1"}, library);
  assert.equal(issues[0].considerationState,"pending");
  assert.equal(issues[0].request,null);
  assert.ok(editorialDemo("editorial_view", {view:"issues",page:"p0"}, library).error);
});
