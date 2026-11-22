# Investigating remembered claims

Memoir stores knowledge as connected pages. An internal AI writer, called a scribe, publishes coordinated page changes in one atomic database transaction. Each such publication retains an explanation, selected evidence and the responsible scribe task. History connects a page's words to those records and earlier page versions.

The tools investigate recorded wording. They do not establish whether an assertion is true or automatically identify the origin of a paraphrased idea. For example, a supplier instruction can be saved on Delivery, paraphrased, moved to Logistics and later renamed Operations. Identical wording can lead from Operations to the move's publication; its old pages and recorded work let the reader investigate further.

## Start from a prepared reader

The core entry point is `Engine` in `src/engine/core.ts`; task and editor operations live on `engine.tasks` and `engine.editor`. A host authenticates and opens a session before calling these methods; the session's token identifies one continuous AI context. See the [implementation overview](implementation.md) for setup. Internal workers receive the equivalent operations through their restricted Memoir tool set. The [ordinary Claude connection](direct-hosts.md) exposes the history tools below with the same argument names and access checks. Their current-page tool is named `read`; the internal tool is `read`.

Each page has one primary parent; that ancestor chain supplies its canonical preparation. In a v0.4 unit, additional declared page references are advisory. Fixed system dependencies and explicit task obligations remain mandatory. A successful `read` delivers a whole page and records that this context received it. That record is its reading credit. Lists and search matches do not grant it. Before investigating a current page, read the session's system entry and the selected page's preparation. The engine identifies them in order. The ordinary `preparation` tool (engine `preparationStatus`) lists the target itself last; this helper reads prerequisites and then returns the target text. `Engine.read` is the direct equivalent of `read`:

```ts
import { Engine } from './src/engine/core.ts';

// Use the active session token and entry returned by the authenticated host.
function readCurrent(e: Engine, token: string, page: string) {
  for (const item of e.preparationStatus(token, page)) {
    if (item.id !== page && !item.delivered) {
      const result = e.read(token, item.id);
      if (result.status !== 'delivered') throw new Error('Preparation changed: ' + JSON.stringify(result));
    }
  }
  const result = e.read(token, page);
  if (result.status !== 'delivered') throw new Error('Preparation changed: ' + JSON.stringify(result));
  return result;
}
// readCurrent(e, token, sessionEntry);
// readCurrent(e, token, pageId);
```

An exact unique quote from that page can now be investigated with `passage_history` (`Engine.passageHistory`). It follows the same wording backward on that page until a predecessor lacks it, contains it repeatedly, or history ends. An unrelated edit elsewhere is skipped; deletion and later reintroduction starts a new sequence. This is an exact-text boundary, not proof of where an idea originated. A quote spanning separately edited clauses has one boundary; narrow the quote to investigate each clause.

## Follow the records

A saved revision-record ID can select the whole historical graph at its publication; this selector is called `snapshot`. Obtain that revision ID from `page_history` or a publication's changed-page records. The same snapshot can therefore be used to read different pages and their preparation as they stood together.

An authorized snapshot from another memoir supplies the historical cutoff; the explicit `memoir` and `page` still select the page, including when following cross-memoir preparation with that same snapshot.

A current read withheld after a concurrent edit returns `missing`, an ordered list of page IDs and titles. The helper preserves that result in its error. Rerun preparation and the read against the current graph rather than treating the refused body as delivered.

The shared history tools and their direct engine counterparts are:

| Tool | Engine signature and result |
|---|---|
| `page_history` | `pageHistory(token, page, before?, limit?)`: newest-first saved revisions; default 20, maximum 100. Pass `nextBefore` as `before` to continue. |
| `history_read` | `historyRead(token, page, snapshot)`: a whole old page, or missing historical preparation with concrete next calls. |
| `passage_history` | `passageHistory(token, page, quote, snapshot?, limit?)`: exact-text boundary or explicit continuation; default 100 prior versions, maximum 500. |
| `publication_read` | `publicationRead(token, publication)`: explanation, selected sources, task/session, plan and old/new revision IDs of changed pages. |
| `task_inspect` | `tasks.inspect(token, task, false)`: authorized task state, assignment, working state and result without the event log. A parent ID grants no access to a private editor task. |
| `task_history` | `taskHistory(token, task, after?, limit?, type?)`: bounded event metadata. Follow `next` as `after`; no task result body. |
| `task_history_event` | `taskHistoryEvent(token, task, event, offset?, limit?)`: a selected event as explicit JSON text chunks, default 8,000 and maximum 16,000 UTF-16 code units. Follow `nextOffset` until null for the complete record. Private host diagnostics remain filtered. Retained events cannot establish work never recorded. |
| `source_read` | `sourceRead(token, source)`: the whole retained source. |

The host supplies an already opened engine and active token. With a prepared `page` and a unique `quote`, this sequence locates a change and opens its supporting records. Its continuation branch uses `readHistorical`, the whole-page preparation helper defined below:

```ts
const boundary = e.passageHistory(token, page, quote);
if (boundary.status === 'more_history') {
  const next = boundary.continuation;
  readHistorical(e, token, next.page, next.snapshot);
  const continued = e.passageHistory(token, next.page, next.quote, next.snapshot, next.limit);
  // Apply the same status handling to continued; no final attribution yet.
} else if (boundary.status === 'ambiguous_previous') {
  // Automated attribution stops here. Inspect the preceding whole page.
  const previous = boundary.previous!;
  readHistorical(e, token, previous.page, previous.revision);
  // A new inquiry can use longer, unique wording from that page; there is
  // no numeric occurrence selector and no proven link to one repeated copy.
} else if (boundary.publication) {
  const change = e.publicationRead(token, boundary.publication);
  const work = e.taskHistory(token, change.task);
  // work is event metadata. Read selected events in complete chunks before
  // evaluating the scribe work; continue work.next for more event identities.
  const sources = change.sources.map((source: string) => e.sourceRead(token, source));
  // Assess change.explanation, work and sources; availability is not proof.
}
```

`text_changed` identifies a predecessor without the selected quote. `boundary.change` is the newer saved version containing it; the returned publication created that newer version, while `boundary.previous` identifies its predecessor. `first_retained_version` means no earlier same-page version was found; a founding record may have no publication. `ambiguous_previous` supplies a boundary of unique occurrence, not a resolved attribution. Missing or repeated quotes on the selected page raise `MemoirError` with `quote_not_found` or `quote_ambiguous`. Other permission/preparation refusals are also errors, except page reads return `status: withheld` with missing preparation. Historical snapshots in which a page has retired return `status: retired`, without a body.

To inspect earlier wording, take `boundary.previous`, a `boundary.crossPageLeads` item, or a publication change's `previous`. Each object supplies `page` and `revision`: pass `item.page` as the page and `item.revision` as the snapshot. For example, `readHistorical(e, token, lead.page, lead.revision)` opens one item from `boundary.crossPageLeads`. A revision record identifies one saved occurrence; a content hash cannot, because cosmetic link updates preserve it and identical content can recur.

```ts
function readHistorical(e: Engine, token: string, page: string, snapshot: string) {
  let result = e.historyRead(token, page, snapshot);
  if (result.status === 'withheld') {
    for (const missing of result.missing) {
      readHistorical(e, token, missing.page, snapshot);
    }
    result = e.historyRead(token, page, snapshot);
  }
  if (result.status === 'withheld') throw new Error('Historical preparation changed: ' + JSON.stringify(result));
  // Return retired status and its nextRead route without silently substituting an older page.
  return result;
}
```

The ordinary bridge renders `history_read` like `read`: one metadata line followed by complete Markdown, with the same host output headroom. If Claude stores that page result in a file, open the whole page before continuing the historical investigation. No additional delivery receipt is required.

The snapshot selects the whole graph as it stood at that publication, while each read delivers one page. This includes ancestors saved later in the same transaction. Historical reading follows the old canonical parents without substituting current pages. In v0.4 units, old additional requirements remain historical recommendations; an unavailable foreign recommendation does not withhold the page. Present access still applies. Its credit belongs only to this session and snapshot; it never authorizes current editing. When `result.status === 'delivered'`, `result.references` maps page-local footnote labels to source IDs. For `[^1]`, use `e.sourceRead(token, result.references['1'])`. To investigate old wording, pass the same `snapshot` to `passageHistory`.

`crossPageLeads` covers identical wording in other pages changed by the boundary publication, using their versions immediately before it. Matches are leads, not established movement. If a move also paraphrased the words, inspect the publication's changed pages and task work manually. A public scribe record does not open the private task that commissioned it. The independent AI reviewing a structural change also cannot inspect the current writer's conversation or other reviewers' work. Publication inspection omits unrelated global access/validation metadata; it does not deliver all historical bodies past their preparation gates.

A publication names its task, and `task_inspect` shows the batch that task answered, which `batch_read` delivers to its scribe. A detail resting only on a batch item is labelled in page prose as its sender's account; footnotes cite retained sources only.

Run `node --test test/native-history.test.ts test/memory-audit.test.ts` from the repository root for the fictional investigation through rename, movement and paraphrase after database reopening. These are scripted protocol checks, not autonomous AI judgment.

## Retained report and writing guidance

In a v0.4 unit, `archives({memoir})` discovers preserved public guidance. It
does not add a live memoir or load old policy into startup. Select
`archive: "report-guidance"` or `archive: "writing-guidance"` in another
`archives` call to list its historical pages and snapshot handles. The page list
accepts `after` and `limit`; follow `nextAfter` until null.

Keep the ordinary memoir selected and carry that `archive` selector into
`page_history`, `history_read`, `passage_history`, `publication_read` and the
source-inspection commands. For example:

```json
{"command":"archives","context":"c-example","arguments":{"memoir":"work","archive":"writing-guidance"}}
```

Use a returned page name and snapshot with `history_read`. Follow its missing
historical ancestors before requesting the page again. Names resolve inside the
selected archive and snapshot; a live page with the same name cannot replace it.
Archived additional recommendations remain advisory. Missing historical versions
stay unavailable rather than being replaced with current pages.

Local `task_inspect`, `task_history` and `task_history_event` accept the same
selector for retained public scribe work. A private assigning editor task stays
restricted. Remote task-history inspection retains its existing limitations.
Archive source inspection supplies historical evidence, not new ordinary
publication credit or permission to cite it as an ordinary-local source.

Current credentials and source grants still govern access to the owning memoir.
Archive access creates no participation, editing or editor rights. Newly issued
unit credentials use the ordinary audience; conversion of older explicit scope
restrictions remains a separate preservation requirement.

A converted terminal task may still name an archived guidance page in its original
`required` list. `task_inspect` adds `historicalRequired` with the archive discovery
route and bounded original `page_delivered` observations. When one retained archive
revision matches an observation, its `nextRead` selects that exact snapshot. The
original delivery remains available through `task_history_event`; ambiguous or
missing versions provide discovery and event routes without claiming a matching
snapshot. Inspection preserves the stored task and never grants current reading
credit or live access to the old guidance scope.

The [unit foundation](v04-foundation.md#retained-guidance-archives) describes the
sealed storage and preactivation installation boundary. It is not a full legacy
converter, an approved current companion mapping or an installed migration.

## Retired pages and old contributions

A structural writer can stage retirement with `page_retire` (`Engine.retirePage(token, page, key)`). The writer must first read and protect the page. The writer preserves useful meaning elsewhere and repairs local links, children and requirements through structural drafts; the retirement call performs none of that editorial work. The `key` is a unique operation identifier; reuse it only to retry the exact same call after a lost acknowledgment. `draft_revert` cancels a staged retirement. The independent reviewer sees the removed page only in the old view, alongside proposed surviving pages. Publication commits the reviewed changes and retirement together. It cannot retire the index.

Current reads of the retired ID raise `MemoirError` with code `page_retired`. Its JSON message includes `publication` and a `nextRead` call selecting the last live snapshot. Parse `error.message`, then pass `nextRead.arguments.page` and `nextRead.arguments.snapshot` to `readHistorical` above. After receiving the historical preparation and page, `pageHistory` lists its revisions, including the retirement entry (`pageStatus: retired`). A historical snapshot at or after retirement returns `status: retired` and a preceding-snapshot route rather than silently showing the old body. The helper returns that status unchanged; the caller can choose to follow its `nextRead.arguments` or report that the selected snapshot has no live page. No historical read grants current editing credit. There is no successor redirect; an old spelling reused for a new subject has a different ID.

A batch's relevant pages retain the revision each had when its item was added. A scribe inspects a retired page's history, uses the captured earlier snapshot if useful, and reads the current organization to choose placement. A task assignment can separately name pages its worker must read, in addition to each page's own recursive preparation. If one of these task-required pages retires, the worker must read its last live snapshot; the engine's refusal provides the call. Historical tools themselves remain available after system preparation so the task can satisfy this requirement.

A request drafted before retirement but not yet released can still be amended without changing its reference and released. A new request must select a current reference page. Retirement does not answer the original request or change which task is responsible for it. For the release/reply workflow, see [report outcomes and request release](implementation.md#finish-a-report-and-retain-editorial-observations). A stale ordinary page draft cannot recreate a retired identity; the scribe must retain useful intended additions, revert the stale draft and prepare an edit of current memory.

The retiring scribe repairs its own memoir's connections. It cannot modify or inspect private incoming references from other memoirs. A connected door or recommendation may become unavailable without blocking its containing page. Missing mandatory canonical, fixed-system or task preparation still withholds dependent content. Current permission checks also apply to old snapshots. Automatic repair by the connected memoir's editor remains unfinished.

Run `node --test test/retirement.test.ts` for the scripted move, retirement, pending-request continuation, cross-memoir and reopening cases. They test protocol and evidence preservation, not the quality of a model's editorial judgment.

## Storage and cost

Each immutable saved revision has an explicit sequence in the `history_order` table, written in the publication transaction. The first opening of an older development database pins its existing revision insertion order once. This uses the older implementation's transactional insertion order; it cannot recover missing or externally reordered records. Later opens do not repeat the backfill. `Engine.exportMemoir(token, memoir)` includes the `revisionOrder` field alongside the evidence. Private complete-instance backup and held restore have a separate [operator route](backup.md); this audience-limited export is not that backup.

Indexes address one page's versions and one publication's changed pages. Historical preparation visits the selected dependency closure with indexed version lookups. Worker task-history discovery lists bounded metadata for the selected task; an optional event-type index narrows discovery further. Explicit event reads load one selected record and return a bounded text chunk. The legacy library call `inspectTask(token, task, true)` still loads the entire task history and should not be used as an ordinary worker response. There is no idle history processing or growing process cache. Listing, attribution and publication inspection use read snapshots without write reservations. Historical page delivery records its output and separate credit.

Task-history event chunks explicitly identify total length and continuation; partial delivery is never labeled complete. Other large records, such as publications and sources, still return whole and can exceed an AI’s available context. The internal runner refuses another model call when admission would exceed its ceiling. The bounded history interface does not remove every large-record risk. Storage grows with retained delivery evidence. Query-plan checks establish indexed access, not a latency or semantic-reliability guarantee. Retirement adds no idle processing. An explicit retirement publication still scans the current graph; historical lookup remains indexed. These history checks do not establish autonomous model judgment or native discovery of the newly exposed routes.
