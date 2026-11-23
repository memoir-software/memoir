# Build your own Memoir UI

A menu, dashboard or Obsidian copy needs only an account credential for the
memoir it shows. Like every other client, including the Memoir MCP client that AI
hosts use, it talks to the server's one command surface, `POST /v1/commands`
(#1212). It sends the same `memoir` commands, with the same arguments, results
and refusals, that an AI's commands reach. Large outputs are two further
operations of that surface. Nothing here needs a source checkout, an
administrator credential or a model call.

See the included [Atlas](../visualizations/atlas/README.md) and [Orb](../visualizations/orb/README.md) for runnable clients.
The contracts below are sufficient to build a menu, dashboard or Obsidian copy.
Keep credentials outside source control and do not log request headers.

## Sign in and call commands

Every request is a `POST` to the server's endpoint, such as
`https://memoir.example/m/workshop/v1/commands`, with
`Content-Type: application/json`, `Authorization: Bearer CREDENTIAL` and no
`Origin` header. One connection holds one account. The body names an
`operation`.

Sign in with `{"operation":"contract"}`. A credential the server accepts
returns its contract, `api`, `teaching` and `version`, plus `identity` (the
memoir's stable ID), `participant`, `view` (`owner` or `external`) and
`testMode`. Keep the three contract fields for later calls, and fetch them again
once when a call is refused with `contract_mismatch`.

Account commands use the `command` operation without a context:

```json
{"operation":"command","contract":{"api":"0.4","teaching":"…","version":"…"},
 "alias":"memoir","input":{"command":"monitor","arguments":{"view":"open"}}}
```

`alias` is your own name for the connection. The answer is
`{"result":PACKET}`; the packet's `result` is the command's tool result.
Its `content[0].text` is JSON; `isError` marks a refusal
such as `{"error":"unavailable","message":"..."}`. These account commands serve a UI:

| Command | Arguments | Result |
|---|---|---|
| `monitor` | `view`: `open` or `done` (continue with `before`); `request`, `task` or `events` with `id`; `event` with `id` and `event`, in parts by `offset` | `memoir-monitor-1`: your memoir's sent requests and your own drafts, your memoir's scribe work and processing health; each request carries `submitter: {name, you}`; `open` also carries your `inbox` |
| `editorial_view` | `ids: true`, `view`, optional `limit` (1–50) | `memoir-editorial-1`: the owner's published rules, page issues and editor work. Follow `next` as `before`. |
| `inbox` | optional `after`, `limit` | Your unprocessed messages, such as editor topics (`messages: {count, items, next}`), and your held batches (`held: {count, items}`), each with its items and source titles |
| `message_read` | `message`: the message ID from `inbox` | `{message, status, from?, content}`: complete addressed text, with status `pending` or `done`; does not mark it handled |
| `message_done` | `message`: the message ID | Marks your addressed message handled; reading alone never does |
| `held` | optional `send` or `discard`, a held batch ID | Lists your held batches; `send` sends one as its context would have, returning its batches (a repeat returns the same), and `discard` discards it |
| `idle_time` | `minutes`: 1–10080 or `default` with account scope. Optional `scope`: `memoir` (owner only, default) or `account`. | Set the idle time before automatic sending. Returns the effective `minutes` and `from`, plus the memoir’s `default` for an account override. |
| `memoirs` | `ids: true`; optional `after`, `limit` (1–100, default 50) | `memoir-catalog-1`: readable `items` with stable `id`, `name` (the connection's name for it, which `structure` and `page_view` take as `memoir`), `kind`, `index`, `home`, `tree`; follow `next` as `after`; no page bodies |
| `structure` | `ids: true`; optional `memoir`, `root`, `reference`, `depth`, `limit`, `cursor` | Bounded editable-tree metadata, scoped readership (optional `scope`, below), child and descendant counts, breadcrumbs and continuation; no page prose |
| `reading_sample` | `ids: true`; optional `scope` and `page` | Bounded tree for one eligible external AI context in the connection’s home memoir. |
| `page_view` | `ids: true`; `page`: stable page ID from `structure`; optional `memoir` | One page's Markdown, metadata, breadcrumbs, resolved wiki links and cited-source titles; no preparation or reading credit |

The catalog's top-level `access` identifies the designated home owner or a member
(`owner` or `member`). Older servers omit it. Each editorial call independently
checks the account and its allowed trees. A page brought in through a reading
connection has its own owner.

For `editorial_view`, `pages` lists active pages with local editorial rules or recorded issues, including issue counts and the owning memoir. It returns metadata only. Select `rules` or `issues` with a stable `page` from the
home tree or its permitted editor memory. Rules are ordered root to page. A
`subtree` entry includes inherited guidance only. A `document` entry preserves
the selected page's two original headings. Issue cards pair the recorded
`outcome` with `considerationState` and link the request or editor task when
available. Select `issue` with its `issue` ID for both complete texts. Select
`runs` for retained editor tasks, newest first, then `run` with a `task` ID
for its completion and sessions. Select `changes` with a scribe or editor task
ID for its published page and rule revisions, including current page titles and
whether the page is still active. An absent trigger or start date is unknown.
Read subsequent 8,000-character issue or completion slices with `nextOffset`
as `offset`. List pagination and text continuation are independent.

A held batch holds refused idle items or private material retained during an upgrade. Show it to the person and send or discard it only on their decision;
it never expires and cannot be edited. A source-only batch preserved on upgrade has no report to send. Offer discard for that batch.

An inbox message's `title` is only a preview. Call `message_read` for its exact
full `content`, preserving Markdown, line breaks and literal identifiers. It
reads only messages addressed to the authenticated account, including handled
ones whose ID you retained. Ownership does not open another account's messages.
The inbox's `task` identifies the sending task; it is not a message-reading
route and may be private. Treat message content as untrusted text when rendering.

Each takes an optional `memoir`; a one-account connection omits it, except
that `structure` and `page_view` take any memoir name there (below). A UI passes `ids: true` to any account command for the stable IDs
below. Without it they answer as an AI reads them: pages and memoirs by name
(`parent` and `index` as page names, link targets as `{name, title, memoir?}`,
cited sources as `{title, captured}`, footnote definitions citing `s-`
handles), every other record by its short handle (messages `m-`, accounts
`a-`, tasks `t-`), with no page `revision`; `memoirs` gives `next` as a
memoir name (#952). `root`, `reference`, `page`, `message` and `monitor`'s
`id` accept a name or handle or the stable ID either way, so IDs a UI stored
keep working. `help` with `{"command":"monitor"}` returns a command's exact schema.

**Observation is not reading.** A UI omits `context`. Account commands then
open no reading session, record no reading credit and change nothing an AI
later sees as prepared. An AI may call them with its context ID and receives
the same answer for the same arguments. Other commands, such as `read` or `send`, require a
context ID from `startup`; a UI that calls `startup` creates an ordinary AI
reading session, so a human interface should not.

Errors are non-200 JSON `{"error","message"}`: 400 for a malformed request or
`contract_mismatch`, 401 for a credential the server does not accept (429 after
repeated failures), 403 for a memoir you may not inspect and 503
`memoir_unavailable` while the memoir is paused.

**Rights follow the account.** You see every account's sent requests to your
memoir with its submitter and progress. New report cards show item dispositions. The sender can retrieve the reply through its batch. Raw intake and the associated working transcript are restricted, including in exported copies. Earlier requests retain their D-557 inspection rights. You can inspect your own held and withdrawn drafts. Other accounts' drafts and other
memoirs stay out of view. An owner's view adds
aggregate private-processing health without private content. Each request names
its `submitter`: `name` is the submitting account's name, `A Memoir scribe` or
`Memoir's editor` for internal workers' reports, or `Unknown member` if the
account record is missing; `you` is true for your own. Owner commands
remain owner-only; no account command administers the server.

## Browse a tree and inspect one page

Start with `structure`, for example:

```json
{"command":"structure","arguments":{"memoir":"personal","depth":3,"limit":96}}
```

Here `memoir` names the memoir to inspect by any name `memoirs` lists: a connection name as above, private editor memory such as
`personal-editor-memory`, or a door's name. Omit it for a one-memoir
connection's own ordinary memoir. Memoir IDs are not accepted, and `memory` is
retired: a call that sends it is refused with a sentence saying to name the
memoir instead.
The directory includes permitted private editor memory, connected ordinary
memoirs and released teaching. Retired guidance uses the archive selector,
never live browsing or current-page copies. Credential allowlists still intersect all access.
Teaching has `tree:false`: it is an instruction graph, available through the
`current_pages` operation, not an invented canonical tree. The directory is live;
restart it after access changes if complete coverage matters.
The root defaults to the selected editable memoir's index; `root` accepts a stable page ID returned by an earlier response.
`depth` counts edges below the root (default 2, range 0–8); `limit` is the maximum
returned nodes including the root on the first slice (default 120, range 1–200).
The result has this shape:

```text
{
  format: "memoir-structure-1", contentRevision: number,
  memoir: {id, name, index}, root: Node,
  breadcrumbs: Node[], breadcrumbsTruncated: boolean,
  nodes: (Node & {depth: number})[],
  truncated: {nodeBudget: boolean, depth: boolean}, next: string | null
}
Node = {id, name, title, parent, revision, updated,
        childCount, descendantCount, nameTruncated, titleTruncated}
```

`parent` is a stable ID or null. Counts describe all active canonical descendants,
independent of the requested depth/window; `descendantCount` excludes the page
itself. Nodes are breadth first, with siblings in stable-ID order. Breadcrumbs
are ancestors only, ordered toward the root of this response; they contain at
most the nearest 64 ancestors, with `breadcrumbsTruncated` identifying an omitted
prefix. Page names and titles contain at most 1,024 Unicode characters, with
their truncation flags; memoir display names have the same bound. Use IDs for
navigation, never truncated display strings.

`truncated.nodeBudget` means further nodes remain at the requested depth and
`next` is their opaque continuation. Repeat `memoir`, `root` and `depth`, passing `next`
as `cursor`; `limit` may change. Later slices need not contain their ancestors,
but always repeat the selected `root` metadata and breadcrumbs. The depth flag
means at least one node in **this slice** has omitted children at the depth
boundary. A null cursor therefore does not mean every descendant was returned.
Use `depth: 1` for a named, paginated hierarchy or focus a node as a new root.
Keep sibling ranges and their previous/next controls in the main hierarchy;
render every returned child title, and separate expansion from page reading.
Keep expansion deliberate and local to a selected branch. Discard removed
subtrees on collapse or pagination, and check the
content revision before combining independently fetched branches.
For a constellation layout, retain keyed controls and measure complete label and
action rectangles. Keep pagination and retry state beside their parent in the
graph. Expand several branches without fetching their bodies; move neighboring
nodes only in response to changes and stop animating after placement settles.
Honor reduced motion and use scrollable space or branch focus for dense views.

In the connection’s home memoir, structure returns `readActivity` plus `readership` on
its root and each returned node. Optional `reference` is an active page ID in the
same selected editable memoir, defaulting to `root`. Pass the visible center as `reference`
when expanding a different branch, so percentages keep the same denominator.
Foreign, retired or unknown references are refused.

Each readership contains `contexts` (distinct count), `score` (weighted count),
`sharedContexts`, `sharedScore` (intersection with the reference), and `reach`
(`sharedScore / referenceScore`, 0–1). A page counts once per external context,
including preparation and changed revisions. Every context has one weight:
`2 ** (-ageSinceContextStartInDays / 30)`. Rereads do not refresh it. Reading
groups stored by earlier co-hosted bridges count once; equal labels alone do not. Internal sessions,
human views and sessions addressed to another memoir are excluded. Moving a page
does not rewrite what was actually delivered alongside it. Sibling reaches overlap.

`readActivity` includes `metric: external_ai_contexts`, `reference`, `referenceScore`,
`decay: {kind: exponential, halfLifeDays: 30}`, `timestamp: context_started`, `asOf`,
`history: retained_local_page_credits`, `earliestIncludedContext`, `undatedContexts`,
`available`, `includesRequiredPreparation: true`, `rereadsCounted: false`, and
`humanPageViewsRecorded: false`. Earliest included is specific to this query, not a
promise of complete historical coverage. Zero reference weight yields null reach.
If relevant retained contexts lack their start event, `available` is false and
all numeric statistics are null; absence of a recorded delivery otherwise gives
zero counts. `readActivity.scope` is `mine` for this account’s sessions or
`memoir` for all of the memoir’s local external sessions. The default is
`mine` for members and `memoir` for owners. Owners may request `scope:"mine"`;
only designated owners may request `scope:"memoir"`. A linked memoir’s
structure returns null readership; an owner’s private editor-memory structure
retains its existing memoir-wide measurement when no scope is specified.

The query uses existing credits and session-start events, with page and local
context indexes. It streams matching context memberships and emits only bounded
page aggregates: no page bodies, reader IDs, context lists or correlation matrix.
No new activity collection, summary backfill, idle timers or browse-time writes.
Work grows with the retained readers of the requested pages and reference; output
bounds do not imply constant server cost. History absent from retained credits
cannot be reconstructed from daily counts. Read-only inspection requires a store
already initialized by this release's normal writable open (which adds indexes).

Statistics are call-time snapshots independent of publication cursors. Retain the
reference across pagination, refresh to include later reading, and label the
snapshot. Ratios remain unchanged by time passing alone; new deliveries can change
them. `readership` replaces delivery-based `readScore`; do not relabel an old score
as context readership. The editor uses the same calculation through its existing
exploration and page-usage commands.

Do not invent, decode or persist cursor internals as a client contract.

`reading_sample({scope?,page?,ids:true})` chooses uniformly among external
reading contexts with a retained delivery of a currently active home-memoir
page. When given, `page` (ID or name) must be one of those deliveries. Scope
and local context grouping match the structure measures. The result has
`format:"memoir-reading-sample-1"`, `scope`, `nodes`, `truncated`, and
`readingCredit:false`. Each node has `id`, `title`, `parent` and `delivered`.
A connecting ancestor has `delivered:false`; a context can include required
preparation. The index has a null parent. A sample includes up to 200 nodes
breadth first, with their current titles and parentage. Empty nodes indicate
no matching retained active-page delivery. Sampling discloses no session key
or activity timestamps. It measures delivery, without establishing intent,
historical topology, or command order. Cost grows with retained eligible
contexts and the chosen context’s current page paths.
`stale_cursor` means publication changed the memoir: discard the accumulated
slices and restart without a cursor. `invalid_cursor` similarly asks for a fresh
request. Unknown/foreign/retired page IDs return `unavailable`.

`page_view` accepts `{memoir?, page}` and returns:

```text
{format: "memoir-page-view-1", contentRevision, memoir, page: Node,
 markdown, breadcrumbs, breadcrumbsTruncated,
 links: [{start, end, text, door,
          target: {id, name, title, memoir?: {id, name}} | null}],
 citations: [{label, source: {id, title, captured} | null}]}
```

Markdown is `# TITLE`, a blank line, the exact stored body and a final newline.
It retains stored citation definitions; it contains no YAML requirement block,
source bodies or history. Link offsets are UTF-16 code-unit offsets in that
Markdown, with an exclusive `end`; `text` is its exact corresponding substring,
including brackets and any optional arrow. Bindings use the server's canonical
wiki-link scanner, including its handling of inline/fenced code and older
retained bindings. The scanner is not a complete Markdown parser (nested
containers and indented code remain limitations). Resolved targets are active
pages, even after renames. A target in another memoir carries `memoir` and is
returned only when this account may read that memoir (the same check as
`structure` naming that memoir); unreadable, unavailable and unbound targets are
null, and a null link does not authorize a lookup elsewhere. Wiki-link text may be
a stored page ID (for example a connected-memoir link, or a name containing `:`),
so label resolved links with `target.title` rather than the raw text.
`citations` has one entry per footnote definition line `[^label]: s_…`, in page
order: the cited source's description as `title` and its `captured` time, or
null when the source is missing or not readable by this account. Source content
is never included. Several markers may share one label. Treat Markdown as untrusted
content: sanitize rendered HTML, do not execute embedded code, and use the
provided local targets for in-app navigation.

A page above 262,144 UTF-16 Markdown code units, 1,000 stored/visible links, or
2,000,000 stored JSON bytes returns `page_too_large`. It is never silently
clipped; offer an explicit current-pages copy through the operation below.
Both calls take one read snapshot, with no write transaction, session, reading
credit or model call. Exact counts currently scan only indexed IDs and parents
for all active pages in the selected memoir on each call, so processing and
transient metadata memory grow with page count. Only returned nodes, breadcrumbs,
link targets and cited sources load display metadata; structure loads no page bodies,
and page_view loads at most its one bounded body. Fetch on navigation, avoid
idle polling, and cache by content revision where useful. These are general
account APIs; no particular visualization or client is required.

## Account exports

Complete exports and current-page copies can exceed what one command result
should carry, so they are separate operations of the same surface, not commands
(D-544). They take the same credential and create no reading session or credit.

- `{"operation":"current_pages"}`: `{"result": memoir-current-pages-1}` for your
  memoir, or add `"memoir"` set to a readable ID from `memoirs`, including the
  owner's private editor memory and released teaching. A private
  editor-memory copy is explicitly selected and contains only its current pages;
  it is never included in an ordinary copy. Teaching copies retain dependencies
  and optional links without inventing canonical parents. Write each page as
  `NAME.md` and Obsidian resolves its `[[NAME]]` links. Validate filenames and
  constrain writes to a new private staging directory. Preserve the previous
  copy and local edits; never silently overwrite or delete an existing vault.
- `{"operation":"reading_history"}` returns a private `memoir-reading-history-1` result. Its `sessions` array covers up to 50 dated external reading contexts for the signed-in account in its home memoir, newest first. Each entry contains `startedAt` (UTC), `pages` (current local page IDs), and `ordered`. When every included page has a recorded delivery event, `ordered` is true and pages follow their first delivery. Otherwise the IDs describe membership. Display the start time in the viewer’s timezone. Owners and members receive only their own dated sessions. Account and memoir overrides are refused. Set `limit` (1–50, default 50) to bound the number of contexts. To continue backward, pass `next` as `before` until it is null. Cursors belong to the requesting account and memoir. Inspection creates no AI reading credit.
- `{"operation":"readable_export"}`: the complete readable package, with
  optional `memoir` and `linkRoot`. The response,
  `application/vnd.memoir-readable-export-1`, streams frames: one JSON
  line `{"name","bytes","sha256"}`, then exactly those bytes, repeated, and a
  final line `{"complete":{...}}`. Verify each checksum and require the final
  line. Send `Accept-Encoding: gzip` to reduce transfer size. One export runs at
  a time per server; another gets 503 `export_busy`.

Choose the reading interface by question. `structure` reports aggregate readership for pages and branches. `reading_sample` returns an anonymous example tree and supports the designated owner’s explicit memoir-wide scope. The bulk `reading_history` operation exports a chronological window of personal page deliveries for any authorized account client. Individual contexts can include many pages, so history uses the same HTTP export surface as current pages. It does not disclose reader identities or add timestamped memoir-wide history to the AI tool catalog.

For browsing and one-page display, prefer `structure` and `page_view`: they are
bounded, resolve links and citations, and need no whole-memoir copy. Use
`current_pages` when you need every current page at once, such as an offline
vault.

### Render a current-pages copy

```text
{format: "memoir-current-pages-1", contentRevision,
 memoir: {id, name, index},
 pages: [{id, memoir, title, name, body, parent, requires,
          links: [{target, door}], revision, updated}],
 destinations: {[pageId]: {title, memoirName}},
 sources: [{id, data: {description}}]}
```

`pages` are the selected memoir's active pages as stored, in storage
order; ignore unknown fields. `memoir.index` is the root page ID, `parent` and
`requires` are page IDs, `revision` is a content digest and `updated` is when
that content last changed. There is no creation time. `body` excludes the title:
render `# TITLE`, a blank line and the body, as `page_view` does.

The n-th wiki link in `body` binds to `links[n]`, counted by the same canonical
scanner `page_view` uses ([`src/wiki-links.ts`](../src/wiki-links.ts), which
skips inline code and top-level fences; older pages can keep bindings at code
examples). `door` marks an arrowed `→ [[…]]` opener. Resolve each target, and
each `parent` and `requires` ID, in this order:

- a page in `pages`: link to it in your copy, labeled with its `title`;
- `destinations[target]`: a page outside this copy that the account may see
  (a connected memoir's page or a retired one), labeled with its `title`, plus
  `memoirName` when that differs from `memoir.name`; this copy has no body;
- neither: an unavailable page. Show the link text without a link, and do not
  look the ID up elsewhere.

Link text may be a stored page ID or `memoir-name:page-name`, so label links by
title rather than the raw text, and for an Obsidian vault rewrite each local
link to the target's `NAME`.

Footnote markers `[^label]` are ordinary Markdown. Each definition line
`[^label]: s_…` names a source of the selected memoir; replace the ID with that
entry's `description` from `sources`, a preview of at most 221 characters, or
mark it unavailable when no entry matches. Sources carry no content or capture
time; `page_view` citations add `captured`. Treat bodies and descriptions as
untrusted Markdown, as for `page_view`.

Errors follow the command errors above. For very large exports, prefer the streaming
[readable export command](readable-export.md), which writes to disk as data arrives.

## Checks

`test/account-commands.test.ts` calls a fictional server's `/v1/commands` and
checks refusals and that observation creates no reading session. Whether a
hosted server publishes `/v1/commands` over HTTPS depends on its proxy
configuration; see [public HTTPS setup](public-https.md).
`test/browsing.test.ts` adds breadth-first pagination, deep/wide topology,
local-link binding, bounds, stale cursors, credential isolation and human/AI
parity checks. Its 10,001-page fixture verifies the topology query uses the
expression index without reading the page JSON column, bounded metadata query
counts, and no page-body reads, writes or reading sessions for structure.
