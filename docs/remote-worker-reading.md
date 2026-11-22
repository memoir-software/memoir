# Read another server from an internal worker

The [Manual](../manual/reading.md#account-access-and-directional-connections)
selects transitive read-only connections and task-motivated optional reading.
The processor supports signed, task-derived reading chains and the older
dedicated source credential. A worker can open Finance, receive an authenticated
Company door, and follow that door through Finance without a Company account.
The worker can publish its own motivated Company door through that selected
route. A fresh worker can follow the published local door without first opening
Finance. Review and commit retain current-source and ordinary local checks.

An operator can configure a memoir's workers to read one ordinary memoir on
another server. This is separate from an outside assistant's connections.
The sealed local issuer derives signed reading permission from the active task,
without borrowing any outside account. It grants no reverse access, contributions,
editor powers or administration.

This v0.3 slice supports explicit exploration, source inspection, preparation
and stored optional foreign doors. It does not implement cross-server hard
requirements or a complete installation workflow. Disconnected [memoir transfer](memoir-transfer.md) preserves optional doors as inert navigation identities. Nothing here changes
a running installation automatically.

## Configure signed worker reading

Use the [delegated source configuration](delegated-reading.md#configure-the-issuer-and-source)
to pin the local issuer's public key and create a source grant. The private
`MEMOIR_REMOTE_WORKER_CONNECTIONS` file contains `connections` and `delegated`:

```json
{
  "connections": [{
    "from": "LOCAL_MEMOIR_ID",
    "name": "company",
    "target": "SOURCE_MEMOIR_ID",
    "grant": "SOURCE_GRANT_ID"
  }],
  "addresses": {"SOURCE_MEMOIR_ID": "https://source.example/v1/commands"},
  "delegated": {
    "endpoint": "https://local.example/v1/commands",
    "issuers": [{"authority": "/private/local-authority.json"}]
  }
}
```

The same private file may also be selected by the reader with
`MEMOIR_DELEGATED_CONFIGURATION`; both entry points use the shared strict
validator. See [private delegated administration](delegated-administration.md)
for supported key creation, descriptor authentication and source grant commands.
Reader-only files may omit `connections`; processor files must include it.

The referenced `memoir-authority-1` file contains the local memoir ID, signing
key and target/grant/name pairs. It contains no endpoint or worker holder state. The file must be
0600 and its path must not traverse symlinks. Configure exactly one of `grant`
or the legacy `token` per connection. A connection names no address: it takes
its target's address from `addresses`, the same one the issuer route uses. The
grant must match the issuer's configured route. The native processor uses the
selected unit directory for this transport. The processing configuration's
`privateStateRoot` holds provider credentials. The unit directory must already exist, belong
to the processor’s OS user, have no group/world write permission and traverse no
symlinks. Both 0700 and 0755 containers are supported; only child names may be
visible outside the private directories. Unsafe paths are refused, never chmodded.
No issuer HTTP request is needed: the processor
calls the sealed local issuance method. Source requests carry reading, discovery
or onward authorization.
The configured root selects exactly one reachable ordinary local issuer whose
explicit target, grant and endpoint match the connection, including an unnamed
issuer route. Distinct eligible issuers refuse as ambiguous. For example, a
Department assignment can use its cohost Finance issuer to read Company, then
select Research on Company's server. The assignment stays Department, and the
signed authority stays Company. Onward routes may use an ordinary cohost issuer
reachable at that source.

For the v0.4 development route, a target's entry in `addresses` can be
`{"lifecycle":"routes.sqlite"}`, a private placement route store. The store
supplies the pinned identity and its newest accepted signed address to both the
connection and its issuer route. The portable authority file keeps its
existing target/grant/name representation. The processor rereads its file for
each remote operation, so a fresh worker uses a reconciled address change or move
without a restart, and proves the placement answers at that address before sending
reading credentials. Existing worker route pins refuse a changed configuration; they are not migrated in place.
See [movement reconciliation](v04-foundation.md#movement-notices-and-recipient-routes).
Normal source grants and original entitlement deadlines still govern each read.
A reconciled deletion travels as terminal state through both the worker connection
and issuer route. The matching state prevents fallback; the deleted target refuses
before network traffic without disabling other configured targets. Editor cleanup
uses the separate explicit [recipient-care operation](v04-foundation.md#logical-deletion-and-recipient-care).

On first actual use, the processor generates an ES256 holder for that exact
session and route using JOSE. It saves the private key and current authorization
in `worker-read-holders/` inside the selected unit, with a 0700 directory and
0600 files. If a signed worker read reports `private_directory_required`, check
that this child is a real owner-only directory under the selected unit.
Atomic replacement preserves valid authorization across an intact processor
restart. These files are private runtime credentials, separate from the Store,
model transcripts and transfer packages. They must be retained with the
supported intact runtime state. Missing, corrupt, nonprivate or mismatched
holder state refuses reading without replacing the retained source context;
inspect recovery state or use an authorized fresh session, which owes fresh
reading. Do not copy these credentials into a memoir export.

Authorization lasts thirty minutes and renews only when an operation needs it.
A typed source-expiry response permits at most one renewal/retry within the
same five-second operation deadline. Valid operations reuse the authorization;
idle workers do nothing. Renewal checks the actual task is still active. Source
reads check the source's current local grant, expiry and holder proof. Stopping
a task or removing its local route prevents further worker operations. The
source may still honor an outstanding authorization until expiry if it is used
outside this controlled runtime; a source-local grant revocation stops admission
immediately. Current assignment-to-issuer reach, private issuer configuration and session role are rechecked after
asynchronous work and before output admission.

Each session and configured root route has a distinct holder. Its onward
authorizations share that holder and cannot outlive their parent. Renewal and
supported restart retain it; a successor gets another. These keys avoid a single
shared operator holder but do not promise anonymity: the source can correlate an intact
session's requests, and endpoints and operator grants remain visible.

## Follow an authenticated remote door

Discovery starts only for an observed foreign door when no known route reaches
it. A remote page supplies its containing route; a retained door read in the
assigned memoir starts from the current configured signed roots. Unknown or
unobserved names never start a graph crawl. Opening the local containing page
alone does no remote work. Discovery requests authenticated metadata and follows
at most eight authorization hops, 32 frontier states and 1,024 descriptors per
operation. It reads no intermediary pages. An unresolved known target may trigger
fresh discovery on a later call, so an earlier missing route is not permanent.

The selected path and every source context are durable in the actual session.
An explicit advertised name selects its route; competing paths otherwise refuse.
A retained path cannot silently switch after refusal. Valid terminal reads go
directly to that source even when ancestors are offline. Expiry renews only on
use, with one renewal per authority under the same operation deadline. Extending
an expired chain requires fresh root authority. No polling runs while idle.

The private holder file also retains onward authorizations. Store records keep
only route metadata, holder fingerprints and source contexts. Each authority and selected target has
its own requester-held pending input. Catalog aliases for that same target share
one reader and handle namespace; the namespace comes from the configured root
route, independently of catalog labels. Cohost selection adds no signed hop. Retrying lost or rejected output checks
current source permission and can return newer contents, including after processor
reopen. The source retains no response or page-acknowledgment record.

A chained read supplies source context, not permission to bypass local review.
Review and commit validate current source preparation through the same selected
path. Changed source observations require new reading and review; rereading alone
cannot validate an older review. Route changes or denial refuse without fallback
and preserve drafts. Retaining an unopened published door during an independent
local edit needs no remote work; a new or additional occurrence needs validation.

## Legacy dedicated credentials

Existing bearer connections remain supported with their original narrow audience.
The signed path above needs no static source bearer. For the older path:

Both servers must use the same supported API series; their teaching fingerprints
may differ. Workers keep their local role teaching and normal source preparation.
On the source, an authorized administrator issues a dedicated credential into a new private
file. The database and output directory must already have private permissions.

```sh
node src/remote-worker-admin.ts grant /private/source.sqlite MEMOIR_ID "Workshop reader" /private/new-reader.json
```

The command prints the credential's identifier, never its secret. The new file
contains `target` and `token`. Transfer it securely to the receiving operator;
do not send it through memory, model tools, Git or logs. This credential opens
only the selected ordinary memoir and system teaching. Retired public guidance
is not a live read target. It cannot follow the source's grants to a third memoir.

On the receiving server, create a private JSON file with mode `0600`:

```json
{
  "connections": [{
    "from": "LOCAL_MEMOIR_ID",
    "name": "upstream",
    "target": "SOURCE_MEMOIR_ID",
    "token": "DEDICATED_READ_CREDENTIAL"
  }],
  "addresses": {"SOURCE_MEMOIR_ID": "https://source.example/v1/commands"}
}
```

Set `MEMOIR_REMOTE_WORKER_CONNECTIONS` to its absolute path when starting
`src/local-process.ts`. The standard processor loads this configuration for
internal workers. The file is checked again on use, including after network
work. Removing a binding stops future reads. Configuring the ordinary memoir
does not configure workers writing its private editor memory; each `from` is exact.

The source must expose `/v1/commands` through its HTTPS proxy. Loopback HTTP is
accepted for local tests; redirects and non-loopback HTTP are refused. The token
is sent only to that configured endpoint. No request runs while the worker is
idle. `maxBytes`, optionally 1,024 to 1,048,576, bounds each source response;
the default is 65,536 bytes. The worker's own context check still applies.

To revoke the capability on the source, use the identifier printed at issuance:

```sh
node src/remote-worker-admin.ts revoke /private/source.sqlite CREDENTIAL_ID
```

This preserves historical deliveries and local knowledge. It prevents future
remote requests, including retry of an unadmitted pending request.

## Worker reading and recovery

The worker's `read` tool lists its configured remote names. Keep `memoir`
explicit for every remote page, preparation, search or evidence call:

```json
{"memoir":"upstream","page":"index"}
```

The result names that remote memoir and carries its complete result. Page and
memoir references use names; raw IDs in model arguments are refused. The source
supplies permission-scoped naming metadata beside the private identity packet.
The source supplies a bounded handle map alongside the raw packet. The receiver
validates exact IDs, revisions and source-scoped handles before applying the shared
presentation, without importing foreign pages or creating local handle mappings. Door bindings remain private.
Recovered output keeps the original operation's exact-source-text semantics,
and final encoded output is checked before local admission. A page's
ordinary links remain names within the source; use the same explicit memoir
when following them. Remote source and history handles carry their binding and
connection fingerprint, such as `upstream/0123456789abcdef/s-abc123`, and resolve
only there. The receiving host supplies this bounded namespace on each request;
the source binds it to that reading context and refuses a changed namespace.
It grants no rights. The source renders generated citation definitions and
bounded JSON identifiers in that namespace before size checks, versions,
offsets and response encoding. Original source text and ordinary prose remain
unchanged. Historical quote lookup recognizes copied generated definitions only
in that context's exact namespace, after checking for the original text.
Replacing the target, endpoint or credential requires fresh handles. A name
retained by transfer or earlier foreign reading cannot be assigned to a different
memoir; configure a distinct name.
Copying that handle into
a local write cannot accidentally select a colliding local source.
Remote reading itself supplies neither local page credit nor a locally citable
source. It grants no writing or publication authority.
The worker retains the same assigned writable memoir and saving obligations.

A displayed native or foreign-reference cross-memoir door identifies its memoir for route discovery. Department's
`corp` route can reach Company when a Finance page calls it `company`. The
containing page supplies identity, not Finance's authority. A conflicting memoir
route refuses. The page argument always resolves to the source's current live
name, whether plain, qualified or bracketed; old page observations do not select it.

Only fully admitted source output supplies discovery observations. Those records
grant no reading credit for unopened pages. New doors require an actual source
read; existing stored doors retain their stable target identities. Publication
checks that exact target through private preparation metadata, independently of
ordinary named reads. Stored remote labels use the latest authenticated name
known locally; no extra remote fetch refreshes a containing page's links.
Route and role are checked again before admitting asynchronous output.
Remote task records are not exposed by this first read-only interface.

The source enforces canonical ancestors, fixed system dependencies and explicit
task requirements. Allowed system prerequisites can also be read by the names
returned in preparation. Retired public guidance remains unavailable. Private editor memory remains unavailable. Signed reading can include
authorized public co-hosted preparation; legacy credentials cannot traverse
to a third memoir. An unavailable optional door does not block its containing page.

Each actual worker session has a separate remote context. Intact durable
recovery keeps that mapping; a successor session prepares afresh. Matching
system presentations already delivered locally can be acknowledged remotely.
The source renders any remaining teaching for the worker's actual role.

The requester retains outstanding input and received output until local admission.
Each remote read waits at most five seconds. Timeout preserves its pending input;
a late reply cannot enter the local context. A later operation retries that input
against current authorized source contents, and says when the newly proposed
operation did not run. Definitive refusals release that pending input so the worker
can correct a typo or choose a smaller evidence part. Source read IDs correlate
responses only; they do not select a retained packet or prohibit changed inputs.

A requested page that exceeds `maxBytes` is refused whole and receives no reading
credit. Missing prerequisites are listed without bodies. Local rejection grants no
receiver door observations or durable output receipt, while the source may keep
sent-page credit. The runner's admitted output receipt remains durable for exact
local transcript recovery. No page acknowledgment is sent to the source.

These paths are verified with fictional servers and scripted worker tools.
They do not establish real-model judgment, live deployment, native-host
acceptance or safe relocation of real memory.

## Inspect current preparation

The existing remote `preparation` command lists the target's complete preparation
in order, including the target. Each entry says whether this worker received its
current revision; `changed` identifies a previously delivered older revision.
It delivers no page bodies and grants no reading credit. For example, after a source
qualification changes, call `preparation` and then `read` to receive the changed
qualification before relying on the dependent page again.

The result includes `observedAt`. Retrying unadmitted input obtains a current
source observation. A locally admitted output replay keeps its recorded time
and statuses. A pending read is retried before a newly requested preparation
check executes, with an explicit notice that the new operation did not run.

The source also supplies transport metadata, separate from the model result:
stable memoir/page identities, current revisions, ordered parent and requirement
edges, and the revisions delivered to the mapped worker context. A source
transaction checks the complete closure's access and returns both results
together. The receiver validates their agreement and records an admitted
observation only after accepting the complete model result. Its pending request
remains available for current-source retry if admission fails. A fresh session or replaced binding
has its own observation and delivery state. The metadata contains no page bodies;
the source remains responsible for the truth of its graph, and its checksum is
not an origin signature.

The complete response, including metadata, must fit the connection's `maxBytes`.
An oversized closure is refused whole. This check visits the target's recursive
preparation on request and adds no background polling. Its retained record is an
observation, not a local page, local reading credit, or permission to publish.
It does not reserve source revisions: a later publication can change them.
Import preserves historical observations without making them current preparation or authority. Fresh worker contexts need their own configured route and reads. Atomic cross-server publication is not a
prerequisite for the adopted optional-reading design; hard remote requirements
remain an open product question.

Outside worker startup, a page request returns one page or an ordered missing-preparation list without bodies. The worker explicitly reads those pages one at a time. Remote source context initialization and authorization renewal do not load unrequested pages.
