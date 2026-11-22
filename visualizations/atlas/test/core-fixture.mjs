/** Launch Atlas against a real Memoir engine containing fictional data only.
 * node test/core-fixture.mjs /path/to/memoir/checkout [PORT]
 * No real connection file, provider, account or database is opened. */
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { once } from "node:events";
import { createDemo } from "../demo.mjs";
import { createAtlasServer } from "../server.mjs";
const source = resolve(process.argv[2] || ""),
  port = Number(process.argv[3] || 0);
const mod = (path) => import(pathToFileURL(resolve(source, path)));
const [{ createUnitEngine }, { row }, { createMemoryService }] =
  await Promise.all([
    mod("src/unit.ts"),
    mod("src/store.ts"),
    mod("src/memory-service.ts"),
  ]);
const directory = mkdtempSync(tmpdir() + "/atlas-core-fictional-"),
  { engine, unit } = createUnitEngine(resolve(directory, "unit"), "northstar-fictional", crypto.randomUUID()),
  found = { memoir: unit.memoir, index: unit.ordinary.root },
  account = engine.createAccount(found.memoir, "Fictional Atlas reader", true);
const member = engine.createAccount(found.memoir, "Fictional Atlas member");
const secondMember = engine.createAccount(found.memoir, "Fictional Atlas second member");
const demo = createDemo(),
  names = new Set();
engine.store.transaction(() => {
  for (const n of demo.pages.values()) {
    const id = n.id === "p0" ? found.index : n.id,
      parent = n.parent === "p0" ? found.index : n.parent;
    const title = names.has(n.title) ? `${n.title} (${n.id})` : n.title;
    names.add(title);
    const links = [...n.body.matchAll(/\[\[([^\]]+)\]\]/g)].map((m) => ({
      target: [...demo.pages.values()].find((p) => p.title === m[1])?.id,
      door: true,
    }));
    const page = {
      id,
      memoir: found.memoir,
      parent,
      title,
      name: title.toLowerCase().replaceAll(" ", "-"),
      body: n.body,
      links,
      requires: [],
      revision: crypto.randomUUID(),
      updated: n.updated,
    };
    engine.store.put(row("page", id, found.memoir, page));
    engine.store.put(
      row(
        "revision",
        "rev_" + crypto.randomUUID(),
        found.memoir,
        { page, reason: "fictional Atlas integration fixture" },
        "",
        id,
      ),
    );
  }
});
engine.store.db.prepare('INSERT OR REPLACE INTO config(key,value) VALUES(?,?)').run(`usage-since:${found.memoir}`, new Date(Date.parse(engine.now()) - 180 * 86400000).toISOString());
// Fictional context sets include their complete ancestor paths.
for (let i=0;i<80;i++) {
  const session=engine.contexts.open((i < 60 ? account : i < 75 ? member : secondMember).token, `fictional-${i}`).session;
  const at=new Date(Date.parse(engine.now())-(i<40?120:7)*86400000).toISOString();
  engine.store.db.prepare("UPDATE events SET at=? WHERE subject=? AND type='session_started'").run(at,session);
  const selected=new Set([found.index]);
  const candidates=[...demo.pages.values()];
  const picks=[candidates[(i*17)%candidates.length],candidates[(i*11)%candidates.length]];
  if(i%3===0)picks.push(candidates.find(p=>p.title==='Engineering'));
  for (let page of picks) while(page){selected.add(page.id==='p0'?found.index:page.id);page=demo.pages.get(page.parent);}
  for(const id of selected)engine.store.db.prepare('INSERT INTO credits VALUES(?,?,?,?)').run(session,id,'fictional',at);
}
// Seed one completed editorial investigation. These records let the same
// browser fixture exercise actual server projections as well as the page tree.
engine.store.transaction(() => {
  const page = [...demo.pages.values()].find(p => p.title === "Product research");
  const home = found.memoir, actor = "editor:" + home, at = engine.now();
  const task = "task_fixture_editor", scribe = "task_fixture_scribe", batch = "batch_fixture";
  engine.store.put(row("companion","companion:" + page.id,home,{
    text:"# This page\n\nIdentify the research method.\n\n# Everything below",revision:"fixture-rules",
  },actor,page.id));
  engine.store.put(row("task",task,home,{role:"editor",created:at,completion:"Confirmed the published repair.",outcome:"success"},actor,"","finished"));
  engine.store.put(row("editor-cycle","cycle:" + task,home,{editorWork:{kind:"issues",page:page.id,issues:["issue_fixture"],considered:true}},actor,task));
  engine.store.put(row("session","ctx_fixture_editor",home,{role:"editor",memoir:home,account:actor,task},actor,task,"closed"));
  engine.event(home,actor,"private",task,"session_started",{session:"ctx_fixture_editor",role:"editor"});
  engine.event(home,actor,"private",task,"editor_considered",{text:"The scribe already added the research method. No further edit is necessary."});
  const title = "Clarify the field research method";
  engine.store.put(row("task",scribe,home,{role:"report",created:at,batch,assignment:title,completion:"Published the clarification."},"report:" + home,"","finished"));
  engine.store.put(row("batch",batch,home,{kind:"report",task:scribe,items:[{item:1,text:title + ". " + "Keep the original observations and qualifications together. ".repeat(7) + "Include the date of the final interview."}],reply:{at,text:"Updated the research page."}},member.account,"","replied"));
  engine.store.put(row("curation-issue","issue_fixture",home,{created:at,task:scribe,batch,observation:"The method was unclear.",outcome:"Added the method.",considered:{task}},actor,page.id,"considered"));
  engine.store.put(row("curation-issue","issue_fixture_open",home,{created:at,observation:"Readers still need a date for the last interview.",outcome:"Awaiting a source for the date."},actor,page.id,"pending"));
  engine.store.put(row("publication","pub_fixture",home,{},"report:" + home,scribe));
  engine.store.put(row("revision","rev_fixture",home,{page:engine.store.get(page.id).data,reason:"pub_fixture"},"",page.id));
});
const core = createMemoryService(engine);
core.listen(0, "127.0.0.1");
await once(core, "listening");
const accounts = [["owner",account],["member",member],["second",secondMember]];
const endpoint = `http://127.0.0.1:${core.address().port}/v1/commands`;
const atlas = createAtlasServer({
  connection: {
    routes:new Map(accounts.map(([name,value]) => [name,{endpoint, token:value.token}])),
    memoirs:accounts.map(([name]) => ({name,label:"Fictional " + name})),
  },
});
atlas.listen(port, "127.0.0.1");
await once(atlas, "listening");
console.log(
  `Fictional real-core Atlas: http://127.0.0.1:${atlas.address().port}`,
);
async function close() {
  atlas.closeAllConnections();
  core.closeAllConnections();
  await Promise.all([
    new Promise((r) => atlas.close(r)),
    new Promise((r) => core.close(r)),
  ]);
  engine.close();
  rmSync(directory, { recursive: true, force: true });
}
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => close().then(() => process.exit(0)));
