# Memoir Atlas

[Run the independent client and select its accounts](../../docs/independent-clients.md).

Atlas is a read-only explorer for one signed-in account at a time. Open a memoir in the page map or outline, then follow a page into reading activity and, with owner access, its editorial history. Its local adapter uses the normal account command endpoint. Browser views create no AI reading credit.

Editorial activity opens on the most recent owner-visible investigation. Each entry identifies its trigger, available observation or message, recorded decision or closing note, and the pages or rules published by that editor task. Open page work shows pending observations and maintenance separately. Open an investigation for its assigned observations, full available wording in parts, publication links and recorded sessions. Scribe requests label first-item excerpts and open the submission, reply and item outcomes separately. Restricted reports show the outcomes and destinations permitted by the account view.


Atlas ships with Memoir. Run it locally from this directory. A regular account can explore the pages it may read. An owner can also inspect reading sessions and editorial activity. The account connection stays on the machine running Atlas.

## Run

Use Node 24.4 or later in the Node 24 series. Atlas's local server imports modules from the repository's `src/`, so run `npm ci` once in the repository root first. Then, in this directory:

```sh
npm ci
npm run build
npm run demo
```

The command prints a loopback address. Open it in a browser. The demo contains
only fictional Northstar Studio company content (25 top-level sections) and does
not contact any external service.

For your memoir, use an existing private **account connection file**:

```sh
npm start -- --connection /absolute/private/connection.json
```

The file (permissions `600`, not a symlink) is the one the personal menu writes
when you sign in to a Memoir v0.4 server: `{"endpoint", "token"}`, where
`endpoint` is the server's single command address ending in `/v1/commands`
(for example `https://memoir.example/v1/commands`). Atlas fetches the
account's command `contract` once, then sends its read-only operations as
account commands, without a context; it refetches the contract once when the
server reports `contract_mismatch`. HTTP is accepted only on loopback. Named
configurations with `connections: {name: "relative-connection.json"}` are also
supported, including accounts on independent servers. Each chooser entry uses only
its own endpoint and token; its name is local to Atlas and is not sent to the
server. Retired v0.3 files (`credential`, `/v1/mcp` or `/v1/memory`) are refused:
sign in again from the menu. Atlas never opens a database or runs a model.

Connections are loaded when Atlas starts. After moving an account or changing
its connection file, restart the Atlas process to load the new route. No Memoir
server or menu restart is required.

The server must include `structure` and `page_view`. An older server produces a
visible update-needed message. Optional `--port NUMBER` chooses a port; the
default uses an available one. Stop with Ctrl-C. This is a foreground local app,
not an installed background service.

## Explore Atlas

**Pages.** Switch between the map and a compact outline without losing the expanded branches. On phones a wide index opens in outline view. Open a page to read it. Focus on a branch to make it the center. The Library selector includes other browsable trees the server permits, including the owner’s private editor memoir. Each new page is checked against the selected credential.

**Reading sessions.** Members see sessions belonging to their account. An owner can switch between all accounts and their own. The page reader can filter this view to sessions that received that page. The counts cover retained local external-AI deliveries. The child-page comparison uses recency-weighted overlap with the selected page. Sampling selects an eligible context at random, independently of its page count. Filled dots are delivered pages and outline dots are their connecting ancestors in today’s hierarchy. A sampled tree contains up to 200 nodes and omits reader and session identities. Click a page and return to the same tree. The demo lets you switch between fictional owner and member connections.

**Editorial activity.** An owner can follow an open or answered scribe request into the permitted result, work details and published pages. Editor runs show their trigger, state and retained sessions. The Rules & issues directory lists pages that have local rules or recorded issues. From a page, open Rules & issues to see applicable rules at their origin, reported issues, their consideration state and recorded outcomes. Detail is requested as you open it. Restricted intake and absent historical evidence can limit a result. The fragment `#activity` opens the owner’s activity view directly. A menu that knows the local chooser name can open `#activity?connection=NAME`. An unknown name asks the person to select a connection.

On earlier v0.4 servers, Pages, the editor library and scribe monitoring use the available catalog, structure, page-view and monitor commands. Member readership, individual session trees and the new editorial inspection views require the corresponding server update. Refresh or reopen Atlas after the server is upgraded.

## Behavior and boundaries

- Every returned child is named in the graph. The first request contains the
  root and at most 50 children, at depth 1, with no page bodies. A 25-child index
  has all 25 names in the scrollable constellation at every width.
- Select a page to expand/collapse its children in place; several branches and
  nested descendants can stay open. Nearby nodes move aside over 650 ms and
  settle completely. Reduced motion uses immediate placement. Native controls
  stay keyed by page ID, preserving focus during unrelated branch changes.
- Read opens a page's text; Focus makes it the new root. These controls appear on
  hover or keyboard focus, and remain visible on touch screens. Leaf-page titles
  open the reader. Expansion is deliberately one selected branch at a time;
  there is no whole-level expansion button.
- Circle size and its number represent this page plus all descendants. Size
  uses a compressed logarithmic scale relative to the focused root, whose
  diameter stays at 56 px; Focus recalibrates that reference. Counts
  stay visible when a branch is expanded; the small plus/minus indicates the
  expansion action. Leaves use a small dot; their tooltip gives the exact total.
- Color and the small vertical gauge show conditional readership on a fixed
  0–100% scale: the weighted contexts that read both the page and the center,
  divided by those that read the center. Each page counts once per external AI
  context, including preparation; rereads and revisions do not add weight.
  Weights halve every 30 days from context start. Sibling percentages overlap.
  Focus changes the reference; expanding a branch keeps the visible center as
  reference. The visible legend pairs nested circles with a vertical bar, matching the nodes,
  and labels subtree page totals separately from readership. Exact percentages and weighted counts are
  in tooltips. Refresh takes a new snapshot. There is no idle polling.
  Account-scoped `readActivity` and `readership` come from the same core calculation used by the editor. Missing start evidence is unavailable, and a zero denominator
  produces a dashed gauge rather than an invented percentage. Ordinary accounts receive only their own delivery counts on upgraded servers. Internal workers, human views and contexts addressed to
  another memoir do not count. This is association, not importance; required
  preparation creates some co-reading. Retained credits limit historical coverage.
- The compact header keeps the memoir chooser and refresh. Ancestor navigation
  appears only when focused inside a branch. The information button explains
  size and readership. No duplicate large heading, Atlas/Constellation labels or
  always-visible footer/hint. Screen-reader status remains available.
- Broad sibling sets have explicit ranges and previous/next controls attached to
  their parent in the graph (50 children per window). Changing windows discards
  their expanded subtrees. At 600 displayed child pages, expansion pauses with
  instructions to collapse or focus; no loaded names are omitted.
- Full label/control rectangles are measured before placement. A spatial index
  finds free space near the previous position or parent. A crowded view grows
  vertically rather than overlapping labels or shrinking text. There is no force
  simulation, idle animation or persistent camera state. Dense views can be tall;
  branch focus provides a smaller working view.
- No page body is downloaded until a person opens a page. Markdown, local wiki
  links and child navigation stay in the integrated reader. On phones, it opens
  above the hierarchy; on wider screens it stays beside it.
- Navigation, connection switching and collapse cancel obsolete requests.
  Mixed structure revisions and stale cursors clear the old hierarchy and ask
  for a refresh. Page access and revision are checked on every open. Up to 40
  sanitized page renders are cached in memory by memoir, page revision and graph
  revision. Nothing private is persisted in browser storage. There is no polling.
- Markdown uses Marked, its footnote extension and DOMPurify, pinned in the
  lockfile. Tables, code, lists and footnotes work. Wiki links use server-resolved
  same-memoir IDs and are labelled with the target's title, never a raw page ID.
  A readable connected-memoir target shows its title, inactive, with its memoir
  named in the tooltip; unavailable links are visibly inactive. Footnotes name
  each cited source by its description and capture date from `page_view`
  `citations` (an older server leaves the stored source IDs), list a source
  cited several times once, and separate adjacent markers with a comma.
  Remote images become deliberate links rather than automatic tracking loads.
  External links open with `noopener noreferrer`. No page can run scripts,
  inject styles or submit a form.
- The local adapter retains the token in its Node process, never the browser.
  It forwards only six read-only account commands, verifies owner access before forwarding the menu monitor, sends no `startup` call, follows
  no redirect, binds to `127.0.0.1`, verifies Host/Origin, disables caching and
  bounds requests/responses. It is not a public web host or arbitrary proxy.

The core still scans the memoir's indexed page IDs and parents to compute exact
descendant counts. Output and client rendering are bounded; server topology
work is linear in active page count. Page inspection caps unusually large
pages; full copies remain available through Memoir's existing export route.
Refresh is explicit, so an open view is a snapshot rather than live editing.

## Checks and reproducible fixtures

```sh
npm run build
npm test
# Real Memoir v0.4 command surface with a fresh fictional database, no providers:
node test/core-fixture.mjs ../..
# Automated two-server structure/page-reading and credential-isolation check:
node test/independent-core.mjs ../..
# Extreme shapes, still entirely fictional:
npm run demo -- --demo-shape company  # default; 25 named sections
npm run demo -- --demo-shape wide
npm run demo -- --demo-shape deep
npm run demo -- --demo-shape empty
```

Unit/integration checks cover sanitized rich Markdown, delayed response races,
authorization rechecks, no eager body fetch, broad pagination and stale recovery,
complete named-child coverage, explicit per-branch expansion, cancellation,
rectangle collisions at 280–1280 px through 601 nodes, finite animation, reduced
motion, retained focus,
revision isolation, token isolation, origin checks,
request limits, independent-server routing and connection-file validation.
`independent-core.mjs` checks both browsing commands through two real fictional
Memoir servers and refuses a page from the other account's server.
`core-fixture.mjs` supplies a
real Memoir engine and account endpoint, then connects this adapter to it. Its
temporary database is removed on SIGINT/SIGTERM.

Browser QA of the constellation covers desktop, tablet and phone widths,
including simultaneous/nested expansion, page reading, links, focus, and collision
checks on the actual rendered rectangles.
This is not a comprehensive accessibility certification or a capacity guarantee.

With the complete Memoir installation, Atlas and Orb also accept the local
stdio client's private `connections` array. Each name selects its own account.
For a moved memoir supply its verified current `identity`, `endpoint` and
explicit `placement` in that account entry. Both viewers obtain a fresh
placement proof before sending the account credential. This proof uses the
core code and dependencies in the same installation. A file-based lifecycle
route requires an explicit current placement for use by these viewers.
