# Exploring memory use during editorial care

A valid memory can still make its readers work too hard. Editor exploration helps choose an area to investigate, see how its pages are used and follow relevant published changes. The editor can move down a branch without a global popularity ranking hiding quieter subjects.

The initial tools are intentionally simple. Distinct editor tasks can investigate qualified conditions concurrently; these views add neither semantic scores nor an exhaustive analytics suite. Test-mode feedback from actual editor work guides the next additions.

These are the editor's tools from [`src/editor-tools.ts`](../src/editor-tools.ts), which the owner's AI also uses on the owner's own memoir ([owner guide](owner-and-feedback.md)). The engine resolves both through `engine.editor.authority(context)`, which returns the memoir and the editor task, or no task for the owner. Exploration and page usage behave alike for both. Activity uses the task's fixed interval for the background editor and a window of recent days for the owner; intake delivery needs an editor task.

## Explore a selected area

An active, prepared editor calls `editor_explore {}` to start at its ordinary index. The equivalent library call is `engine.editor.explore(token)`. It returns `target` (page, title, parent, memoir, childCount and descendantCount), `pages` (direct child IDs, titles and usage totals), `window`, `coverageSince`, and `next`.

Pass a returned child as `page` to go deeper. Use `target.parent` to go up. To explore private editor memory, start with its index from `editor_status`, equivalent to `engine.editor.status(token)` in an editor task and `engine.editor.overview(token)` for the owner. Other memoirs are refused, including connected ones. Daily usage concerns that page itself. `childCount` counts direct children; `descendantCount` counts all descendants and excludes the page itself, using the same indexed topology query as `structure`.

Default `limit` is 20 children, maximum 100. Children are ordered by stable page ID. If `next` is non-null, send it as `after` with the same parent and window. For example, given an existing editor token and a first response:

```ts
const first = engine.editor.explore(token, {page: areaId, days: 30, limit: 20});
if (first.next !== null) {
  const next = engine.editor.explore(token, {
    page: areaId, days: 30, limit: 20, after: first.next
  });
}
```

This is live navigation. A concurrent rename changes a title without moving its ID, but relocation or new pages can change membership between slices. Restart the area's listing when complete current coverage matters. No snapshot or exhaustive subtree claim is made.

`editorMemory.index` in either status identifies the private editor root. Ordinary editorial policy belongs to page companions; native units have no separate guidance memory. `window` is `{from, to, days}` with UTC date strings; `coverageSince` is an ISO timestamp or null when no coverage has been recorded. In exploration, each `pages` item has `{page, title, childCount, descendantCount, readership, usage}`. Page usage returns `{page, window, coverageSince, totals, days, readIntentRecorded, scope}`; its `days` array contains the per-day records described below.

The response supplies titles and aggregates, not page bodies or reading credit. Use ordinary `preparation` and `read` to investigate the content, delivering prerequisites before the target. A quiet parent does not imply an unused subtree; choose a branch using its subject, reports and retained management knowledge.

## Interpret usage

Call `editor_page_usage {page, days}` or `engine.editor.pageUsage(token, page, days)` for one page's totals and daily records. Both exploration tools accept 1–90 UTC calendar days, default 30, ending today,
for their existing daily counters. They also return `readActivity` and `readership`
using the [shared context metric](custom-ui.md#browse-a-tree-and-inspect-one-page),
independent of that day window. `editor_explore` compares each returned child to
its target page; `editor_page_usage {page, reference?}` compares the page to the
reference, defaulting to its memoir index. The reference must be active and in the
same memory as the inspected page. This supports selected cross-branch comparisons
without dumping readers or a matrix. Required preparation drives some co-reading;
association is not importance. Unknown dates and zero denominators stay explicit.

| Field | Meaning |
|---|---|
| `externalReads` | Successful current-page deliveries in external contexts addressed to this memoir, including rereads. |
| `internalReads` | Equivalent deliveries during internal work addressed to this memoir. |
| `externalContextDays` / `internalContextDays` | Each page/context/day counts once. A context reading on two days contributes two; these are not unique people or distinct contexts over the whole window. |
| `edits` | Publications that wrote this page, including cosmetic or repeated-content writes; no-change completion without page writes contributes zero. |

The daily records use `externalContexts` and `internalContexts` for their single-day counts. `coverageSince` marks when collection began. The first build does not backfill older event history. Missing records before coverage began are unmeasured history. Reads of connected memoirs do not reveal downstream readers' interests upstream. Historical reads, review snapshots and reads from contexts addressed to another memoir are excluded from these local counters, including auxiliary-memory reads from an ordinary editor context.

Reads include required preparation. The tools do not know whether a page was voluntarily explored, and conditional co-reading reach is not a correlation or causal effect. High readership of an index may simply reflect required context. These are investigation leads, not importance scores or evidence that a reader understood a page.

## Cost and limits

A partial SQLite index locates only a selected parent's direct children in ID order. Usage lookup visits at most 90 day records per returned page. The daily portion depends on page limit and day window. Context readership additionally visits retained credits for the selected pages and reference, and indexed local session-start records; its cost grows with their readership. It does not walk descendants, load bodies or replay event text. Read accounting updates a daily aggregate and a page/context/day deduplication record within the existing successful-read transaction. Published page writes update the same aggregate.

Raw event evidence remains stored separately from these counters. Deduplication state grows with observed page/context/day combinations; it is not an in-memory unbounded cache. A new database index has a one-time construction cost on existing stores. Current backups include counters, deduplication and coverage metadata because they are stored in existing records/config tables. The backup format still requires the exact current schema; cross-build updates remain separate work.

These are bounded-query design properties, not a Wikipedia-scale benchmark. Other existing paths, including ordinary page finding, publication validation and some task/budget operations, still perform broader scans. An editor's own time eventually becomes another limit. Each task retains its own assigned condition and publication cutoff.

## Inspect changes, maintenance and editor runs

`editor_activity` returns `changes`, `maintenance` and `editorRuns`. For a size or rule task, `editorRuns` discovers earlier tasks for the same condition kind and exact target in its writable memoir, including attempts that published nothing. It excludes current and later tasks by retained task order, even when timestamps tie. Dates remain visible; this task history has no recent-day cutoff. Targetless conditions return no earlier runs here. The owner retains the separate recent-window view. Changes are publication events up to the editor task's opening cutoff; event sequence numbers exclude later publications even when timestamps tie. Maintenance contains the size or rule records assigned to that task. Separate tasks have separate claims and cutoffs.

The library form is `engine.editor.activity(token, {section, after, limit})`. For the owner, `scope: owner_window` and `window` identify the last `days` (default 30, maximum 90). Publications and triggered maintenance are restricted to that window and the ordinary memoir. Owner editor-run history uses that window and includes work in private editor memory under the owner’s existing authority. An editor task's view uses its writable memoir, including private editor memory when that is its assigned destination.

Default limit is 25 per section, maximum 100. Continue each non-null `next` cursor independently with its section name and `after`. Unselected sections are empty placeholders, not evidence of exhaustion. Maintenance records identify their current editor claim in `editorTask`; their state remains authoritative for whether work is pending. A changed rule fingerprint does not reset the time of an outstanding trigger. Missing `coverageSince` means the coverage start is unknown.

Earlier runs are evidence, not extra assigned work. The query filters target, condition, writable scope and cutoff before limiting results; explicit inspection can visit prior editor records and child summaries, so bounded output is not a constant-cost claim. No history scan runs on idle dispatch.

Use `publication_read` with a change's `data.publication` and `task_inspect` for a task result; `full: true` adds its retained plan and handoff. Inspection does not fulfill message delivery, issue consideration, size reduction or saving conclusions. Publication-reviewer results still require receipt by the editor that requested them; there is no automatic structural-writer result queue. `editor_inbox` previews messages; each assigned message must be opened with `editor_message_read`.

The complete workflow is in [editor-work](../instructions/editor-work.md). `task_history` lists bounded event metadata; `task_history_event` reads an event in explicit JSON text chunks. The [history guide](history.md) gives signatures, offsets and access rules. Retain all chunks before claiming complete delivery. Old actor records are reached only through explicit legacy archive inspection, never native task authority.

Stored links within a memoir display the target's name: a link written with a page ID is saved under that name, so an index never shows an opaque `[[p_…]]` (#138). Read and preparation tools accept a page ID, or a name delivered in a page this context has read. An ordinary scribe can publish a same-target link spelling edit, such as a renamed target's old spelling, that keeps the same target and placement: this preserves the semantic revision while retaining the exact edit in publication history. Changing canonical parents still requires editorial authority; ordinary scribes may rename pages.

## Integrity belongs to the engine

`editor_health` was removed from worker tools and the authenticated Engine interface. A published orphan, duplicate title or preparation cycle violates the storage/publication contract; it is not an ordinary scribe cleanup task. Oversized pages waiting for reorganization and unavailable foreign connections are different, expected conditions.

The host-only library method `engine.auditIntegrity(memoir, {limit, cursor})` explicitly scans one ordinary memoir or one of its auxiliary memories. It is not a worker tool and performs no idle/background scan. It reports a bounded first slice (default 25 findings, `limit` up to 100) with a total invariant-failure count. Findings distinguish expected maintenance from hard failure. The optional cursor continues diagnostic output and is invalidated by changed inspected state; the first scan already detects whether any invariant failed, regardless of output pagination.

An audit result has `findings`, total `findingCount`, total `integrityFailureCount`, `snapshot`, and `nextCursor`. Continue with `{cursor: previous.nextCursor}` when non-null. `status` is `halted` when the instance is held, including after a clean rescan; otherwise it is `no_invariant_failure_found`. A halt includes its `incident` ID. Expected findings are `oversized`, `door_unavailable`, `door_preparation_unavailable` and `unavailable_preparation`; other current codes indicate invariant failure. A separately detected missing retained reference or cycle remains a hard failure even alongside an expected availability finding. Invalid input throws rather than becoming a finding.

A detected hard failure stores a private incident and a persistent instance-wide halt. Owner accounts receive generic retained failure notices, and subsequent ordinary calls visibly refuse with `integrity_halt`. Inference admission and worker effects are gated across the instance; requests already in flight may still return, and their actual usage/effects remain recorded. The halt is not proof of process cessation or distributed fencing. `engine.failureNotices(token, after?, limit?)` remains available through authenticated external sessions, returning `items` and `next` for generic visibility.

Encountering a published preparation cycle during ordinary preparation also triggers the halt. If it occurs inside a transaction, the failed operation rolls back before the incident is durably written. Candidate-draft cycles remain ordinary validation refusals. Unknown record IDs or unavailable foreign access are not by themselves integrity failures.

The audit can run on an Engine with an active integrity halt, but it does not work through a restore hold. It does not audit immutable system memory or every possible storage fault. A failed audit caused by malformed retained data also halts; invalid caller options do not. The audit is not automatically run on every publication or read. This build adds no worker clearance or automatic repair/restart. A clean later scan does not clear an existing halt. Use [private recovery inspection](recovery-inspection.md) to preserve and investigate evidence; a safe integrity-clearance procedure remains future host work.

## Development evidence

From the repository root, local checks are:

```sh
node --test test/manager-exploration.test.ts test/manager-inspection.test.ts
```

The former covers exploration, local counter semantics, query plans, backup/reopen and integrity boundaries. The latter exercises the private scanner and current bounded activity views. `test/direct-editor.test.ts` covers trigger claims, concurrent tasks and message delivery; `test/two-part-rules.test.ts` checks publication-created rule pressure in owner activity. These scripted checks do not establish editorial judgment or long-term curation quality.
