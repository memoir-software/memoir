# The Memoir Manual — Reference

This branch is part of the Memoir Manual. Read the root first. After the task’s governing chapter, use this reference to look up exact law, contracts, command boundaries and terminology. Numbered chapter pointers are located by the root's section directory.

## The Charter — Verbatim Core Rules

These thirteen blocks are copied in full from their defining chapter homes in the Manual. Those homes govern any difference. No Greedy Edits remains a corollary beside its placement objective in II.8, rather than another Law.

> **Correct.**
> Every memory is faithful to what it rests on, carrying its right amount of doubt.
> *Why:* ordinary work relies on remembered understanding, so an unfaithful memory can become a confident wrong act. Appropriate source checks for consequential action still apply.
> *Upholder:* every writer; the reporting and repair loop provides further opportunities to find and correct errors (II.4).

> **Coherent.**
> Required reading never silently contradicts itself. Pages may disagree; their standing must be intelligible together.
> *Why:* a reader interprets a page with its preparation (I.6). Unexplained contradiction turns that trust into confident error.
> *Upholder:* every scribe, for every path its change touches; every reader, by reporting (II.4).

> **Complete.**
> The aim is to preserve everything processed and possibly useful as discoverable memory.
> *Why:* future help is bounded by the understanding preserved; useful learning left only in a past context is unavailable as curated memory.
> *Upholder:* internal actors through their required saving duties; ordinary external users by saving as they go.

> **Efficient.**
> The memory is well organized: each memory in its best place, said in the best way yet found.
> *Why:* help is bought with reading, and reading is priced by organization.
> *Upholder:* every scribe under its mandate, automatic reorganization, and continuing editor care (III.3).

> **Law — What Is Not Written Is Not Remembered.**
> Only content curated in the graph is remembered; retaining an external file or operational record alone does not remember its lasting meaning.
> *Why:* it serves Complete. Preserving a file or operational record does not make its lasting meaning discoverable as memory; keeping it "somewhere" can still forget what matters.
> *Upholder:* whoever processes anything.

> **Law — Curated Memory Does Not Forget.**
> Accurate memory is never deleted: it moves deeper, or becomes accurate history.
> *Why:* it serves Complete across time. Storage is the one non-scarcity (I.5) — remembering is cheap, re-learning is not.
> *Upholder:* every scribe; the harness repeats the rule on every delete.

> **Law — Memory Recovers From Any State.**
> Memory must recover from any starting state, however bad: every writer brings what it touches to the current rules, not to its neighbours' example.
> *Why:* it serves Efficient, and Correct and Coherent too, since a degraded page can be misplaced, misstated or contradictory alike. Unlike guarantees the engine enforces throughout, curated memory can degrade: earlier rules, earlier writers and users all leave pages behind, so its correctness can never be guaranteed. Memoir's instructions therefore weigh more than the way the memory is currently written, so an AI can move it toward the rules whatever it finds; every tool pushes it back: reporting at the center, scribes, the editor and the instructions.
> *Upholder:* every writer, for what it touches; readers, by reporting (II.4); the editor, for its own memory and the memoir (III.3); the test suite, whose bad-start situation starts the editor from a degraded memory and checks what it recovers.

> **Law — The Cascade.**
> Within one context, no page is read before its canonical ancestors, applicable fixed system dependencies and explicit task obligations.
> *Why:* a writer relies on that context to introduce, explain, and qualify the page. Enforcing delivery protects preparation, not understanding or truth (I.6, II.4).
> *Upholder:* the harness, which checks preparation at read time and withholds the page until it is satisfied. No role is exempt.

> **Law — Higher Governs.**
> On a canonical path, a higher statement governs conflicting lower statements within the scope it states.
> *Why:* a governing correction is delivered before stale descendants, so their rewrite can wait. Readers carry the correction until the area is realigned; a large refactor waits until certainty is earned.
> *Upholder:* readers, who may assume it, dates permitting, and must report; scribes, who write self-aware paths and never repair by assumption.

> **Law — One Home.**
> Every atomic memory has one home in the tree, and only one.
> *Why:* it serves Coherent. A memory written twice becomes two copies updated apart — two drifting truths, every reader guessing which to believe.
> *Upholder:* every scribe at every write; an automatic check is wanted here, not yet built.

> **Law — Open Before You Act.**
> Text about another path — a door opener, a find preview — licenses choosing the next read, never acting; a reader whose act depends on it opens the door first.
> *Why:* an opener can lag behind its target. Opening the target brings its current preparation into view before action; it reduces reliance on stale summaries without guaranteeing a correct judgment (I.6).
> *Upholder:* every reader. The harness cannot see acting, so the rule is taught through system preparation (II.3).

> **Law — Read Before You Write.**
> A page is changed only by an authorized context that has read the page and its required preparation at current version.
> *Why:* a page means what it says with its preparation (I.6). An edit blind to that context changes a meaning the writer never held.
> *Upholder:* the harness, through the read ledger (II.3), refuses a write when the required reading is missing. A page changed since it was read counts as unread. A scribe's own writes count as reads.

> **Law — Rules Precede the Graph.**
> System rules govern editable memory; editable pages cannot amend those rules.
> *Why:* editable pages are changed by the actors the rules bind. Keeping law there would let those actors edit it away. Pages may describe the system and guide work; description is not legislation.
> *Upholder:* immutable system teaching and the engine; the Memoir project owner through the governed development process.

## Contracts and Conformance

Use this reference after the governing narrative for the task. These are intended contracts unless explicitly labeled as existing component behavior. The owning chapters govern current limits. Exact unselected command syntax is not invented here.

### Memoirs, reading and sources

| Contract | Rule and owning chapter |
|---|---|
| Independent memoir | Own index, canonical tree, local accounts and authentication; optional personal memory uses the same model. [Reading](reading.md), [Accounts](accounts.md). |
| Canonical topology | One connected acyclic tree per editable memoir, one parent per non-index page; indexes are not nested across memoirs. System instructions have no canonical tree. |
| Permission graph | Transitive read-only access and authorized reuse into the receiving memoir; no participation or reverse access. May contain cycles. Equal membership or one shared host grants nothing extra. |
| Preparation graph | Canonical ancestry and fixed system dependencies remain acyclic. Extra editable recommendations may cycle within and across memoirs or servers; they never add mandatory preparation. |
| Connections | Doors and recommendations target information the originating memoir is authorized to use, including all preparation. They grant no access. |
| Restricted connection | An optional server-held credential allowlist intersects existing rights, including linked preparation, sources, history and exports. System teaching remains available; client configuration cannot broaden it. [Reading](reading.md#restricting-a-host-connection). |
| Cross-host protocol | Transitive read-only access; loaded destination account takes precedence over inherited access. Thirty-minute signed, key-bound read permission and automatic renewal; source-local grants remain enforced. Connections require no universal atomic-publication graph. |
| Identity | Memoirs and pages are their stable IDs; names are local labels that may repeat, a memoir's chosen by each client or memoir naming it. Named reads select the current live page; plain, qualified and bracketed spellings agree. Stored references bind IDs through renaming and relocation and render current known names. [Reading](reading.md#stored-pages-and-stable-names). |
| Ordinary contribution | Authorized participation permits sending memory items and reports; inherited reading does not. Neither permits direct page edits. No separate ordinary per-page writer grant. |
| Scribe target | One writable memoir per task, narrower than the account's total access. Reports also stay within that target. |
| Preparation order | Canonical ancestors and applicable fixed system/task obligations before an ordinary page; ordered recursive dependencies for system pages. Skip delivered current versions; never auto-traverse recommendations. |
| Context ID | Returned by startup and carried by every call; one per context, never shared. Helpers call startup themselves; after compaction or context loss, startup again. Owns reading credit, unsent items and reading trail; each destination's unsent items keep their own idle time. [Reading](reading.md#ii3-reading-and-required-preparation). |
| Context | Whole `memoir read` page/preparation delivery, directly or through AI-opened host files; supported settings disable compaction/reduction. No independent output/file-open proof or every-request history audit. Fresh context means a new context ID and fresh preparation. Internal controlled-runtime rules remain separate. |
| Other tool outputs | Concise useful results by default; long content on explicit request. Shortened displays are not bridge failures or acceptance gates; the AI can open the rest when useful. |
| Unavailable links | Unread, changed or unavailable recommendations and doors do not block their containing page; missing canonical, fixed system or task preparation blocks dependent reads. No diagnostic bypass. |
| System memory | Immutable developer-released instructional graph, readable through ordinary page operations by all roles. Required dependencies are acyclic; optional doors may cycle. No canonical tree or required dependence on editable memory. Role identity/tools remain engine-bound. [Reading](reading.md#system-memory-and-progressive-teaching). |
| System index and size | Explicitly identified discoverable directory, not compulsory preparation. Every system page ≤4,000 visible characters, a ceiling rather than a target; ordinary-memory sizes unchanged. Release validation documents the count and checks authored links and required cycles. |
| Instruction delivery | Required initial pages arrive automatically together in dependency order; omit revisions already delivered to the same intact context. Later mandatory guidance is named before its decision through an existing operation or notice, for explicit one-page reads. Optional help uses ordinary reads. Dependency order gives no precedence. |
| Page form | Markdown, readable YAML and first-heading title. Every edited page opens with a useful linkless narrative of at least 500 characters, including incidental parent edits; no padding or repetition. |
| Size trigger | Editable memory: more than 8,000 prose characters, index included; no line-count trigger. Every scribe's new pages ≤4,000 at publication. |
| Reorganization size | Assigned size target brought to ≤4,000 by the task's own publication, or within it at successful completion; later additions by other writers do not reopen it. New pages ≤4,000 at publication. Editors aim for useful headroom on significantly changed pages. Ordinary scribes have no existing-page cap. |
| Other existing pages | Ordinary 8,000 trigger, no additional universal publication cap; no shifting bulk merely to evade the target. |
| Source visibility | A source (frozen excerpt ≤5,000 characters justifying its item; not the original) is readable in full by its memoir's readers. Task history retains original instructions separately. |
| Editor review audience | Ordinary publications and reviewer packets contain only ordinary-audience material. The editor’s private task and memory do not become readable by association. |
| Scribe audience | Complete recorded inputs, work, intermediate drafts and outputs across sessions belong to the assigned memory’s audience. Ordinary-page companions are ordinary-readable. Inspection neither sends drafts nor publishes graph edits. |
| Storage and export | SQLite authority for pages/durable records; Markdown representation and revision-identified readable copies, not live edit inputs. Complete export of memory/history/evidence respects boundaries, including private editor memory. Backups and recovery tests remain necessary. |
| Bounded browsing | Account `structure` returns breadth-first metadata, child/descendant counts, depth/node truncation and revision-bound pagination; `page_view` returns one page's Markdown, links resolved within the account's readable memoirs, and cited-source titles. Same authorization for human/AI callers, no session or reading credit; AI reliance still requires prepared `read`. `memoir` names any editable memoir the connection names. Output bounds do not bound the indexed topology scan; see [Reading](reading.md#search-and-inspection) and the [UI contract](../docs/custom-ui.md#browse-a-tree-and-inspect-one-page). |

### Citations and evidence review

| Contract | Rule |
|---|---|
| Stored references | Ordinary Markdown footnotes with local labels and full retained source IDs in definitions. Labels are not source identities. |
| Reader visibility | Ordinary reads show prose plus markers, omit definitions. Scribes edit full stored Markdown; ordinary editors see it all. |
| Preservation | Useful accurate information and its citations survive movement and becoming history. Correct misleading references; no arbitrary pruning quota. |
| Capture integrity | Non-growing capture text and identifying description are immutable. Corrected earlier material uses a new retained source/version; exact task-growth representation remains open. |
| Selection | Cite where helpful, particularly important claims; ordinary recalls of supported preparation need not accumulate repeated references. |
| Placement | Sentence or coherent-paragraph support; physical rewrapping does not change meaning. |
| Introductions | Every newly introduced occurrence needs authorized retained evidence attached to the publishing commit; a source-set difference alone misses some new uses. |
| Disappearance | Count inline citations per source across affected old/new/removed pages, repeated citations included. Ignore unused definitions. Warn at review for each source cited fewer times, with excerpts of its unmatched old citations. |
| Confirmation | Require explicit confirmation of every intentional removal together at publication. No confirmation at each editing step; substantive preservation remains required. |
| Size | Exclude markers and source-definition machinery; meaningful qualifications remain in counted prose. |
| Long sources | Optional exact passage location for retained sources admitted before the limit. |
| Reference lookup | Page-local source-reference lookup requires the current delivered page; stale or unavailable definitions refuse. See Evidence for recovery and remaining source/history limits. |

[Evidence](evidence.md) owns source admission, historical investigation and current search/helper limits. No citation or source-consultation check proves truth or complete preservation.

### Messages and task responsibility

| Contract | Rule |
|---|---|
| Message | Common base: author context, destination memoir, recipient, text, optional relevant pages. Report contributions, addressed messages and test-mode feedback use the unsent flow. Editorial issues are separate retained observations. [Requests](requests.md#messages-unsent-items-and-sending). |
| Memory item | Knowledge with useful handling context. Destination binds; placement is scribe judgment; relevant pages are suggestions. |
| Report | The session’s package of knowledge, sources, corrections and reader experience. One ordinary scribe handles it together and returns one reply. |
| Unsent items | One context's unsent messages for one destination memoir. Add item, add source, list, delete an unsent item, send; deletion is the only edit. |
| Relevant pages | Optional, several; checked to exist and be findable by the recipient. Another memoir's page is accepted when the destination may link to it; a refusal gives the reason. |
| Batch | One send gives one batch containing all report contributions; other messages are delivered. Never spans context IDs. Acceptance is not publication. |
| Reading trail | The sender's delivered pages, revisions and times for that memoir, without content, filtered before attachment. No reading credit. |
| Sources at send | Each contribution states what it rests on: source numbers, or its sender's own account alone ([Requests](requests.md#every-contribution-says-what-it-rests-on)). Each sent memory item is retained as restricted testimony. At publication its scribe may admit a safe original or a faithful exact excerpt. A source over 5,000 characters is refused when added. A size bound keeps a batch readable by one scribe. [Evidence](evidence.md#capturing-outside-evidence). |
| Automatic idle sending | Outside items send after the account’s idle time (30 minutes by default) since the context's last call to that memoir. The owner sets the memoir default and an account can override it. The next call reports what was sent or held. Only the account can send or discard held batches. |
| Batch reply | The scribe confirms each numbered item; finishing is refused while one is unconfirmed. One reply, listing unsupported items or claims. |
| Delivered message | Only the owner messages the editor, apart from a developer notice delivered by server administration, once per key; only the editor, or the owner acting as editor, messages accounts, the editor's default recipient being the owner; no account-to-account messages. Other accounts escalate through reports. Unprocessed until handled. No transfers. |
| Task claims | An ordinary scribe handles one assigned report. An editor exclusively claims qualified work with fixed message intake across its sessions. Later arrivals remain available for later tasks. |
| Editor awareness/attention | Grouped editorial issues preserve observations, provenance and outcome, with the prepared rule revision for rule issues. Three unconsidered issues on a page qualify for editorial attention; an unresolved repair does not bypass that threshold. |
| Publication reviewers | Independent review results return to the writer. Editors perform their own writing; the owner directs care by message rather than commissioning a writer. |
| Size work | An oversized page qualifies direct editorial work. The assigned maximum remains required; consideration alone cannot clear an unmet reduction. |
| Internal unsent items | Scribe, reviewer and editor unsent items are sent automatically at handoff and finish, and a reviewer's also at a negative verdict, except the editor's memory items, which it sends and waits for before closing; idle sending apply to outside contexts only. No wait on one's own new reports. |
| Wait | `wait({batch})` receives a sent report's reply and counts it as read. Outside calls hold at most 50 s; the editor's saving wait has no outside-call bound. `task_wait({task})` follows reviewer work. |
| Retraction | Unsent items can be deleted; post-send retraction is deferred. |

### Task lifecycle

| Contract | Rule |
|---|---|
| Internal funded launch | Immutable complete assignment, optional required pages and optional batch or message IDs. Creation and claims succeed together or leave no partial state. Calls share the memoir budget. |
| Session | One continuous context; at most one active session per task, concurrent tasks permitted. Tasks are internal only. |
| Review children | The engine creates independent publication reviewers; writers launch no arbitrary child tasks. Reviewers share the memoir budget and receive no writing powers. |
| Continuation | Original assignment, required pages, current bounded scratchpad and latest handoff. Preserve history without routinely reading all of it. |
| Quick task | No compulsory scratchpad/handoff merely for bookkeeping when one session suffices. |
| Children | Nonblocking launch returns ID; native wait can wake on completion. Session start identifies unfinished children. |
| Completion | Explicit durable message ≤4,000 characters; success, partial success or unable to complete, with actual results and limitations. |
| Inspection | Small full tree; larger expandable view defaults to ≤20 rows, with IDs, labels, states and undisplayed descendants. Not a task-count limit. |
| Parent barrier | Normally wait for children and consider results before finishing; simple low-risk success notice may suffice. |
| Parent failure | Funded children continue; nearest unfinished ancestor or owning account inherits result-review responsibility without extra money or replacement task. |
| Finished task | Terminal; no restart, modification or extra-funds request. New work needs a new assignment. |
| Exceptional stop | Authorized confirmed task/subtree stop, visible consequences, no rollback, requested/confirmed distinction during in-flight work. |
| Required context lost | Serious alarm, preserved evidence and administrator-controlled recovery; no silent fresh-context reconstruction. |
| Internal incomplete model stop | One same-context finishing reminder; repeated incomplete stop or failure at the final context boundary is visible failure with processing pause. Proper continuation and funding interruption are distinct. |

[Accounts](accounts.md) owns task semantics, [Runtime](runtime.md) their execution and [Scribes](scribes.md) the narrower writing constraints.

### Scribes and structural publication

| Contract | Rule |
|---|---|
| Scribe observation | Not told whether an interactive session watches; no change of work or voice for that distinction. |
| Ordinary-scribe model | Sol 6.1 at medium reasoning is the selected ordinary-scribe configuration; verify the running configuration separately. [Runtime](runtime.md#the-internal-runner). |
| Report mandate | Integrate supported memories and repair reported problems in one ordinary task; preserve useful feedback as issues. No structural redesign, rule changes or private editor-memory inheritance. |
| Ordinary publication | At most one coherent publication per report across sessions, or an honest no-change result. Same-task handoff retains unfinished drafts for fresh reading, reconciliation and review. |
| Reorganization | Editors perform structural work directly within one assigned memoir; no separate structural writer or editor subtask. |
| Branch | Unpublished reorganization branch persists across sessions; recorded drafts remain inspectable by the assigned memory’s audience. Session commits are not live publication. |
| Freeze | Pages/subtrees/their union, at most the assigned memoir. Published reads and durable intake continue; pending integration status remains honest. |
| Workflow | Initial source verification, reorganization, preservation/connection review; hand off unfinished initial checks before restructuring. |
| Stage review | Fresh independent review of combined old/proposed material, preparation, sources and diff; correct findings before exact-stage publication. |
| Stage records | Plan in scratchpad; short separate checkpoint statements; no duplicate planning bureaucracy. |
| Release | Publish valid coherent replacement before releasing its freeze. Minimize protected scope/time; prioritize finishing active maintenance. |
| Concurrency | Reorganizations run concurrently within global capacity; page protection serializes overlaps, and stranded protection blocks new reorganization pending recovery. |
| Reviewers | Every editor publication receives broad independent verification of source fidelity, meaning, rules and reader intent. Ordinary nonstructural edits receive narrow applicable-rule review only when an edited page has This page rules. At most two rounds; the writer makes final corrections after the second. |
| Durable effects | Publication intent, installed changes, no-change state, replies and completion remain distinct; never replay a landed effect blindly. |

### Editor, funding and administration

| Contract | Rule |
|---|---|
| Editor | The editor cares for ordinary pages, companions and shared private editorial memory, performing larger edits directly. |
| Run shape | Read the ordinary index, then shared editor-memory index; judge that memory, inspect assigned triggers and investigate relevant paths and earlier decisions. Record conclusions, reasons and reopening conditions; save them before closing. |
| Mechanical upkeep | Invariant violations (missing parent, duplicate titles, preparation cycle) raise the serious alarm, not editor cleanup. Permitted conditions such as oversized pages remain care. Additional inventory/cadence open; no unconditional idle AI run. |
| Resolved experience | Efficient inspection of relevant recent resolved batches without reading every full investigation; exact overview display open. |
| Progressive inspection | Useful retained activity and inspection tools in first build; discover at the point of need, not every view preloaded. No fixed readership/correlation suite; exploration returns subtree counts and context readership on demand. |
| Ordinary-memory work | Editors write directly, preserving ordinary-memoir audiences. Private editorial reasoning does not become public evidence. |
| Private editor-memory work | Ordinary reports save useful conclusions; direct editor tasks perform larger repairs in that private tree. The same care mechanisms apply without creating another memory. |
| Later editor launch | Event-driven qualifying conditions: three unconsidered issues, owner message, oversized page or excessive cumulative rules. Distinct editor tasks may run concurrently; one outstanding trigger has one active claim. No daily cadence. |
| First editor launch | The same qualifying conditions; founding and funding alone start no inference. |
| Fixed input | Assigned trigger and messages persist across sessions; later arrivals remain for later work. Open required reports and issues before explicit consideration. Unconsidered work persists; size work remains eligible until its reduction is met. |
| Alignment | Retained same-server catch-up messages identify possible consequences, not mandatory advisory traversal. One unfinished fixed-cutoff message and highest local entry points; recommendation-era signal generation remains a release reconciliation item. Optional remote reading follows local task needs, without compulsory polling. Non-activating; editor chooses investigation depth and acknowledges the recorded cutoff. |
| No cascade | No parent-before-child waiting or per-edit downstream dispatch. Temporary mismatch/repeated work accepted. |
| Memoir budget | One first-version budget for all Memoir work, including saving and maintenance. Separate memoirs retain separate budgets even with one subscription; no initial contributing-account saving charge. |
| External inference | Interactive session usage, billing and resource limits stay with the host. No external accounting mapping or bridge usage enforcement is required. Internal saving/maintenance still draws on its memoir budget. |
| Later account attribution | If introduced, attribute a batch's scribe cost to its sending account. Conditional, not first-version charging. |
| In-flight calls | Reserve from the shared pool before dispatch; settle actual usage and release unused reservation. Tasks and children receive no allocations. |
| Effort guidance | Actors judge proportionate effort. No task allocation or money-derived session limit; insufficient pool funds pause further spending and preserve unfinished work. |
| Admitted overrun | Charge observed usage even above its call reservation; expose the overrun and pause further spending when available funds are insufficient. |
| Exhaustion | Pause affected processing, preserve reads/intake if engine sound, resume funding-only pause when resources return. |
| Quality | Scribes do not manage money or weaken required work; adequate maintenance is operating cost. |
| Initial pool | No separate editor reserve throttling other needed work. Future usage contributions/rates remain unselected. |
| Administration | Private server-side authority creates memoirs/accounts, access, connections and resources; ordinary accounts/editors do not gain it. |

### First build and engineering direction

| Contract | Rule and owning chapter |
|---|---|
| Scope | Complete settled core; demonstrable construction stages do not shrink first delivery. [Governance](governance.md). |
| Production stack | Fresh TypeScript/Node implementation; supported Node LTS preferred, no exact release selected. Core and Pi runner remain distinct. Reuse must earn its place; memory and evidence still require preservation. [Governance](governance.md), [Runtime](runtime.md). |
| Runtime boundary | Pi provider/agent-loop libraries behind clear interfaces; Pi Durable persists controlled worker sessions. Stored records independent of language-specific objects. No planned later rewrite. [Runtime](runtime.md). |
| External adapter | Memory access behind one Memoir tool for Claude Code and a small Codex app bridge; separate internal runner. Hooks optional; further adapters stay small. [Runtime](runtime.md). |
| Outside scope | General assistant product, outside tools and external scheduling. Examples commission no collector or actual scheduled job. [Accounts](accounts.md). |
| Teaching and tests | System memory develops with capabilities. Reusable isolated changing-memory scenarios and fresh cold readers on actual role paths, alongside ordinary tests. Impact-based checks for each change; complete scripted suites for shared or uncertain changes and integrated release candidates; real-AI fictional scenarios before each version. No requirement to anticipate every future scenario. [Document Craft](document-craft.md). |
| Deployment and updates | Version 0 has no compatibility promise. Independent servers use manual or AI-assisted updates; availability notices do not install them. [Founding](cutover.md#versions-and-updates) owns update, backup and deployment limits. |

Released tool help and current operator guides define command forms. The contracts above govern their authority; consult the owning chapters for current limits.

## Checks and Their Limits

Mechanical checks enforce topology, authorized preparation, role identity, current reading, source validity and durable state transitions. Semantic judgment checks meaning, usefulness and preservation. Neither replaces the other.

Publication validates the combined candidate, not merely each concurrent draft separately. Correctly refusing an invalid proposed write is normal behavior; a broken validator or corrupted state is a serious fault. Exact implementation and test evidence must be identified before describing a contract as enforced.

Independent semantic verification is required for every editor publication. Separate general-purpose LLM classifiers remain deferred. Candidate checks include article quality, durable dates, useful preparation, faithful exceptions, door promises, duplicate memories and needless maintenance burden. Their existence in this list creates no new automatic refusal gate.

Retained ideas include reader neighborhood maps, compression warnings, no-startup diagnostics, broader owner notification interfaces, co-reading correlation beyond reference-relative reach, cheaper suitable models, source-review coverage, finer parallel reorganization, post-send retraction, and explaining memory use when a user challenges behavior. None silently changes authority, source completeness or the required quality of accepted work.

Conditional grouping proofs in Reading Models do not prove a universally bounded read cost, good prose or convergence. Editable memoirs form separate trees. The system-instruction graph exception does not replace their canonical trees. Cost aspirations and provider observations are not verified operating guarantees.

## Glossary

Definitions live in the named branches; these entries only locate them.

| Term | Meaning and home |
|---|---|
| Account | Enduring participant local to a memoir; not a page or task. Accounts I.2. |
| Administrator | Server controller using a private administrative interface. Accounts I.2. |
| Alarm | Serious-fault record and stopping/notification route. Runtime III.7. |
| Area / canonical path / index | Subtree, index-to-page chain, and root of one memoir. Reading I.6. |
| Article standard | Page and preparation form a coherent, human-readable article with purposeful formatting. Writing II.9. |
| Atomic memory | Unit of content governed by One Home, not necessarily one memory item. Writing II.6. |
| Behavior memory / Own Your Memory | Learned guidance as ordinary content; reason from principles rather than imitate prevalence. Accounts I.2. |
| Capture / source | Frozen excerpt justifying its item, sent as `source({title, excerpt})`. Evidence III.1. |
| Completion message | Explicit bounded final task record, distinct from a session response or batch reply. Accounts III.4. |
| Held batch | Private unsent material preserved after an idle send refusal or an upgrade from approval-based sending. Requests. |
| Context ID / read ledger | Identity of one actual AI context, owning its reading, unsent items, reading trail and idle timer; its delivered versions. Reading II.3. |
| Data / state | Durable required records versus disposable/recomputable views. Evidence I.4. |
| Dated tag | Scribe-chosen future review of memory expected to become misleading; durable writing comes first. Writing II.9 governs dispatch and limits. |
| Document | Exact-wording deliverable kept outside page prose, whose useful meaning is remembered. Evidence I.4. |
| Dogfood mode | Historical single-user development mode with explicitly accepted interruptions. Founding, Trials and Import. |
| Door / opener | Optional authorized connection; an opener explains the reason to follow either a door or a canonical child link. Writing II.7. |
| Engine / harness / instance | Software, controlled AI interface, and deployment that may host several memoirs. Root I.1; Runtime. |
| Freeze | Temporary protection of selected replacement work while published reading/intake continue. Reorganization II.12. |
| Grounded voice / durable writing | Faithful evidential strength and wording that avoids unnecessary future maintenance. Writing II.9. |
| Handoff / scratchpad | Immediate next-session direction and bounded evolving task state. Accounts III.4. |
| Hand commit | Rare justified change outside normal scribe publication. Scribes II.11. |
| Editorial companion | Optional current editorial policy attached to an ordinary page; audience-readable and mandatory on its canonical edit path, absent from ordinary read preparation. Editor III.3 and Scribes II.10. |
| Unit | One ordinary memoir, companions, private editor scope and their owned records in one database, with separate audiences. Reading and the root. |
| Memoir owner / server administrator / Memoir project owner | Direction of one memoir; deployment configuration/resources; authority over product law. Accounts I.2 and Governance. |
| Editor / editor memory | Continuing quality role and its private learned understanding. Editor III.3. |
| Memoir / memory | Independently maintained collection and its curated knowledge. Root I.1. |
| Message / message kinds | Anything sent into Memoir; its memory, report, message, outcome and feedback kinds. Requests. |
| Narrative | Useful linkless opening prose of at least one sentence. Reading II.2. |
| Unsent items / batch | One context's unsent messages for one memoir; what one send delivers to one recipient kind. Requests. |
| Permission graph / preparation graph | Authorized automatic flows versus acyclic required-reading dependencies. Reading. |
| Placement objective / No Greedy Edits | Useful expected reading and lifetime maintenance; avoid making future edits harder. Writing II.8. |
| Reading trail | The sender's delivered pages, revisions and times attached to a batch. Requests. |
| Recommendation / required preparation | Advisory extra context versus mandatory canonical ancestors, fixed system dependencies and explicit task obligations. Reading. |
| Scheduler | One interface choosing which pending work starts next; first in, first out initially. Runtime III.7. |
| Scribe / seal | Task-bound writer and its Memoir-only access/tool boundary. Scribes II.10. |
| Self-aware path / wrong path | Explained stale disagreement versus unexplained contradiction. Requests II.4. |
| Session / task | One continuous context versus a bounded undertaking spanning contexts. Accounts III.4. |
| System memory / system preparation | Immutable developer-released instructions without a canonical tree, and the role-relevant reading supplied independently of editable memory. Its explicit index is a discovery directory. Reading II.3. |
| Trust ladder / provenance | Normal reliance with a path back to evidence; record of origin. Evidence III.1. |
| Write safety | Acknowledged edits cannot disappear silently. Scribes II.11. |

The thirteen named Promises and Laws appear verbatim in the charter above and in their owning chapters. Their rationales remain part of the rules.
