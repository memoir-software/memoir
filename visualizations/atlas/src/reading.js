const element = (tag, text, cls) => {
  const el = document.createElement(tag);
  if (text != null) el.textContent = text;
  if (cls) el.className = cls;
  return el;
};
const action = (label, fn, cls = "outline-button") => {
  const el = element("button", label, cls);
  el.type = "button";
  el.onclick = fn;
  return el;
};

// Parent edges are current page relationships. A connector is not a recorded delivery.
function sampleTree(nodes, openPage) {
  const children = new Map(), known = new Set(nodes.map(n => n.id)), visited = new Set();
  for (const n of nodes) {
    const parent = known.has(n.parent) ? n.parent : null;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(n);
  }
  function branch(parent) {
    const list = element("ul");
    for (const n of children.get(parent) || []) {
      if (visited.has(n.id)) continue;
      visited.add(n.id);
      const item = element("li");
      const link = action(n.title, () => openPage(n.id), n.delivered ? "sample-page delivered" : "sample-page connector");
      link.setAttribute("aria-label", n.title + (n.delivered ? ", delivered" : ", connecting ancestor"));
      item.append(link);
      if (children.has(n.id)) item.append(branch(n.id));
      list.append(item);
    }
    return list;
  }
  const scroller = element("div", null, "sample-tree");
  scroller.append(branch(null));
  return scroller;
}

export function createReading({container, call, openPage}) {
  let request, sampling, page, owner, scope, samplePanel;
  function reset() {
    request?.abort();
    sampling?.abort();
    container.replaceChildren();
  }
  async function draw() {
    sampling?.abort();
    sampling = new AbortController();
    const {signal} = sampling;
    samplePanel.replaceChildren(element("p", "Choosing a session…", "muted"));
    try {
      const sample = await call("reading_sample", {scope, ...(page ? {page:page.id} : {})}, signal);
      if (signal.aborted) return;
      if (!sample.nodes.length) {
        samplePanel.replaceChildren(element("p", "No retained session matches this selection."));
        return;
      }
      const count = sample.nodes.filter(n => n.delivered).length;
      samplePanel.replaceChildren(
        element("p", count + (count === 1 ? " delivered page shown" : " delivered pages shown") + (sample.truncated ? " · Partial tree" : ""), "sample-count"),
        element("p", "Filled dots mark pages delivered to the AI. Hollow dots connect those pages through today’s hierarchy.", "muted"),
        sampleTree(sample.nodes, openPage),
      );
    } catch (err) {
      if (!signal.aborted) samplePanel.replaceChildren(element("p", err.message));
    }
  }
  async function show(options) {
    reset();
    page = options.page;
    owner = options.owner;
    scope = owner ? options.scope || "memoir" : "mine";
    request = new AbortController();
    const {signal} = request;
    const header = element("div", null, "library-heading");
    header.append(element("h1", "Reading sessions"));
    if (owner) {
      const choices = element("div", null, "scope-switch");
      for (const [key, label] of [["memoir","All accounts"], ["mine","My account"]]) {
        const b = action(label, () => show({...options, scope:key}), "");
        b.setAttribute("aria-pressed", String(key === scope));
        choices.append(b);
      }
      header.append(choices);
    }
    const filter = element("div", null, "reading-filter");
    filter.append(element("strong", page ? "Sessions that read " + page.title : "Across this memoir"));
    if (page) filter.append(action("Clear page filter", () => show({...options, page:null, scope}), "text-button"));
    const overview = element("section", null, "reading-card");
    const example = element("section", null, "reading-card");
    const drawButton = action("Sample a session", () => {drawButton.textContent = "Draw another session"; draw();}, "primary-action");
    const exampleHeader = element("div",null,"card-title");
    exampleHeader.append(element("h2","A session’s reading tree"),drawButton);
    samplePanel = element("div",null,"sample-panel");
    samplePanel.setAttribute("aria-live","polite");
    samplePanel.append(element("p","Draw one eligible session to see which parts of the memoir its AI received.", "muted"));
    example.append(exampleHeader,samplePanel);
    overview.append(element("h2", "Readership"),element("p", "Loading…"));
    const columns = element("div", null, "reading-columns");
    columns.append(example, overview);
    container.append(header, filter, columns);
    try {
      const data = await call("structure",{scope, ...(page ? {root:page.id} : {}), depth:1,limit:51},signal);
      if (signal.aborted) return;
      const measured = data.readActivity?.available && data.root.readership?.contexts != null;
      overview.replaceChildren(element("h2","Readership"));
      if (!measured) {
        overview.append(element("p","A readership count is unavailable for this selection."));
        return;
      }
      const count = data.root.readership.contexts;
      overview.append(element("p", count.toLocaleString(), "reading-number"),
        element("p",(scope === "mine" ? "Your AI sessions" : "AI sessions across accounts") + " that received " + data.root.title + " in retained records.", "reading-summary"));
      const ranks = data.nodes.filter(n => n.parent === data.root.id && Number.isFinite(n.readership?.reach) && n.readership.reach > 0)
        .sort((a,b) => b.readership.reach - a.readership.reach || a.title.localeCompare(b.title)).slice(0,5);
      if (ranks.length) {
        const title = element("h3","Frequently read child pages");
        const list = element("ol", null, "reach-list");
        for (const n of ranks) {
          const row = element("li");
          const pct = Math.round(100*n.readership.reach);
          row.append(action(n.title, () => openPage(n.id), "rank-link"),element("span",pct+"%"));
          const bar = element("div",null,"reach-bar");
          bar.style.setProperty("--reach", pct+"%");
          row.append(bar); list.append(row);
        }
        overview.append(title,list);
        if (data.next) overview.append(element("p", "Ranked within the first 50 child pages.", "muted"));
      }
      const method = element("details",null,"reading-method");
      method.append(element("summary","How readership is measured"),
        element("p","Each AI session counts once per delivered page, including required preparation. The percentages measure overlap with the reference page, weighting recent sessions more heavily with a 30-day half-life. Opening a page in Atlas adds no reading credit."));
      const dates = data.readActivity;
      if (dates.earliestIncludedContext) method.append(element("p","Earliest session in these results: " + new Date(dates.earliestIncludedContext).toLocaleDateString() + "."));
      if (dates.asOf) method.append(element("p","Snapshot taken " + new Date(dates.asOf).toLocaleString() + "."));
      overview.append(method);
    } catch (err) {
      if (!signal.aborted) overview.replaceChildren(element("p",err.message));
    }
  }
  return {show, reset};
}
