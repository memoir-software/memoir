# Integrate an app or agent system with Memoir

An AI host uses one Memoir MCP adapter. The [coordinating client](client.md)
connects one or several servers through the canonical command API, each
server's one surface `/v1/commands`, and is the only MCP entry: a server offers
none of its own (#1212). The hosted
[Memoir MCP client](client.md#configure-and-run) uses the same token-paste OAuth login and
individual connection bundles whether it runs beside a server or alone. A cohost
supplies no authentication privilege. The host retains its
outside tools, credentials, permissions, inference and provider controls. Memoir
supplies memory and preparation.

For Claude Code and Codex, use [native host configuration](direct-hosts.md):
one remote tool, a connection token and startup-issued context IDs. The
repository supplies the server, tools and contracts. The coordinating client and independent-server setup are core scope; optional
host apps and hooks stay separate; see
[repository scope](repository-scope.md). Legacy clients remain retired; cutover guidance explains their boundary.

## Choose the capability and governing rules

Read the [Manual](../manual/README.md), including the owning chapter's current
limits, before changing behavior. [Runtime](../manual/runtime.md) owns integration and recovery;
[Reading](../manual/reading.md) owns preparation and the context ID;
[Accounts](../manual/accounts.md) owns account access.

A connection token authenticates one participant credential or bundles several
independent co-hosted credentials. Each has its own ordinary or owner permission
and stable history identity. A collector receives a distinct ordinary credential,
never an additional key to the owner identity; see [credential administration](credentials.md).
The administrator chooses the startup selection. Each memoir retains its own
index, ownership and disclosure boundaries. Access to two memoirs does not
permit sharing between them. A connection's server-held allowlist intersects
existing rights; startup selection alone does not restrict access. See
[connection scoping](connection-scope.md).

Co-hosted connections grant transitive read-only access and permit official
doors along the allowed information-flow path, without source participation
for readers or receiving workers. The co-hosted bridge uses an already-loaded
destination account by stable identity, including through another alias; its
refusal never selects inherited access instead. Otherwise the original account
uses its inherited reading grant. Retained inherited names route identities and
grants still determine access on every operation. A retained name must still resolve to its saved memoir identity in the downstream bridge; an unavailable or changed destination refuses instead of reusing the spelling. The independent-server client follows authenticated signed chains with
the same loaded-account precedence. It obtains and renews permission inside the
transport; AI commands contain no token handling. Stored optional foreign doors
retain stable page identity across worker aliases and authorized cohost account
routes. Bounded metadata discovery follows known memoir identities without
preloading intermediary pages or searching unknown names. Sealed workers follow
admitted remote doors and observed local foreign doors through task-derived signed chains with private restart
state. New chained doors validate the selected route and current source at review
and commit. Workers support reachable local ordinary issuers and separately selected remote cohosts under the original signed authority. The
[signed delegated source API](delegated-reading.md) supplies that authorization
boundary, while the [client guide](client.md) explains private identity pins,
protected-effect recovery, read retry and deadline handling.

Ordinary preparation follows canonical ancestors, fixed system
dependencies and explicit task obligations. Editable `requires` references are
recommendations within and across units or servers. Current and historical reads
show recommended context without fetching it or recursively following it.
Unread, changed or unavailable recommendations never withhold the containing page.
Opening a target still checks current permission and its mandatory preparation.
Canonical children remain local; a foreign reference cannot create a parent edge.

New, retargeted or additional references need current originating-memoir
authorization at validation and publication. Unopened retained occurrences keep
the independent-edit allowance. Retained sources and snapshots remain evidence
owned by their receiving unit, not current foreign reading authority.

Ordinary commands name a readable memoir and a page separately. Page names
contain no colon, so a colon in a link names a memoir. Partial startup identifies
unavailable or deferred selections without hiding prepared ones or changing
configuration. The coordinating client's [availability budgets](client.md#bound-unavailable-connections)
bound ordinary calls and startup while preserving protected-result recovery and
requester-owned read retries. The [unit foundation](v04-foundation.md) documents
descriptor-bound native operation and the separate raw conversion boundary.

Retired public guidance is inspected through `archives` under its owning ordinary
memoir. The existing history and source commands accept an explicit `archive`
selector; it never changes the selected memoir or turns old guidance into current
reading. Preserve that selector on generated historical continuations. Do not add
archives to startup, live page browsing or connected-reading permission paths.
The [history guide](history.md#retained-report-and-writing-guidance) gives the
discovery and preparation contract. The same canonical command schemas serve
external hosts and internal workers; native host configuration does not change.

One combined token still names only co-hosted accounts. The coordinating client
uses a separate account credential and backend context per connection to support
independent servers. [Remote worker reading](remote-worker-reading.md) uses
task-derived signed permission or legacy directional credentials, never these outside accounts. Shared internal classes `MemoryBridge`,
`ConnectionBridge` and `MemoirTool` dispatch `/v1/commands` calls;
they receive the context ID and a per-call key from the endpoint and are not a host integration.
The remote worker's [preparation check](remote-worker-reading.md#inspect-current-preparation)
retains an authenticated observation of current dependencies and this context's
delivered revisions. It grants no local credit or cross-server publication authority.
Ordinary read-only connections require no universal distributed-publication protocol.

The v0.4 [movement route](v04-foundation.md#movement-notices-and-recipient-routes)
adds explicit private notice reconciliation and fresh configured readers.
Authenticated route metadata can carry a public placement pin; it grants no access
or preparation. Guarded requests prove active endpoint control before sending
credentials. Authenticated deletion keeps a terminal state on that connection and
refuses its traffic; healthy configured memoirs remain usable. Explicit recipient
registration and editor delivery provide local cleanup concerns without editing
prose or launching inference. Existing contexts and pending requests keep their
original routes. The [private movement commands](unit-move.md) expose explicit
reservation, staging, activation, retirement and notice administration. Automatic
notice delivery and installed lifecycle acceptance remain separate work.

## Expose one Memoir tool

The host sees `memoir`, with a short description and the arguments `command`,
`context` and `arguments`. Initialization asks the AI to call startup.
System pages teach commands progressively; `help` provides the exact current
schema. The single `contribute` command adds knowledge, corrections and reader experience, with optional page hints per item. Supply sources separately, with all relevant original support and qualifications suitable for the named memoir’s readers. Wrong arguments return that schema without performing the operation.

```json
{"command":"startup"}
```

The coordinating client binds the outside-assistant role once and reports each
memoir's connection permissions separately, before the teaching and index pages.
Test-mode applicability and consequential notices also precede those pages. Its
final startup status covers the assembled result; internal teaching requests are not separate completed startups.
Complete page blocks and consequential backend notices remain intact, including
when an interrupted result is recovered. Older servers without announcement
metadata retain their original complete output.

Startup returns a context ID. Every later call carries that exact ID:

```json
{"command":"read","context":"c-example","arguments":{"memoir":"personal","page":"index"}}
```

A fresh install with one connected memoir opens its index with ordinary startup. For a different starting page, send an ordered selection such as `{"command":"startup","arguments":{"pages":[{"memoir":"workshop","page":"guide"}]}}`. The result supplies the guide's mandatory preparation and then the guide. Set [client defaults](client.md#choosing-startup-pages) for repeated use.

Each fresh helper or context calls startup itself, without the parent's ID.
When an assignment already identifies the relevant memoir and its required reading, a client can defer index delivery for this context. For example, a specialist working only with the workshop memoir can use the following sequence:

```json
{"command":"startup","arguments":{"indexes":false}}
{"command":"read","context":"c-example","arguments":{"memoir":"workshop","page":"index"}}
```

Use the context ID returned by startup. The assistant receives common system teaching and the selected memoir names, follows the workshop index’s preparation, and can open another selected index later if the assignment expands. Contributions to a memoir require reading its index. A general assignment can use default startup to discover which memoirs matter.
After compaction or context replacement, never reuse the ID: call startup again
without it and prepare again. A resumed intact context keeps its ID. Never infer that an old read
still belongs to the present context merely because a summary mentions it.

Every call with a context ID, account commands included, counts as that
context's activity. Once a context has made no call for the memoir's idle time
(30 minutes by default), the processor sends eligible items and holds refusals in the account's inbox.
The context's next call reports the result once. Before compaction, the AI
can send its report with its context ID and selected memoir.

The engine and its retained session records enforce account access and
preparation.

The following human-browsing contract uses separately supplied backend account
access, not the MCP client login token. On that backend tool, discover readable memoirs
with `memoirs`, then use `structure` and `page_view` without calling startup or supplying a context ID, passing
`ids: true` for stable IDs; without it they name pages and memoirs, as an AI reads them. Structure
returns bounded breadth-first tree metadata with descendant counts and a
revision-bound cursor; owner views also carry distinct-context readership
with a 30-day half-life and reference-relative co-reading. `page_view` returns one bounded Markdown page with
same-memoir link targets. Their `memoir` is any name the directory lists, such as `personal`,
`personal-editor-memory` or a door's name; omitted, it is the connection's ordinary memoir. Foreign page IDs
never override that choice. Released teaching uses the current-pages copy. Neither command creates a
session or reading credit, including when an AI passes its existing context ID.
AI reliance still needs ordinary prepared `read`. Preserve cursor refusals,
truncation indicators and local-link boundaries. A hierarchy client should
name every returned child in its main view, expose sibling windows there, and
keep expansion separate from reading. In a graphical explorer, preserve named
parent-child connections as several branches expand, and let movement settle
after each action. See the complete
[browsing contract and cost limits](custom-ui.md#browse-a-tree-and-inspect-one-page).

<a id="connect-without-a-client-the-stateless-endpoint"></a>

## The MCP endpoint

The Memoir MCP client's `POST /v1/mcp` ([`client-mcp.ts`](../src/client-mcp.ts))
accepts JSON-RPC 2.0 with a bearer client token. It returns
plain JSON, has no SSE transport or MCP session ID, and supports `initialize`,
`tools/list`, `tools/call` and `ping`. Notifications and client responses receive
202. Unsupported HTTP methods, origins and content types are refused;
requests without an origin or from the ChatGPT and Claude origins are accepted.
Bodies are limited to 4 MiB. The client listens on loopback; [public HTTPS](public-https.md)
exposes it, its OAuth paths and a fixed set of public brand icons. A memoir
server's only route is its `/v1/commands`; the client calls it as any other
client does.

For negotiated MCP `2025-11-25`, `serverInfo.icons` advertises same-origin PNG
and SVG URLs when the client's `publicUrl` is a configured HTTPS origin. Older
negotiated revisions and a bearer-only client keep their existing
server information. The icons are public, require no token, and reuse the
website artwork. See [public icon paths and proxy setup](public-https.md#public-brand-icons).
Source checks establish retrieval and metadata; each host chooses whether and
where to display them.

The client token selects one privately configured bundle of backend
credentials ([client guide](client.md#configure-and-run)).
Keep it out of prompts, Git and logs. Authentication is checked before the body,
after receipt and before the answer, and each backend checks its own
credentials on every call. Failed authentication has bounded per-peer backoff;
see the HTTPS guide.

Hosts that cannot send a static header use the OAuth 2.1 front door in
[`oauth.ts`](../src/oauth.ts) (#385), enabled by the client's `publicUrl` and `oauthDatabase`. A 401
names its protected-resource metadata (RFC 9728); the host registers
dynamically, the person pastes a client token on the Memoir page, and the
issued access token resolves to that token before every check above.
OAuth therefore adds no access rule of its own: the grant lasts while the token's
credentials authenticate. An OAuth connector
receives two complementary texts (October 21, 2026): server instructions of one
sentence, saying Memoir is the AI's long-term memory and to call startup before
anything else at the start of every conversation, whatever the topic, and a tool
description saying only to begin with the startup command, whose result explains
everything else. Hosts that defer tool definitions,
such as Claude Code, show only the server instructions until the tool is loaded.
Test mode is announced by startup's pages. ChatGPT's safety review once flagged
ordering mandates as a suspicious instruction (#401), and a purpose-only text left
ChatGPT starting Memoir only sometimes (#407); watch for both. Static-bearer hosts keep the wording above;
every host receives the same system teaching. Client IDs are signed rather than stored, no client
metadata URL is ever fetched, PKCE S256 is required and refresh tokens rotate.
A host that retries or races a refresh within a minute gets the same new pair;
a rotated-out refresh token presented later ends the grant.
See the [connector guide](connect-chatgpt-claude.md).

The endpoint's tool declares `destructiveHint:false` and `openWorldHint:false`.
MCP otherwise presumes a destructive open-world tool. Codex and ChatGPT Work
always stop to approve a tool that declares itself destructive; how they treat
a tool without annotations is not documented. It declares no `readOnlyHint`,
since it also saves, so ChatGPT chats still confirm each call as a write action.

Startup reserves a random `c-` context ID in SQLite before dispatch. It
survives service restarts and cache eviction. A missing, malformed or unknown ID
is refused without work. IDs separate contexts; credentials independently
separate accounts.

Every other ID an outside AI reads or types is a short handle in the same
scheme: a kind letter, a hyphen and six characters. Batches are `b-`, held
batches `h-`, tasks `t-`, publications `e-`, page revisions (history
snapshots) `r-`, sources `s-`, content digests (source versions and current
page revisions) `v-`, passage receipts `p-`, messages `m-`, reviews `w-`,
citation warnings `n-`, scribe launches `l-`, accounts `a-` and any other
record `i-`; `u-` was an earlier unsent prefix and stays unused. Session
records are omitted, and a long ID inside free text, such as an assignment,
reads as its handle. Pages and memoirs are
named, never handled. Account commands answer as every other tool does, unless
a custom UI asks for stable IDs with `ids: true`. Stored identities stay as they are, since
many records are content-addressed; a handle is a separate `handle` record
naming its target, issued the first time an outside result shows that target
and unchanged afterwards. Outside results show only handles
(`src/handles.ts`), except a source's `contentSha256` checksum. Arguments
accept a handle or the earlier long ID it names, and authorization
always checks the resolved target, so a handle discloses nothing its target
would not. Internal worker tools accept handles too, so an assignment can
quote one. Exact content (source text, page Markdown) is never
rewritten. Outside source results omit `origin`, the internal account that
admitted the source.

A host retry after a lost answer is not an exactly-once retry. The client
replays a retained complete response, but check retained requests before
repeating a contribution whose answer was lost
([client recovery](client.md#private-context-state)). Never infer non-execution
from a transport error.

A menu or custom UI is another client of the server's `/v1/commands`, with
backend account access: the account commands `monitor` and
`inbox`, `message_read` and `message_done` need no context ID and grant no reading
credit, so human observation never appears as AI preparation. The large outputs,
current-page copies and readable exports, are that surface's `current_pages`
and `readable_export` operations under the same credential. See
[Build your own Memoir UI](custom-ui.md) and
[account service operations](remote-memory.md).

## Configure the host and deliver complete reading

Use the supported settings in [native host setup](direct-hosts.md). Keep
credentials outside shared project files. A native
CLI connection check does not establish resident desktop acceptance. Verify that
startup instructions reach a fresh native context, that helpers have their own
startup, and that whole page results reach the AI. If the host delivers a result
through a file, the AI must open that entire file. Previews are not reading credit.
Other commands may return concise metadata with explicit routes to full content.

Prefer disabling native compaction wherever supported. Hosts without that control
must establish fresh reading after context loss. Do not build request proxies or
repeated history audits as an integration prerequisite. Tool permissions remain
with the host; a Memoir account grants no outside action authority.

### Inspect large originals without loading unrelated evidence

A source an AI adds now holds at most 5,000 characters (#501); larger originals
retained earlier stay unchanged and visible in full. A prepared page’s
`source_reference` accepts `locate:true` to obtain its footnote’s source identity
and version without loading a large original; omitting it preserves full reading.
For a focused claim,
`source_locate({source})` returns metadata, content SHA-256/version and UTF-16
length. With `quote`, it returns bounded exact-match offsets, each with up to 80
UTF-16 units of `preceding` and `following` context (less when many matches
return); `nextOffset` becomes `after` with the same `version`. It never supplies
reading credit or a receipt. Duplicate
matches are separate and a failed exact search proves only that string is absent.
`source_passage({source,version,offset,limit})` returns original content, not a
slice of the JSON wrapper, plus identity and an exact-range receipt. Inspect the
surrounding qualifications and other relevant occurrences; a truncated sentence
or a search match cannot establish support. Both commands are available through
ordinary Memoir help (with explicit memoir), external hosts and internal workers.

`publication_review` accepts optional `evidencePassages`
receipt IDs beside the unchanged `sources` list. Receipts must belong to this
context and source content version and to a listed source. Continued ordinary
drafts can therefore be reviewed after rereading their relevant original passages.
The review/publication retains selected ranges. No receipt grants full-source
credit or certifies semantic support; whole pages, preparation and exact candidate
review remain mandatory. A successor uses saved locators to obtain its own receipts.
Existing full-source consultation remains valid without the optional field.

Focused requests can share one retained large source; no automatic source
splitting or extraction is added. The source remains unchanged and inspectable
in full. A large source alone is no reason for an alarm
or inability: first choose the inspection required by the actual assignment.

Passage lookup checks current access before consulting a disposable cache of at
most two immutable originals, each at most 8 MiB. It avoids repeated full JSON
serialization and repeated load/hash for cached originals. First access and
uncached larger originals still load/hash the complete retained text; exact search
is linear in the searched suffix. This is not a streaming-storage guarantee.

The passage and bounded-continuation drivers prepare fresh native units with scoped owner credentials and separate host resources and feedback. Their `prepare` mode makes no provider connection. Oversized fictional archives enter through private source admission; the ordinary request names the retained source. This preserves the complete fixture without bypassing the ordinary 5,000-character intake limit. Provider-free checks exercise retained drafts and fresh evidence delivery; historical model results below do not verify these changed drivers.

The [fictional passage trial](../tools/source-passages-trial.ts) completed on
`f22dc07` through the configured subscription route with `gpt-5.6-luna`, medium:
32 calls, two actual sessions with a planned handoff, one publication and 163 s.
It integrated two focused subjects from one unchanged 3,136,614-character JSON
archive (about 919,837 o200k tokens), under the unchanged 200,000 context ceiling;
peak observed total usage was 15,399 tokens. The successor reread original
passages and published fresh scoped receipts without full-source credit. Inspection
of the saved prose confirmed the former delivery time, correction/effective dates,
Saturday uncertainty and visitor escort restriction, without invented approval.
The library estimated $0.01905568; this is not a subscription bill. Later audience
hints/cache cleanup changed no inspection or continuation semantics. This proves
focused integration across the planned boundary, not exhaustive archive import,
automatic source decomposition or general semantic reliability.

### Inspect sources and publication candidates in bounded parts

When a retained source exceeds the host's result limit, use `source_read_part`
with its source ID instead of discarding evidence or substituting a summary.
Ordinary bridges also require the explicit `memoir`, as for `source_read`.
The result's `text` is a slice of the exact JSON returned by `source_read`,
including description and content. Start at `offset: 0`; keep the returned
`version` in `version` and pass `nextOffset` as `offset` on subsequent calls. Offsets count UTF-16
code units. Keep slices in offset order to reconstruct the JSON. `complete`
means every character of that exact version has been delivered to this context;
`nextOffset: null` alone means only that this slice reaches the end. If reading
out of order, `firstUnreadOffset` identifies the earliest remaining gap. If a
version mismatch is refused, restart at offset 0 without the old version and
reconstruct that newly returned version; do not combine different versions.

Internal `publication_review` returns the writer’s final check. Display the
complete changes and their context, warning IDs, incoming links and reviewer
information. For a candidate marked `inspectionRequired`, pass its page name
and the review token to `publication_review_part`. Writers choose their reading
order and can use the same call for any other full page. Page parts contain
Markdown. When the overview itself is bounded, follow its `next` without a
page to reconstruct the overview JSON. Follow each selected text’s own offsets,
version and first unread gap. Older retained reviews use their original
whole-package parts.

A complete check may use an exact baseline already delivered in this writer’s
context and replacements that together reproduce the full candidate. An advisory
paragraph comparison can omit text and grants no reading credit. The separate
`publication_commit` checks current source, candidate, inspection, intentional
warning IDs and independent approval. Independent
reviewers still read each old and proposed page through `review_page`; an
exact revision already delivered in that context, as the other version or an
ordinary read, returns `already_delivered` with credit and no repeated text.
Such identical preparation of a requested page is credited the same way, in
order once its own preparation in that version is credited, and listed in
`creditedPreparation`; other preparation is withheld, and the withheld answer's
`missing` lists only the pages that need a call. The stage's `reads` lists every
such call still owed, in order. If
`review_stage` metadata is too large, `review_stage_part` takes the same optional
part arguments but needs no record ID: the reviewer task selects its exact
stage. Finish these parts before reading pages, because page reads change the
packet's `reads`. Interleaving them requires restarting unfinished
stage inspection at offset 0. Full stage delivery is required before a verdict;
full old/proposed page delivery remains separately required for approval.

All three part readers default to 8,000 code units and accept `limit` from 1 through
16,000. The internal runner still checks the actual encoded result and remaining
context before committing any delivery credit. Escaping and Unicode can make a
large part exceed that allowance. Publication review parts automatically shrink
to fit the encoded per-delivery allowance, including framing and teaching; their
continuation keeps the accepted limit. Source and stage parts still require a
smaller explicit `limit` after a delivery-size refusal. Remaining-context
refusals retain their safe-closing route; smaller parts cannot bypass it.
A refused part records no coverage or full-source credit. Overlapping reads do
not double-count. A fresh context starts with no part coverage; an intact-session
restart retains it. Partial source inspection never supplies full-source credit. Selected fresh passage
receipts instead establish the explicitly scoped evidence for continued ordinary publication. Reading records delivery, not understanding
or evidential support.

These tools remove the single-result obstacle, not the finite-context limit.
The older JSON part readers still load, serialize and hash the whole source or candidate for each part;
large-record storage and cumulative processing costs remain unbounded by this
interface. Whole-page reading retains existing limits. This interface does not establish
whole-product capacity. The
[fictional checks](../test/bounded-inspection.test.ts) cover delivery rollback,
coverage gaps, fresh contexts, exact publication and scoped source access,
including a scripted runner journey; they are not actual-model acceptance.
The [configured continuation trial](../tools/bounded-evidence-trial.ts) also completed one actual Luna/medium fictional run: two source parts, three candidate parts, eight published pages, an original reply and final feedback (DF-226). Its scripted starting drafts and repeated station procedures limit semantic coverage; it establishes neither structural-review acceptance nor whole-product capacity.
Install new tool specifications with the [one-command deploy](deploy.md);
internal sessions use them from their next request. This source change performs
no deployment or recovery.


Internal subscription model resolution uses the authenticated catalog's validated
ordinary `context_window` when present, with the pinned registry as fallback. It
does not select the experimental `max_context_window` or change API-key models.
The model/endpoint binding and runner capacity guard still apply; see
[internal context configuration](local-processing.md#internal-context-and-closing).

Internal subscription startup can overlap when structural work and management
become runnable together. The credential adapter shares in-flight token access
for one canonical directory within a process while retaining exclusive locking
against other processes. Startup failures expose bounded safe codes through the
[foreground processing guide](local-processing.md#drain-watch-and-stop).
This connection mechanism does not serialize all workers or retry inference.
After connection resolution, the foreground processor queues session admission
with model/tool turns. Parallel calls reserve their conservative allocation before
dispatch, so backed live work can coexist while unresolved usage still blocks
admission. Startup uses no model-call allowance; parents release capacity for
child/reviewer waits.

Internal workers make one Memoir tool call per model response, so the runner
asks the provider for the same rhythm. Every connection's request passes through
the runner's payload hook, which sets `parallel_tool_calls: false` for OpenAI
request shapes and `disable_parallel_tool_use` for Anthropic messages. OpenAI's
default parallel mode otherwise gives the model a hidden `multi_tool_use.parallel`
wrapper that invites batched calls despite the instructions. An adapter that
shapes payloads itself, as the subscription route does, applies the runner's hook
first. A response that still holds several calls runs none of them; each call
receives one refusal naming the batch size and the next step.

The internal host runs up to sixteen concurrent model/tool turns, configurable
through `parallelTurns`; [foreground processing](local-processing.md#configure-foreground-processing)
describes admission, shared allocation reservations and graceful stops. This host
capacity does not change an external bridge or a retained model context. The
growing-memory trial distinguishes two stopped real
attempts from their offline connection and dispatch repairs. A subsequent actual
supervised run completed review and correction, followed by ordinary repair of
additional evaluator-reported source gaps; editor learning remained unsaved.
These scoped results do not establish general unattended care. Ordinary processing
can omit invocation and duration cutoffs while retaining finite call ceilings.
Actively supervised tests may also omit call ceilings through explicit null limits
in test mode. Context, funding, integrity and provider controls remain. The trial guide explains progress inspection and graceful stopping.
Editor startup, status and activity identify their current-task scope. Assigned
messages require complete delivery, and editorial decisions are retained through
private saving. The [editor inspection guide](editor-inspection.md#inspect-changes-maintenance-and-editor-runs)
explains the views and their limits; inspection neither supplies reading credit
nor certifies useful editorial learning.

Provider failures follow the [common availability policy](provider-recovery.md).
Known temporary failures, which include any request the provider did not
answer at all, use delayed same-run recovery, with per-task
backoff (resource-wide when failures cluster). Retry depends on trusted failure
evidence, intact context, no tools dispatched and settled internal charge,
independent of generated content. The raw failure remains evidence; recognized
temporary failures may retain partial text or tool proposals without executing
them, and the same session keeps its prior Memoir results and reading record.
Retries stay ordinary pending work in startup, batch status and the human monitor.
From its second consecutive failure the monitor also reports any automatic
recovery in the optional field `processingHealth.recovery`; a client that
ignores the field behaves as before
([contract](provider-recovery.md#human-monitor-contract)).
Recovery exhaustion or a known lasting failure pauses all AI processing for the
memoir, including its auxiliary memories, while reading and durable intake
remain available. Unknown failures make the memoir unavailable. These stops are
visible and require administrator repair and [reviewed recovery](local-recovery.md#resume-after-repair).
The old private [held-session continuation](local-recovery.md#continue-a-pi-durable-session-held-for-review)
command is retired. This build supplies no general native administrator release
for such holds; ordinary notifications cannot release them. Pi Durable retains the failed response
as evidence and excludes it from the resumed provider input. Temporary failures before
runner startup in the authenticated read-only catalog also schedule that shared
deadline without creating a session or inference record. Known lasting identity
or configuration errors pause the memoir's processing before a session starts;
catalog answers Memoir does not understand make it unavailable. They do not create a processor
restart loop. A catalog failure alone does not prove inference is unavailable.
Valid token signatures and successful identity checks do not establish provider-side admission. When diagnosing the direct subscription route, compare supported transports without changing credentials or endpoints; working native Codex does not establish that route's health.
When authorized, distinguish the two with a fictional inference request through the existing subscription route; require a completed terminal event rather than HTTP success alone. Trusted failures before
inference dispatch settle at zero. Under D-447, failed subscription responses
without reported usage also receive zero internal allocation while retaining
unknown provider usage and raw failure evidence. Older eligible attention holds
have a private reviewed allocation-adoption path; successful unknown charges,
reported-usage failures and other provider routes retain existing rules. This
allocation rule grants no identity override or old-fault reclassification; automatic
retry separately requires the verified temporary-failure boundary above.
The [processing guide](local-processing.md#drain-watch-and-stop) explains the
status and operator path. Pinned-Pi scripted checks establish the failure boundary;
the retained-report continuation
also demonstrates one actual same-run recovery and useful fresh-reader follow-up,
with preserved failure evidence and source-quality qualifications.

## Survive a server restart

The account credential and startup context ID recover the same reading and held
drafts after a restart. After a compatible teaching change, the context's
next result carries one `memoirUpdated` line naming the changed system pages;
the connection does not refuse or hold the call for it (#868).
The coordinating client accepts different patches and teaching fingerprints
within its supported series, and selects the newest accessible common teaching.
Other series remain incompatible. The configured MCP client, hosted or stdio, retains
backend mappings, delegated reading keys, exact pending requests and undelivered
results in [private durable context state](client.md#private-context-state).
An intact AI keeps its context ID across ordinary MCP client restarts; server-side
reading and unsent items remain available. Interrupted effects still require
recovery before new work. Actual context loss or compaction requires fresh
startup. The first upgrade from a client that never saved mappings cannot recover
its old IDs, and programmatic clients without a state store remain ephemeral.
A host process is not monitored.

The HTTPS proxy may hold an unsent request while the reader restarts. It never
replays a POST already sent upstream. An in-flight call can therefore fail visibly;
inspect retained effects before retrying a contribution. See the
[proxy contract and drill](public-https.md#requests-during-a-reader-restart).

## Hold a waiting call

Sending and waiting are separate. `send` sends the unsent items and returns promptly.
`wait` observes a sent batch until it answers, changes to a state needing
attention, or reaches its 50-second bound, within what outside hosts allow a tool
call: hosted connectors' timeouts cannot be configured. It starts no worker. A
configurable host timeout must exceed the bound; the direct-host examples configure 120 seconds.

Database filesystem notifications wake waits; there is no idle watcher or polling.
A held wait does not block other requests. A stopping reader releases its waits;
transport failure still does not authorize repeating a contribution. See
[`batch-wait.ts`](../src/batch-wait.ts) and the endpoint concurrency tests.

## Submitted development feedback

In opted-in test mode, `feedback` followed by `send` retains purpose-written
software feedback. Its GitHub delivery runs in the configured server processor;
the host needs no retry commands, credentials or automatic diagnostic attachments.
Keep the disclosure in the testing teaching and the ordinary rules for unsent items.
A send receipt proves local retention. The private operator follows
[feedback forwarding and recovery](owner-and-feedback.md#forward-submitted-feedback-to-private-github-intake)
for delivery status; ordinary MCP has no delivery-recovery command.

## Verify and package an integration

Use fictional accounts to check complete startup, distinct helper identities,
account boundaries, fresh reading after context loss, large Unicode pages,
contribution receipts, request discovery and service restart.
Native executable checks and resident app acceptance are different evidence.
Keep failures and remaining limits explicit. Real model trials require their
provider authority; source-only checks make no semantic acceptance claim.

Core checks include `mcp-client.test.ts`, `account-commands.test.ts`,
`oauth.test.ts`, `account-monitor.test.ts` and `readable-export.test.ts`. Historical native-host
fixtures and results remain in the pre-extraction Git revision linked from the
[scope guide](repository-scope.md); they do not certify a new external implementation.
Use `node tools/teaching-size.ts` to report teaching and tool-definition costs.

A recipient needs a supported host, the HTTPS endpoint, their own authorized
token, and the appropriate startup configuration. Basic memory access needs no
source checkout or Node runtime. Never package someone else's token, memory,
transcripts or backups.

Keep this guide and host instructions aligned with the supported product.
Server setup, repair and rollback remain in Git; ordinary memory access grants
no deployment authority. Shared protocol contracts stay host-independent.

## Messages and the owner's editor tools

Messages delivered to an account stay unprocessed until the recipient marks
each handled with `message_done({message})`, which needs no context ID. Startup
supplies a one-line count, never their text. An owner's startup also points to
`system:owner`; read it and its preparation before advising on care.

On the designated owner's connection, `help` lists editorial inspection tools
and `message({text, to?})`. With no `to`, a message sent to the ordinary memoir
qualifies for native editorial work, subject to resources. The editor investigates
and changes pages through its own tasks. The owner's assistant has no direct
editing or separate writer-commissioning power.

The owner can read and contribute to private editor memory, named
`<memoir>-editor-memory`. Reading and unsent-item commands select that memoir
explicitly; its sources stay in that audience. Saving private context does not
send direction to the editor. Ordinary direction must contain only material
appropriate for the ordinary memoir's readers. Companions share their page's
audience in either tree; former report/writing guidance remains available only
through sealed historical archive selectors. See the
[owner guide](owner-and-feedback.md) for inspection, private saving and messages.
These are ordinary commands on the one `memoir` tool; hosts need no separate
owner interface.

Apps can call `inbox` on the backend's ordinary `memoir` tool without a context ID: it returns the account's unprocessed messages, with a count and titled list, and its held batches, separately from `monitor` processing health. Each message has an `id`, a preview `title`, a `cursor`, its sender as `from` and sometimes its sending `task`. Use `message_read({message})` for the complete addressed `content`; that task may be private and is not a message-reading route. The same account may reread a handled message. Reading never handles it or grants page-reading credit. Each held batch lists its items and source titles; `held({send})` or `held({discard})` acts on one only at the person's request. Preserve request IDs, and observe a batch's integration with `wait` or `monitor`, separately from marking a message handled. The MCP client retains its normal context and explicit-memoir routing requirements; token-only UI calls use the backend account route ([UI contract](custom-ui.md)).
