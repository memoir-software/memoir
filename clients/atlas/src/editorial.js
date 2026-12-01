const names = {
  needs_attention: "Needs attention", queued: "Queued", processing: "In progress",
  completed: "Completed", already_saved: "Already saved", not_saved: "Not saved",
  unchanged: "No change needed", partial: "Partly saved", unable: "Could not save",
  report: "Scribe", reviewer: "Reviewer", editor: "Editor",
  session_started: "Session started", page_delivered: "Read a page",
  draft_saved: "Drafted a change", item_confirmed: "Confirmed an item",
  publication: "Published changes", model_message: "Model message", model_request: "Model input",
  tool_result: "Tool result", curation_issue: "Recorded a page issue",
  issues: "Review page issues", size: "Review page length", rules: "Review editorial rules",
  page_issues: "Review page issues",
};
function label(value) {
  if (typeof value !== "string" || !value) return "";
  const words = value.replaceAll("_", " ");
  return names[value] || words[0].toUpperCase() + words.slice(1);
}
const formatter = new Intl.DateTimeFormat(undefined, {dateStyle: "medium", timeStyle: "short"});
function time(value) {
  if (!value) return "";
  const instant = new Date(value);
  return Number.isNaN(instant.valueOf()) ? "" : formatter.format(instant);
}
function sender(request) {
  if (request.submitter?.you) return "From you";
  return request.submitter?.name ? "From " + request.submitter.name : "";
}
function requestTitle(r) {
  return r.submitter?.you ? "Your session report" :
    (r.submitter?.name ? "Report from " + r.submitter.name : "Session report");
}
function role(task) { return label(task.role) || "Worker"; }
function compact(value, limit = 150) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  return text.length <= limit ? text : text.slice(0, limit - 1).trimEnd() + "…";
}

/** One read-only inspection surface. History stores routes only; returning to an
 * entry consults the selected account again. The host calls reset on exit. */
export function createEditorial({container, call, openPage, supportsEditorial = () => true}) {
  const doc = container.ownerDocument;
  container.classList.add("atlas-editorial");
  let controller = null;
  let history = [];

  function el(tag, className, value) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (value !== undefined) node.textContent = value;
    return node;
  }
  function button(text, fn, className = "ed-link") {
    const node = el("button", className, text);
    node.type = "button";
    node.addEventListener("click", fn);
    return node;
  }
  const info = text => el("p", "ed-note", text);
  function status(text) {
    const note = info(text);
    note.setAttribute("role", "status");
    return note;
  }
  const meta = (...parts) => el("p", "ed-meta", parts.filter(Boolean).join(" · "));
  function section(title) {
    const section = el("section", "ed-section");
    section.append(el("h3", "", title));
    return section;
  }
  function row(title, note, state, action) {
    const node = button("", action, "ed-row");
    const copy = el("span", "ed-row-text");
    copy.append(el("span", "ed-title", title));
    if (note) copy.append(el("small", "", note));
    node.append(copy);
    if (state) node.append(el("span", "ed-state", state));
    const arrow = el("span", "ed-arrow", "›");
    arrow.setAttribute("aria-hidden", "true");
    node.append(arrow);
    return node;
  }
  function go(route) {
    history.push(route);
    return draw();
  }
  function change(route) {
    history[history.length - 1] = route;
    return draw();
  }
  function list(box, items, render, empty) {
    if (!items?.length) { box.append(info(empty)); return; }
    const body = el("div", "ed-list");
    for (const item of items) body.append(render(item));
    box.append(body);
  }
  function more(box, cursor, route, title = "Earlier entries") {
    if (cursor != null) box.append(button(title, () => go({...route, before:cursor, heading:title})));
  }
  function block(box, title, text) {
    if (typeof text !== "string" || !text.trim()) return;
    const part = section(title);
    part.append(el("p", "ed-prose", text));
    box.append(part);
  }
  function heading(box, text) {
    const h = el("h2", "ed-heading", text);
    h.tabIndex = -1;
    box.append(h);
    return h;
  }
  function tabs(box, selected, options) {
    const bar = el("div", "ed-filters");
    for (const [key, title, action] of options) {
      const item = button(title, action, "ed-option");
      item.setAttribute("aria-pressed", String(key === selected));
      bar.append(item);
    }
    box.append(bar);
  }
  function navigatePage(page, name = page?.title, memoir = page?.memoir) {
    return button(name || "Open page", () => openPage(typeof page === "string" ? page : page.id, memoir));
  }

  const requestRoute = id => ({kind:"request", id, heading:"Request"});
  const taskRoute = id => ({kind:"task", id, heading:"Scribe work"});
  const runRoute = id => ({kind:"run", id, heading:"Editor run"});

  function requestExcerpt(r) {
    if (r.wording === "restricted" || (r.wording == null && r.title === "Submitted report")) return "";
    if (r.submissionPreview) return r.submissionPreview.text + (r.submissionPreview.truncated ? "…" : "");
    return r.title || "";
  }
  function requestList(box, data, route, finished, overview) {
    const entries = data.requests;
    const target = overview ? section(finished ? "Recently answered" : "Open requests") : box;
    const first = overview ? entries.slice(0, 5) : entries;
    list(target, first, r => {
      const count = r.itemCount && (r.itemCount === 1 ? "1 item" : r.itemCount + " items");
      const note = [time(r.answeredAt || r.task?.created),count].filter(Boolean).join(" · ");
      const card = row(requestTitle(r),note,label(r.status),() => go(requestRoute(r.id)));
      const excerpt = requestExcerpt(r);
      if (excerpt) {
        const preview = el("span", "ed-preview");
        preview.append(el("strong", "", "Submission excerpt"), el("span", "", excerpt));
        card.querySelector(".ed-row-text").append(preview);
      } else if (r.wording === "restricted") {
        card.querySelector(".ed-row-text").append(el("small", "", "Submission wording restricted"));
      }
      return card;
    }, finished ? "No answered requests." : "No open requests.");
    if (overview && (first.length < entries.length || data.next != null)) {
      target.append(button(finished ? "Browse answered requests" : "Browse open requests",
        () => go({kind:"requests", finished, heading:finished ? "Answered requests" : "Open requests"})));
    } else if (!overview) more(target, data.next, route, "Earlier requests");
    if (overview) box.append(target);
  }
  function workers(box, data) {
    const listed = new Set(data.requests.slice(0, 5).map(r => r.task?.id));
    const additional = (data.workers || []).filter(task => !listed.has(task.id));
    if (!additional.length && !data.workersTruncated) return;
    const part = section("Other active work");
    list(part, additional, task => row(role(task), compact(task.title), label(task.state),
      () => go(taskRoute(task.id))), "");
    if (data.workersTruncated) part.append(info("Showing the first 50 active workers."));
    box.append(part);
  }
  function requireAvailable(data) {
    if (data.availability?.state === "unavailable") {
      throw Error(data.availability.message || "This memoir is unavailable.");
    }
    return data;
  }
  function runTitle(run) {
    const cause = {issues:"Page issues", page_issues:"Page issues", size:"Page length", rules:"Editorial rules", message:"Message to the editor"}[run.trigger];
    return [cause || "Editor investigation", run.page?.title].filter(Boolean).join(" · ");
  }
  function reason(run) {
    if (run.prompt) return run.prompt;
    if (run.trigger === "size") return run.maximum ? "The page exceeded the " + run.maximum + "-character target." : "The page was flagged for its length.";
    if (run.trigger === "rules") return "An editorial rule triggered a review of this page.";
    if (run.issueCount) return run.issueCount + " page observations were assigned.";
    return "The original prompt is unavailable in this record.";
  }
  function openWork(box,data) {
    list(box,data.open,w => {
      const kind = w.kind === "issue" ? "Awaiting editorial consideration" : label(w.kind);
      const note = [kind, w.observation].filter(Boolean).join(" · ");
      if (w.issue) return row(w.page?.title || "Page issue",note,"",() => go({kind:"issue",id:w.issue,heading:"Page issue"}));
      if (w.page) return row(w.page.title,note,"",() => openPage(w.page.id,w.page.memoir));
      return info(kind + " · Page unavailable");
    },"No pending page issues, length reviews or rule reviews were found.");
  }
  function showRun(box, run, detail) {
    const entry = el("article", "ed-investigation");
    if (!detail) entry.append(el("h3", "", runTitle(run)));
    entry.append(meta(time(run.created), label(run.state), label(run.outcome)));
    const fact = (name, value) => {
      const line = el("div", "ed-fact");
      line.append(el("strong", "", name), el("p", "ed-prose", value));
      entry.append(line);
    };
    if (detail && run.page) entry.append(navigatePage(run.page));
    if (!detail || !run.offset || run.prompt) fact(run.issueCount > 1 ? "First of " + run.issueCount + " assigned observations" : "What prompted it", reason(run));
    if (detail && run.issueCount > 1) entry.append(button("Read assigned observations", () => go({kind:"assigned",id:run.id,heading:"Assigned observations"})));
    if (detail && run.issue) entry.append(button("Read originating observation", () => go({kind:"issue",id:run.issue,heading:"Page issue"})));
    if (run.decision) fact("Editor’s decision", run.decision);
    if (run.completion && (detail || !run.decision)) fact("Editor’s closing note", run.completion);
    if (!run.decision && !run.completion && !run.offset) fact("Conclusion", ["finished","failed","stopped"].includes(run.state) ? "No conclusion is available in this record." : "No conclusion recorded yet.");
    if (Array.isArray(run.changes)) {
      fact("Published by this run", run.changes.length ? run.changes.map(c => c.page.title + (c.kind === "rules" ? " (rules)" : "")).join(" · ") + (run.moreChanges ? " · more…" : "") : "No page or rule change recorded.");
    }
    if (run.condition) fact("Current maintenance status", label(run.condition));
    if (!detail) entry.append(button(run.excerpts ? "Read full investigation" : "Open investigation", () => go(runRoute(run.id))));
    box.append(entry);
  }

  async function render(box, route, signal) {
    const find = async (command, args) => requireAvailable(await call(command, {...args, ids:true}, signal));
    const monitor = (view, args = {}) => find("monitor", {view, ...args});
    const editorial = (view, args = {}) => find("editorial_view", {view, ...args});
    const extended = supportsEditorial();
    if (!extended && ["pages", "runs", "run", "changes", "issue", "page"].includes(route.kind)) {
      heading(box, route.page?.title || "Editorial activity");
      box.append(info("This server supports scribe request history. Update Memoir to explore editorial rules, issues and editor runs."));
      return;
    }
    const start = route.before == null ? {} : {before:route.before};
    if (["activity", "runs", "pages", "open"].includes(route.kind)) {
      heading(box, extended ? "Editorial activity" : "Scribe requests");
      if (extended) tabs(box, route.kind, [
        ["runs", "Editor investigations", () => change({kind:"runs", heading:"Editor investigations"})],
        ["activity", "Scribe requests", () => change({kind:"activity", heading:"Scribe requests"})],
        ["pages", "Rules & issues", () => change({kind:"pages", heading:"Rules & issues"})],
      ]);
      if (route.kind === "pages") {
        const data = await editorial("pages", {...start, limit:25});
        const directory = section("Pages with rules or issues");
        list(directory,data.pages,p => {
          const counts = [p.hasRules && "Local rules", p.issues > 0 && (p.issues + (p.issues === 1 ? " issue" : " issues"))].filter(Boolean);
          return row(p.title,p.privateEditor ? "Editor’s memoir" : "Memoir pages",counts.join(" · "),
            () => go({kind:"page",page:p,heading:p.title,segment:p.hasRules ? "rules" : "issues"}));
        }, "No active pages with local rules or recorded issues.");
        more(directory,data.next,route,"More pages");
        box.append(directory);
      } else if (route.kind === "runs") {
        const data = await editorial("runs", {...start, limit:5});
        if (!data.runs.length) box.append(info("No editor investigations recorded."));
        if (data.runs.length) showRun(box,data.runs[0],false);
        if (route.before == null && data.openPageWork) {
          const pending = await editorial("open",{limit:3});
          const part = section("Open page work");
          openWork(part,pending);
          if (pending.next != null) part.append(button("See all open page work", () => go({kind:"open",heading:"Open page work"})));
          box.append(part);
        }
        for (const run of data.runs.slice(1)) showRun(box,run,false);
        more(box, data.next, route, "Earlier investigations");
      } else if (route.kind === "open") {
        const data = await editorial("open",{...start,limit:20});
        openWork(box,data);
        more(box,data.next,route,"More open page work");
      } else {
        const [open, done] = await Promise.all([monitor("open"), monitor("done")]);
        if (open.processingHealth && (open.processingHealth.processor === "stopped" ||
            open.processingHealth.state !== "no_recorded_problem")) {
          box.append(info(open.processingHealth.message || label(open.processingHealth.state)));
        }
        requestList(box, open, route, false, true);
        requestList(box, done, route, true, true);
        workers(box, open);
      }
      return;
    }
    if (route.kind === "requests") {
      heading(box, route.finished ? "Answered requests" : "Open requests");
      requestList(box, await monitor(route.finished ? "done" : "open", start), route, route.finished, false);
      return;
    }
    if (route.kind === "request") {
      const {request:r, memoir} = await monitor("request", {id:route.id});
      heading(box, requestTitle(r));
      box.append(meta(label(r.status), sender(r), r.answeredAt && "Answered " + time(r.answeredAt)));
      const restricted = r.wording === "restricted" || (r.wording == null && r.title === "Submitted report" && !(r.items || []).some(i => typeof i.text === "string"));
      if (restricted) box.append(info("This account view shows item outcomes and published destinations. The original submission and reply are restricted."));

      block(box, "Submitted information", r.information);
      const items = section(restricted ? "Item outcomes" : "Submitted to the scribe");
      for (const i of r.items || []) {
        const entry = el("article", "ed-item");
        entry.append(el("h4", "", ["Item " + i.item, label(i.result)].filter(Boolean).join(" · ")));
        if (i.text) entry.append(el("p", "ed-prose", i.text));
        if (i.omissions > 0) entry.append(meta(i.omissions + (i.omissions === 1 ? " omission" : " omissions")));
        for (const [index, id] of (i.pages || []).entries()) {
          const prefix = i.result === "saved" ? "Open published page" : "Open referenced page";
          entry.append(navigatePage(id, prefix + (i.pages.length === 1 ? "" : " " + (index + 1)), memoir?.id));
        }
        items.append(entry);
      }
      if (items.childElementCount > 1) box.append(items);
      if (r.reply?.text) block(box, r.reply.author === "engine" ? "System reply" : "Scribe’s reply", r.reply.text);
      else if (!restricted) box.append(info(r.answeredAt ? "The reply wording is unavailable in this record." : "The scribe has not replied yet."));
      if (r.task) {
        const part = section("Scribe work");
        if (extended && r.task.state === "finished") part.append(button("Published changes", () => go({kind:"changes", id:r.task.id, heading:"Published changes"})));
        part.append(row(role(r.task), time(r.task.created), label(r.task.state), () => go(taskRoute(r.task.id))));
        box.append(part);
      }
      return;
    }
    if (route.kind === "changes") {
      heading(box, "Published changes");
      const data = await editorial("changes", {task:route.id, limit:20, ...start});
      list(box, data.changes, change => {
        const title = change.page.title;
        const note = change.kind === "rules" ? "Editorial rules" : "Page revision";
        if (change.page.active) return row(title, note, "", () => openPage(change.page.id, change.page.memoir));
        const item = el("article", "ed-item");
        item.append(el("h4", "", title), meta(note, "Page retired"));
        return item;
      }, "No published changes were recorded for this task.");
      more(box, data.next, route, "Earlier changes");
      return;
    }
    if (route.kind === "task") {
      const {task} = await monitor("task", {id:route.id});
      heading(box, role(task) + " task");
      box.append(meta(label(task.state), time(task.created), label(task.outcome)));
      block(box, "Assignment", task.assignment || task.title);
      block(box, "Result", task.completion);
      if (task.batch) box.append(button("Open request", () => go(requestRoute(task.batch))));
      if (extended) box.append(button("Published changes", () => go({kind:"changes", id:task.id, heading:"Published changes"})));
      box.append(button("Browse recorded events", () => go({kind:"events", id:task.id, heading:"Recorded events"})));
      return;
    }
    if (route.kind === "events") {
      heading(box, "Recorded events");
      const data = await monitor("events", {id:route.id, raw:!!route.raw, ...start});
      if (!data.statusEvents) tabs(box, route.raw ? "all" : "work", [
        ["work", "Work events", () => change({...route, raw:false, before:undefined})],
        ["all", "Include model inputs", () => change({...route, raw:true, before:undefined})],
      ]);
      list(box, data.events, e => row(label(e.type), compact(e.preview, 120), time(e.at),
        () => go({kind:"event", id:route.id, seq:e.seq, heading:label(e.type)})),
        "No event details are available for this task.");
      more(box, data.next, route, "Earlier events");
      return;
    }
    if (route.kind === "event") {
      const {event:e} = await monitor("event", {id:route.id, event:route.seq, offset:route.offset || 0});
      heading(box, label(e.type));
      box.append(meta(time(e.at), e.totalCharacters > e.text.length &&
        `Characters ${e.offset + 1}–${e.offset + e.text.length} of ${e.totalCharacters}`));
      box.append(el("pre", "ed-record", e.text));
      if (e.nextOffset != null) box.append(button("Next part", () => go({...route, offset:e.nextOffset, heading:"Next part"})));
      return;
    }
    if (route.kind === "run") {
      const data = await editorial("run", {task:route.id, limit:15, offset:route.offset || 0, ...start});
      const run = data.run;
      heading(box, runTitle(run));
      showRun(box,{...run,offset:route.offset},true);
      if (data.nextOffset != null) box.append(button("Read next part", () => go({...route, offset:data.nextOffset, heading:"Investigation"})));
      box.append(button("Published changes", () => go({kind:"changes", id:run.id, heading:"Published changes"})));
      const part = section("Working sessions");
      list(part, data.sessions, session => {
        const line = el("div", "ed-session");
        line.append(el("span", "", time(session.started) || "Start time unavailable"), el("span", "ed-state", label(session.state)));
        return line;
      }, "No working sessions recorded.");
      more(part, data.next, route, "Earlier sessions");
      box.append(part);
      return;
    }
    if (route.kind === "assigned") {
      heading(box, "Assigned observations");
      const data = await editorial("assigned",{task:route.id,limit:15,...start});
      list(box,data.issues,i => row("Page observation",i.observation,label(i.considerationState),() => go({kind:"issue",id:i.id,heading:"Page issue"})),"No observations available in this record.");
      more(box,data.next,route,"More assigned observations");
      return;
    }
    if (route.kind === "issue") {
      const data = await editorial("issue", {issue:route.id, offset:route.offset || 0});
      const issue = data.issue;
      heading(box, "Page issue");
      box.append(meta(issue.considerationState === "pending" ? "Awaiting editorial consideration" :
        label(issue.considerationState), time(issue.created)));
      block(box, "Observation", issue.observation);
      block(box, "Reported outcome", issue.outcome);
      if (data.nextOffset != null) box.append(button("Next part", () => go({...route, offset:data.nextOffset, heading:"Page issue"})));
      if (issue.request) box.append(button("Open originating request", () => go(requestRoute(issue.request))));
      if (issue.editorTask) box.append(button("Open editor run", () => go(runRoute(issue.editorTask))));
      return;
    }
    if (route.kind === "page") {
      heading(box, route.page.title);
      box.append(navigatePage(route.page.id,"Read page",route.page.memoir));
      const key = route.segment || "rules";
      tabs(box, key, [
        ["rules", "Editorial rules", () => change({...route, segment:"rules", before:undefined})],
        ["issues", "Page issues", () => change({...route, segment:"issues", before:undefined})],
      ]);
      const data = await editorial(key, {page:route.page.id, limit:15, ...start});
      if (key === "rules") {
        list(box, data.rules, rule => {
          const block = el("article", "ed-item");
          block.append(el("h4", "", rule.title),
            meta(rule.scope === "subtree" ? "Inherited from this ancestor" : "Editorial rules on this page"), el("p", "ed-prose", rule.text));
          if (rule.page !== route.page.id) block.append(navigatePage(rule.page, "Open " + rule.title, route.page.memoir));
          return block;
        }, "No editorial rules apply to this page.");
      } else {
        list(box, data.issues, issue => {
          const block = el("article", "ed-item");
          const consideration = issue.considerationState === "pending" ? "Awaiting editorial consideration" : label(issue.considerationState);
          block.append(el("h4", "", consideration || "Page issue"), meta(time(issue.created)), el("p", "ed-prose", issue.observation));
          if (issue.outcome) block.append(el("h5", "", "Reported outcome"), el("p", "ed-prose", issue.outcome));
          if (issue.truncated) block.append(button("Read full issue", () => go({kind:"issue", id:issue.id, heading:"Page issue"})));
          if (issue.request) block.append(button("Open originating request", () => go(requestRoute(issue.request))));
          if (issue.editorTask) block.append(button("Open editor run", () => go(runRoute(issue.editorTask))));
          return block;
        }, "No issues recorded on this page.");
      }
      more(box, data.next, route, key === "rules" ? "More rules" : "Earlier issues");
    }
  }

  async function draw() {
    controller?.abort();
    controller = new AbortController();
    const {signal} = controller;
    const route = history.at(-1);
    const content = el("div", "ed-content");
    const shell = el("div", "ed-shell");
    if (history.length > 1) {
      const back = button("‹  " + history.at(-2).heading, () => { history.pop(); draw(); }, "ed-back");
      shell.append(back);
    }
    shell.append(content);
    content.append(status("Loading…"));
    container.replaceChildren(shell);
    const body = doc.createDocumentFragment();
    try {
      await render(body, route, signal);
      if (signal.aborted) return;
      content.replaceChildren(body);
      content.querySelector("h2")?.focus({preventScroll:true});
    } catch (error) {
      if (signal.aborted) return;
      const message = status(error?.message || "This view is unavailable.");
      content.replaceChildren(body, message, button("Try again", draw));
    }
  }
  function reset() {
    controller?.abort();
    controller = null;
    history = [];
    container.replaceChildren();
  }
  return {
    show(view, page) {
      reset();
      return go(view === "page"
        ? {kind:"page", page, heading:page.title}
        : supportsEditorial() ? {kind:"runs", heading:"Editor investigations"} : {kind:"activity", heading:"Scribe requests"});
    },
    reset,
  };
}
