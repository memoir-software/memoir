import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
const dom = new JSDOM("<!doctype html><body></body>");
globalThis.window = dom.window;
globalThis.document = dom.window.document;
const { renderMarkdown } = await import("../src/markdown.js");
test("tables, code, footnotes and exact authorized wiki links render with no executable HTML", () => {
  const md =
    '# A page\n\nA **memory** and → [[Renamed page]]. Unknown [[Foreign]].\n\n| A | B |\n| - | - |\n| one | two |\n\n```js\nconst x = "[[code]]";\n```\n\nA note[^1].\n\n[^1]: Its source.\n\n<script>alert(1)</script><img src="https://evil.example/track" onerror="alert(1)"><a href="javascript:alert(1)">bad</a><iframe src="https://evil.example"></iframe>';
  const start = md.indexOf("→ [["),
    end = md.indexOf("]].") + 2;
  const html = renderMarkdown(md, [
    {
      start,
      end,
      text: "→ [[Renamed page]]",
      target: { id: "p_stable", title: "New title", name: "new-title" },
    },
  ]);
  const body = document.createElement("div");
  body.innerHTML = html;
  assert.equal(body.querySelectorAll("table").length, 1);
  assert.match(body.querySelector("pre").textContent, /\[\[code\]\]/);
  assert.equal(body.querySelectorAll("a[data-page]").length, 1);
  assert.equal(body.querySelector("a[data-page]").dataset.page, "p_stable");
  assert.match(body.textContent, /Its source/);
  assert.equal(body.querySelectorAll("script,img,iframe,form").length, 0);
  assert.equal(body.querySelector('[href^="javascript:"]'), null);
  assert.match(body.textContent, /Foreign/);
});
test("external links are deliberate and raw HTML cannot forge unauthorized internal routes", () => {
  const html = renderMarkdown(
    '[Example](https://example.com)\n\n<a data-page="private" href="#page=private">Forged</a>\n\n![Remote image](https://example.com/image.png)',
  );
  const body = document.createElement("div");
  body.innerHTML = html;
  assert.equal(body.querySelectorAll("img").length, 0);
  assert.equal(body.querySelectorAll("[data-page]").length, 0);
  assert.equal(body.querySelector("a").rel, "noopener noreferrer");
  assert.equal(body.querySelector("a").target, "_blank");
});
test("resolved links read as titles and cited sources read as names, once per footnote", () => {
  const md =
    "# Notes\n\nSee [[p_local]], [[p_shared]] and [[p_gone]]. Folder https://example.com/course.[^drive] Pair.[^a][^b] Again.[^a]\n\n[^drive]: s_drive\n[^a]: s_mail\n[^b]: s_lost\n";
  const at = (text) => ({ start: md.indexOf(text), end: md.indexOf(text) + text.length, text });
  const html = renderMarkdown(
    md,
    [
      { ...at("[[p_local]]"), target: { id: "p_local", name: "plan:-q3", title: "Plan: Q3" } },
      { ...at("[[p_shared]]"), target: { id: "p_shared", name: "roadmap", title: "Shared roadmap", memoir: { id: "m_team", name: "Fictional Team" } } },
      { ...at("[[p_gone]]"), target: null },
    ],
    [
      { label: "drive", source: { id: "s_drive", title: "Course folder", captured: "2026-10-21T10:00:00Z" } },
      { label: "a", source: { id: "s_mail", title: "Email from Robin", captured: "2026-10-20T10:00:00Z" } },
      { label: "b", source: null },
    ],
  );
  const body = document.createElement("div");
  body.innerHTML = html;
  assert.doesNotMatch(body.textContent, /\bp_|\bs_/);
  assert.equal(body.querySelector("a[data-page]").textContent, "Plan: Q3");
  assert.equal(body.querySelectorAll("a[data-page]").length, 1);
  assert.equal(body.querySelector(".foreign-link").textContent, "Shared roadmap");
  assert.match(body.querySelector(".foreign-link").title, /Fictional Team/);
  assert.match(body.textContent, /Unavailable page/);
  assert.equal(body.querySelector('a[href^="https://"]').getAttribute("href"), "https://example.com/course");
  const items = body.querySelectorAll("section.footnotes li");
  assert.equal(items.length, 3);
  assert.match(items[0].textContent, /Course folder · Oct 21, 2026/);
  assert.match(items[1].textContent, /Email from Robin.*cited 2 times/);
  assert.equal(items[1].querySelectorAll('a[href^="#footnote-ref-"]').length, 1);
  assert.match(items[2].textContent, /Source unavailable/);
  const pair = [...body.querySelectorAll("sup")].map((s) => s.textContent);
  assert.deepEqual(pair, ["1", "2", ",3", "2"]);
});
test("an older server without citations keeps stored source identifiers", () => {
  const html = renderMarkdown("Note.[^a]\n\n[^a]: s_kept\n", []);
  assert.match(html, /s_kept/);
});
