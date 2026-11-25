# The Memoir Manual — Founding, Trials and Import

Read the shared root first. Open this branch when founding a memoir, arranging a trial or planning import. [Accounts](accounts.md) defines server administration and funding, [Runtime](runtime.md) defines execution and recovery, and [Evidence](evidence.md) defines preservation. This chapter is policy, not a live setup checklist.

## A generic beginning

The administrator is whoever controls the server. Through a private server-side interface, that administrator installs Memoir, creates memoirs and local accounts, configures access and authorized information flows, and supplies execution resources and replenishment rules. Ordinary Memoir tool access and editorial authority do not provide those powers.

An installation may run locally or on a hosted server. The coordinating client connects people's AI hosts to its command API ([Runtime](runtime.md#the-external-contract)). The development assistant may run authorized routine operations. Provider authentication, billing, consequential spending and destructive changes retain their applicable approvals. One instance may host several memoirs with independent indexes, accounts and boundaries. The same permission and preparation rules apply across hosts. Full delegated administration across independent owners remains future work.

Creating a unit establishes a useful generic ordinary index and private editor memory. These need not be tailored to the founder. Optional ordinary-page companions hold current editorial policy; no separate report or writing guidance memoir is founded. Editor tasks care for the unit through direct writing and shared memory, preserving the audiences described in [Evidence](evidence.md#whole-scribe-work-and-its-audience).

Immutable system memory supplies roles, duties and the ability to operate. Its preparation must not depend on editable memory. A new memoir should grow useful knowledge from almost nothing through ordinary source-backed contributions and use. Founding must not require a custom taxonomy, biography or handwritten editor strategy.

The same foundation must support recovery from poor or misleading editable organization. An editor must be able to recognize and repair deterioration using its fixed role and tools. These are central design requirements and future acceptance tests, not verified capabilities. They do not authorize bypassing an unavailable required page.

The first editor task needs the same qualifying condition as later ones ([Editorial Care](editor.md#activation-from-activity)). Founding or funding alone is not a launch trigger. There is no daily interval or single-task restriction; distinct conditions can be claimed concurrently within execution capacity.

Funding configuration must remain adaptable to providers and billing models. The controlled internal harness uses Pi as an upstream library and the provider resources selected for the installation. No entitlement, quota conversion or paid-run authorization follows from this intention. Concrete setup must establish which resource funds which work. Each memoir keeps its own budget for all Memoir work, even when several use one subscription. External inference remains the host’s responsibility. No bridge accounting mapping or usage enforcement is required; internal saving and maintenance still use the memoir’s budget.

Useful timezone information should be explicit; the existing starter can default to the host zone and identify UTC timestamps. [Native unit setup](../docs/unit-setup.md) creates one ordinary/editor unit with separate credential delivery. The old shared-instance initialization, creation and trial-provisioning commands are retired. Historical creation receipts remain transition evidence, without granting creation or replay authority; [legacy inspection](../docs/local-setup.md) retains the preservation route. Installed administration remains limited as [Accounts](accounts.md#current-limits) describes.

## Learning through trials

A trial needs an explicit scope identifying its participants, content, execution resources and permitted operations. Shared trials contain deliberately selected material; personal memory does not become shared merely because people use the same server. Testing does not itself authorize deployment, private-data sharing or paid execution.

For a team trial, give each participant a separate credential. Choose one owner for a shared memoir and give other participants the access their work requires. A participant can also maintain a separate personal memoir. Each contribution selects its destination and audience. Server administration requires trust because administrators can inspect stored data.

Problems reach two destinations. Problems with a memoir's content, history or organization go to that memoir's report route and keep its audience. Feedback about tools, setup and instructions goes to the development team as feedback items, shared regardless of which account produced it and identified to them by that account and memoir; the AI is told this and makes each problem self-contained for developers who cannot read that memoir: the exact call and what Memoir returned, with placeholders for private names and content. This feedback route belongs to trusted trials and dogfood use; the official release does not ship it ([Teaching and Testing](document-craft.md#designing-teaching-and-testing-behavior)). The configured processor automatically forwards newly submitted, purpose-written software feedback to private GitHub intake. Human triage assesses meaning, duplicates, priority and follow-on work. A stable intake marker identifies submissions even when the sender cannot apply labels. Server errors do not generate feedback automatically. Private pages, sources, conversations and logs are never attached automatically.

The native v0.4 trial can collect feedback for direct development inspection
without GitHub forwarding. Explicit reader and processor enrollment retains
purpose-written reports in the selected private host store, outside portable
memoirs. A developer follows the inspector's cursor to review new reports and
choose work. Reports do not automatically wake a developer or start fixes.
Fresh outside contexts receive the trial instructions; preexisting internal
tasks keep their original participation. No private page, transcript or editor
deliberation is automatically copied into this channel.

Submission retains feedback and its delivery record together. A send receipt establishes local retention, not GitHub delivery. Native intake leaves delivery records unforwarded; retained legacy forwarding follows the contract below. Older feedback is not backfilled. Delivery must preserve uncertain effects: a lost create response cannot justify another create merely because a search found nothing. A supported database restore holds activation and marks retained undelivered feedback uncertain before release. For example, an issue may exist even when the restored snapshot shows no attempt. Exact existing issues can be reconciled; missing matches leave uncertainty visible. After investigation, a private operator may authorize a named retry with a recorded duplicate-risk acknowledgment. Repository changes cannot redirect attempted submissions.

*Why: a participant's submitted report should reach the developers without another AI inspecting each server, while a lost acknowledgment must not cause duplicate issues.*

#### Dogfood mode

The early single-user development trial accepted interruption of in-flight internal tasks during updates. That choice applied to the trial. Operators of other installations must follow the documented recovery and preservation guarantees. Outside contexts retain their reading and unsent items across ordinary restarts.

*Why: an update that takes three-quarters of an hour of ceremony to protect work the owner is willing to lose blocks the testing that would make Memoir reliable.*

Reusable scenario-testing machinery is part of the first build alongside ordinary tests. It must make isolated test memories, evolving-memory scenarios and result assessment easy to reuse. Optional test mode should retain instructions, exposed conversations and tools, changes, replies, failures and development feedback. Feedback for developers remains separate from ordinary owner replies; normal memory reports and serious alarms still exercise their ordinary routes. The owner need not become a supervising test AI to use the product.

Known limits should be explicit without demanding perfection before learning from use. Passing protocol checks can coexist with semantic drift. A preserving split does not prove every reorganization sound. Hooks and stored transcripts do not prove every context/recovery guarantee. Assess actual outcomes and retained evidence rather than treating a clean receipt as broad reliability.

The owner operates their personal assistant conversation. Development assistants inspect, explain and test controlled recovery; they do not take over the conversation merely to test it. Code on disk and code loaded by resident processes are different states.

Operators moving from another memory system choose what to import and when to switch. Preserve valuable knowledge and its evidence, and verify the new installation before retiring the old one.

SQLite is the intended authority for pages and durable records. Keep Markdown representation, readable copies identifying their included revision, and a complete export path for memory, history and evidence. Exports respect each audience, including private editor memory; exported files are not live edit inputs. [Evidence](evidence.md#i4-memory-evidence-and-operational-records) owns that contract.

#### Versions and updates

Merged work that passes its checks is installed, not left as source. A fix the running service has not loaded does not help the owner, who otherwise rediscovers fixed failures. Routine update and restart reliability is the first engineering priority.

Routine deployment installs one tested release of the reader and internal processor on every server instance its configuration lists, one instance at a time, and of the developers' feedback inspection command, which reads exactly one configured instance. For each instance it checks the reported releases, copies and restore-checks that instance's new backup, and verifies observations through accounts the deployment configuration lists for that instance; the first failure stops before the next instance and reports which release each instance runs. Nothing selected by the release stays bound to older code. A Memoir MCP client on the same server follows the release once every instance runs it, but only when its own code changed: the modules it loads, the files they read and its packages. An unchanged MCP client keeps running its release to avoid unnecessary interruption. A restarted MCP client preserves intact outside contexts in its private state and must answer on the new release before the deployment succeeds; otherwise it goes back to the release it ran. Independent-server installation belongs to core development; maintained guidance should let an AI complete setup without patching core code. Optional host hooks, apps and the personal menu keep separate installation lifecycles. Updating a server does not itself rewrite a host's connection configuration.

The [native Linux release job](../docs/deploy.md#release-installed-native-linux-units)
advances existing same-schema units one at a time. It verifies a routine
backup before stopping a unit and checks the current serving process through
a signed-in account before advancing the next unit. A committed teaching
update is recovered forward using its exact source and retained evidence.
The job reuses existing backup timers, and a changed hosted MCP client must
serve an authenticated read in its existing outside context. First service
registration, timer setup and general restoration have separate procedures.
The older shared-instance release profiles retain their own procedures.
After staging, a supported instance or MCP client deployment operation continues if its SSH
connection closes. It retains private output and exit status, and keeps the
deployment lock until the operation ends. For example, closing a laptop during
Workshop's update does not abort the server at its next progress message.
The overall deployment remains incomplete until backup copies and account
verification finish. Existing update refusals and recovery holds still apply;
losing the connection never authorizes an automatic database restore.

*Why: finishing the server operation must not depend on delivering progress to
the administrator's terminal.*

Independent installations automatically check published upstream version metadata
and tell the memoir owner's AI during its next ordinary interaction when a new
major/minor series is available or roughly five to ten patch increments have
accumulated. Notices identify installed and available versions and maintained
manual or AI-assisted update guidance. Avoid repeated notices for the same
eligible version; a subsequent patch notice waits for another such interval.
There is no automatic installation, forced update, old-version lockout or
separate active notification. Owner notices grant no administrative or spending
powers. For example, Workshop’s owner can learn that v0.3.0 is
available while v0.2.17 continues serving its memory.

For an older shared-instance release, an independent administrator can apply a
reviewed published patch through the legacy Linux/systemd command without
publishing a release. It does not install this native candidate. It checks the installed service profile before
stopping, keeps the previous code, and verifies its backup with that code before
new services accept writes. A hold or ambiguous installation needs review;
updating never clears it. For example, Workshop can move from v0.3.17 to v0.3.18
while preserving its private configuration and existing account credentials.
macOS service updates and changes between version series keep their documented
manual procedures. [The independent update guide](../docs/server-update.md)
defines the supported profile and recovery evidence.

*Why: consuming a published release must not require the publisher's infrastructure
or permission to create releases.*

*Why: owners should learn about useful updates without attention on every patch
or surrendering control of installation.*

Checks use bounded metadata requests with the operator's own existing private
GitHub access during the private pilot, verified under the checker's actual
execution identity. They transmit no memoir content or transcripts. Persist
attempts and notification state per installation, keep idle work near zero and
let ordinary reading and intake continue when upstream metadata is unavailable.
Unknown or stale metadata must not be represented as up to date. The
[availability guide](../docs/update-availability.md) defines the current daily,
activity-triggered implementation and its limits. Published Git tags suffice;
GitHub Release objects are not required. This availability notice is separate
from an already-running context's changed-installed-teaching notice.

Compatible teaching changes apply through the ordinary update path; storage-schema changes retain their backup and verification requirements. Stored memory is under routine backup. Each deploy, and a daily backup on days with writes, copies the database. The server keeps a short rotation whose newest copy is ready for immediate rollback. A longer rotation is kept off the server, where a restore drill checks each routine copy as it arrives. Memory written since the last backup, at most about a day, is in none yet. Beyond those rotations, every safety copy of stored memory is a held backup whose expiry the project owner chooses when approving the operation that needs it; no other copy of stored memory is kept, so none outlives that decision ([deployment guide](../docs/deploy.md#backups-and-rollback)). Dogfood updates may disrupt internal work. Outside contexts' reading and unsent items remain stored, but a network response can be lost. A host retries only after inspecting uncertain contribution effects. There is no legacy signed-protocol compatibility obligation. Old client sessions must cut over before retiring their installed dependencies.

A private [native routine backup](../docs/unit-routine-backup.md) command copies
one selected unit database through SQLite's online backup interface. Cooperative
WAL readers and writers can continue. The dedicated private destination binds
the selected path, full descriptor and short rotation. It keeps the newest three
completed copies by default. Held evidence belongs outside that routine directory;
unknown files, holds and incomplete output refuse further work without cleanup.
A failed invocation can leave completed or partial output for investigation.

The command checks the new closed copy against native data and this release's
schema before publishing its checksum manifest. Completed retained copies stay
unopened by SQLite. A conservative main/WAL timestamp and file-identity check
can skip another source snapshot; the reported backup time stays the earlier
snapshot's beginning. For example, a Workshop write during copying can cause an
extra later copy, rather than being hidden by the first copy's completion time.

These copies include ordinary and private editor data, sources and edit history.
They exclude the descriptor, catalog, runtime conversations, client/provider state
and outside configuration.
They neither prove current placement nor authorize restoration or activation.
They are not the post-hold snapshots accepted by exact snapshot restore. Scheduling,
off-server copies and installed operation remain separate acceptance gates.

An administrator can update one admitted unit's fixed teaching while its reader,
processor and other writers are stopped. The explicit unit selector requires
current placement and the same storage schema, independently of the old teaching
fingerprint. Existing holds and active incidents remain restrictive. The command
uses the routine teaching planner and task-settlement rules; it creates no
provider, service or restoration authority.

For an independent native v0.4 installation, a compatible same-schema patch
can advance directly from the installed release, including when intermediate
patches were skipped. The administrator checks transition requirements against
the installed release before stopping services. The same memoir, access, settings
and client state follow the update. The [independent installation guide](../docs/install.md)
describes that operator path. A storage-schema change requires its own reviewed
transition and checks.

A consistent database-only backup precedes the update. Teaching, task settlement
and a minimal unit update record commit together; failure keeps the backup and
rolls back that transaction. Prior teaching revisions and events remain immutable.
The unit record keeps fingerprints, changed system-page identities and the backup
hash. Private task identities, process-owner testimony and host paths remain in
the private operator result, outside that portable record.

For example, Workshop can install revised fixed guidance while keeping its
ordinary memory, private editor evidence and outside contexts. Research's
separate database need not open. Workshop's snapshot excludes host placement
and runtime files, so it cannot alone authorize restoration of a writer.
The [local update guide](../docs/local-update.md) states its exact coverage and
remaining restore limits.

*Why: updating a unit should use its own content and current authority without
turning historical files or private operator diagnostics into new permissions.*

The legacy shared-instance teaching-update mutation is retired; raw legacy
backup and schema interpretation keep their separate preservation purposes.

The native backed-up teaching update may reconcile an older system page already marked
retired when its unchanged final teaching revision lacks that state. The page
must be absent from the new release, with valid system history and no retirement
record or earlier retirement transition. Append an observation of its retired state now, preserving
the current page and every old record. Unknown original retirement time and reason
stay unknown. Missing or conflicting history refuses; ordinary memoir pages are
outside this repair. Reconciliation and the update receipt commit together.

*Why: history must explain the current state without manufacturing an earlier
event or accepting unexplained historical differences.*

Version 0 carries no backward-compatibility guarantee, even within one minor
series ([Governance](governance.md#deliberate-and-lean-engineering)). Compatible
patches may be installed independently. An incompatible change requires a
deliberate transition of affected installations, preserving wanted memory and
active access; a version number or different instruction text alone does not
establish compatibility.

The completed 0.2 cutover retained page history, cited sources, dated reminders, accounts, credentials, memoirs, grants, budgets and processing resources. It dropped other operational records, including transcripts, messages, tasks, events and usage history. That was a version-specific exception, not permission for later updates to discard records; the archived migration procedure preserves its scope. Before each version, real-AI scenarios run in a fictional memoir ([Teaching and Testing](document-craft.md#designing-teaching-and-testing-behavior)). Database transactions and readable copies do not replace backups or verified recovery.

## One-time v0.3 to v0.4 transition

This development transition favors a simple, reliable import over exhaustive historical fidelity. Preserve current main-memory pages, private editor memory and their source-backed meaning under the original audiences. Import historical records where they map simply and reliably to the new system. When changed scribes, reports or other concepts make history difficult to import, omit those records and state the loss clearly. Do not build elaborate conversion machinery or retain obsolete runtime concepts merely to carry every old record forward.

For example, Workshop's current pages and their straightforward source records may transfer while old report tasks do not. The transition plan identifies that omission instead of reconstructing a fictional v0.4 task history. Imported content keeps its original audience and evidential meaning; missing history is never fabricated or presented as complete.

This is a version-specific transition policy, not a change to normal v0.4 preservation and recovery. The original installation and held backups remain protected. An actual cutover still needs separate authorization and a reviewed plan for current access, pending input, writer fencing and rollback. It need not reproduce every old session, login or operational receipt. An omitted record cannot grant replay or access authority.

Existing conversion tools are components to reuse when they help, not a required framework or an exhaustive release checklist. Prefer a clear operator/agent process for the small number of planned transitions. Current source-level capabilities and restrictions remain in [Current limits](#current-limits) and the [conversion guide](../docs/v04-conversion.md); they do not establish an approved live cutover.

## Reversible experiments and snapshots

A fictional experiment identifies its initial memory, code, teaching, sources and inputs, then retains actual outputs and failures. Restoring a fixture does not authorize erasing real evidence. A claim of reversibility must name what was copied and verified.

Snapshot and restoration claims must name the files included, their exclusions,
the compatible code and the checks performed. The current [local backup package](../docs/local-backup.md)
contains the database and selected private administration files; it excludes
runtime, processing, provider and outside files. Its restore creates a new
destination held for host review, rather than replacing the original installation.
Unit handover separately checks its supported unit-owned file inventory. Neither
route establishes complete preservation of an arbitrary used installation.

A private experimental [named-root capture command](../docs/installation-capture.md) may retain all declared files and reconstruct an
inert quarantine container for inspection. That demonstrates retained bytes and
consistent database snapshots, not a serving restoration, current placement
authority or rollback after new writes. Safe capture still requires exclusion of
concurrent writers; an operator's stopped-process assertion is not a global fence.

The fictional admission diagnostic checks a selected database from that capture
against the converter without installing it. Rechecking keeps the same captured
bytes and reviewed mapping, even when the original paths are unavailable.
For example, Workshop's database may pass while its client output and login
files still need separate ownership review. A file category is a review lead;
it grants no destination authority or permission to discard the file.

A snapshot is not an automatic backup service or a complete future multi-memoir migration protocol. Preserve pages, source records and the work history promised by the operation; the [one-time v0.3 transition](#one-time-v03-to-v04-transition) has its narrower preservation scope. Disposable state must not become the only copy of protected evidence.

## Transfer an existing memoir

A private administrative transfer preserves one unit’s ordinary pages, companions,
private editor memory, history, evidence and supporting records under their
distinct audiences. Retired guidance remains evidence, not an active memoir.
Ordinary account exports keep their existing audience boundary and are not
transfer packages.

*Why: moving knowledge without its evidence or learned care would leave an
incomplete memoir; including other memoirs would cross their information boundaries.*

For example, Workshop can move to a new local installation while Research stays
hosted. Workshop's private management history travels with Workshop. Research's
live pages and credentials do not. A Research page already retained in a Workshop
review remains historical evidence, not a live replacement for Research.

#### Legacy export and import

The old shared-instance per-memoir export/import runtime is retired. Its private
four-memory packages and receipts remain historical evidence, not current native
writer, credential-replacement or replay authority. Preserve their exact stored
content, source attribution, allowlists, revocations and private audiences. Stored
foreign references keep their stable page and memoir identities even when readable
names change. For example, a retained Workshop reference still identifies Research
after Research is renamed. Its label grants no access. An old foreign snapshot or
reading ledger supplies no current source access or fresh preparation.

*Why: an operator needs the referenced memoir's identity before arranging its new
connection; a name can change or be ambiguous.*

Current unit [movement](../docs/unit-move.md) uses explicit reservation, source
fencing, staging and activation under current host authority. It preserves stable
identity and current credentials within its supported artifact boundary; movement
still requires terminal work. [Exact held-snapshot restore](../docs/unit-restore.md)
uses its separate same-host/path/generation contract, including only the selected
narrow ordinary closed-handoff exception. Neither route is a generic old-package
importer or a completed installed operator journey. Provider resources and network
endpoints have their own configuration and authority. Historical accounting supplies no new funds.
Private destination-initiated movement may carry a closed worker's permanent
direct signed-reading history after its task settles and its authorization
expires. Its private holder stays at the generation that issued it. Later
movement verifies inherited history against the signed incoming snapshot.
An administrator may select one source unit and request for an existing
service identity without changing its login or file access.


*Why: a successful copy does not prevent an unfenced source from accepting
divergent writes. Memoir authority, hosting location and provider resources have
separate lifetimes.*

Wanted legacy knowledge follows a separately reviewed import plan. Reuse the
SQLite converter where it fits, with historical omissions governed by the
[simple transition policy above](#one-time-v03-to-v04-transition). A copied package or database cannot
reconstruct current writer authority or permit discarding the original and held
backups. [The transfer/removal guide](../docs/memoir-transfer.md) retains the actual
raw legacy removal procedure, distinct from native movement and logical deletion.

*Why: preserving knowledge and its evidence does not require keeping an obsolete
runtime or turning historical custody into new authority.*

## Salvage from a predecessor only when authorized

A fresh trial does not automatically import a predecessor graph. Later source-backed salvage is an ordinary authorized assignment that saves what it decides to keep; bulk loading of old files is not saving. Its scope, timing and cutover criterion require a concrete plan. The goal is useful retained understanding, not preserving the old file layout or every obsolete interface.

Facts, guidance and history belong where future authorized readers need them. Old skill files are source material, not a mandatory new taxonomy. Requirements and doors preserve useful connections within actual permissions. Personal and shared information must not be mixed by assuming that a common host or operator grants disclosure.

Images, recordings and PDFs remain outside the page graph; memory records their useful meaning and location. Identify each excerpt's original and mark missing provenance. An AI-authored note does not become an owner's statement merely because an old commit retained it. Missing sources justify neither invention nor erasing useful supported knowledge.

An expressly authorized founding port may use a rare justified hand commit while conflicting writers are stopped, with explainable provenance. Ordinary subsequent integration goes through sources, batches and scribes. Imports obey preparation, source fidelity, memoir boundaries and write safety.

Installation and version checks are documented in the [deployment guide](../docs/deploy.md). This chapter defines product policy; personal work selection and development coordination are maintained outside the repository.

## Current limits

- The one-way importer preserves current ordinary and private editor pages and
  exact sources. A reviewed history choice either preserves validated revisions
  and retirements or starts from a current-state baseline when old history does
  not map reliably. The baseline omits prior revisions, retirements and
  retired-only memory. Those omissions are explicit in history and exports;
  there is no automatic fallback after a failed preservation check.
  It validates current canonical parentage and citation audiences without
  reconstructing old publication or worker execution. The SQLite profile keeps
  historical submitter attribution, distinct from original authorship and current
  access authority.

  A separate account profile imports complete ordinary and private editor current
  pages with exact cited source content and public descriptions. Unchanged revisions and complete-payload
  digests bracket source retrieval. Hidden source attribution remains unknown;
  uncited sources, prior history and work are omitted, with unknown counts.
  History and exports identify these limits. This is a coherent current-page
  interval, not an attestation of operational holds, grants or the full instance.

  Old publication packets, worker records, administrative receipts, credentials,
  funds, grants and fixed teaching are omitted. History and exports identify the
  missing publication details. Retired guidance is omitted only under an explicit
  reviewed disposition accounting for useful current policy in companions or
  editor memory. The protected source snapshot remains intact.

  The operator's mapping establishes a new owner through the native installer.
  Old secrets fail; the new unit starts with zero funds and its native internal
  grant. Further access and funding are separate current administrative actions.
  For example, Workshop keeps the supplier's current qualified statement and
  exact source. Compatible earlier page versions can be retained. A reviewed
  baseline leaves incompatible earlier versions only in the protected original,
  without making a former scribe account a current reader.

  A reviewed snapshot checksum, mapping and selected fresh teaching bind the
  recoverable installation. Retry preserves later edits, funding and revocation.
  In the SQLite profile, known source holds and active selected-memory restrictions refuse import;
  external hold files remain outside the snapshot's visibility. No source writer
  is fenced and no service or provider is started.

  The account profile preserves reviewed optional connected references through
  existing inert aliases. Exact target metadata supplies their identities;
  no access records are copied. For example, Workshop's existing door to Company's
  forecast stays bound to that page while opening it remains unavailable.
  External canonical references and links into omitted guidance still require
  further reviewed mapping. Neither profile restores old access or silently
  removes references. Broad version coverage, scale and live cutover remain unverified.
  The [import guide](../docs/v04-conversion.md) states the exact input, omissions
  and private command. `conversionReady` remains false.

- The independent update command retains the documented legacy Linux/systemd
  profile and nondecreasing patches in one version series. Native packages refuse
  before service or data changes; this is not a native deployment route. Its fictional acceptance does
  not establish another operator's installed service, authentication or off-server
  backup setup. macOS still uses its manual update route.

- System retirement reconciliation has native update and retained historical
  storage checks. Earlier legacy update/transfer stories are component history,
  not currently runnable administration. It recognizes only exact retained page/history agreement
  with a final system-update revision and no retirement record or prior transition; other
  discrepancies require investigation. Installed acceptance remains separate.

- Submitted-feedback dispatch, exact reconciliation and supported restore handling
  have fictional source tests. Private GitHub authentication under the actual
  processor identity and installed delivery still need operational verification.
  Raw filesystem rollback cannot be detected from its own reverted database.

- Multi-instance and MCP client deployment have fictional end-to-end coverage
  only.

- Upstream availability notices have fictional source acceptance only. Private
  GitHub access under each actual service identity and installed pilot delivery
  still need operational verification.
- Legacy per-memoir export/import, shared-instance creation and old recovery
  mutation commands are retired. Raw backup/removal and required historical
  conversion/receipt interpretation remain separate. Native private recovery
  exposes inspection and reviewed healthy-root task stop only; it provides no
  general continuation, ownership-clearance, failure-settlement, structural-repair
  or availability-release command. Existing evidence and hold policy remain.
