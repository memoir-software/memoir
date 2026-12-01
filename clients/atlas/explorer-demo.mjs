import { createDemo } from "./demo.mjs";
import { editorialDemo } from "./editorial-demo.mjs";

export function createExplorerDemo(home) {
  const editor = createDemo("editor");
  const pages = [...home.pages.values()];
  const root = pages[0];
  const allSessions = Array.from({length:24}, (_,i) => {
    const received = new Set([root.id]);
    for (const offset of [1,7,11]) {
      const leaf = pages[(i*offset+offset) % pages.length];
      received.add(leaf.id);
      if (i%3 && leaf.parent) received.add(leaf.parent);
    }
    return {account:i%2 ? "member" : "owner", received};
  });
  const unavailable = {error:"unavailable",message:"This view is unavailable on this connection."};
  return {call(command,args,library) {
    const account = args.memoir || "owner";
    if (account !== "owner" && account !== "member") return unavailable;
    const owner = account === "owner";
    if (library && (library !== "editor" || !owner)) return unavailable;
    const scope = args.scope || (owner ? "memoir" : "mine");
    if (scope === "memoir" && !owner) return unavailable;
    const eligible = allSessions.filter(s => scope === "memoir" || s.account === account);
    if (command === "memoirs") {
      const homeMeta = home.call("structure",{depth:0}).memoir;
      return {format:"memoir-catalog-1", access:owner ? "owner" : "member", reportAudience:"submitter-or-owner", next:null, items:[
        {id:homeMeta.id,name:"home",kind:"ordinary",home:true,tree:true,index:root.id},
        ...(owner ? [{id:"fictional-editor",name:"editor",kind:"editor",home:false,tree:true,index:"e0"}] : [])
      ]};
    }
    if (command === "editorial_view" || command === "monitor") {
      if (!owner && command === "editorial_view") return unavailable;
      if (command === "editorial_view" && args.view === "pages") {
        const subject = pages.find(p => p.title === "Product research") || pages[1] || root;
        const homeId = home.call("structure",{depth:0}).memoir.id;
        const ids = [...new Set([root.id, subject.id])];
        const entries = ids.map(id => ({id, memoir:homeId, title:home.pages.get(id).title,
          hasRules:true, issues:id === subject.id ? 1 : 0, privateEditor:false}));
        const policy = editor.pages.get("e0");
        entries.push({id:policy.id,memoir:"fictional-editor",title:policy.title,hasRules:true,issues:0,privateEditor:true});
        return {format:"memoir-editorial-1",pages:entries,next:null,readingCredit:false};
      }
      const fromEditor = ["rules","issues"].includes(args.view) && editor.pages.has(args.page);
      const result = editorialDemo(command,args,fromEditor ? editor.pages : home.pages,owner);
      if (result.error || command === "monitor") return result;
      return {format:"memoir-editorial-1", ...result};
    }
    if (command === "reading_sample") {
      const candidates = eligible.filter(s => !args.page || s.received.has(args.page));
      const sample = candidates[Math.floor(Math.random()*candidates.length)];
      const nodes = new Map();
      for (const id of sample?.received || []) {
        let page = home.pages.get(id);
        while (page && !nodes.has(page.id)) {
          const {id,title,parent} = page;
          nodes.set(id,{id,title,parent,delivered:sample.received.has(id)});
          page = home.pages.get(parent);
        }
      }
      return {format:"memoir-reading-sample-1",scope,nodes:[...nodes.values()],truncated:false,readingCredit:false};
    }
    const value = (library ? editor : home).call(command,args);
    if (command !== "structure" || value.error) return value;
    const reference = args.reference || value.root.id;
    const matching = eligible.filter(s => s.received.has(reference));
    value.readActivity = library ? null : {...value.readActivity,scope,referenceScore:matching.length};
    for (const node of [value.root,...value.nodes]) {
      const contexts = eligible.filter(s => s.received.has(node.id)).length;
      const shared = matching.filter(s => s.received.has(node.id)).length;
      node.readership = library ? null : {contexts,score:contexts,sharedContexts:shared,sharedScore:shared,reach:matching.length ? shared/matching.length : null};
    }
    return value;
  }};
}
