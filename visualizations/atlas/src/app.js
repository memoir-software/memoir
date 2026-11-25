import { createReading } from "./reading.js";
import { createEditorial } from "./editorial.js";
import { renderMarkdown } from "./markdown.js";
import { createConstellation } from "./constellation.js";

const $ = (s) => document.querySelector(s);
const num = (n) => Number(n || 0).toLocaleString();
const PAGE_SIZE = 50,
  MAX_PAGES = 600;
let libraries = [], library = "", catalogRequest, owner = false, modern = false;
let outline = false, layoutChosen = false;
let section = "map", returnSection = null, homePosition = null;
let config,
  tree,
  memoir,
  requestedRoot,
  selected = null,
  readerValue = null;
let viewRequest,
  readerRequest,
  lastTrigger = null,
  pending = false;
let readerChildren = [],
  readerNext = null;
const branches = new Map(),
  pageCache = new Map();
const button = (label, action, className = "") => {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = label;
  b.className = className;
  b.onclick = action;
  return b;
};
const abort = (request) => {
  request?.abort();
  return new AbortController();
};
async function api(command, args, signal, targetLibrary = library) {
  const response = await fetch("/api/command", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      command,
      ...((command === "structure" || command === "page_view") && targetLibrary ? {library: targetLibrary} : {}),
      // Atlas navigates by stable IDs; without ids Memoir answers with names, for AIs.
      arguments: { ...(memoir ? { memoir } : {}), ids: true, ...args },
    }),
    signal,
    cache: "no-store",
  });
  const data = await response.json();
  if (!response.ok || data.error)
    throw Object.assign(
      new Error(data.message || "Memoir is unavailable. Please try again."),
      { code: data.error },
    );
  return data;
}
function message(text, retry) {
  const n = $("#notice");
  n.replaceChildren();
  n.hidden = !text;
  if (!text) return;
  n.append(document.createTextNode(text));
  if (retry) n.append(button("Try again", retry, "text-button"));
}
function describeError(error) {
  if (["stale_cursor", "invalid_cursor"].includes(error.code))
    return "The memoir changed. Refresh to load the current hierarchy.";
  if (["unavailable", "unauthorized"].includes(error.code))
    return "This page or connection is no longer available. Refresh to check access.";
  if (error.code === "unknown_command")
    return "This Memoir server needs the browsing API update before Atlas can connect.";
  if (error.code === "page_too_large")
    return "This page is too large for the reader. Its full text is available through Memoir’s current-page export.";
  return error.message || "Unable to reach Memoir. Please try again.";
}
function cachePage(value) {
  const key = `${memoir || ""}:${value.page.id}:${value.page.revision}:${value.contentRevision}`;
  pageCache.delete(key);
  pageCache.set(key, value);
  while (pageCache.size > 40) pageCache.delete(pageCache.keys().next().value);
}
function newBranch(node) {
  return {
    node,
    children: [],
    expanded: true,
    cursor: null,
    next: null,
    history: [],
    offset: 0,
    loading: false,
    error: null,
    request: null,
  };
}
function dropBranch(id) {
  const branch = branches.get(id);
  if (!branch) return;
  branch.request?.abort();
  for (const child of branch.children) dropBranch(child.id);
  branches.delete(id);
}
function clearView() {
  viewRequest?.abort();
  for (const b of branches.values()) b.request?.abort();
  branches.clear();
  tree = null;
  pageCache.clear();
  closeReader(false);
  $("#breadcrumbs").replaceChildren();
  renderHierarchy();
}
function invalidate(error) {
  clearView();
  message(describeError(error), () => navigate(requestedRoot));
  $("#status").textContent = "Refresh required";
}
async function navigate(root) {
  requestedRoot = root;
  clearView();
  viewRequest = new AbortController();
  const signal = viewRequest.signal;
  pending = true;
  message("");
  $("#map").setAttribute("aria-busy", "true");
  $("#page-title").textContent = "Loading…";
  $("#status").textContent = "Loading hierarchy…";
  renderHierarchy();
  try {
    const result = await api(
      "structure",
      { ...(root ? { root } : {}), depth: 1, limit: PAGE_SIZE + 1 },
      signal,
    );
    if (signal.aborted) return;
    tree = result;
    if (!layoutChosen && window.innerWidth <= 600 && result.root.childCount > 12) layout(true);
    $("#library-title").textContent = libraries.find(i => i.name === library)?.kind === "editor" ? "Editor’s memoir" : result.memoir.name;
    const branch = newBranch(result.root);
    branch.children = result.nodes.filter((n) => n.parent === result.root.id);
    branch.next = result.next;
    branches.set(result.root.id, branch);
    $("#page-title").textContent =
      result.root.id === result.memoir.index
        ? result.memoir.name
        : result.root.title;
    document.title = `${result.root.title} · Memoir Atlas`;
    renderBreadcrumbs();
  } catch (error) {
    if (signal.aborted) return;
    $("#page-title").textContent = "Hierarchy unavailable";
    message(describeError(error), () => navigate(root));
    $("#status").textContent = "Connection unavailable";
  } finally {
    if (!signal.aborted) {
      pending = false;
      $("#map").removeAttribute("aria-busy");
      renderHierarchy();
      if (tree && section === "map") $("#page-title").focus();
    }
  }
}
function visibleNodes() {
  const result = [];
  const visit = (id, level) => {
    const b = branches.get(id);
    if (!b?.expanded) return;
    for (const node of b.children) {
      result.push({ node, level });
      visit(node.id, level + 1);
    }
  };
  if (tree) visit(tree.root.id, 1);
  return result;
}
async function loadBranch(
  node,
  cursor = null,
  history = [],
  offset = 0,
) {
  if (!tree) return false;
  let b = branches.get(node.id);
  const created = !b;
  if (!b) {
    b = newBranch(node);
    branches.set(node.id, b);
  }
  b.request = abort(b.request);
  const request = b.request;
  b.expanded = true;
  b.loading = true;
  b.error = null;
  const signal = AbortSignal.any([
    viewRequest.signal,
    b.request.signal,
  ]);
  renderHierarchy();
  try {
    const result = await api(
      "structure",
      {
        root: node.id,
        reference: tree.root.id,
        depth: 1,
        limit: cursor ? PAGE_SIZE : PAGE_SIZE + 1,
        ...(cursor ? { cursor } : {}),
      },
      signal,
    );
    if (signal.aborted || branches.get(node.id) !== b) return false;
    if (result.contentRevision !== tree.contentRevision)
      throw Object.assign(new Error(), { code: "stale_cursor" });
    const children = result.nodes.filter((n) => n.parent === node.id);
    // Replace one sibling window; its descendants cannot survive its removal.
    const countSubtree = (id) => {
      const current = branches.get(id);
      return current
        ? current.children.reduce(
            (n, child) => n + 1 + countSubtree(child.id),
            0,
          )
        : 0;
    };
    if (
      visibleNodes().length - countSubtree(node.id) + children.length >
      MAX_PAGES
    )
      throw new Error(
        "This view has reached 600 pages. Collapse a branch or focus on a page to expand further.",
      );
    for (const child of b.children) dropBranch(child.id);
    Object.assign(b, {
      node: result.root,
      children,
      next: result.next,
      cursor,
      history,
      offset,
    });
    return true;
  } catch (error) {
    if (signal.aborted) return false;
    if (["stale_cursor", "invalid_cursor"].includes(error.code))
      invalidate(error);
    else {
      b.error = { error, cursor, history, offset };
      if (["unavailable", "unauthorized"].includes(error.code)) {
        for (const child of b.children) dropBranch(child.id);
        b.children = [];
        b.next = null;
        b.history = [];
        closeReader(false);
        pageCache.clear();
      }
    }
    return false;
  } finally {
    if (b.request === request && branches.get(node.id) === b) {
      b.loading = false;
      if (created && signal.aborted) dropBranch(node.id);
      renderHierarchy();
    }
  }
}
function toggleBranch(node) {
  if (branches.has(node.id)) {
    dropBranch(node.id);
    renderHierarchy();
  } else loadBranch(node);
}
function renderBreadcrumbs() {
  const nav = $("#breadcrumbs");
  nav.replaceChildren();
  nav.hidden = tree.root.id === tree.memoir.index;
  if (tree.breadcrumbsTruncated)
    nav.append(
      button(tree.memoir.name, () => navigate()),
      document.createTextNode(" / … / "),
    );
  [...tree.breadcrumbs.filter((p) => p.id !== tree.root.id), tree.root].forEach(
    (p, i) => {
      if (i) {
        const slash = document.createElement("span");
        slash.textContent = "/";
        slash.setAttribute("aria-hidden", "true");
        nav.append(slash);
      }
      const b = button(
        p.id === tree.memoir.index ? tree.memoir.name : p.title,
        () => navigate(p.id),
      );
      if (p.id === tree.root.id) b.setAttribute("aria-current", "location");
      nav.append(b);
    },
  );
}
function branchRow(
  node,
  i,
  readAction = () => openPage(node.id),
  exploreAction = () => navigate(node.id),
) {
  const row = document.createElement("div");
  row.className = "branch-row";
  const read = button(node.title, readAction, "read-branch");
  read.setAttribute("aria-label", `Read ${node.title}`);
  row.append(read);
  if (node.childCount) {
    const b = button("↗", exploreAction, "focus-page");
    b.setAttribute("aria-label", `Focus on ${node.title}`);
    row.append(b);
  }
  return row;
}
function pagination(b) {
  const nav = document.createElement("div");
  nav.className = "pagination";
  const range = document.createElement("span");
  range.textContent = `${num(b.offset + 1)}–${num(b.offset + b.children.length)} of ${num(b.node.childCount)} child pages`;
  nav.append(range);
  const page = (cursor, history, offset) => {
      loadBranch(b.node, cursor, history, offset);
  };
  if (b.history.length) {
    const prev = b.history.at(-1);
    const back = button(
      "← Previous",
      () => page(prev.cursor, b.history.slice(0, -1), prev.offset),
      "text-button",
    );
    back.dataset.key = `previous:${b.node.id}`;
    back.disabled = b.loading;
    nav.append(back);
  }
  if (b.next) {
    const next = button(
      "Next →",
      () =>
        page(
          b.next,
          [...b.history, { cursor: b.cursor, offset: b.offset }],
          b.offset + b.children.length,
        ),
      "text-button",
    );
    next.dataset.key = `next:${b.node.id}`;
    next.disabled = b.loading;
    nav.append(next);
  }
  return nav;
}
const constellation = createConstellation($("#constellation"), {
  toggle: toggleBranch,
  read: openPage,
  focus: navigate,
  describeError,
  pagination,
  retry: b => loadBranch(b.node, b.error.cursor, b.error.history, b.error.offset),
});
function renderHierarchy() {
  const visible = visibleNodes();
  $("#collapse-all").hidden = branches.size <= 1;
  const measured = tree?.readActivity?.metric === 'external_ai_contexts' && tree.readActivity.available;
  $("#readership-legend").hidden = !tree || outline;
  $("#readership-legend").dataset.available = String(!!measured);
  $("#legend-readership-description").textContent = measured
    ? (tree.readActivity.scope === "mine" ? "Your account · " : "All accounts · ") + "Share of the center’s AI sessions that read this page."
    : "Readership is unavailable on this connection.";
  $("#usage-key").textContent = measured
    ? "Gauge and color · Percentage of the center’s weighted AI contexts that also read this page. Each page counts once per context, including preparation. Weights halve every 30 days from context start. Siblings overlap; this is association, not importance. A dashed gauge means no measured reference contexts. Refresh updates the snapshot."
    : "Context readership is unavailable on this connection.";
  $("#map-empty").hidden = !!tree?.root.childCount;
  $("#map-empty").textContent = pending ? "Loading constellation…" : tree
    ? "No child pages. Open this page to read it." : "Connect to a memoir to browse its pages.";
  const nodeMap = new Map(visible.map(({node}) => [node.id, node]));
  if (tree) nodeMap.set(tree.root.id, tree.root);
  if (outline) renderOutline();
  constellation.update(!outline && tree ? [
    { node: { ...tree.root, title: tree.root.id === tree.memoir.index ? tree.memoir.name : tree.root.title }, level: 0, root: true, branch: branches.get(tree.root.id), selected: selected === tree.root.id },
    ...visible.map(({ node, level }) => ({ node, level, branch: branches.get(node.id),
      parentTitle: nodeMap.get(node.parent)?.title, selected: selected === node.id })),
  ] : []);
  if (tree) $("#status").textContent =
    `${num(visible.length)} child ${visible.length === 1 ? "page" : "pages"} shown · ${num(branches.size - 1)} branches expanded · ${num(tree.root.descendantCount)} pages below this root`;
}
function renderOutline() {
  const list = $("#outline");
  const priorKey = list.contains(document.activeElement) && document.activeElement.dataset.key;
  list.replaceChildren();
  if (!tree) return;
  const append = (node,level) => {
    const b = branches.get(node.id);
    const row = document.createElement("div");
    row.className = "outline-row";
    row.style.setProperty("--level",Math.min(level,12));
    if (node.id !== tree.root.id && node.childCount) {
      const expand = button(b ? "−" : "+",() => toggleBranch(node),"outline-toggle");
      expand.setAttribute("aria-label",(b ? "Collapse " : "Expand ") + node.title);
      expand.setAttribute("aria-expanded",String(Boolean(b)));
      expand.dataset.key = "outline-expand:" + node.id;
      row.append(expand);
    }
    const title = button(node.title,() => openPage(node.id),"outline-title");
    title.dataset.key = "outline-read:" + node.id;
    row.append(title);
    if (node.childCount) {
      const focus = button(num(node.descendantCount + 1) + " pages ↗",() => navigate(node.id),"text-button");
      focus.setAttribute("aria-label","Focus on " + node.title);
      row.append(focus);
    }
    list.append(row);
    if (b?.loading) list.append(document.createTextNode("Loading child pages…"));
    if (b?.error) list.append(button(describeError(b.error.error) + " Retry",() => loadBranch(b.node,b.error.cursor,b.error.history,b.error.offset),"text-button"));
    if (b?.expanded) {
      for (const child of b.children) append(child,level+1);
      if (b.next || b.history.length) list.append(pagination(b));
    }
  };
  append(tree.root,0);
  if (priorKey) [...list.querySelectorAll("[data-key]")].find(el => el.dataset.key === priorKey)?.focus({preventScroll:true});
}
function layout(value) {
  layoutChosen = true;
  outline = value;
  $("#map").hidden = value;
  $("#outline").hidden = !value;
  $("#layout-map").setAttribute("aria-pressed",String(!value));
  $("#layout-outline").setAttribute("aria-pressed",String(value));
  renderHierarchy();
}
$("#layout-map").onclick = () => layout(false);
$("#layout-outline").onclick = () => layout(true);
function readerShell(label = "Page") {
  const panel = $("#reader");
  panel.replaceChildren();
  panel.hidden = false;
  $("#stage").classList.add("reading");
  const header = document.createElement("div");
  header.className = "reader-head";
  const labelNode = document.createElement("span");
  labelNode.className = "eyebrow";
  labelNode.textContent = label;
  const close = button("×", () => closeReader(), "close-reader");
  close.setAttribute("aria-label", "Close reader");
  header.append(labelNode, close);
  panel.append(header);
  return panel;
}
function closeReader(restore = true) {
  readerRequest?.abort();
  selected = null;
  readerValue = null;
  $("#reader").hidden = true;
  $("#reader").replaceChildren();
  $("#stage").classList.remove("reading");
  renderHierarchy();
  if (restore) {
    const key = lastTrigger?.dataset?.key;
    const target = key
      ? $("#constellation").querySelector(`[data-key="${CSS.escape(key)}"]`)
      : lastTrigger;
    (target?.isConnected ? target : $("#page-title"))?.focus?.({
      preventScroll: true,
    });
  }
}
async function openPage(id) {
  if ($("#reader").hidden) lastTrigger = document.activeElement;
  selected = id;
  readerValue = null;
  readerRequest = abort(readerRequest);
  const signal = readerRequest.signal,
    panel = readerShell();
  const loading = document.createElement("p");
  loading.className = "loading";
  loading.textContent = "Loading page…";
  panel.append(loading);
  renderHierarchy();
  if (window.innerWidth <= 760)
    panel.scrollIntoView({
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
      block: "start",
    });
  try {
    const value = await api("page_view", { page: id }, signal);
    if (signal.aborted) return;
    // Recheck access and revision on every open. Cache only the sanitized render.
    const key = `${memoir || ""}:${id}:${value.page.revision}:${value.contentRevision}`;
    value.html =
      pageCache.get(key)?.html || renderMarkdown(value.markdown, value.links, value.citations);
    cachePage(value);
    readerValue = value;
    readerChildren = [];
    readerNext = null;
    renderReader();
    if (value.page.childCount) {
      const children = await api(
        "structure",
        { root: id, depth: 1, limit: 13 },
        signal,
      );
      if (signal.aborted) return;
      if (children.contentRevision !== value.contentRevision)
        throw Object.assign(new Error(), { code: "stale_cursor" });
      readerChildren = children.nodes.filter((n) => n.id !== id);
      readerNext = children.next;
      renderReaderChildren();
    }
  } catch (error) {
    if (signal.aborted) return;
    const p = readerValue ? $("#reader") : readerShell();
    if (!readerValue) {
      const h = document.createElement("h2");
      h.textContent = "Page unavailable";
      p.append(h);
    }
    const t = document.createElement("p");
    t.className = "error-text";
    t.textContent =
      (readerValue
        ? "The page is open, but its branch list could not load. "
        : "") + describeError(error);
    p.append(
      t,
      button("Try again", () => openPage(id), "text-button"),
    );
  }
}
function renderReader(focus = true) {
  if (!readerValue) return;
  const value = readerValue,
    panel = readerShell(),
    title = document.createElement("h2");
  title.textContent = value.page.title;
  title.tabIndex = -1;
  panel.append(title);
  const path = document.createElement("div");
  path.className = "reader-path";
  path.textContent = (value.breadcrumbs || [])
    .filter((p) => p.id !== value.page.id)
    .map((p) => (p.id === value.memoir.index ? value.memoir.name : p.title))
    .join(" / ");
  panel.append(path);
  const tools = document.createElement("div");
  tools.className = "reader-tools";
  if (modern && !library) tools.append(button("Reading sessions", () => showReading(value.page), "outline-button"));
  if (modern && owner && (!library || libraries.some(i => i.name === library && i.kind === "editor"))) tools.append(button("Rules & issues", () => {
    activate("activity");
    editorial.show("page",{...value.page, memoir:value.memoir.id});
  }, "outline-button"));
  if (tools.childElementCount) panel.append(tools);
  const body = document.createElement("article");
  body.className = "body";
  body.innerHTML = value.html;
  const first = body.firstElementChild;
  if (first?.tagName === "H1" && first.textContent === value.page.title)
    first.remove();
  body.addEventListener("click", (event) => {
    const a = event.target.closest("a[data-page]");
    if (a) {
      event.preventDefault();
      openPage(a.dataset.page);
    }
  });
  panel.append(body);
  if (value.page.childCount) {
    const explore = button(
      "Focus on this page",
      () => navigate(value.page.id),
      "explore-button",
    );
    panel.append(explore);
    const holder = document.createElement("div");
    holder.id = "reader-child-list";
    panel.append(holder);
  }
  const meta = document.createElement("p");
  meta.className = "reader-meta";
  meta.textContent = "Read only";
  panel.append(meta);
  if (focus) {
    panel.scrollTop = 0;
    title.focus({ preventScroll: true });
  }
}
function renderReaderChildren() {
  const holder = $("#reader-child-list");
  if (!holder || !readerValue || !readerChildren.length) return;
  holder.className = "reader-children";
  const label = document.createElement("span");
  label.className = "eyebrow";
  label.textContent = "Child pages";
  holder.replaceChildren(
    label,
    ...readerChildren.map((n, i) => branchRow(n, i)),
  );
  if (readerNext)
    holder.append(
      button(
        "View all child pages →",
        () => navigate(readerValue.page.id),
        "text-button",
      ),
    );
}
const reading = createReading({container:$("#reading-view"), call:(command,args,signal) => api(command,args,signal,""), openPage:id => inspectFrom("reading",id)});
const editorial = createEditorial({container:$("#activity-view"), call:api, supportsEditorial:() => modern && owner,
  openPage:(id,memoirId) => inspectFrom("activity",id,memoirId)});

function activate(next) {
  section = next;
  for (const key of ["map","reading","activity"]) {
    $("#" + key + "-view").hidden = key !== next;
    const tab = $("#tab-" + key);
    if (key === next) tab.setAttribute("aria-current","page");
    else tab.removeAttribute("aria-current");
  }
  if (next !== "map") $("#return-view").hidden = true;
}
function showReading(page) {
  activate("reading");
  reading.show({page,owner});
}
async function inspectFrom(origin,id,memoirId) {
  const match = memoirId && libraries.find(i => i.id === memoirId);
  // A session is always in the connected account's home memoir.
  const target = match ? (match.home ? "" : match.name) : origin === "reading" ? "" : library;
  returnSection = origin;
  activate("map");
  const back = $("#return-view");
  back.textContent = origin === "reading" ? "← Back to reading sessions" : "← Back to editorial detail";
  back.hidden = false;
  if (target !== library) {
    const previous = catalogRequest;
    library = target;
    $("#library-select").value = target;
    await navigate();
    if (catalogRequest !== previous || library !== target || section !== "map") return;
  }
  openPage(id);
}
$("#return-view").onclick = () => {
  if (returnSection) activate(returnSection);
};
$("#tab-map").onclick = () => { activate("map"); $("#return-view").hidden = true; };
$("#tab-reading").onclick = () => showReading(!library && tree?.root?.id !== tree?.memoir?.index ? tree?.root : null);
$("#tab-activity").onclick = () => { activate("activity"); editorial.show("activity"); };
$("#library-select").onchange = async event => {
  const target = event.target.value;
  if (!library) homePosition = {root:requestedRoot, page:selected};
  library = target;
  $("#return-view").hidden = true;
  const previous = catalogRequest;
  const prior = !library && homePosition;
  await navigate(prior?.root);
  if (prior?.page && previous === catalogRequest && library === target && tree) openPage(prior.page);
};

async function connect(openActivity = false) {
  catalogRequest = abort(catalogRequest);
  const {signal} = catalogRequest;
  reading.reset();
  editorial.reset();
  activate("map");
  owner = modern = false;
  libraries = [];
  library = "";
  homePosition = returnSection = null;
  for (const id of ["#return-view","#tab-reading","#tab-activity","#library-control","#catalog-error"]) $(id).hidden = true;
  $("#library-title").textContent = "Pages";
  $("#library-select").replaceChildren();
  $("#refresh").disabled = false;
  const mapReady = navigate();
  try {
    let after, reports = false;
    do {
      const catalog = await api("memoirs",{limit:100,...(after ? {after} : {})},signal);
      if (signal.aborted) return;
      if (!Array.isArray(catalog.items)) throw Error("The server did not return its library catalog.");
      libraries.push(...catalog.items);
      reports = catalog.reportAudience === "submitter-or-owner";
      modern = ["owner","member"].includes(catalog.access);
      owner = modern ? catalog.access === "owner" : libraries.some(item => item.kind === "editor" && item.tree);
      if (after && after === catalog.next) throw Error("Library catalog could not continue.");
      after = catalog.next;
    } while (after);
    const choices = libraries.filter(i => i.tree && (i.home || i.name));
    const select = $("#library-select");
    for (const i of choices) {
      const option = document.createElement("option");
      option.value = i.home ? "" : i.name;
      option.textContent = i.home ? "Memoir pages" : i.kind === "editor" ? "Editor’s memoir" : i.name;
      select.append(option);
    }
    select.value = "";
    $("#library-control").hidden = choices.length < 2;
    $("#tab-activity").hidden = !(owner || reports);
    $("#tab-reading").hidden = !modern;
    if (readerValue) {renderReader(false);renderReaderChildren();}
    if (openActivity && (owner || reports)) $("#tab-activity").click();
  } catch (error) {
    if (signal.aborted) return;
    owner = modern = false;
    const note = $("#catalog-error");
    note.hidden = false;
    note.replaceChildren(document.createTextNode("Library and activity navigation is unavailable. "),button("Retry",() => connect(openActivity),"text-button"));
  }
  await mapReady;
}

$("#collapse-all").onclick = () => {
  if (tree)
    for (const child of branches.get(tree.root.id).children)
      dropBranch(child.id);
  renderHierarchy();
};
$("#refresh").onclick = () => navigate(requestedRoot);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !$("#reader").hidden) closeReader();
});
try {
  const r = await fetch("/api/config", { cache: "no-store" });
  if (!r.ok) throw Error("Unable to load the connection.");
  config = await r.json();
  memoir = config.memoirs[0]?.name;
  $("#mode").textContent = "Fictional data";
  $("#mode").hidden = !config.demo;
  const select = $("#memoir-select");
  select.replaceChildren(
    ...config.memoirs.map((m) => {
      const o = document.createElement("option");
      o.value = m.name || "";
      o.textContent = m.label;
      return o;
    }),
  );
  select.hidden = config.memoirs.length < 2;
  select.onchange = () => {
    if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
    memoir = select.value || undefined;
    connect();
  };
  async function fromAddress() {
    const [path,query] = window.location.hash.split("?");
    const connection = new URLSearchParams(query).get("connection");
    if (path === "#activity" && connection !== null) {
      if (!config.memoirs.some(item => item.name === connection)) {
        catalogRequest?.abort();
        owner = modern = false;
        library = "";
        memoir = undefined;
        $("#refresh").disabled = true;
        reading.reset();
        editorial.reset();
        clearView();
        activate("map");
        for (const id of ["#tab-activity","#tab-reading","#library-control","#return-view"]) $(id).hidden = true;
        select.selectedIndex = -1;
        $("#library-title").textContent = "Choose a connection";
        message("The menu’s account is missing from this Atlas connection list.");
        return;
      }
      memoir = select.value = connection;
    }
    await connect(path === "#activity");
  }
  window.addEventListener("hashchange",fromAddress);
  await fromAddress();
} catch (error) {
  message(error.message, () => location.reload());
  $("#status").textContent = "Connection unavailable";
}
