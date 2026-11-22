# v0.4 ownership inventory

Source inventory at `af668edc56183c67a9be5a41c38fac7499872d5c`, independently reviewed against the selected v0.4 design. Read with [the implementation contracts](v04-contracts.md). This is source analysis, not a completed converter, runtime isolation test, live-state check or model-quality result. Existing Manual/source differences are mapped in [the Manual reconciliation guide](v04-manual-map.md). Source line references below refer to that baseline.

## Finding

The proposed per-unit SQLite database is a sound simplification, provided the boundary is enforced at producers and service construction, rather than implemented by a Store that finds sibling databases. Keep the existing record/content primitives. Physical splitting alone does not establish the intended ownership: snapshots, receipts, contexts, private administrator recovery, and files outside the content database are the concrete exceptions.

### Five whys: why routine detach/removal needs so much cross-memoir reasoning

1. Removal must scan and classify unrelated records, receipts and runtime files before deleting one memoir. `selectMemoirRemoval` iterates every record (removal-selection.ts:119), event and receipt, and validates a closed list of retained shapes.
2. Selected-row ownership does not identify all retained dependencies or disclosure boundaries. Shared review snapshots may be held by another memoir; host/client records may contain several memoirs; effect receipts have no memoir column.
3. The shared Store combines content, live authorization, context coordination, replay evidence and host operations. Producers use a memoir ID variously for origin, receiving owner, selected account or system/empty host scope. A single uniform interpretation is not true of the current schema.
4. Runtime consumers rely on those cohosted lookups and shared transactions. `Branch.page/listed`, transitive `readingReach`, shared external reading groups and the failure-review event head cross unit boundaries. The fixed ordinary/manager/guidance/writing unit is reconstructed repeatedly rather than being a first-class installation boundary.
5. Unit ownership and authority were not explicit contracts at the storage/service boundary. Later independent lifecycle operations therefore reconstruct them from historical payloads. More shape-specific removal cases would treat a symptom; giving every new producer one declared unit/host owner and access audience removes the cause.

This explains source coupling. It does not prove every prior removal failure had this cause, or that separate databases alone solve process/provider failures. Prior failed actor trajectories were not supplied in this bounded source review; no specific historical incident is relabeled a reproduced finding.

## Storage-table inventory

All tables created by `Store` (store.ts:76–124, 262–270):

| Existing table | v0.4 destination and preservation contract |
|---|---|
| `records` | Classify each kind below, validate owner and audience, then place unit-owned records in that unit. Original logical payloads remain exact archives when the active representation changes. |
| `history_order` | Unit-local order. Preserve revision identity, order and publication grouping. A legacy sequence is a provenance coordinate, not a portable identifier. System history read by a unit remains reconstructable without another unit. |
| `events` | Unit-owned for that unit's actor/work evidence; host-owned for genuine host/admin/developer events. Preserve `audience`, actor, subject, timestamp, payload and original sequence provenance. Do not infer audience solely from memoir membership. |
| `receipts` | Unit operations beside their authoritative effects; host installation/configuration operations in explicit host operation storage. Migrate known actor families with semantic input/output validation. Preserve spent keys and replay outcomes; unknown actor/shape stops promotion. |
| `credits` | Context/session-scoped delivery state in selected unit; migration to fresh contexts does not carry active authority. Keep historical delivery evidence. Existing `session` values can include suffix scopes, so a bare foreign key assumption is wrong. |
| `content` | Copy the transitive content-address closure of retained unit records/events/receipts into each receiving unit. Dedup inside the unit only. Verify decoded text and hashes. Hash equality does not authorize a new reader. |
| `content_pack` | Storage encoding only; unpack/repack reachable texts as needed. Do not copy whole packs just because one selected text is packed there, which would carry unrelated content. |
| `config` | Classify each key: local usage/history, unit holds, host maintenance/restore records and derived maintenance markers. Do not copy all keys into every unit. Unknown keys stop conversion. |
| `sqlite_sequence` | SQLite's `history_order` allocation state, not an application data authority. Derive a safe local next value while preserving the legacy cursor mapping. |

Store has no database-level unit field/check and public `db` allows direct SQL. Constructor, `get`, `list`, `rows`, `put`, `event` and `effect` must be bound to the unit before serving commands. Generic `get(id)` cannot silently search other units. A host Store and a unit Store must not be interchangeable merely because both implement the same methods.

## Complete known record-kind map at this baseline

The closed baseline in `removal-selection.ts:14–23` contains **101 record kinds**. The groups below partition that set exactly. This is a classification inventory, not a claim that every legacy payload variant already has a converter. New/dynamic kinds or unknown payload variants remain explicit blockers.

### U1: unit content, identity and original audiences (12)

`memoir`, `page`, `revision`, `retirement`, `budget`, `account`, `credential`, `session`, `session_credential`, `source`, `transfer-origin`, `transfer-receipt`.

Ordinary and private manager scopes belong to one unit but retain distinct audiences. Old report/writing guidance is archived under its original public audience; approved current prescriptions become companions, without overwriting that history. System-memoir rows are a fixed-teaching exception, not another ordinary unit. Current fixed teaching may be a release-owned corpus; exact old system versions actually present in retained work stay reconstructable inside its evidence closure.

Accounts remain unit-local and credential hashes/revocations must not be reactivated by conversion. Historical session identities and transcripts are preserved even when cutover requires fresh external contexts. Transfer receipts are exact historical receipts, not active replay permission on a new host. A transfer-origin record contains external grants and therefore needs validation before becoming live route configuration.

### U2: unit work, publication and maintenance records (33)

`task`, `runner`, `model-input`, `usage`, `stop`, `task-stop`, `failure`, `failure-settlement`, `failure-reply-settlement`, `host-repair`, `freeze`, `batch`, `held`, `unsent_items`, `message`, `child-result`, `automatic-result`, `draft`, `draft-base`, `draft-credit`, `draft-edits`, `retire-draft`, `reparented`, `review`, `publication`, `reorganization`, `stage-delivery`, `verdict`, `manager-state`, `manager-cycle`, `manager-recovery`, `scribe-launch`, `report-dispatch`.

Manager cycle and state records keep a manager-private classification even though their memoir field names the ordinary unit. This inventory label does not replace installed inspection checks or make ordinary scribe work private.

Keep task/session/runner lineage and the assigned-memory audience. A private manager task stays private, while its complete outward child assignment and the child scribe's work are in that child's audience. `model-input` is a chained exact-evidence encoding with unit/actor/task/run/session in its identity; retain every referenced node, not only the last model request. Unsent external items and held batches remain private; they are not published merely by moving to an independent database. Active or stranded work is a cutover disposition problem, never safe-to-drop metadata.

### U3: unit automatic-care/activity records (8)

`maintenance`, `dated-tag`, `dated-review`, `alignment-state`, `alignment-batch`, `alignment-delivered`, `read-day`, `page-day`.

Preserve managerial scheduling cutoffs, selected intake, handled outcomes, budget basis and dated-review obligations. Some counters are derived, but the current implementation consumes them to decide work; a rebuild/retirement needs a specified equivalent, not an informal cache label. `alignment-changes` and `alignment-candidates` are classified separately below because current producer inspection found no active row constructor for them.

### U4: unit reading and cross-unit observations (24)

`source-passage`, `source-credit`, `inspection-credit`, `read-version`, `history-read`, `read-links`, `grant`, `reading-binding`, `reading-reservation`, `foreign-reference`, `foreign-door-alias`, `foreign-door-observed`, `foreign-observed`, `foreign-read`, `foreign-validation`, `worker-remote-preparation`, `worker-remote`, `worker-read-authority`, `worker-reading-route`, `worker-reading-origin`, `worker-reading-pin`, `remote-read-credential`, `remote-reader`, `delegated-read-grant`.

The receiving worker owns its observed evidence and remote context mapping; the source owns its incoming reader authorization and grants. A row containing a foreign ID is not foreign-owned by that fact. Move preserves stable references; routes and available authority are separate. Old active observations/reading credit cannot be promoted as fresh-context credit. Retained evidence remains under its receiving audience after source revocation/deletion. A scoped source-side reader credential never grants a receiving worker participation or manager authority.

In the closed drained conversion profile, source inspection and passage rows
follow their actual context's unit and role audience. Historical `history-read`
credits need an explicit exception to target-scope selection: their `memoir`
names the inspected page's scope, including shared system or old guidance, while
the actor session owns the observation. Exact technical credit rows retire into
that receiving unit's private provenance; they are not copied through teaching
or public archives. Original public scribe history-delivery events remain
inspectable. This disposition preserves evidence without granting fresh reading
or including another unit's context metadata.

Publication-selected passage metadata belongs to the review and its publishing
unit. It preserves the original reviewing context's source/version/range receipts,
including when a later structural context publishes that review. Content-version
selectors expand only over the original context's receipts existing at review
creation. Neither that retained selection nor complete passage coverage supplies
fresh-context or full-source reading credit.

Publication inspection credits belong to the actual inspecting context, including
when several structural contexts inspect one retained review. Their exact version,
ranges and completion remain historical records under the inspecting role's
original audience. Public scribe part-delivery events preserve their memoir
audience. A preparation receipt is not a
complete delivery; only the original context's actual coverage can explain its
later draft credit, text omission or publication. None becomes fresh authority.

### E: evidence closure with nontrivial origin/owner split (2)

`review-snapshot`, `review-snapshot-page`.

`storeSnapshot` writes a page row using `p.memoir` (its origin), and reuses it by content hash; a list row takes the first caller's memoir and is reused by its hash (review-snapshots.ts:22–34). Neither row's memoir reliably identifies all receiving owners. Start from each unit's actual review/publication references and copy the complete frozen closure. Keep origin in frozen Page payloads, but do not require the original memoir to exist locally. Do not import all foreign current pages or grant access to a foreign private scope. Existing `memoir-transfer.ts:snapshotClosure` is a useful primitive; its current complete archive format is not the final storage contract.

### H: genuine host/client or developer records (9)

`context-id`, `external-reading-group`, `dogfood-session`, `dogfood-context`, `developer-feedback`, `feedback-delivery`, `resource`, `ownership-recovery`, `teaching-update`.

Host context coordination and developer feedback are not content-catalog responsibilities. If needed, place them in distinct private host/client state, not an ordinary unit and not an omnibus public catalog. Developer feedback has an explicitly separate audience (`test-feedback.ts:34–47`); keep its deliberate disclosures and delivery receipts in that domain. Unit events that record a scribe's own feedback remain under their original work audience. Shared provider `resource` state can legitimately affect many units and belongs to configured host resources, not arbitrary one-unit ownership. `ownership-recovery`/`teaching-update` may contain instance-wide private testimony and must not be copied into every unit's readable history. Preserve exact host archive and local safe status references where genuinely required.

### M: explicit scope depends on producer (8)

`effect-tombstone`, `memoir-removal`, `incident`, `availability-recovery`, `delegated-binding`, `delegated-proof`, `handle`, `accounting-cutover`.

- Tombstones belong to the same authority/operation namespace as the retired receipt; deletion must not make a spent create key reusable.
- A counts-only final removal receipt survives at the host when its content unit is gone.
- Unit incidents and exact one-unit private recovery belong with that unit; host/emergency/mixed incidents and repair testimony stay host-private. `availability-recovery.ts:66–85` already distinguishes these, and transfer refuses global recovery dependencies rather than leaking them (`memoir-transfer.ts:351–356`). A v0.4 contract must replace this refusal with a deliberate preserved host archive plus safe unit-local recovery fact, or expressly retain a migration blocker. Do not silently drop evidence.
- A delegated binding is authority/context state attributable to its issuer; source proof anti-replay state can be unit-scoped only after the target/authority boundary is selected and verified. It currently uses empty memoir scope, so blindly assigning it is unsafe.
- Handles name records and hashes; current handles have empty memoir scope. Unit handles should be namespaced by stable unit identity on cross-unit use. A historical hash may occur in more than one unit legitimately, and a short handle is not a globally unique portable record identity.
- `accounting-cutover` is tagged with one budget pool but `dollar-cutover.ts:58` embeds the complete `preview.processing` host configuration, potentially naming other enrolled units and provider paths. Preserve the exact mixed original host-private and carry only the validated per-unit accounting fact into the unit. The pool tag is insufficient proof of payload ownership or audience.

### C: client output recovery with mixed payloads (2)

`client-call`, `client-pending`.

Current producer ownership is the authenticating account's memoir while `contentMemoirs` can include several supplied identities and the packet may include their notices/teaching (command-api.ts:161–180). Preserve complete uncertain outcomes and do not replay an effect under another unit. New unit endpoint output can remain unit-owned; multi-unit aggregate client recovery belongs in the client's private state, with backend request identities. Legacy mixed results require an explicit private archival/retirement disposition after delivery state is checked, not copying to all included memoirs.

### L: known historical-only shapes, not a second live model (3)

`alignment-changes`, `alignment-candidates`, `client-page-reference`.

No active `row` constructor was found for the first two in current `src`; `client-page-reference` is explicitly described as retired runtime metadata in transfer/removal. Preserve retained logical history under validated originating ownership/audience, and record an explicit derived-state retirement rule. This static observation is not proof that a live instance has none. Retired experiment kinds in `retired-experiments.ts` are deliberately unsupported in current runtime and need original-version inspection, not automatic ordinary conversion.

## Receipts, cursors and foreign references require explicit contracts

1. `receipts(actor,key,input,output,refs)` has no owner column (store.ts:107). Session/account/task/runner actor identities can resolve to a unit, but `admin`, dispatchers, `host-recovery`, `names:*`, `startup:*` require validated operation semantics. The existing removal selector enumerates those cases (removal-selection.ts:248–299); use it as an inventory, not a new generalized substring guesser. A future unit operation commits its receipt with the unit effect. A host operation reserves identity and stores content-free progress at host scope; its unit receipt is the authoritative content commit.
2. `failurePlan` intentionally includes the global event head (failure-state.ts:22–27). This invalidates one unit's recovery after unrelated work. Change the comparison to a unit-local sequence/state fingerprint; do not merely hide the global number behind an adapter. History and feedback cursors similarly need an owning namespace.
3. `readingReach` traverses `grant` records of all reachable memoirs and fetches their memoir records through one Store. `Branch.page/listed` likewise directly fetches sibling pages. Removing hard extra requirements reduces their need but does not eliminate transitive permission. The source authorization adapter must carry the permission proof/chain explicitly, and page graph lookups must remain local.
4. Shared external reading groups are no longer created (#1212): each server request now carries one connection, and the Memoir MCP client shares teaching credit across servers through signed teaching receipts. Groups stored by earlier releases are still read for credit and readership. No global reading ledger may become the only evidence of acknowledged unit work.
5. `requireCompletedDeliveries` scans all creation/access directories and one unfinished delivery blocks all later mutations (local-delivery.ts:24–33). Scope future exclusion to the authority and artifact actually in conflict. Unit isolation must include admin operations, not just successful page reads.

## Files and process-owned state outside Store

| Artifact | Intended owner and conversion rule |
|---|---|
| Unit database, WAL/SHM, unit content packs | Unit; consistent SQLite snapshot and verified closure, never a copy of an open WAL main file alone. |
| `durable/<run>.sqlite` and sidecars | Unit's task/session. The durable runner stores resumable conversation separately from permanent event evidence. Drain/settle tasks or transfer exact supported runtime files with pinned runtime version; do not silently declare them caches. Current `removeSettled`/removal validates runner-to-file mapping. |
| `worker-read-holders/<digest>.json` | Unit/session private delegated key holder. Its private file precedes matching durable record; preserve pairing for intact resumption. Fresh contexts require new authority; moving historical evidence does not move active reading credit. |
| Memoir authority JSON and source-owned delegated grants | Unit administrative secret and public grant state. Exported only under private transfer authority, never host discovery or ordinary evidence. Source fencing/authority generation must precede active destination service. |
| `creations/`, `access/` request/prepared/connection/complete files | Private operation deliveries, explicitly bound to one unit or host installation reservation. Secret staging must survive interrupted commit and delivery; exact operation key/input/hash remains authoritative. |
| Installed MCP client configuration, `.admin`, `.state`, OAuth DB | Separate client host. Owns backend credential custody, MCP client login composition, aggregate contexts/pending responses. Removing a backend unit is not permission to erase unrelated bundle members. Preserve revocation and spent keys. |
| `processing.json`, `reading.json`, provider credentials/profile/locks | Host configuration plus explicit unit enrollment. Shared resource configuration is legitimate; memo-content routing must not require opening every unit to validate unrelated local work. |
| `memoir-unavailable.json`, `processing-owner.json`, restore/maintenance markers | Scope explicitly: unit emergency stop beside unit DB; host emergency/ownership records outside units. A corrupt unit must be contained, a genuine common host/provider fault must still propagate correctly. |
| `instance.sqlite.search.sqlite` vectors and search configuration | Vectors are derived and rebuildable, but embeddings can encode content. Prefer per-unit cache or explicit purge ownership; shared unowned vectors impede private erasure. Provider/disclosure enrollment remains a selected authorization, not a converter default. |
| `admin.json`, initialization/transfer manifests, retained backups, exports | Host installation metadata or exact unit manifest; backups/exports have their own protected inventory and retention. Rewriting a manifest is not verification that a service loaded it. The converter does not claim to find every outside copy. |

`removal-files.ts` is a valuable concrete filesystem inventory but supports the current instance layout. The standard v0.4 layout should make unit artifact ownership direct so removal no longer infers it from unrelated credential files or run names.

## Conversion and foundation constraints

These constraints accompany the implementation contracts. This inventory does not prove that converter implementations already satisfy them.

- Define scope and original audience separately. Existing `memoir` is not a universally reliable ownership field. Keep one explicit unit descriptor listing ordinary scope, private manager scope, archival scopes, version and artifact root; foreign provenance is not another local unit.
- Name the host-private archive boundary. A small routing catalog must not become the authoritative home for mixed private repair testimony, developer feedback or aggregate MCP client output. Separate content-free catalog from scoped host/client evidence stores.
- Specify active-task/context disposition before converter implementation. Conservative drained tasks and fresh external contexts is consistent with the plan; preserve unsent/held contributions and all historical delivery/runner evidence. No loss authorization is implied.
- Make snapshot/content closure verification part of P1 fixtures, not a late P4 discovery. Include two distinct receiving reviews sharing one frozen foreign page and private manager material that must not be inherited by ordinary readers.
- Add a unit-local schema enforcement seam before routing engines: reject writing another unit's live record; permit foreign immutable evidence only in the explicitly marked retained-evidence family. Keep system teaching and host events deliberate exceptions.
- Treat lifecycle generation/fencing as authoritative metadata with a verified recovery source. Catalog recreation by scanning old unit directories must not reactivate a retired writer.
- Preserve MCP client composition and unit-local credentials as the smallest current authentication model as covered by the fictional membership-change test in `test/mcp-client.test.ts`. Changing bundle membership can require fresh AI startup even when OAuth login survives. No new host login record is necessary merely to split databases.

## Proposed acceptance additions

1. Inspect one unit while the sibling database is absent, unreadable or corrupt; instrument file opens to prove local work did not touch it.
2. Restore a deleted source from an old unit backup; prove stale generation cannot become current writer or issue a valid deletion of the moved identity.
3. Convert two receiver snapshots deduplicated globally; remove either origin/receiver and verify the other's exact frozen page bytes and audience remain available.
4. Convert mixed admin recovery and a mixed pending client packet. Verify no private text appears in unit ordinary export; uncertain effects are not replayed; exact host archive remains inspectable under its original authority.
5. Retry a creation/access operation after unit deletion, credential replacement and later config installation. It must neither recreate the deleted unit nor restore the superseded secret/configuration.
6. Change only sibling B's events while A's private recovery plan is pending; A's unit-scoped plan remains valid unless a true shared resource/host cause changed.
7. Test transitive authorized reading and same short-handle values on different units; every reference is resolved in the selected source namespace, with uniform unknown/restricted refusals.

No additional runtime subsystem is recommended. SQLite records/content, existing exact snapshots, delegated auth, MCP client composition and durable runner can remain, with narrower ownership and explicit adapters. The highest-risk shortcut would be retaining implicit global lookup while claiming that separate files established isolation.

## Unit foundation additions

The 101-kind inventory above describes the pre-foundation baseline. The unit
foundation adds these explicitly local records; they are not new supported
shapes for legacy whole-instance removal:

| Record | Owner and audience |
|---|---|
| `companion` | Current policy of one ordinary page; inspectable by that memoir's audience, separate from ordinary read preparation. |
| `companion-revision` | Immutable policy mutation and its historical preparation; the same ordinary audience. |
| `companion-draft` | The authorized ordinary scribe task's pending policy mutation, retained through handoff. |
| `companion-draft-credit` | Actual-context delivery of a retained policy draft; successors acquire their own credit. |
| `edit-preparation` | Actual-context observation of the target/base, old/proposed canonical paths and each applicable companion revision or absence. |
| `unit-teaching-update` | Local fixed-corpus provenance under the system exception: released fingerprints, changed/reconciled system page IDs and backup hash. Host paths, process-owner testimony and private task IDs remain outside this portable record. Prior update records and teaching history are immutable. |
| `unit-dogfood` | A local enrollment marker; developer text and cross-unit test-context bookkeeping stay in the explicit host-private store. |

`config.unit-descriptor` binds the database to its ordinary/manager scopes,
roots and format. `config.unit-placement` separately holds mutable local placement
and the exact source-fence receipt. The private directory's descriptor selects
that database before credentials are checked. It does not establish current
placement authority by itself.

The content-free host catalog owns placement generations, reservations, holds,
exact signed transition receipts and the current routing head. Its SQLite
transaction commits activation and head advancement together. It never owns
pages, participant credentials, signing secrets or runtime transcripts. A missing
or damaged catalog refuses admission; scanning authentic unit copies cannot
reconstruct current authority. A catalog failure is a shared host failure, while
a corrupt content database remains local to its unit.

Incoming and outgoing handover directories retain private placement-operation
evidence beside the unit. They are excluded from later portable packages; the
unit's ordinary and private history remains in its database and verified runtime
artifacts. Frozen incoming bytes are not the successor's working database.
Historical runner paths stay exact provenance. A verified artifact binding
identifies their current physical files without opening an old host's path.

Movement preparation adds a compact signed transition beside the private final
handover commitment. The successor retains it with its committed activation.
Recipient notices contain only this projection and activation evidence, never
the unit descriptor, artifact manifest or private directory paths.

A configured reader or MCP client owns its separate private lifecycle route store.
It holds initial public placement pins, accepted movement/deletion statements,
route heads and registered-recipient delivery obligations. It owns no content, participant credential or private signing key and is
not a global directory. Resolve only the selected target and its retained lifecycle
history. This installation routing state stays outside the portable unit package;
its preservation and reinstallation are separate from moving portable reading
authority. Missing or inconsistent retained authority refuses automatic routing.

Logical deletion retains its signed terminal statement and permanent fence in
the source placement catalog, atomically. Catalog-only export and completed replay survive
removal of the entire unit directory and its signing material. Held content and
staging files remain until separately approved physical disposal; no private key
is retained in the catalog for future signing. Terminal state prevents later
host enrollment or activation of that identity.

A recipient unit owns the delivered lifecycle concern, its manager handling and
the stable delivery receipt. Its routing host owns the corresponding outbox
acknowledgment. These separate commits retry by the same concern identity rather
than opening a shared content Store. Neither imports source content or changes
existing receiver-owned evidence. The concern is private manager intake, not
ordinary-page text or an automatic scribe assignment.

Shared provider mutations use host-owned receipts qualified by unit and attempt,
with the host transaction serializing their read-modify-write. A unit rollback
does not roll back a committed host effect; replay uses that receipt. Submitted
developer feedback likewise has a stable admitted-item identity and a separately
committed host record. Neither authority becomes part of an ordinary export.

The [foundation guide](v04-foundation.md) names its production entry point and
remaining transition gates. Conversion must classify these records explicitly;
their existence does not settle ownership of any unknown legacy payload.
