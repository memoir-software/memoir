# Coordinate independently hosted memoirs

[Run the independent client and select its accounts](independent-clients.md).

The v0.4 foundation adds a shared client and an authenticated command API. The
client connects one outside AI context to several servers. Each server keeps
its credentials, permissions, preparation, memory and internal processing.
Source tests exercise the client/server contract; they do not establish which
release a particular installation or host has loaded. Follow [release preparation](release-install.md)
and [native unit setup](unit-setup.md), then verify loaded releases and the intended
host's operation separately. [Remote worker reading](remote-worker-reading.md)
uses a separate read-only capability. Per-memoir import/export preserves inert door identities without importing access.

Connections do not assign a permanent coordinating server or require a shared
publication graph. The [adopted reading design](../manual/reading.md#account-access-and-directional-connections)
selects transitive read-only access and loaded destination-account precedence.
The client follows signed reading chains and mixed cohost routes through authenticated optional doors and known memoir aliases. Sealed workers also follow admitted remote doors and observed local foreign doors across independent servers. Chained door publication checks their selected route and current source; workers support reachable local ordinary issuers and separately selected remote cohosts. The
[earlier publication study](peer-publication.md) is experimental history; cross-server
hard requirements remain outside the baseline and open for later decision.

[Connected reading](connected-reading.md) explains the client-facing session,
separate server contexts, authoritative preparation checks and outage behavior.

## One MCP interface for new connections

The Memoir MCP client is the default for one server as well as several. It runs
hosted, serving MCP over HTTPS, or as a local stdio process with the same
adapter. An administrator configures the person's authorized backend accounts.
Connecting more servers changes that bundle, not the AI's choice of product.
A hosted installation might use `https://memoir.example/v1/mcp`, with an individual MCP client
login token for each person. Other installations choose their own URL.

## Existing direct connections

A memoir server no longer offers its own MCP entry (#1212): its only surface is
`/v1/commands`, and AI hosts reach it through this client. Existing v0.3 connections used a different endpoint. There is no automatic migration,
redirect or token translation: a user connects the client's URL with their own
client token, verifies their expected memoirs and read/save behavior, then
removes the old connector from their host. Review inherited connectors too, so
one host does not expose both routes for the same access. Source documentation
changes do not change a deployed proxy or service.

## Configure and run

Install the initial shared-teaching MCP client contract on each participating server.
Within that supported 0.4 series, patch numbers and instruction text need not match;
0.3 and 0.4 do not mix. Earlier development binaries that predate this contract
may reject its requests and need updating. The client reports that actual refusal;
it adds no patch-number admission gate or legacy transport shim. Version 0
does not promise backward compatibility. Check each release's command contract
and transition requirements before combining independently updated components.
Keep a private configuration file outside the repository, readable only by its operator:

```json
{
  "connections": [
    {"name":"personal","endpoint":"http://127.0.0.1:41001/v1/commands","token":"OWN_ACCOUNT_CREDENTIAL"},
    {"name":"work","endpoint":"https://example.test/v1/commands","token":"WORK_ACCOUNT_CREDENTIAL"}
  ]
}
```

Each connection uses one account credential, not a co-hosted combined token.
Credentials go only to their configured endpoint. Local HTTP is accepted only
on loopback; other endpoints require HTTPS. Redirects are refused. A public
server must explicitly expose `/v1/commands` through its HTTPS proxy, for example
as `https://memoir.example/m/work/v1/commands` ([public HTTPS](public-https.md));
source installation alone does not change a running proxy or release.

For a host that starts an MCP stdio process, configure:

```sh
node /absolute/checkout/src/client-main.ts /absolute/private/client.json
```

For a hosted MCP client, use the same executable with one private bundle per person.
Generate each login token with `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`
in a private terminal. Keep it out of prompts and logs. An example configuration is:

```json
{
  "publicUrl":"https://mcp-client.example.test",
  "oauthDatabase":"/absolute/private/mcp-client-state/oauth.sqlite",
  "bundles":[
    {
      "token":"INDIVIDUAL_RANDOM_LOGIN_TOKEN_AT_LEAST_32_CHARACTERS",
      "connections":[
        {"name":"personal","endpoint":"http://127.0.0.1:41001/v1/commands","token":"OWN_ACCOUNT_CREDENTIAL"},
        {"name":"work","endpoint":"https://example.test/v1/commands","token":"WORK_ACCOUNT_CREDENTIAL"}
      ]
    }
  ]
}
```

The JSON file must be mode 0600, with no symbolic links in its path. Create the
dedicated `mcp-client-state` directory with mode 0700 before starting. OAuth state
belongs to this MCP client, separate from any memoir instance. The MCP client creates
its state file with mode 0600 and preserves it across ordinary restarts. It stores
OAuth token hashes and encrypted connection tokens, not a memoir database.

```sh
node /absolute/checkout/src/client-main.ts /absolute/private/mcp-client.json --listen 41003
```

This binds `127.0.0.1:41003/v1/mcp`. Proxy that path, the existing
[OAuth paths and public icons](public-https.md#oauth-for-connector-hosts) through
HTTPS at `publicUrl`. OAuth requires both `publicUrl` and `oauthDatabase`; omit
both for a bearer-only loopback MCP client. Public URLs must be HTTPS origins.
The configured tokens contain 32–256 URL-safe letters, digits, `_` or `-`.
There are at most 128 bundles and 32 backend connections per bundle.

Give each person their own login token and MCP URL. Static-bearer hosts use
that token; connector hosts follow the existing [paste-once OAuth login](connect-chatgpt-claude.md).
The same token selects the same bundle in either transport. The login form never
accepts endpoint configuration or contacts a backend. A temporarily unavailable
backend therefore does not prevent login or access to another prepared memoir.
Every backend operation still checks its own credentials and permissions.

The same configuration works beside any server or on a machine of its own.
A cohosted server is an ordinary HTTP endpoint, normally loopback. The MCP client
never opens its memoir database or borrows its accounts. Hosting this MCP client
requires trust in its operator, who holds the configured backend credentials.
No credential or context state is shared between different bundle tokens.

Use [private configuration administration](client-configuration.md) to install
or change this file. It checks the complete desired configuration and exact
current bytes, and recovers the same operation after interruption. To replace
or revoke a login token, replace or remove its bundle through that command,
then restart the MCP client. Its old bearer and OAuth access stop;
other bundles retain OAuth login and their context state across restart. Refresh
rotation preserves the current bundle’s contexts. Changing backend credentials,
endpoints or identity pins starts a new context namespace for that bundle; it
cannot retarget old reading or pending requests. Reordering connections or changing
startup selection preserves existing contexts. Configuration changes require
restart. Preserve OAuth state across updates;
removing that state requires everyone to reconnect. Native ChatGPT/phone login
and installed acceptance remain separate from the fictional protocol tests.

Each connection may also carry `identity`, its previously authenticated stable
ordinary memoir ID from the command contract. Keep that private setup metadata
when a connection becomes unavailable or its credential is revoked. It lets the
client preserve destination-account precedence without contacting that server.
A changed identity refuses instead of retargeting the account. If a loaded
account has no verified identity, inherited routing waits until its identity is
known; explicit account connections remain usable.

The v0.4 development route can instead specify `lifecycle`, a path to an explicitly
registered private placement route store, alongside `identity`, and no `endpoint`.
The loader resolves the newest accepted signed address and public placement
snapshot from that store. Each request proves that the pinned placement answers
at that address before sending the credential. Placement
changes create a new context namespace even if the URL is unchanged.
A reconciled deletion remains a typed terminal state for the named connection.
It refuses before network traffic while unrelated configured connections remain
usable. It never falls back to the old endpoint or inherited account authority.
Configurations without placement metadata retain the previous namespace calculation.
See [movement reconciliation](v04-foundation.md#movement-notices-and-recipient-routes)
for notice import, fresh-context requirements and installed-operation limits.
This option neither grants access nor automatically discovers or imports notices.

### Choosing startup pages

With one memoir connected, an ordinary `{"command":"startup"}` opens its full index after the required instructions. A fresh installation needs no startup setting.

Each bundle and the stdio form use `MemoirClient` and the same MCP dispatcher. Distinct contexts can
run concurrently; a second call in the same context receives an explicit refusal
while the first is outstanding. Use `startup:false` on a connection to leave
its index unselected. Startup obtains bounded account/route metadata and initializes contexts for all loaded connections. Unselected connections defer indexes; their ordinary pages remain unread. Even with no selected indexes, startup attempts to receive
common teaching from an available compatible server.

To choose a default for a local stdio client, put `startupPages` beside `connections` in its private configuration. In a hosted client, put it beside `connections` in the individual login bundle. The following field selects the workshop guide and then the team index. Use the connection names from that client and the page names from those memoirs.

```json
{
  "startupPages": [
  {"memoir":"workshop","page":"guide"},
  {"memoir":"team","page":"index"}
  ]
}
```

For a single task, supply `pages` in the startup call. The next ordinary startup uses the saved defaults again.

```json
{"command":"startup","arguments":{"pages":[{"memoir":"team","page":"shipping"}]}}
```

The result includes each target's required preparation, starting with its unread ancestors. An empty list or `indexes:false` defers all ordinary pages. If a page is unavailable, read the partial result before using any successful selection. After an interruption, repeat the page selection with the same context to continue it. If a selection exceeds the output budget, call startup with `indexes:false` in the same context to initialize any remaining accounts, then read its prerequisites and target individually.

## Bound unavailable connections

Ordinary client calls have one five-second asynchronous waiting budget, including
contract discovery, authorization acquisition or renewal, and command delivery. Startup probes all loaded account contracts in
parallel, with two seconds per probe. Teaching candidates are these configured
account connections; startup does not traverse optional reading chains to search
for a newer server. It tries the newest compatible teaching
source first, with two seconds per connection and ten seconds for the entire
startup. A failed teaching delivery falls back to another accessible candidate.
Known numeric releases rank above unknown development versions; equal versions
use configuration order. Cohosting gives no priority. This bounds waiting even
when several servers are silent. These are client availability limits, not remote
publication leases; synchronous local work can still delay the event loop.

Startup reports every timed-out or deferred selection. A healthy peer late in a
long list can be deferred when earlier commands consume the total budget. A later operation on a destination without a backend context asks for startup
with the same client context. That explicit startup can recover or initialize
the connection; an ordinary operation never loads its startup pages. Configuration and
startup selection remain unchanged. If no server supplied teaching, startup is
incomplete and dependent work remains unavailable.
When no common startup contract was received, ordinary calls return
`startup_required` before route discovery or delegated traffic. This includes
system reads and help: advertised routes alone do not establish preparation.
An actual unsupported contract still returns `contract_mismatch`.

A backend's HTTP 503 `memoir_unavailable` refusal keeps that safe category. The
client supplies a fixed explanation that an administrator needs to repair
Memoir, without relaying the backend's diagnostic text. Earlier effects remain
preserved; the refusal authorizes neither repeating an uncertain contribution
nor clearing a stop. A protected command refused by the stop took no effect and
left no reservation on the server. The client keeps that exact request; after the
administrator's repair, the next call to that connection delivers its result once,
before new work. Other prepared memoirs remain usable. Ordinary refusals
inside successful command packets keep their original result and guidance.

A timeout aborts the HTTP exchange when possible, but it does not roll back a
server operation. The client retains the exact pending request for explicit
recovery. A late reply cannot update its contexts, routes, teaching or output
acknowledgment. The next call recovers the protected result or retries the earlier
read against current authorized contents before executing newly requested work. If that
retry again misses the deadline, the refusal names the earlier request and says the newly
requested one has not run. Independent prepared destinations can be used after
the timed-out call returns. No timer polls or retries in the background.

A `wait` is the exception. It only observes a batch: the server credits no reading
and retains no response for it, so a failed one leaves nothing to recover. The
client does not retain it, and drops one that an earlier client release retained.
Its timeout says that nothing was changed or lost, to call `wait` again or use
`sent`, and that the next call runs as asked. Retrying a fifty-second hold first,
under an ordinary call's five-second budget, could never finish; it left a context
unable to use that connection while its batch stayed in progress.

An explicit `wait` keeps a seventy-second total budget, allowing the server's
fifty-second held wait plus transport time. It still occupies its client context:
concurrent calls there receive `context_busy`, including calls to other peers.
Per-destination concurrency and ordered delivery of simultaneous outputs remain
unimplemented.

## Commands and delivery

The AI sees the existing `memoir` command, context and arguments surface. Startup
returns a client context ID. Each backend receives a separate context ID that
the client retains privately. Name a destination memoir for multi-server calls,
including `wait` and task inspection: a short handle cannot select its server.
Authenticated metadata binds discovered names to stable memoir identities.
An explicitly named account stays selected. Otherwise a loaded destination
account wins through every inherited alias, even when unselected, revoked or
offline; refusal never falls back. Multiple loaded accounts for that destination
require an explicit account name. Conflicting discovered identities or routes
refuse ambiguity. Give configured accounts and links distinct names.

`POST /v1/commands` accepts `{operation:"contract"}` or a command envelope with
`operation:"command"`, `contract`, `alias` and `input`, plus host-only delivery
and recovery metadata.
The authenticated contract identifies the API series, installed teaching
fingerprint and, when known, release version. Compatibility uses the supported
series; the fingerprint identifies content, not permission to connect.
Account contracts also carry the credential's home `identity` and
bounded configured `routes` (name, issuer, target, endpoint and grant). These
fields are private transport metadata, not model commands or reading credit.
`input` is the ordinary command/context/arguments object. Host-only teaching
metadata is never an AI-supplied argument.
The response separates the model result from backend context, namespace,
request identity and system-delivery metadata. Human account commands still
grant no AI reading credit.

Common teaching stays authored and rendered by the selected server. Explicit
system-page reads use that source and its normal preparation graph. A complete
result carries the actual source, page revision and presentation outside the
model-facing result. Other backends accept compatible system preparation for the
account's view, without recording their own older revisions as read. Ordinary
parents, requirements and permissions remain source-local.

Owner and contributor passages need their actual presentations delivered. A
contributor account serving owner text gains no owner powers; destination rights
still come from its credential. Applicable test-mode teaching remains required.
Internal workers retain their local role teaching. No ordinary-page credits,
account rights or internal worker credentials are transferred. The MCP client
coordinates delivery; it does not supervise the host's model requests.

Servers retain complete responses for protected effects and startup. Their exact
request-ID replay returns that result; a changed payload refuses. A context must
acknowledge its prior protected result before another operation executes, clearing
the pending pointer without page-delivery proof. Lost startup recovers the same
backend context. A protected command commits its reservation, local effects and
complete packet in one transaction, so a failed or interrupted one leaves nothing
and its exact request can execute after repair.
New canonical backend startups commit their local context, reading preparation
and complete packet in one transaction. If that transaction fails, the new state
rolls back. The client keeps its exact request and can execute it after repair;
it never needs a replacement context or request ID. Once committed, the complete
packet replays unchanged, including a returned partial or refusal outcome.
Packetless records written by an earlier release still return
`command_incomplete` and require administrator investigation. This does not
release an incident or repeat a mutation.
Optional [update-check metadata](update-availability.md) remains in a separate
host sidecar: a check or notice suppression can survive startup rollback.

Repeatable reads retain no source call or pending response. They may return newer
authorized contents on retry. The explicit classifier includes page, history and
source reads, status/help/wait, account observations and owner inspection. `unsent`
is repeatable only without `remove`; `held` only without `send` or `discard`.
Supplied mutation fields, startup, `task_inspect` and unknown commands retain
protected recovery. `read_with_preparation` is deliberately absent from the
classifier, so every client and server protects it as an unknown command: a
repeated bundle would skip the parents it already credited and return only the
target, so its reads and complete packet commit together and replay by request ID.
Reusing a protected request ID as a read still refuses.

The client retains a complete output until its adapter accepts the write. Only
that acceptance acknowledges protected results; reads send no acknowledgment. An
interrupted write replays that output before new work. HTTP `finish` and the
stdio write callback are the trusted-host delivery boundary, not proof that a
remote AI understood or even retained the bytes. Hosts must still deliver whole
page outputs and establish fresh preparation after actual context loss.
Programmatic callers use `prepare`/`delivered` for the same boundary; `call`
assumes its caller accepts the full returned result. Neither path retries a
mutating operation automatically. Recovery of an earlier result explicitly
says the newly requested operation did not run.

## Signed source reading

An issuer can advertise named routes through its private
[delegated configuration](delegated-reading.md). For example, Finance advertises
Company; a Finance-only client calls ordinary `read` with `memoir:"company"`.
The client obtains signed permission from Finance, then sends page requests
directly to Company. No Company participant account or worker secret is needed.
A read with missing preparation lists the pages without their bodies. The AI
reads each chosen prerequisite separately, then requests Company's page again.

Permission lasts thirty minutes under the source's signed policy. Valid cached
permission adds no Finance call, timer, polling or background work. At expiry the
next operation obtains fresh permission. One typed source-expiry refusal can
trigger one renewal and a retry within the original call deadline.
Denial, a generic authentication failure, timeout or uncertainty never triggers
that recovery. No token or renewal instruction reaches AI teaching.

A private holder key belongs to one authorization lineage. Onward permissions
share it; unrelated roots have separate holders. Each selected memoir has separate reading and handle state under its
authority’s source context. Renewal preserves the
pending read input, its correlation ID and teaching receipts.
A lost first read needs no invented source startup. A locally staged complete
output replays without network work even after expiry. A retried source request must pass current source authorization and may return
newer contents; the source retains no read packet. Fresh AI contexts prepare
afresh; process restarts retain the same holder keys and source contexts.

A Department reader can open Finance, then follow Finance's Company door without
configuring a Company account. An authenticated door also identifies its memoir:
`read` of `corporate/index` can discover Company before opening `corporate/method`.
Every page name uses current source lookup, including qualified and bracketed spellings. Unknown memoir names never crawl.

Continuation loads metadata only, without intermediary pages. It explores at
most eight delegation hops, 32 frontier states and 1,024 descriptors within the
same call deadline. An exceeded bound refuses as incomplete discovery. Complete
responses are validated before admitting names or routes. A unique advertised
route name selects its path. An unmatched door alias uses stable identity;
several matching paths refuse ambiguity. An already selected path never switches
after denial. A later unknown
target triggers fresh bounded discovery, so an old catalog's absence cannot hide
a newly configured door. Known terminal reads need no discovery or ancestor call.

Loaded accounts take precedence at intermediate discovery and issuance as well
as at the terminal destination. Account-origin cohost metadata keeps that account's
provenance and current checks. Cohost selection shares its authority root while
keeping separate delivery state. A newly needed ancestor renews before its child;
every child remains bounded by the source's root and parent lifetime. One renewal
per authority and one deadline span discovery, acquisition and terminal delivery.

A mismatched source target or response ID is refused while retaining the exact
pending application request. The client does not guess which earlier operation
a divergent packet represents. The next attempt can recover that same request.

Only the source's supported read commands are available. Contribution, account,
owner, task-launch and human-inspection bypass commands refuse. Source-issued handle mappings accompany the raw authenticated packet. The client
validates identities and revisions before rendering those handles; it never treats a
displayed handle as a raw revision. Source handles retain their route namespace. The same supported API series, HTTPS or
loopback endpoints, and redirect refusal apply to every source exchange; different
teaching fingerprints do not block it.

Stored foreign doors retain their stable target identities. Authenticated door
metadata identifies the destination memoir and its route; it does not override
a named page read. After a rename and reuse, an old name opens its current live
page. Raw page or memoir IDs in model arguments are refused. Memoir-name
conflicts still refuse, and a loaded destination account takes precedence.

A participant backend can serve a currently authorized ordinary cohost memoir.
The client translates the displayed memoir alias using that backend's authenticated
bindings; the server resolves the selected name under current credential scope.
No source endpoint or authority comes from page text. Refusal never tries another
participant or delegated route. Stored remote links render the latest authenticated
name known locally, without fetching the source when their containing page is read.

## Private context state

The configured MCP client, hosted or stdio, automatically keeps state beside
its configuration file, such as `mcp-client.json`, in `<configuration-filename>.state/contexts.sqlite`.
The directory is owner-only (0700), and the SQLite file is owner-only (0600).
Paths containing symbolic links and existing unsafe permissions are refused.
No backend database is opened. No extra setting or public command is needed.

This is private operational data: context mappings, teaching receipts, selected
routes, delegated holder keys, exact pending requests and undelivered results.
Requests and results can contain private text. Keep it outside source checkouts,
retain it with the configuration, and protect any copies like credentials.
Backend unsent items and idle timers remain authoritative on their servers.
Routine instance backups do not include this separate MCP client state. Copy it
only while all clients using that configuration are stopped, with its SQLite
sidecars, or through SQLite’s consistent backup facility. An old state backup
cannot prove which later outputs reached the host; inspect uncertain effects.

Contexts are loaded by indexed lookup only during a call. Retaining many old
contexts does not fill the former 1,024-context memory limit or cause polling.
One context's call is serialized across local client processes; other contexts
can proceed. A claim left by a dead process on the same host is recovered on the
next call. A live, reused or unverifiable process owner is not taken over. Keep
this SQLite state local to one host; shared network-file hosting is unsupported.
There is no automatic context expiry or retained-state deletion in this change.

Before dispatch, the client retains the exact request. Before host delivery it
retains the complete output; acceptance advances the protected-result ACK.
After an interrupted startup, it can return completed parts first and ask for
startup with the same ID to finish. Recovery never invents reading credit or
repeats an uncertain contribution under a new request ID. Corrupt or unsupported
state refuses visibly and needs administrator investigation; it is not reset.

The first upgrade from a client that never saved mappings cannot recover those
old IDs. Complete or inspect prior contributions and start one fresh context
after that transition. Later ordinary restarts preserve it. Compaction and a
fresh helper still require their own startup, as before.

## Current limits and verification

Configured clients retain contexts across restarts in the private state below;
unknown IDs never recreate reading credit. Programmatic `MemoirClient` instances
without a `ClientStateStore` remain ephemeral. Server records and effects remain retained. Inspect earlier
contributions before resubmitting them. A failed server or unsupported API series
remains explicit while independent prepared memoirs remain usable. Compatible
updates preserve exact pending protected requests and their retained replies;
incompatible changes need an explicit transition, even within one series.

`mcp-client.test.ts` covers OAuth login, per-bundle context isolation, token rotation,
backend revocation, preparation, origin checks and private configuration without
a cohost database. The fictional `memoir-client.test.ts` uses independent HTTP servers and SQLite
stores. It covers teaching reuse, context and access isolation, deferred indexes,
authorized doors, role-specific presentations, outages, mismatches, revocation,
protected-response replay, read retry and the shared local/hosted adapter. `client-availability.test.ts`
uses independent fictional stores and a mocked clock to check silent probes,
aggregate budgets, deferred startup, late packets, exact mutation recovery and
the intentional long-wait exception. `delegated-client.test.ts` adds independent fictional issuer/source services,
clock and network-count checks, expiry recovery, identity precedence, late-packet
refusal and hosted delivery. `delegated-client.slow.test.ts` exercises the actual
stdio process. `client-chains.test.ts` adds three-store chains, mixed hosting,
stable imported doors, known aliases, configuration restart, ambiguity and limits,
account precedence, outage/expiry and exact delivery recovery. Its hosted MCP
check uses the real HTTP write boundary; `client-chains.slow.test.ts` uses the
released stdio process. Combined update-availability checks preserve owner notices
through interrupted delivery, keep teaching and page receipts intact, and verify
that inherited readers and contributors receive no owner notice. Delayed update
metadata leaves client reading and intake usable. These are scripted protocol checks, not
real-model semantic trials, native host acceptance or installation proof.
