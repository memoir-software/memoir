# Isolated memoir unit foundation

This is the development entry point for the v0.4 foundation, tracked in
#1077 and
#1050. It is not an installation
upgrade or a release acceptance claim. Read the [contracts](v04-contracts.md),
[ownership inventory](v04-ownership.md) and [Manual change map](v04-manual-map.md)
before extending it.

## One engine and one unit

`createUnitEngine(directory, name, operation)` creates a new fictional or
explicitly authorized clean unit. It returns `engine` and its persistent `unit`
descriptor. `openUnitEngine(directory)` reopens that same unit; ordinary and
private editor scopes retain separate audiences inside its database.

The directory holds `unit.sqlite`, the activation descriptor `unit.json` and
private creation and host bindings. Durable worker files belong beside that database.
The unit contains ordinary pages and optional companions, private editor
memory, local participant identities, work, receipts and evidence. It creates
no report-guidance or writing-guidance memoir. Fixed released teaching has an
explicit sealed corpus inside the unit; it is not another editable memoir.

`createUnitService(directory)` selects the unit before constructing the normal
authenticated command service. `UnitCatalog` selects a unit through content-free
durable host entries. A request never locates its unit by scanning credentials or
opening sibling databases. Configuration and full placement transitions remain
separate work.

The existing loopback reader command can select an already admitted unit:

```sh
node src/memory-service.ts --unit /private/units/workshop 4319
```

It uses `openUnitEngine` with the authenticated service and graceful signal shutdown. It requires current teaching and retained placement authority;
it never creates or adopts a unit, releases a hold or starts processing. The
[service guide](remote-memory.md#serve-a-v04-candidate-unit) describes optional
private endpoint configuration for lifecycle-guarded clients.

Every operational `Engine` requires a selected native descriptor and current host
admission, including direct construction. The old descriptor-free constructor,
four-memory founding and same-Store foreign graph are removed. Required legacy
conversion inspects raw storage separately and creates an admitted native target;
it does not open a legacy Engine. Reading, authoring, review and history share
one advisory-recommendation policy. Ordinary fixtures use native units and
explicit edit preparation; raw historical fixtures serve preservation checks.
Live report/writing-guidance reading, discovery and grant traversal are retired,
including direct credentials and old contexts. Private editor memory keeps its
explicit owner/editor authority; retained guidance uses sealed archives only.

Native private operations share `operationalHolds(db)`, a bounded observation
of stored restore, integrity and development controls on the caller's connection.
It returns keys in refusal order without loading their private reasons, caching
state or releasing a control. Access and ordinary operator opening share
`openUnitAdministration`; processing retains its additional integrity gate.
Update admits old teaching through its own policy and retains its incident checks.
Metadata inspection and disposable backup checking report holds, while handover
refuses them. Host placement and resource controls keep their own owners.

Private [signed-reading administration](delegated-administration.md) also selects
one admitted native unit directory for grant and revoke. It reuses the same
operator admission as funding and foreground processing, then the existing local
transaction. The explicit source must match the unit's ordinary identity; revoke
accepts only that ordinary memoir's delegated-reading grant. Raw database paths
and legacy directories are no longer this command's operating form. Key creation
and public descriptors remain separate, content-free commands. Each grant call
creates a new identity; an interrupted call requires effect inspection before
repetition. No command fetches keys, authenticates an operator's peer, releases a
hold or changes a running service.

## Retained guidance archives

A unit may declare sealed archives of its former report and writing guidance.
The descriptor binds each original scope, root, kind, ordinary audience and
logical-content digest. Separate archive tables retain the original records,
events and historical order inside `unit.sqlite`; they never enter live page,
task, grant or maintenance enumeration. Content-addressed text remains local to
the unit, including archive-only text during compression and garbage collection.

The private installation API can accept an `archiveSeed` through its existing
creation transaction. The request binds the complete seed before effects, and
the transaction installs and seals it before host activation. Original ordinary,
editor and archive identities are preserved. An active service has no import or
unseal operation. Exact retries use the same creation receipt; different seed
contents are different inputs and refuse under the spent operation key.

This is a preservation boundary for the converter, not the converter itself.
The seed does not import ordinary or editor contents, old credentials, budgets,
pending input or host recovery state. It creates fresh active roots and, when
requested, a fresh owner credential. Existing legacy credential restrictions
still require explicit preservation or mapping before full conversion. Current
companion policy also needs its separate reviewed editorial mapping.

The [legacy conversion preflight](v04-conversion.md) inventories an exact supplied
SQLite snapshot and records unresolved ownership and preservation requirements.
Its private manifest supports comparison and review; it is never an activation
receipt or a claim that every legacy payload can already be converted.

The separate [legacy converter](v04-conversion.md#install-separately-from-historical-authority)
uses preserved ordinary/editor memory, sources and edit history instead of fresh
founding in that installation transaction. Current credentials and budget remain
validated. Optional old workflow state is explicitly omitted; unknown protected
ownership or unsupported participant/internal-grant authority still refuses. Companion mapping requires operator
review, and complete installed conversion/cutover acceptance remains open.

Use explicit historical discovery and inspection under the owning ordinary
memoir. Archives are not startup selections, current knowledge, writable scopes
or new permission paths. The [history guide](history.md) describes inspection;
the [Evidence chapter](../manual/evidence.md#retired-editorial-guidance) defines
the original audience and the distinction from current policy.

Bound worker tool schemas include archive discovery and selectors only when the
unit has archives or configured/retained remote reading can reach them. The
offline catalog and outside canonical schemas remain complete. This keeps an
archive-free local worker's admission allowance from growing for an unavailable
capability, without removing remote discovery or pending-response recovery.

## Recoverable clean-unit creation

The private candidate command uses the same installation path as
`createUnitEngine`:

```sh
node src/local-admin.ts unit-create /private/units/workshop workshop /private/create-workshop.json
```

The owner-only request file contains exactly `name`, `account` and `endpoint`:

```json
{"name":"Workshop","account":"Workshop owner","endpoint":"https://memoir.example.org/v1/commands"}
```

Use the original destination, operation key and request on retry. The operation
key also names the delivered connection: a lowercase letter followed by lowercase
letters, digits, underscores or hyphens, at most 64 characters; `system` and `all`
are reserved. The human-readable account name may contain spaces. The operation
binds its inputs, generated unit identity and released teaching to one host
reservation. Private installation files carry the request and credential output;
the host catalog retains only placement identities and commitments. Ordinary
opening remains refused until host activation completes. Missing committed
authority is damage to investigate, never permission to enroll the files again.

The unit transaction commits founding, fixed teaching, the requested owner and
the exact credential-delivery commitment together. A later retry finishes the
bound delivery and activation instead of founding another memoir or issuing a
new secret. Completed retries preserve subsequent unit work and access changes.
Replacement, revocation, movement, holds and deletion cannot be undone by replaying
creation. A superseded credential supplies no usable connection result.

The result identifies a private standard connection entry. Install that entry
through the existing [client configuration procedure](client.md); delivery is
separate from MCP client configuration and a running service. The endpoint is
validated as an address, not contacted or certified as this unit's service.
Creation supplies no funds, inference, provider enrollment or service restart.
An unfinished creation does not block creating an unrelated unit or inspect its
content database.

An earlier unreleased unit created without the installation manifest is not
silently adopted by this command. Preserve it for explicit reconciliation.

Keep the installation and delivery artifacts private and intact. They are
source-placement recovery evidence, deliberately excluded from portable handover
after their committed bindings are checked. They are not ordinary memoir content
or an authorization to dispose of held secret copies.

This command creates a clean v0.4 candidate unit. It does not upgrade an installed
v0.3 instance. The old per-memoir transfer exporter/importer is retired. Retained
packages are historical evidence, not conversion inputs or current authority.
The separate legacy SQLite converter verifies protected ownership, original
audiences, sealed guidance history, credentials, revocations and retained evidence.
Unknown ownership blocks promotion; installed cutover still needs separate approval.

## Recoverable participant access

`changeUnitAccess(directory, key, request)` and `previewUnitAccess(directory,
request)` use the native unit access operation.
The private CLI is `local-admin unit-access PRIVATE_UNIT_DIR OPERATION_KEY
PRIVATE_REQUEST [--dry-run]`; the [access guide](credentials.md#access-on-a-v04-candidate-unit)
defines requests and delivery.

The selected descriptor and current host placement admit one unit before account
lookup. Grant creates an ordinary participant. Replacement keeps that identity
and its history while revoking earlier secrets; revocation keeps the identity for
a later deliberate replacement. A scope restriction supplies no new rights.
Preview creates no credential, operation record or delivery file.

Each operation binds its request, prior credential state and source placement.
The unit transaction commits the access change and its exact delivery receipt.
Private staged bytes survive interruption after that commit. Completed retries
preserve later credential changes and report supersession without another secret.
Missing committed evidence refuses instead of being reconstructed.

Access takes cooperative ownership of only the selected unit. It does not use
the legacy whole-instance pending-delivery scan or inspect sibling databases.
Movement requires completed access delivery. Handover validates and excludes
those source-only private artifacts, while the unit database carries participant
history, revocations and spent access receipts. A carried old key cannot become
a fresh operation at the successor. Old-source retries remain fenced.

This candidate surface leaves client configuration, service activation and full
legacy conversion as separate work. It supplies no funds or provider enrollment.

## Host placement admission

The parent of a unit directory is its canonical host root. Its private
`.memoir-placements` directory contains a small content-free SQLite catalog.
The catalog binds a host identity to each reserved placement's memoir,
generation, canonical path and operation. Immutable generation and operation
records retain earlier placements; one current head selects the serving location.
Activation and advancement of that head commit in the same host transaction.
This supports relocation within one host and a later return to a previous host.

The catalog owns no memoir content, participant credential or signing secret.
Each unit carries its exact host binding, which selects no alternate authority
path. Ordinary opening requires the existing catalog, current head, activation
and matching descriptor/database. It cannot adopt a directory or rebuild authority
from a copied unit, old receipt or directory scan. Explicit new creation or a new
destination reservation can establish a new host identity. That does not reenroll
old units whose previous catalog was lost. Earlier unreleased catalog layouts
require explicit conversion; there is no automatic compatibility fallback.

Factories, direct descriptor-bound Engine/Store construction, services and unit
mutations share this admission rule. SQLite guards recheck it on supported
already-open handles. A raw connection without the admission function cannot
write. Checks read selected catalog records, with no polling or sibling content
database scan. A catalog failure is a shared host failure; a held or corrupt
content unit does not require inspecting its siblings.

`holdUnitForRestore` retains a restoration hold before any external file restore.
The administrator attests that relevant processes stopped. The existing host
catalog, current activation and head, private placement binding, creation marker
and complete committed descriptor must survive. Creation's manifest or the
received installation's retained commitments bind that descriptor. Recording the
hold never opens or changes the content database or its sidecars, so corrupt,
missing or empty contents do not prevent this safety step. It does not inspect
sibling contents or reconstruct missing host authority.

Exact retry observes that hold; changed inputs refuse. A staged, superseded,
prepared, retired or deleted placement cannot gain a new restore hold. The hold
starts no service, restores no bytes and provides no general release API.
The separate [exact held-snapshot restore](unit-restore.md) binds a healthy
snapshot captured after that hold and can release only its own verified recovery.
It requires independently surviving current authority; arbitrary old snapshots
and general restoration remain unsupported.

The experimental [named-root capture CLI](installation-capture.md) can separately
preserve explicitly selected unit, host catalog and runtime roots and reconstruct
an inert quarantine. It never releases this hold or establishes current authority.

This is local authority, not a global freshness service. An old unit snapshot
cannot override a retained hold or later placement. Privileged rollback of both
catalog and unit, unsupported old binaries, or raw replacement of an active
database outside the restoration procedure remain outside the guarantee. Preserve
host authority separately; authentic old files do not prove current ownership.

## Ownership and shared resources

The bound Store checks local scope and live page/session payload ownership.
SQL triggers also cover direct SQL callers. Frozen review snapshots are
receiver-owned records with exact foreign page identity retained as provenance.
They do not create live foreign pages or current reading rights. Deduplication
is confined to the receiving database.

Attach provider authority explicitly with `engine.attachResourceState(host)`.
Resource lookup, attempt receipts and scheduler deadlines use that host state;
portable records never supply a fallback. Configure the processor’s actual
resource before running it. The obsolete `resource INSTANCE` command is retired;
`local-admin host-resource` selects its separate private store.

`engine.attachFeedbackState(host)` is a separate explicit choice for the
separately disclosed developer audience. Attaching resources alone does not
select feedback storage or opt a context into testing. This private store is
not the routing catalog or an ordinary memoir. Unit transactions cannot commit
its changes atomically; its own transaction and replay identity govern shared
effects. An isolated unit fault and an actual common provider failure have
different scopes.

Batch progress and account health observe only the attached host’s availability
fields, never portable resource rows or private provider diagnostics. Private
care remains an owner-only aggregate. A reader with no attached host authority
cannot observe its deliberate resource switches; the reader CLI still has no
resource-store selector. Neither account inspection nor a filename enrolls it.
The old shared-Store recovery mutators are retired. Retained recovery evidence
supplies no authority to release native host resources.

Foreign reads use the existing authenticated source adapters, including when
both units run on one machine. The receiving Store and PageGraph never expose
a sibling database. Source revocation and private editor boundaries still
apply. Fictional unit journeys cover transitive and cyclic reading through shared
and separate HTTP listeners. Explicit movement reconciliation is described below;
automatic notice delivery and complete chain restart/recovery remain release gates.
Foreign reference authoring uses authenticated observations through those adapters,
not foreign pages in the local graph.

## Private local source fencing

`fenceUnitSource(directory, {memoir, generation, operation})` is a private
host-administration primitive. It checks stable unit identity and the expected
current generation, then retains a host hold before committing the selected
database's source fence. A database failure after the host hold leaves the
placement unavailable; exact retry completes the same fence. The generation remains the fenced source's
generation; this operation does not create a successor. The exact retry returns
the same result. Changed generation, identity or operation refuses without
changing the hold. There is no release/reactivation API.

`config.unit-descriptor` seals content ownership. `config.unit-placement` carries
mutable local placement and the fence receipt. `unit.json` and `Store.unit` are
the initial activation claim, never current authority after opening. Ordinary
open, service admission and write transactions recheck the durable placement.
Permanent SQLite triggers cover records, events, history, receipts, credits,
content, content packs and configuration, including already-open SQL handles.
The fence serializes with other SQLite writers; a stale WAL reader cannot commit
a later write. Private inspection and exact retries use the selected database
without constructing an ordinary serving engine. This does not defend against
privileged schema editing, file replacement or unsupported old binaries.

A new empty unit initializes its placement with its ownership. Any existing
unit with missing placement refuses, including earlier unreleased foundation
fixtures. Preserve those artifacts for explicit conversion; opening them does
not create new authority. This is not proof that an old backup has the latest
authority.

A worker encountering the hold stops before its next call or unit mutation. Its
last committed task and accounting state remain, with no new generic incident.
Already-admitted inference and runtime-file writes may still finish. A provider
response arriving after the hold may not reach the durable transcript; unknown
usage remains unknown. A move or final export must separately drain and settle
calls and stop the relevant processes before treating its state as transferable.
The fence alone proves neither a quiet runtime directory nor a complete transfer.

The fence and host admission remain local prerequisites. They supply no verified
destination, move, cross-host authority transition, deletion notice or complete
operator lifecycle. Generic incident recovery cannot clear them, and unrelated
units remain usable. The fictional checks are in `test/unit-fencing.test.ts`.

## Private handover preparation

The [private operator commands](unit-move.md) project `unit-handover.ts` and the
recipient lifecycle operations. A temporary proof responder, listening on an
explicitly selected loopback address to which the operator routes the reserved
public address, serves a prior reservation without opening an Engine or accepting
participant credentials. Preparation fences the source; explicit staging leaves
the destination nonserving. Activation and old-copy
retirement are separate operations described below. None changes client routes
or deletes memoir content.

The administrator first binds an explicitly provisioned placement signing key to
an admitted generation-1 source with `bindUnitPlacementAuthority`. Private
`local-admin unit-bind PRIVATE_UNIT_DIR PRIVATE_REQUEST` exposes that operation.
Its mode-0600 JSON request has exactly `memoir`, `generation` and `privateKey`;
only the canonical public trust is returned. The [setup guide](unit-setup.md#bind-initial-placement-signing-authority)
shows private request preparation. Creation and ordinary opening never bind a key.

Binding checks retained host admission and the selected embedded placement. It
never generates or rotates a key, reconstructs host authority or certifies a
restored copy's global currentness. The private authority is immutable; changed
inputs refuse. An error can follow publication, so retain the exact unit,
request/key and host evidence before investigation and identical retry. Retry
still checks current host admission and can refuse after a later lifecycle change.
The operation does not check content health or database-level holds, settle work,
measure cessation, stop services or release restrictions. Readonly SQLite may
change SHM. It is a local administrator pin, not endpoint-possession proof.

The destination's independent reservation binds that predecessor public key, the stable memoir identity, operation,
successor generation, successor key and the successor's first public address, a
command address naming `/v1/commands`, possibly under a proxy prefix. It also binds an opaque
placement identity to the destination host and canonical unit path. The source
signs that complete successor, so copying its reservation and private key elsewhere
cannot enroll another serving copy. Names and URLs supply no trust by themselves.
Placement keys are separate from portable reading keys.

`prepareUnitHandover` sends a signed, content-free offer and fresh nonce to the
reserved address. The endpoint uses `answerUnitHandoverChallenge` to prove
possession of its configured successor key. The request carries no participant
credential or private snapshot. Redirects refuse. Only after successful proof
does preparation fence the source and produce its final SQLite-native snapshot.
The signed handover binds the exact artifact manifest and its commitment.
The source retains that exact signed result in its host catalog before returning
it. Rolling back the unit's local receipts cannot authorize another final snapshot
under the same operation.

Preparation requires the administrator to stop the relevant processes. It takes
cooperative processing ownership and checks settled records before and after
fencing. Those checks do not prove that every OS process stopped. Unfinished
tasks, unknown usage, recovery holds and unsupported artifacts refuse; the
operation never settles work itself. A refusal after fencing leaves a held source
for inspection. New clean units create private database files; existing input
permissions are never silently repaired.

`stageUnitHandover` checks the independently reserved predecessor, signatures,
proof and actual files before publishing the received directory. The frozen database in `handover-in/received`
retains the source fence, and no active `unit.json` is installed. Ordinary Engine
opening and writes remain refused. `verifyStagedUnitHandover` obtains a fresh
endpoint proof after rechecking the received artifacts. Exact completed retries
recheck retained evidence; changed operation inputs or artifact bytes refuse.
The proof retained in a prepared package records the earlier observation; it is
not indefinite permission to forward credentials to that URL. This path performs
local private-file staging, not network transfer of the package. Activation
obtains fresh proof as described below. Any separate network artifact delivery
must authenticate its actual destination before forwarding private files.

Routine update backups remain private source-only artifacts. Handover recognizes
strict complete filename/checksum pairs without opening or transferring them;
unknown or incomplete backup files still refuse. Their checksum-file syntax is
checked, not their full bodies. They retain their separate preservation duties.

The supported inventory includes the unit database, creation binding, optional
canonical portable reading authority and supported settled durable databases.
It is bounded to 1,024 artifacts and 256 KiB for each private metadata record.
It preserves ordinary/private records, evidence, participant identities and
revocations. Unknown files, unproved external durable paths and worker-reading
holder state refuse. Verified incoming handover history or
previously committed legacy runtime custody
can map an unchanged historical runner path to its local artifact. The old path
is never opened. Retained local files are validated and copied; normal terminal
cleanup may already have removed them while permanent evidence remains in the
database. Historical paths grant no destination resumption. MCP client credentials,
configuration and shared provider resources are outside the package.

This source-development path now has explicit private phase commands.
A verified stage alone grants no serving authority. Host placement metadata
stays outside the transferable package. A restored old authority requires
separate verified recovery; neither its key nor its authentic old database
establishes current placement.

## Successor activation and old-copy retirement

`activateUnitHandover` verifies the exact reserved operation and frozen commitment,
with fresh credential-free proof from the designated destination endpoint. The
reservation directory becomes the active unit directory, directly under the
actual host root. An unrelated unit on that host remains independent.

The installation preserves the received snapshot under `handover-in/`. It prepares
working files separately, changes only their placement to the successor generation,
and installs the successor placement key. Portable reading authority, credentials,
revocations and retained memoir evidence keep their own identities. Verified
working files move into place under private operation ownership. Before catalog
activation, interrupted delivery leaves the placement nonserving; exact retry
uses the retained installation manifest to finish it.

The host transaction commits the activation receipt and current routing head
together. A completed retry observes that receipt and current disposition. It
never reinstalls the frozen snapshot or compares later legitimate writes with
old file hashes. A later hold or move stays in force, including when the memoir
returns to this host under a higher generation. Missing authority is damage to
reconcile, not permission to reconstruct an active head.

`retireUnitHandoverSource` verifies the successor's signed activation receipt
against the source's retained final transition. It records retirement of that
old placement. The source remains fenced and its files stay retained for a
separately authorized erasure procedure. Retirement does not declare the memoir
identity deleted, alter a newer head or revoke the continuing memoir's access.

Incoming `handover-in/` and outgoing `handover/` directories are placement-local
administrative evidence. Later handovers exclude them rather than recursively
copying earlier snapshots or predecessor placement secrets. Historical runner
paths remain exact; verified local artifact bindings support a subsequent move
without reading the old host's paths.

The private phase commands retain these development primitives and their exact
retry contracts. They supply no network package transport; the operator explicitly
selects a private local snapshot path for staging. Recipient route
reconciliation and logical deletion remain separate explicit operations below. General restoration, conversion, installed
administration and live-operation acceptance remain separate gates. Stopped
processes remain an administrator precondition. Fictional fault injection does
not establish power-loss recovery or global freshness after whole-host rollback.

## Movement notices and recipient routes

Preparation also signs a compact movement statement. It contains stable identity,
predecessor and successor authority, the successor's first address, operation,
handover digest and commitment.
It excludes the private descriptor, artifact paths, participant credentials and
page data. The statement travels with the private handover package and is retained
at the successor. `unitMovementNotice(directory)` pairs it with the committed
activation receipt. Staging alone cannot produce that completed notice.

The notice remains exportable from a later fenced or retired placement's retained
catalog evidence. Export needs its placement bindings, but no content database or
old signing secret. This historical evidence differs from proof that an endpoint
is active. An offline recipient can catch up across several moves by receiving
the complete ordered chain from known contacts or its administrator.

`registerUnitLifecycleRoute(path, identity)` explicitly pins a known memoir's
generation, public placement key and opaque placement identity in a
private SQLite route store. The pin holds no address, and one naming an `endpoint`
refuses. It cannot repin an existing identity.
`reconcileUnitLifecycleRoutes(path, notices)` validates up to 64 supplied notices
within a 256 KiB input bound, then commits their transitions and heads together.
Exact replay is inert; missing predecessors and conflicting history refuse.
The same chain accepts an authenticated terminal deletion after its last move.

An address is a separately signed attribute of one placement.
`changeUnitAddress(directory, {memoir, generation, sequence, endpoint})` signs
`memoir-address-1` with the placement key, binding the memoir, generation, opaque
placement, a positive sequence and the address, and retains only the newest
statement in the host catalog. `unitAddressNotice` exports it. A recipient accepts
a statement only for its current active identity, verified with the key it pinned
or received through movement; a higher sequence replaces the address, exact replay
is inert, and a lower sequence, a different address at the same sequence or a
statement after deletion refuses. A movement starts its successor at sequence 0
with the address its predecessor signed, and clears the earlier generation's
statement. The resolved route is the identity plus `address: {endpoint, sequence}`;
a terminal route keeps its last accepted address only as a label for local refusal.
`inspectUnitLifecycleRoute(path, memoir)` checks the selected active or terminal
head against its retained pin and transitions. `resolveUnitLifecycleRoute` returns
an active route or refuses a known deletion with `lifecycle_deleted`. Missing or
inconsistent authority stays unavailable.
Work follows that target's movement history, without opening sibling content.

This store belongs to the configured reader or client host. It is content-free
routing state, separate from participant credentials and from the source host's
placement catalog. Losing it requires deliberate recovery from verified evidence;
rolling back all its authority is not a global freshness test. Keep it outside
portable unit directories; it is not an automatically transferred artifact.

The current route schema includes signed addresses, recipient registration and
delivery obligations. Earlier unreleased route databases, including those whose
pins held an endpoint, are not silently upgraded.
Preserve their pins and ordered evidence for explicit conversion before replacing
routing state. Missing tables or missing terminal concerns are corruption, not
permission to reconstruct authority while opening a connection.

A private account connection can name this store with `lifecycle` and its stable
memoir `identity`, instead of an `endpoint`. The configuration loader resolves a new
immutable snapshot of the identity and its newest accepted address; a route
without an accepted address refuses to load. Private reading configuration gives a target's entry in `addresses` as
`{"lifecycle": PATH}`; its worker connections and issuer route then resolve the
same placement and address. The portable reading authority still contains only its
target, grant and optional name. A route does not create or restore access.

New client namespaces include the placement snapshot, even for a move that keeps
the same URL. Existing selected routes and pending requests remain bound to their
old configuration. Use fresh client contexts and worker tasks, and account for
pending effects and unsent contributions before replacing a live configuration.
Loading a file does not restart a service or migrate an active context.

The serving command endpoint answers placement challenges at its one configured
public address, `delegated.endpoint`, the same locator possession proofs name. Its credential-free challenge (`memoir-placement-proof-2`) carries the
pinned identity and the address the client called. The host answers only when
that address is its configured one and, once it has published a signed address,
equal to that newest address; the signed proof binds both, ephemerally. A relay
that forwards the challenge names the wrong address, and one that rewrites it
returns a proof the client refuses. It proves the selected key and current host
admission. Guarded account, delegated and worker HTTP requests obtain a fresh proof
before sending any bearer credential or possession proof. Nonce replay, redirects,
wrong placement, staged or held endpoints and oversized responses refuse. The
challenge has a ten-second bound within the caller's deadline and no retained
proof cache. Current grants, credential revocation and original entitlement expiry
still govern the subsequent ordinary request.

The [operator guide](unit-move.md#reconcile-known-recipients-and-deletion-separately)
exposes private notice export, route pinning, recipient registration, reconciliation
and selected-recipient concern delivery. This path does not fetch or push notices automatically, discover every recipient, poll idle
connections, edit pages or migrate active sessions. An unavailable or revoked
endpoint is never treated as deleted.

## Logical deletion and recipient care

Private `local-admin unit-delete PRIVATE_UNIT_DIR PRIVATE_REQUEST` exposes the
existing `unit-deletion.ts` operation. Its mode-0600 JSON request contains exactly
`memoir`, `generation`, `operation` and `processesStopped:true`.
The [candidate setup guide](unit-setup.md#end-an-already-bound-identity) gives the
command and its partial operator boundary. Existing independently bound placement
signing authority is required. Clean creation does not bind that key; use the explicit initial-binding command
above. Deletion never generates a key or reconstructs missing host authority. The stopped-process
field is an administrator attestation, not a service-stop or cessation check.

`deleteUnitIdentity(directory, {memoir, generation, operation,
processesStopped: true})` checks the selected unit, active host placement and
settled work under cooperative recovery ownership. It signs a compact terminal
statement and commits that statement with a permanent host fence in one catalog
transaction. The transaction rechecks placement and refuses conflicting movement,
restoration or earlier deletion. Deletion cannot admit a later generation.
Supported readers and writers stop through their existing host-admission checks.

No recipient, provider or editor is contacted. Before the catalog commit no
terminal result exists; after it, exact retry returns the retained result without
re-signing. Different bound inputs refuse. The content database needs no second
terminal state. This is logical deletion, not content erasure: files and key copies
remain held for a separately authorized physical disposal procedure.
An error or lost response can follow the host's terminal commit. Preserve the
exact request, selected directory and host evidence, investigate, then retry that
same request. A new operation key or directory is not recovery. The operation
validates selected retained data and known artifacts; it is not metadata-only
inspection and makes no database-family byte-immutability promise.

`unitDeletionNotice(hostRoot, {memoir, generation})` exports only the validated
terminal projection from the host catalog. It needs no unit directory, descriptor,
content database or private key. Completed deletion replay also works after those
files are gone. The `memoir-deletion-2` statement contains the stable identity,
operation and exact predecessor identity, with its public key and signature, and
no address. It contains no private scope
IDs, page text, participant secrets or artifact paths. Future delivery does not
require retaining a private signing key. Missing or inconsistent catalog authority
refuses; whole-host rollback still supplies no global freshness guarantee.

An offline recipient supplies its missing movement notices followed by deletion
to `reconcileUnitLifecycleRoutes`. The terminal generation follows the final
placement. An old host's deletion cannot match a newer accepted route, and new
movement cannot follow a terminal. Exact accepted history replays without reviving
the identity. Configuration loaders carry typed terminal state per connection;
the transport refuses that target before network traffic. Other configured targets
remain usable. Existing configurations remain snapshots and must be refreshed;
a stale guarded snapshot still needs a fresh active endpoint proof before secrets.

`registerUnitLifecycleRecipient(path, {source, recipient})` explicitly registers
an interested receiving memoir in its routing host. It grants no reading access
and discovers no page references. Late registration can recover a retained
terminal concern. Reconciliation commits the terminal route and one durable
outbox entry per registered recipient together.

`deliverUnitLifecycleConcerns(path, engine)` in `unit-lifecycle-editor.ts` delivers
pending entries only into that engine's own unit. A stable local effect receipt
wraps the existing editor-message producer. Only after the receiving commit does
the route store acknowledge delivery. Losing a response or an acknowledgment
therefore repeats the same message, including after the editor concludes it.
No cross-database transaction, arbitrary callback or sibling content Store exists.

The bounded concern joins normal editor intake. It neither launches inference
nor changes eligibility, funding or the fixed task cutoff. The editor opens and
concludes it through ordinary tools, commissioning current-page repair when useful.
The callback changes no prose, reference, historical record or retained evidence.
Source completion never waits for that repair.

Fictional source tests remove an entire unit directory to verify notice lifetime;
that is not a supported erasure command or proof of live physical deletion.
Owner-authenticated preview/confirmation, exact-state backups, held-copy disposal,
conversion and installed administration remain P4/operational gates. Historical
movement export still requires its retained placement bindings; offline callers
must preserve or obtain the needed movement chain separately. This explicit
private surface adds no automatic discovery, fetch, push or polling.

## Reading and editorial preparation

Ordinary additional page references are advisory throughout the engine. Canonical
ancestors, fixed system dependencies and explicit task requirements remain
mandatory. Historical ordinary reading follows the same distinction. Writers keep
`requires: [memoir:page]` YAML for recommendations, using their names for known
authenticated targets. Foreign canonical children remain forbidden. External
current and historical reads label the references “Recommended context (optional)”
without changing stored bodies or opening their targets. Discovery and readable
exports preserve recommendation-only references; exports identify
`additionalReading: "advisory"`.

An unread, stale or unavailable recommendation does not invalidate local reading
or an independent edit. New, retargeted or additional references require current
authorization at review and publication. Unopened retained occurrences keep the
existing independent-edit allowance. Retained sources and snapshots preserve
local evidence without granting current source access.

An ordinary page read supplies no companion guidance or edit credit. Writers
call `edit_prepare` for the current page and applicable old/proposed canonical
paths. Preparation binds companion revisions or absence, page base and ancestry.
Drafting, review and publication recheck that binding. Adding an ancestor
companion can invalidate prior preparation even when no page body changed.

Editors establish or change editorial rules through the common document commands,
using `document:"editorial-rules"` on the owning page. The two-scope Markdown
parser preserves local/inherited scope and checked owner-message exclusions.
Ordinary writers only apply policy. Rule changes use the existing independent
review/publication transaction and per-page protection; rule-only publication is
a real publication. Private editor-memory pages have the same rule documents
and editing workflow under their existing private audience. No new memoir or
parallel rule tree is created.

Structural candidates carry old and proposed companion paths, including candidate
companion text and all affected descendants. The independent reviewer receives
that frozen policy comparison through the existing complete or bounded stage
packet. Shared guidance text is delivered once with explicit path references.
Inherited-only effects need no read of unchanged descendant bodies; an actual
edit still requires the current target and its preparation. Its preservation finding evaluates policy consequences. Unresolved policy
requires a negative verdict; there is no extra editor merge gate. Exact candidate
and current preparation checks still govern publication.

Retirement retains removed policy and the relevant ancestry in publication
history. Abandoning a structural stage abandons its companion drafts too. A new
context reads retained work and prepares the current paths itself.

Handled policy complaints use report outcomes; editor-directed work uses child
results. Neither needs a new notification system or forces an editor run. Policy
preservation and useful ordinary prose remain model judgments, not a consequence
of passing mechanical checks. Conversion of existing guidance and repeated
reader-quality trials remain release gates.

## Reproduce the fictional checks

Install the pinned dependencies with `tools/install-deps.sh`, then run:

```sh
npm run check
node tools/run-tests.ts test/unit-foundation.test.ts test/v04-acceptance.test.ts test/v04-isolation.slow.test.ts
node tools/run-tests.ts test/v04-unit-chains.test.ts test/unit-fencing.test.ts
```

The acceptance fixture drives the actual HTTP command adapter, contribution,
scripted Pi durable worker, publication, reply and fresh-reader path. It closes
and reopens one unit while its sibling directory is absent. A separate process
wraps the native SQLite constructor before importing production modules and
records attempted opens, including failed opens a caller might catch.

The fixtures also exercise raw SQL ownership, receiver-owned evidence,
companion absence/change, advisory versus mandatory preparation, source
revocation and authenticated participant uniqueness. These are mechanical
tests with fictional data; no inference provider or live installation is used.
Use the exact retained test results for a particular candidate, not this list
as a claim that every case passes.

The chain fixture authors recommendation-only cycles through HTTP contributions
and durable scripted workers. It checks deliberate following, revocation, private
scope and participation refusals, unavailable sources, name reuse and forged
routes in both listener arrangements. Retained local reference labels remain
local knowledge; restricted readers cannot fetch fresh foreign information.
Separate listeners on one test machine are not separate-host deployment evidence.

Before release, complete the Manual reconciliation, remove transitional
mechanisms, verify conversion and evidence audiences, run the evolving
editorial-quality scenarios and rehearse activation/rollback. Clean-unit source
tests supply no authority to migrate, restart or erase an existing installation.

## Native editor identity

Native units use the `memoir-unit-2` ownership descriptor with an `editor` scope.
The executable editorial role, workload, task records, private-memory names and
commands use that identity throughout. Earlier experimental `memoir-unit-1`
descriptors are refused; opening a unit never rewrites its ownership or work.
There is no manager-role or command alias. The offline v0.3 memory importer
recognizes original manager metadata and creates the current editor-memory
metadata, retaining selected memory and source audiences rather than old runnable
tasks, credentials or funds. Historical archives keep their original vocabulary.

This is a source format break, not an installed upgrade or migration. Existing
installations need their separately authorized transition. Settled editor work
uses the ordinary unit preservation checks; unfinished editor and reviewer tasks
remain outside the narrow closed ordinary-scribe handoff restore exception.
