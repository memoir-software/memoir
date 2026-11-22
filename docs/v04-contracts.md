# v0.4 implementation contracts

This is the implementation boundary for the selected v0.4 transition in
#1050 and
#1077. It is a design for work in
progress, not a claim that the v0.3 runtime implements it. The owning Manual
chapters must be reconciled before the corresponding behavior ships. The
[change map](v04-manual-map.md) identifies that work. No live migration or
deletion is authorized by this document.

The boundaries below preserve canonical-parent reading, fixed system/task
preparation, source integrity, audience restrictions and reviewed publication.
Only additional editable page-to-page requirements become advisory. Companions
replace the active report/writing guidance memories; they do not supplement them.

The [ownership inventory](v04-ownership.md) classifies every known baseline
record kind, Store table and external artifact. It is an input to the converter,
not proof that every historical payload variant is understood.

## 1. Unit and host ownership

A unit has one stable ordinary memoir identity, one ordinary canonical tree,
optional ordinary-page companions and one private manager-memory scope. Its
SQLite database and private runtime directory hold its work and retained
evidence without depending on sibling content. Explicit host-private recovery
or shared-resource evidence remains under the separate host authority described
below. The two scopes have different audiences even inside
one database. Retired guidance is historical evidence, not extra live memoirs.

Retained report and writing guidance uses sealed archive relations in that same
database. Descriptor entries bind each original scope and root, its guidance kind,
ordinary audience and logical-content digest. Exact legacy states remain in
those relations; active page, task, grant and maintenance queries never enumerate
them. Historical inspection selects the archive explicitly and checks the
owning ordinary audience. Reading credits belong to the active caller, outside
the seal, and cannot become current-page or editing credit.

Archive installation uses the existing preactivation creation transaction and
input-bound receipt. There is no active append or unseal API. Full conversion
must still classify retained closure and preserve or explicitly map existing
credential restrictions; the archival boundary alone does not convert users,
ordinary contents, active policy or private host records.

The persistent unit descriptor contains its format version, stable memoir ID,
ordinary and manager roots, explicit retained archival scopes, placement generation, lifecycle state and migration
manifest reference when converted. Existing stable IDs are preserved; new IDs
remain opaque. Human names, paths and endpoints are never identity keys. Internal
references qualify an object by unit and scope; presentation still uses names.

Keep the useful record/content primitives. A unit Store opens exactly one unit
database. It cannot accept a sibling path, resolve arbitrary foreign IDs or fan
out a query. Scope checks distinguish ordinary and manager records. Every live-record write
checks that its declared owner matches the open unit; foreign immutable evidence
is admitted only through its explicit retained-evidence family. Direct SQL
consumers must obey the same check. Fixed
released teaching uses an explicit immutable source; retained historical system
text needed for a unit's evidence belongs in that unit's evidence closure.

The host catalog holds unit placement, routable endpoint metadata, lifecycle
generations/tombstones, administrative operation bindings and shared resource
configuration. It holds no authoritative page, task, transcript or ordinary
publication evidence. The catalog selects a unit before the engine is opened;
the selected unit authenticates the supplied credential before exposing metadata
or accepting an operation. An unknown or unauthorized identity reveals no names.
An unavailable known route is not permission to try another identity or sibling.

Host administration records may retain private cross-unit recovery evidence.
That evidence stays host-private, separate from the content-free routing view;
it is never duplicated into every unit. Developer feedback is a distinct
explicitly disclosed audience, not ordinary memoir content or manager memory.

Use unit-local event/history sequences and receipts. A portable cursor is
qualified by unit (and by a history namespace when needed); equal integers in
two units mean nothing. Conversion may preserve sparse old sequence values or
write an explicit mapping. It never treats an old global integer as a portable ID.
Receipts bind unit, actor, operation key, canonical input digest and exact result.
Administrative host operations have their own explicitly host-owned receipts.

Every copied review/publication retains its own complete authorized evidence
closure. Source identity is provenance, not physical ownership. Deduplication is
local to a unit. A's retained snapshot of B remains in A after B moves or is
deleted; that copy grants no current access to B. Copying B's entire database,
private recovery records or manager work to obtain closure is prohibited.

Local-only work in A must not open B's database, including for name rendering,
checksums, health checks or garbage collection. A failure in B stops only work
requiring B; an actual shared provider/host failure keeps its proper scope.

## 2. Participants, connections and authentication

Keep the standard Memoir MCP client and memoir-local participant credentials
described in [Accounts](../manual/accounts.md). Do not introduce a second
server-level identity platform to implement composition. One configured login
can carry independent backend credentials, at most one participant per memoir;
aliases of the same participant are presentation only. Selecting a unit or
sharing a host grants no rights. A memoir owner is not a server administrator.
Startup checks authenticated memoir and participant identities and refuses
conflicting participants in one configured login. Aliases of the same
participant remain permitted; different connection names cannot bypass the check.

The MCP client login is separate from each backend credential. Its private
configuration contains the approved endpoint/identity-bound connections and
startup selection. An MCP client administrator can change that configuration while
preserving the login token. OAuth remains bound to the login token; backend
permission/revocation checks remain authoritative. This does not allow the token
holder to add accounts or grant itself access. No password/person directory is
added. The self-contained `memoir1.` direct token of the removed server MCP
entry is recognized only when importing a captured legacy client (#1212).

Preserving a login does not preserve an AI context through a changed connection
configuration. Current changes to connection membership, names, endpoints,
credentials or identity pins produce a different context namespace. Use fresh
startup and fresh reading for those changes; do not claim old reading credit.
Startup-selection-only changes are not in that namespace hash and do not by
themselves invalidate an intact context; fresh startup uses the loaded selection.
Before a destructive configuration transition, recover pending effects and
account for unsent/held inputs. A retained token is not proof that its new
configuration is loaded. Activation and verification are separate operations.

At the inspected base, `client-config.ts` and `client-mcp.ts` already support
unchanged MCP client login tokens over controlled configuration reloads. The fictional
test in `mcp-client.test.ts` covers adding/removing a connection, OAuth refresh,
new preparation, removed-member refusal and backend revocation. It does not
establish automatic hot reload, safe migration of pending client effects,
native host acceptance, or completion of all of #698.

Moving a memoir preserves its participant identities and current revocations.
It does not copy an MCP client's unrelated credentials or automatically grant its
login authority at another host. Verify destination identity before forwarding
any credential. Existing signed reading permission remains bounded by the
original entitlement check and current source grants; relocation must not
restart that lifetime. MCP client state and unit backups are separate artifacts.

## 3. Reading, recommendations and edit preparation

Use separate functions/contracts for four different jobs:

| Contract | Required inputs and result |
|---|---|
| Ordinary read | Current authorization, actual context, local canonical ancestors, applicable fixed system/task preparation, then the requested page |
| Advisory navigation | Stable target reference and explanatory prose; no recursive read closure, cycle rejection or credit implied |
| Edit preparation | Ordinary current target/base and canonical preparation plus the applicable companion state on the canonical edit path |
| Evidence consultation | Exact source/version or retained snapshot and its audience; does not create current remote permission or ordinary-page credit |

Canonical parentage stays an acyclic tree inside its scope. Fixed system
dependencies and explicit task obligations remain enforced. Advisory edges can
cycle and can point at unavailable targets. Neither affects an otherwise valid
read or independently valid edit. An advisory link cannot smuggle a companion
from another branch into the local edit path.

The ordinary PageGraph is local. Cross-unit operations go through an explicit
authorized reading adapter, whether the implementation is in-process or remote.
It accepts stable target identity plus authenticated reader/worker authority,
and returns bounded authenticated observations or a scoped refusal. It never
returns another unit's Store or arbitrary SQL capability. Local and remote
adapters run the same permission/preparation tests. Current grants are checked
for new/changed links and for following links. Retained unopened door occurrences
keep the existing independent-edit allowance; the change must not weaken
current candidate validation or silently switch a refused access route.

Historical ordinary reads preserve exact old bodies and the available canonical
ancestry. Former additional requirements are historical advisory context;
missing foreign targets do not withhold the page. Missing required historical
ancestor versions remain an honest limitation, not an invented reconstruction.
Never substitute today's foreign body for an unavailable old version.

## 4. Companion mutation and publication

One optional companion belongs to an ordinary page's stable ID. It has current
text/revision and append-only mutation history, including removal. Absence is a
state that can change, not an excuse to omit a concurrency check. Manager memory
does not acquire a recursive companion mechanism.

Initial engineering limits for fictional acceptance are 2,000 UTF-16 code units
of normalized stored companion text, or 4,000 for the index. Count the complete
text, not prose after stripping metadata. These are ceilings, not targets.
Measure aggregate path delivery and useful policy before release; change the
tuning parameter if evidence warrants it. Do not truncate oversized guidance or
hide its remainder. Long-term reasons and obsolete alternatives belong in
curated private manager memory only when their original audience permits it.

Only a task with manager-authorized policy scope may invent/change editorial
policy. Ordinary memory/report tasks apply policy. A reorganization task may
preserve or enact already authorized policy consequences, not invent policy.
Authorization comes from the recorded task/launch scope, not words in its text.
Companion edits use the existing controlled draft/review/publication transaction;
they are not a public direct-write API or an extra final manager-approval gate.

An edit-preparation fingerprint covers the target/base revision, ordered
canonical path identities and parent relationships, and a revision-or-absence
entry for each path companion. Reading credit belongs to the actual context.
Recompute and compare at draft validation, review and commit. A newly created
ancestor companion invalidates a prior absence observation. Changing a parent
invalidates inherited guidance even when page/companion bodies are unchanged.

Creation binds the intended parent and inherited companion state before
publication. A move or split reviews both old and proposed ancestry and the
guidance consequences for every affected descendant. Actual write targets require
current-page reading and edit preparation. Descendants affected only through
inherited policy appear in the complete or bounded publication review, without
requiring their unchanged bodies to be read. The packet shares repeated guidance
text while retaining each affected page's old and proposed path; all gained/lost
policy and affected scope remain inspectable. Unresolved policy consequences block the affected
publication while independent work can proceed.

The publication candidate binds ordinary drafts/retirements, companion mutations,
old/proposed ancestry, authorizing task scope, current relevant grants and exact
evidence/review observations. Commit rechecks those bindings in one unit-local
transaction. Record enough old/new text and ancestry to reconstruct applicable
guidance later. Reuse existing stage review, bounded inspection and outcome
channels. A handled report that challenges policy still reaches manager intake
once, or its manager parent's existing result; it does not force a new manager
run or make unrelated work await policy reconsideration.

Companions remain inspectable by the ordinary memoir audience. Ordinary readers
do not receive them as preparation. Reader evaluations must therefore judge the
ordinary prose/navigation without using companions to supply missing meaning.

## 5. Placement, movement and deletion

Use distinct states for staged installation, active placement, fenced source,
retired old copy and logical deletion. A placement has a monotonically ordered
generation and a verifiable authority transition. Route updates bind stable
memoir identity, predecessor generation/authority, successor placement and
operation identity. The successor also binds its reserved host placement through
an opaque identity; the endpoint and signing key alone do not bind a directory.
Endpoint/name equality proves no continuity. Accept an exact repeated transition
as already applied without repeating effects. Reject stale, forged or conflicting
attempts to advance state before changing routes.

Retain immutable placement and operation evidence by generation, separately from
the host's current routing head. A small content-free SQLite catalog commits the
activation receipt and current head together. It is distinct from every memoir's
content database and from private shared-provider or developer-feedback storage. A move within one host and a later return to a
previous host obey the same transition. Advance the head only after the exact
successor is installed and verified. An older operation may report its retained
result, but cannot move that head backwards or reinstall its snapshot over later
writes. Missing authority stays held; portable reservation files cannot recreate
it. The catalog contains no snapshot database, participant credential or signing
secret.

For a planned move: stage and verify the destination without serving writes;
fence the source durably; record the authorized handover and verify the final
transferred state; activate the destination under the successor generation;
then retire the old hosting copy. A crash after fencing may cause temporary
unavailability, never two authorized writers. Retrying each phase inspects its
durable evidence. The source retains the complete final signed transition outside
its portable unit before returning it. The destination retains its host/path
reservation outside the unit before admitting the received state. Frozen incoming
artifacts stay separate from the successor's mutable working files. Exact
signing/wire encoding belongs to the lifecycle adapter;
it cannot change the authority, ordering or fencing contract.

Recipient movement evidence is a separately signed, content-free projection.
It binds the predecessor and successor, operation, handover digest and final
commitment. The successor's committed activation receipt completes that notice.
The private unit descriptor and artifact manifest never become recipient
metadata. Historical transition evidence remains useful after another move;
its validity does not establish that the old endpoint is still active.

An explicitly configured recipient starts with an independent placement pin.
Its private route store commits accepted transitions and the new head together.
The complete supplied chain must verify before application; an exact replay is
inert and conflicting history refuses. This routing state belongs to the
configured reader or client host, not a global directory or content Store.
It contains no participant credentials, private placement keys or page data.

New configuration snapshots resolve each known target through that head: its
pinned identity and newest accepted signed address. A reading configuration gives
that address once, so worker connections and issuer routes change it together;
passes name the target memoir and never change with it. Account-client configuration
identity includes placement authority, even when the endpoint stays the same.
Existing contexts, selected paths and pending effects are not migrated in place.
Before each guarded credential-bearing request, a fresh credential-free challenge
proves that the endpoint holds the accepted placement key and is currently admitted.
Normal grants, credential revocation and the original reading-permission lifetime
remain authoritative. The challenge is request-driven, with no idle renewal.

An old-copy retirement cannot declare the continuing identity deleted. Logical
deletion commits a signed terminal statement and a permanent host fence together.
The transaction rechecks the exact active placement and rejects a pending or
completed handover. The terminal is identity-wide: a later reservation or
activation cannot turn its fence into permission for a successor. No second
terminal representation in the content database is needed.

The terminal statement binds the full predecessor route and operation identity.
It contains no page data, scope identifiers, artifact manifests or private keys.
Exact completed replay and private host-root lookup use retained catalog evidence,
even after the whole unit directory is gone. Neither needs the old signing secret.
Logical deletion retains held files; physical disposal remains a separate approved
operation and must account for every key/content copy, including staging files.

Recipients verify deletion against the current route reconstructed from their
initial pin and ordered history. A terminal head cannot become active again.
Previously accepted movement notices replay inertly; conflicting deletion or a
new movement after deletion refuses. Typed terminal state remains attached to the
known connection, so only that target refuses before credential-bearing traffic.
Unrelated configured connections remain usable; no missing-route fallback applies.

Explicit local recipient registration determines which receiving managers need
care. Route reconciliation commits terminal state and a durable delivery obligation
in the same transaction. Delivery records the concern in the selected recipient's
ordinary manager intake under a stable idempotency key, then acknowledges it in the
route store. A crash between those commits retries the same message. A concluded
message is not reopened. No cross-database transaction or global content scan is
needed; both stores retain their own authority.

The concern joins the manager's next normally eligible fixed intake, without
starting inference or changing its cadence. It supports current prose repair
through ordinary scribe work, preserving useful knowledge, history and receiver-owned
evidence. A callback never edits prose, changes grants or adopts remote instructions.
Source deletion waits for neither recipients nor their funding, reachability or
cleanup. An outage or revocation is not deletion.

Notice export/import and manager delivery are explicit private operations at this
source milestone. There is no automatic fetch/push, compulsory global directory,
all-recipient acknowledgment barrier or idle polling. Discovery after abrupt loss
still needs authenticated evidence supplied by a known contact or administrator.

Catalog loss or restoring a backup starts held, not as an implicitly current
writer. Reconcile against verified lifecycle/operation evidence before activation;
a filesystem copy cannot prove that no newer placement exists. Preserve this
limitation explicitly rather than inventing an offline global freshness test.

## 6. Operations, conversion and recovery

Use one small operation record/receipt pattern for installation, access and
configuration changes. Its identity binds command, target unit/host scope,
canonical inputs, expected prior state and output destination. Validate before
binding a new operation key. Reusing a key with changed inputs refuses. Private
credential material may be staged for delivery, never returned in ordinary
history or copied to unrelated units.

Keep observable phases: validated/staged, data committed, output delivered,
configuration installed, activated/verified, retired/superseded as applicable.
The unit transaction is authoritative for memoir effects and revocation; the
host record is authoritative for placement/reservation; the private delivery
record binds exact files and hashes. Neither a file nor a process status alone
proves a data commit. Do not pretend these stores share a transaction.

Creation and import use the same staged-install path. Import into a host already
holding C must resume at the same destination after interrupted delivery.
An old completed retry reports supersession instead of resurrecting a revoked
credential, recreating a removed memoir or overwriting newer configuration.
Operation keys and retirement tombstones survive as long as needed to prevent
that replay; no new automatic retention policy is introduced.

The [one-time v0.3 transition policy](../manual/cutover.md#one-time-v03-to-v04-transition)
requires preservation of main memory, private manager memory, sources and edit
history, with their existing privacy boundaries. Verify that protected content
and its history against an exact stopped snapshot or consistent SQLite backup.
Counts alone do not prove preservation. Unknown ownership of protected material
must be resolved without copying private material into unrelated units.

Other old operational history is best effort when easy. Do not require exhaustive
interpretation of every log, task, session, transport receipt, OAuth store or
runtime artifact merely to admit the protected memories. Record omissions;
never turn missing records into invented success, reading credit or replay
permission. Pending operational metadata matters when needed for protected
knowledge, evidence or privacy, not merely to recreate the workflow. The owning
policy preserves the existing backup and operational-authority boundaries.

The private [converter](v04-conversion.md#install-separately-from-historical-authority)
selects protected memory and evidence instead of reconstructing every historical
worker workflow. Pages, revisions, source content, publication attribution and
canonical history remain exact. Frozen evidence follows its validated receiver;
private manager material never becomes ordinary evidence through shared storage.
Current account restrictions, revocations and supported grants remain validated.
Administrative spent keys retain replay protection where authority survives.

Optional sessions, tasks, drafts, reading credit, logs and runtime state are
excluded with a source-bound omission inventory. No old session becomes usable,
no missing task becomes completed, and no pending input is sent to satisfy
conversion. The installer reuses its existing reservation and transaction;
there is one conversion path, no broader session profile or legacy runtime
activation. Reviewed companion and fixed-teaching mappings remain separate from
physical preservation. The command does not fence source writers or establish
complete installed operation. See the guide for current source-version and
authority limits.

The old database stays protected and untouched. Before new writes, rollback can
restore the old serving placement under the reviewed procedure. After new writes,
hold and preserve both states; restoring the old snapshot alone loses knowledge.
Operational activation needs its concrete rehearsal, backups and approval.

## Foundation acceptance and ownership

The foundation writer owns unit Store/descriptor, local PageGraph, engine creation,
endpoint routing and publication integration. Editorial code owns companion
mutations/preparation using those interfaces. Lifecycle code owns authorized
foreign reading and placement notices. Conversion consumes the chosen schema;
it must not introduce a competing model. The coordinator serializes shared-core
changes and advances one integration branch. Live assignments stay in the
external handoff.

The first integrated slice uses the real command adapter and scripted worker to
create two units, grant ordinary access, contribute, publish and recall in a
fresh context. Add one companion edit and an authorized foreign read. Deny an
unprepared edit, a newly stale companion path, and a cross-unit unauthorized
read. Hold or make B's database inaccessible and prove local A still works
without opening it. This slice is not complete until production paths use the
unit Store; a standalone storage library passing tests is insufficient.

Preservation inventory, adverse lifecycle cases and the repeated-reader rubric
continue alongside this slice. No runtime, migration, model-quality or installed
acceptance result follows merely from agreeing these contracts.
