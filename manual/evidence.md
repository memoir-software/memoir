# The Memoir Manual — Evidence and Durable Records

Read the shared root first. This branch owns sources, provenance, citations and access to records. [Reading](reading.md) owns memoir permissions and preparation. Publication changes also require [Scribes](scribes.md); [Requests](requests.md) owns message handling.

### I.4 Memory, Evidence and Operational Records

Curated memory preserves interpreted lasting understanding. Sources preserve the words it rests on. Operational records preserve assignments, exchanges, status, publication and recovery. A retained transcript does not itself organize the lesson where future readers will find it.

A **document** is a file whose exact wording is the product, such as a report or contract. Keep that deliverable outside the graph and remember its useful meaning and location in memory. Documents in progress, data and read-once handoffs also stay outside memory, which records what they are and how to reach them ([Requests](requests.md#what-belongs-in-memory)). Working scratch material is not automatically lasting knowledge, but calling a useful conclusion temporary cannot justify losing it.

**Data** includes pages, full history, sources and the records needed to explain or recover work. **State** is disposable telemetry and recomputable views. Operational does not mean disposable. A cache or rotatable call log cannot be the sole evidence of an acknowledged effect.

The permanent records are the memoir graph, its sources and history, and internal workers' transcripts, stored without duplication, except as a version's deploy rule states ([Founding](cutover.md#versions-and-updates)). Other records, including the usage log, may later be flushed or aggregated after a retention period; about 90 days is acceptable. Retention is deliberately not built yet, because storage layouts may still change: an alert on total storage prompts reassessment instead. If transcripts then prove too large, keeping only a scribe's assignment and its answer is the fallback to reconsider.

The production design uses a database, initially SQLite, as the authoritative store for memory pages and durable records. Related page revisions, history and publication state can commit together. This avoids coordinating authoritative page files with a separate database on every publication. The existing SQLite-record/Git-history/page-file implementation remains historical component evidence, not the selected storage boundary.

"Without duplication" holds for every record, not only transcripts. The store keeps each long text once, by its content address, however many records hold it: a page delivered to every session, a tool result in its transcript and its event, a source and its admission, a publication's pages. Records read back exactly as they were written, so evidence, digests and identities keep their meaning. Deduplication is local to one unit; separate units retain independent copies. A receiving unit keeps evidence it legitimately retained after the source moves or is deleted. That evidence grants no current access to its origin, and a reader reaches text only through a record it is authorized to read. Records of tasks that ended more than about 14 days ago are rarely read and may be compressed heavily and decompressed on demand. [Removing a memoir](#removing-one-memoir) preserves other units’ retained evidence and existing external copies. The legacy removal procedure below also protects shared text still referenced within its instance.

Pages retain ordinary Markdown representation. Readable exported copies identify their included revision and are not a second source of live edits. An automatically refreshed copy that people can browse easily, for example in Obsidian, is an important requirement: owners judge memory quality by reading it. Memory, history and evidence need a complete export path outside Memoir. An ordinary account export excludes private editor memory. A separately authorized administrative [transfer](cutover.md#transfer-an-existing-memoir) preserves its ordinary pages, companions, private editor memory and retained work, including archived guidance, under their distinct audiences. Neither route includes another memoir merely because it shares storage. Exact schemas, export refresh and database layout remain engineering choices.

Transactions do not make external tool effects or file exports atomic. Publication remains separate from batch replies and task completion. Backups and recovery tests are still necessary; a successful export alone does not prove either.

The **legibility rule** requires flowing language a person can follow, including metadata inspected in Obsidian. Readable records let people audit memory and carry it between models. Editable memory can explain a system rule, but cannot amend it. Immutable released system memory carries the governing teaching.

### Removing one memoir

Removal is a private administrative operation authorized by that memoir's current
owner credential. Filesystem control alone does not replace owner authorization.
It never belongs to ordinary Memoir dispatch, an editor or a worker tool.
The unit is the ordinary memoir, its companions, private editor memory and
retained work. Removal does not silently rewrite another memoir or erase its
independently retained evidence. Logical deletion ends the identity; retiring an
old copy after a move does not ([Reading](reading.md#changing-or-unavailable-connections)).

The v0.4 candidate has private logical-deletion and old-copy-retirement primitives,
not a completed owner-authorized physical-removal command. They leave held files;
[Runtime](runtime.md#current-limits) states their limits.

#### Legacy instance removal

The following procedure governs the existing shared-instance removal command.
Its selected legacy group contains the ordinary, manager, report-guidance and
writing memories. Its cross-record scans and shared-text cleanup do not define
the isolated-unit storage model.

Removal scans retained bodies incrementally rather than loading the whole instance
into application memory. Its selection retains record identities and planned
changes; large individual records and the selected unit still have a cost.

The first call only previews. It identifies the memoir by name and stable ID,
counts its pages, revisions, sources, tasks and accounts, and warns that removal
is irreversible. It reports a verified current transfer package's checksum and
time, or says no current export was verified, and recommends exporting first.
It identifies the backup inventory and retention actually observed. Backups keep
the data until rotation; exports, held backups and other external copies remain
outside the command. No disk-wide search or fixed retention count is implied.

Confirmation requires an expiring token bound to the exact unit, owner and current
state, plus the exact current memoir name and a backup. Nothing is erased unless a
named backup on the instance matches its checksum and holds exactly the previewed
state; the administrator holds that backup off the server first. Reauthenticate the owner and recheck
state under the write reservation. Changed credentials or state require a new
preview. Unfinished or unsettled work and usable authenticated outside contexts
prevent removal. A usable context means its session, account, account credential
and session credential remain valid; it does not mean a person is online.
Existing credential revocation or replacement disconnects those contexts.
A fresh owner secret used only by the private command creates no reading session.

A retained runner from a completed handoff is historical work, even when its
last recorded state is pending. It is closed only when it has no process owner,
its matching session handed off, and its matching task has since ended with no
active session or reserved allocation. This classification preserves the records;
it does not settle unknown usage or excuse inconsistent identities.

Retire only outside contexts whose retained sessions or delivery evidence connect
them to the removed memoir. Revoked sessions still establish that association;
a source delivery can establish it without a page read. A surviving context's
unsent items or sources block its retirement until their author handles them.
Unrelated contexts keep working.

Older combined-startup caches may lack the identities needed to attribute their
status and inbox notices. Removal retires those outcomes, including ones that
may concern only survivors; it does not erase admitted effects or knowledge.
Replaying an exact retired call refuses without running it again. Startup status
reports the old outcome as retired, and a new startup can establish a new outcome.
Retained name mappings reserve unavailable identities and grant no access. A name
must never silently route to a different memoir after removal or restart.

Stop both the reader and processor and hold exclusive maintenance ownership
through completion. This boundary also protects inherited readers, who need not
have an account in the memoir being removed. Current incoming raw page links or
requirements must not leave surviving graphs broken. Refuse them rather than
silently changing another memoir. An existing valid inert optional-door identity
can remain honestly unavailable.

Delete the selected records and immediately erase unreferenced text in one
transaction, with secure deletion enabled before deleting inline text. Retain
shared snapshot closure and unrelated records. Keep a counts-only removal receipt.
After commit, check the WAL checkpoint result and report incomplete erasure
honestly if truncation failed. Preserve understandable installation provenance
and surviving configuration so inspection and restart remain valid.

An administrator may include verified obsolete legacy connection packages in
the preview. The plan binds their complete inventories and exact file hashes,
inside the selected instance. Unknown or changed files refuse before erasure.
After commit, recovery follows the authenticated plan without requiring already
erased credentials or files. It still refuses changed remaining files.

For example, an obsolete Workshop setup may contain a Research credential still
used by an MCP client. Retiring that copy preserves Research's access and the MCP client
configuration. A moved Workshop at another endpoint is outside the source plan.

*Why: a discarded connection copy and the credential it contains have different
lifetimes; a failed cleanup must remain recoverable after its database commit.*

For example, removing Workshop must preserve a Workshop page already frozen in
Research's review. Research's current raw door to Workshop blocks removal unless
its existing inert identity already supports the absent destination. A copied
Workshop export remains outside this operation.

*Why: explicit owner confirmation prevents accidental destruction, and a checked
backup of exactly the state erased keeps a mistaken removal recoverable from a
restored copy of the instance; shared evidence,
exclusive maintenance and truthful completion protect the surviving memoirs.*

### III.1 Sources and Their Readers

A **source** is a frozen excerpt, at most 5,000 characters, of where the knowledge actually lives: an email, a transcript, a document or a tool's output. The sending AI chooses it because it justifies specific statements of its item: what a memory item asks to remember, or what a report says is wrong. It is not the original, nor Memoir's copy of it. The original stays where it lives, and the title identifies it exactly. Memoir retains each sent memory item as restricted sender testimony. A scribe can select all or an exact excerpt for publication ([Capturing outside evidence](#capturing-outside-evidence)). No scribe can change a source.

*Why: a reader checking a memory needs the words that support it, not a whole original to search; the limit makes saving deliberate.*

A source admitted to a memoir is packaged with that memoir and shares its reading rights. Every authorized reader can inspect it in full. A citation must not lead a memoir reader to evidence that only a privileged author can read. This is access within the memoir, not publication to the world.

The sender copies the supporting passages exactly into the source's `excerpt`, keeps what qualifies them, such as a condition or the other party's reply, and marks each cut with […]. The excerpt holds all relevant content needed to support the offered knowledge or edit; it is all of a short original only when every line bears on the item. Because an excerpt leaves out what may not go to the memoir, a mixed email or call is no reason to withhold its shareable knowledge. One source excerpts one original; larger support takes several sources, never a whole original in parts. The sender chooses excerpts for the claims in its items. One excerpt may support claims in several items in the same report, and in a later report of the same context when the item names it ([Requests](requests.md#sources-stay-with-their-items)). The scribe checks each claim against the identified evidence. [Examples](examples.md#the-launch-child-and-its-evidence) shows one.

The sending AI decides what to remember while it understands the material. Its item says precisely what in its sources to remember and why, without needing to repeat them. Scribes do not choose what to remember from a source: one that no item draws on, or whose items do not say what to remember from it, yields no memory, and the reply says so; no report is raised.

*Why: Memoir keeps what an AI deliberately chose to remember; a scribe reading an excerpt later could only guess.*

Bulk ingestion of whole databases, code files or document collections is not saving. It would be a separate process, not yet designed ([Open Questions](open-questions.md#iii8-what-remains-open)).

Task history retains the original instruction and the actor’s work across sessions, with chronology and authorship. An editor’s own account supports what it observed and decided. It cannot establish another person’s wishes without that person’s original message. For example, “I chose a shorter route for new staff” records editorial judgment; “the owner required this exact structure” needs the owner’s actual words.

A task’s access does not determine what it may publish. Ordinary publications and their evidence must fit the ordinary memoir’s audience, even when private editorial memory helped the editor reason.

#### Whole scribe work and its audience

Reports belong to their submitting account in the destination memoir. The memoir owner can inspect all its submitted reports, including those from scribes and editors. An ordinary account can inspect its own reports. This applies to both current and earlier submissions. The report includes the submitted wording, handling status, item outcomes, published destinations and reply. Its processing timeline identifies recorded actions and their times. The assigned scribe receives the complete intake. Unpublished source attachments, drafts, raw model I/O and private editor work have separate processing audiences. A publication reviewer can inspect the evidence selected for its candidate. Readers can follow the published pages and admitted evidence.

Ordinary-page companions are readable by that memoir’s audience. Private editor memory retains its separate audience.

An external account chooses what it deliberately contributes to each memoir within its authority. The assigned scribe receives the supplied material and chooses evidence suited to the destination’s readers. An editor’s conversation and private memory remain restricted. Its ordinary publications and review packets contain only material appropriate for the ordinary audience. This grants no automatic cross-memoir disclosure. The editor’s scratchpad stays in its private task record. Publication uses its explicit explanation as the reader-facing intent and never copies that scratchpad.

Outward contributions, supplied sources, publication summaries, explanations and structural checks refuse identifiable private references already accessible to their author. The check recognizes local record IDs and handles, plus private page versions known through that context or task’s reading. It does not scan names, infer private paraphrases or sanitize originals. Unknown references remain unknown; the check must not reveal a private record’s existence to an unauthorized caller.

For example, an editor may report that a public route was confusing, with public supporting evidence. It must keep a private decision’s source handle and reasoning in editor memory. This narrow refusal supplements the author’s audience judgment; it cannot certify semantic privacy.

#### Retired editorial guidance

Outside the separate [one-time v0.3 import](cutover.md#one-time-v03-to-v04-transition), replacing report and writing guidance with companions preserves the old guidance
as historical evidence inside its owning unit. Its original ordinary memoir
audience may inspect the retained pages, revisions, sources and public scribe
work. Private editor reasoning keeps its separate audience. A newly issued unit
credential restricted to the ordinary memoir can inspect its retained public
guidance. It gains no access to private editor memory.

Before converting existing credentials, explicitly preserve or map their former
scope restrictions. Moving evidence cannot silently broaden an old restriction.

For example, Workshop's reader can investigate an old writing rule and the
scribe's recorded work that changed it. That reader gains no access to the
historical manager's private discussion that commissioned the change.

Archived guidance is immutable evidence, not another active memoir. It supplies
no current startup guidance, writable pages, task destinations or permission
paths. Old guidance scopes cannot be current read targets or credential homes,
even when an old grant, credential or intact context still names them.
Historical reading still requires available historical canonical ancestors
and grants no current-page reading credit. Former additional requirements remain
historical recommendations. Missing versions are reported, never reconstructed
from today's pages.

*Why: replacing a mechanism must preserve why earlier work happened without
making obsolete instructions or authority active again.*

Conversion preserves original identities, wording, authorship, state and order.
Any new current companion is a separate, reviewed editorial mapping; retaining
an archive neither approves that mapping nor completes a migration.

Legacy task evidence, when retained, is inspected explicitly through its sealed archive. Native task inspection accepts only current actors; import does not restore obsolete task or session authority. Archive reading grants no current preparation.

#### Capturing outside evidence

Ordinary accounts acquire outside material under their external host's authority. Scribes and editors cannot browse, ingest arbitrary files or obtain new outside evidence. They can inspect already retained authorized sources, including ones found through history or search.

An admitted source is immutable. Its text and title never change; corrected testimony or changed earlier content receives a new source, so an existing citation keeps its meaning. The original may later vanish; the source stays.

A batch delivers each item's authored text exactly, including in bounded parts.
Literal checksums and file identifiers remain testimony, even when they resemble
Memoir's internal identifiers. Metadata around the text still uses page names
and short handles, so readers can act on references without altering evidence.

A source's title lets someone with access to the original find it exactly, by author, recipient, date and subject, or file and location: for example, “file launch-plan.md on the owner's laptop, named so on 2026-08-14” or “email from Northfield to the owner, 2026-08-10, subject: regulator delay”. Titles may be long. Name the actual original, not a temporary transport file. Prefer faithful export or programmatic copying to retyping. An email quoted inside a conversation retains the email's authorship.

The sender must have read each source and checked that it supports the claims sent with it. Memoir teaches this rule but cannot verify it, since the AI may have read a file with its own host's tools. A sent memory item is its sending AI's testimony. Memoir retains the complete submitted item with its sender and the time it was written. A scribe can cite the testimony it selects at publication, attributed to that AI (“Claude Code reports…”). The limit is who witnessed the claim. The item suffices for what the AI's own actions produced: what it did, the results of commands, tests or measurements it ran, and its own analysis and judgments. What anyone else said or wrote that the AI merely read, such as a person's words, an email, a file, a web page or a chat message, needs that original as a source, and without it the scribe does not save that content: “I read an email saying the pump ships Friday” needs the email's excerpt. A person's words are kept exactly, not as “the user told me…”, and a kept passage keeps what qualifies it, such as the question it answers. An item's suggestions, such as placement, connections or why something matters, guide the scribe and are not remembered fact; why it matters is saved only as that AI's attributed analysis. A separate AI-authored account of the AI's own work remains possible, for example for a long session record, but is never required. What the sender must do is say which case applies: each contribution names its sources or declares itself the sender's own account ([Requests](requests.md#every-contribution-says-what-it-rests-on)). Scribes accept AI testimony as that AI's, never as the person's; provenance does not make a conclusion correct.

*Why: only the AI witnessed its own work, and no other original of it exists; a second copy written by the same AI at the same time adds no evidence and silently diverges from the item. Measured on 2026-10-25, about half of sampled memory batches lost some of the sender's own testimony that way, under the 2026-10-20 rule that the item is never its own source, which the project owner reversed on 2026-10-26. For second-hand content the original exists, and a paraphrase would replace it.*

A source over 5,000 characters is refused when added; Memoir never truncates or splits one. A size bound keeps a batch's sources and relevant pages readable by one scribe; its exact value is an implementation choice.

*Why: an oversized source is mechanically knowable, so the server blocks it. Whether a source supports a claim is judgment, so it is taught to the sender and checked by the scribe.*

For non-text material, the source is a faithful textual representation of the relevant part and explains its limits; the binary remains in the external file store. Exact binary/source-linking conventions remain open.

#### Access before discovery

Access checks precede search ranking, metadata and lookup results. Unknown and restricted records should receive equivalent refusals so private descriptions and matches do not leak. A reference never grants access to a private parent or another memoir.

The sender and the memoir owner can follow a submitted report and read its reply. Published pages, admitted evidence and public editorial observations remain readable through their usual interfaces. A relationship to a publication grants no right to inspect another account’s report.

Unsent items belong to their author. A held batch remains visible to its account until sent or discarded. Working records of tasks handling restricted intake stay within that task’s processing audience. Later account membership and revoked connections require explicit administrative/history rules; neither silently erase retained sources nor expose formerly private records by inference.

### Inline References That Survive Rewriting

Inline references give a quick route from a useful assertion to its retained evidence. Historical investigation remains the complete underlying route: follow older revisions and cross-page moves until reaching the source first cited. Inline references supplement that route rather than replacing sources, commit evidence or editorial judgment.

Use ordinary Markdown footnotes. Small page-local labels appear beside the supported prose; each definition at the bottom names one source and may add a short identifying description. A writer cites the source as its tools returned it, usually its short `s-` handle; the stored page keeps the full source ID the handle names, so page text never depends on handles. A worker reads each definition with the source's handle again, and an edit or quote copied in either form applies. For example:

```markdown
The venue's instructions say deliveries must end by 17:00.[^3]

[^3]: s_0123456789abcdef01234567 Venue delivery instructions.
```

The ID here is fictional but has the current full-ID shape. A label such as `3` is local to the page, not a durable source identity. Multiple passages can use one definition, and a passage can cite several sources. Missing or conflicting definitions must be detected in editing/review. A cited ID or handle that names no source of the memoir being written is refused at drafting; the refusal echoes the cited ID, so a mistyped or run-on ID is visible, and gives the real reason for a source the writer may read through a connection. A passage citing several sources uses one marker per source; a definition that lists more than one source ID, separated by punctuation or written as the start of its description, is refused at drafting rather than silently citing only the first.

Ordinary AI readers receive the prose and markers, with definitions omitted. Scribes receive and edit the full stored Markdown. An ordinary editor can display the full Markdown copy; a footnote click reaches its definition, not automatically a stored Memoir source. `source_reference` opens the source named by a delivered page’s footnote. It checks current permission and preparation and refuses a stale page revision; the reader rereads the page before following its current reference.

Place a reference after the supported sentence or coherent paragraph. If different evidence supports different parts, place references beside those parts or divide the paragraph. Rewrapping physical lines must not change the evidential relationship. This is editorial guidance, not a machine-exact claim-to-source map.

Use references where they help, especially important claims. Ordinary recalls of a fact already supported in required preparation need not collect repeated citations. Preserve accurate useful information and normally its references when moving it or making it history. Correct misleading citations; a better source can replace one. Combining duplicate content can retain both sources without a separate citation-pruning exercise. There is no fixed density or source-count quota.

Do not renumber stored labels automatically. Gaps are harmless. When moving cited text, carry its needed definitions and change a local label if the destination uses it for a different source. Remove an unused definition when its last marker is removed. Meaningful qualifications stay in the prose; source descriptions identify evidence rather than hide uncertainty.

Markers and source-definition machinery are excluded from prose-size limits. Exact optional definition fields and their parsing remain open. No per-sentence citation enforcement or separate fact database is selected.

#### Commit evidence and disappearance warnings

Attach every source cited more often across the edited pages to the publishing commit. Reusing an existing source needs no new capture. A second citation on the same page still counts, even though the set of cited sources stayed the same. Moving or rewording cited text alone needs no new evidence.

A save or revert previews these sources across all the writer's drafts in `citedMoreOften`. Follow its `next` to see the rest. Moving a sentence can list its source until the writer saves both pages or stages retirement of the old one. The [draft limits](scribes.md#current-limits) explain when to refresh the list.

Review refuses missing evidence and names every omitted source. It points a scribe to the first missing source without whole-source reading credit here. If all are read, it can suggest a completed list for the original review request. When any missing source is restricted, the refusal identifies it and never suggests adding it to the list. The writer checks disclosure and revises the draft if needed.

*Reading a source cannot establish that its title and text belong with the memoir's readers.*

Count the inline citations to each source across the edited pages before and after the change, including new and removed pages. Two citations to one source count twice; unused definitions cannot hide deleted citations. Any source cited fewer times after than before produces a warning, even when other citations to it remain. Moving, splitting, relabelling or rewording cited text leaves the counts unchanged and is not loss. Consolidating repeated citations deliberately lowers a count and requires confirmation.

The publication review presents each source cited fewer times, with its counts and excerpts of the old citations to it whose cited sentence no longer carries that source; preserved and moved citations are omitted, and overlapping excerpts merge. The old pages remain readable in full. The writer checks for lost information or evidence links. It restores unintended losses or explicitly confirms every intentional removal in one batch at publication. No confirmation dialog is needed at each editing step, and no per-removal explanation is required. A justified correction can proceed under the preservation law.

For example, a packing requirement and an access qualification may both cite one workshop handbook. Deleting the access citation must still produce a warning when the packing citation remains. Moving both cited sentences into a child should preserve both occurrences. Combining truly duplicate passages can justify explicitly confirming removal of the redundant occurrence.

The count deliberately ignores sentences. It cannot see a citation that leaves one claim while another claim gains a citation to the same source, nor whether reworded cited text still matches its source; the writer checks changed cited text against its source. Unchanged cited text can still lose surrounding qualifications, and uncited prose is outside this signal. Source-first investigation, substantive preservation review and later repair remain necessary. Ordinary citation review adds no separate production reviewer; reorganization retains its independent stage review.

### Finding Evidence and Judging It

Memory is the normal basis for work. The **trust ladder** leads back from curated understanding to retained testimony and relevant outside evidence when checking is needed. It is not a rule that graph text defeats contrary sources. Ordinary readers report task-visible problems without routinely auditing history. Consequential outward actions still call for appropriate primary-source checking.

The owner's direct words carry particular weight for preferences and instructions. A confident summary or an inference label cannot supply a missing premise. Sources establish what was said and by whom, not automatically that it was true.

Historical investigation must support one route back to evidence. Select a passage and find the change that last edited it. Inspect that change's explanation, sources and scribe work. Where reorganization moved the text, follow it back to the earlier page, and repeat until reaching the underlying evidence. Inline citations are a shortcut, not a replacement for this route. The last editing change need not be the claim's source, and an uncertain match must not manufacture provenance.

*Why: storing history in SQLite instead of Git must not weaken the archaeology a reader relies on when a memory is challenged.*

Local page and passage history tools follow this route within authorized access. Historical reads use the retained canonical ancestors at the selected atomic publication, never today’s replacement text, and grant no current reading credit. Former additional requirements remain optional historical recommendations. Missing historical ancestors remain an explicit limitation.

A claim is checked against the source passages supporting it, including relevant qualifications and corrections; a long assignment record or older source need not be read whole for one claim. `source_locate` supplies source identity, content version and exact-match offsets without reading credit. `source_passage` delivers bounded exact source content with a current-context/version/range receipt. Offsets use UTF-16 code units of source content, not its serialized JSON wrapper. Search failure proves no absence of evidence, and a truncated passage needs expansion before relying on it.

Writers include the IDs of sources actually relied on in publication review. A writer may also select `evidencePassages` receipts for those same IDs. A content version selects all the passages of that version this context received from the selected sources. Credit stays per receipt. The publication retains selected ranges. A receipt proves delivery alone. It establishes neither support nor complete consultation.

After handoff, a report scribe needs fresh reading for every source it selects, even if it inherited no drafts. Read the whole source or supply receipts for the supporting passages in this context. No page, preparation or complete-candidate reading gate changes.

`source_read` and `source_read_part` retain their complete-source routes. The latter supplies exact JSON segments and grants full-source consultation only after complete delivered coverage in one context. Passage receipts remain separate, including when staged processing across sessions eventually covers an entire source. Staged reading uses existing assignments, scratchpads, handoffs and publications, without splitting admitted sources or automatic extraction.

A reference cites a whole published source. New session reports start as restricted processing records. At commit, every selected source becomes readable in full, even one without a footnote. A passage receipt never limits that release. `citableHere` identifies local evidence. The scribe still checks whether readers may see the entire title and text. The source details remind the scribe when selection would release restricted intake.

For example, a workshop notice gives the delivery hours and a private home address. The assigned report scribe can use `source_excerpt` on this batch's restricted notice. It chooses a safe title and an exact passage giving the hours with their conditions. Cite and select only the new ID for those hours. Omit receipts for the notice. The result explains how to select the excerpt. Making it gives no reading credit. In the first session, a scribe that checked the notice can select the excerpt directly. After handoff, the successor must read the excerpt under its own ID, even when the successor just made it. Reading the notice covers a different ID.

Readers can inspect the selected text and its provenance. The submission and working transcript stay restricted, including in ordinary exports. The service retains the raw work for processing and recovery. Earlier published evidence keeps its original permissions.

For a long source, optional precise passage lookup can spare later readers a long search. Use an actual located passage start, not the beginning of an arbitrary displayed segment. No numerical long-source threshold or requirement to locate every citation is adopted. Page-reference lookup refuses a changed page revision rather than silently following its new definition.

The current TypeScript interface locates exact text within a named permitted source; general source search remains unavailable. The older component combined whole-source semantic and lexical search, with oversized sources lexical-only. That is historical component evidence, not a capability added by passage navigation. Search proves neither absence nor completeness.

Embedding providers are replaceable. Server configuration supplies provider/model access; caller credentials do not silently replace a failed internal resource. Provider calls occur outside database write reservations. Content-keyed bounded caches and change checks avoid needless background work without becoming authoritative evidence. [Runtime](runtime.md) owns pause and lean-operation rules.

The one-time v0.3 import retains exact sources and current pages. Its explicit
reviewed history choice preserves compatible revisions and retirements, or
omits them and retired-only memory when historical reconstruction is unreliable.
That route records the imported current state as one atomic baseline. It never
invents a native worker publication. History and exports identify what was
omitted, including old publication packets and worker logs. Historical submitter
IDs and recorded names remain inert attribution; they grant no access or funds.
The separate account-capture profile retains only sources cited by current pages.
Hidden source submitter and origin fields remain explicitly unknown. The public
description and raw current-reference prefix remain distinct captures; import
does not reconstruct the unavailable full raw description. History and
exports disclose the missing attribution, uncited sources and unavailable history;
the capture digest does not claim a complete original source record.
For example, an imported supplier excerpt retains its wording and author while
the old submitting scribe's execution record may be absent. This exception does
not weaken the records required for new v0.4 work.

### Publication and Work History

Every new or changed factual implication must remain traceable to evidence. Titles, summaries, replies and instructions owe the same faithfulness as page paragraphs.

A commit records exact changes, the previous graph version, publication time, responsible scribe/task and selected supporting evidence. Its summary and explanation say what changed and why. Sources actually relied on remain distinct from all supplied or consulted material. Opening an irrelevant source does not make it support the change.

One session report can lead to at most one publication or none across its task; that publication can serve several contributions. The task and batch records preserve that association. A no-change result leaves durable state and evidence without an empty commit. Task completion messages and batch replies are distinct records with distinct obligations.

Evidence discovered after publication cannot retroactively alter its commit. New editing-time evidence invalidates ordinary review as appropriate. Reorganization can continue source investigation during its final comparison while an unchanged candidate remains bound to review; editing changes that candidate and requires renewed checks.

A repair of omitted system retirement history records the state observed at
repair time. It preserves old revisions, their order and the current page, and
does not invent the original retirement date or reason. The bounded update rule
is in [Founding: versions and updates](cutover.md#versions-and-updates).

Session records connect identity, observed model, timing, exposed transcript, attempts, messages, changes and reported usage. A configured model alias is not proof of what ran. A text projection must preserve genuine repetitions and unmatched records; unavailable projection is not an empty transcript. Raw evidence remains unchanged.

Routine status should not reconstruct all retained history. Keep durable work and evidence available while bounding views, caches and page sizes. Provider usage is not automatically a configured dollar bill. Host manual closure preserves records without rewriting the transcript, sending the unsent items or inventing memory preparation. Losing an acknowledgment is reason to inspect the existing operation, not replay an effect blindly.

### Current limits

- The readable-export command's local selection is one admitted native unit and
  its credential. Descriptor, current host placement and compatible teaching are
  checked before account export. Bare legacy database selection is removed; the
  remote `readable_export` operation retains the same authorized evidence and privacy boundary.

- Removal recognizes ownerless pending handoff runners only through matching handed-off sessions and terminal, settled tasks. Scripted lifecycle checks cover handoff followed by successor completion, while owned, live, mismatched and unsettled cases still block removal. No historical runner states are rewritten.

- Legacy shared-instance removal has fictional source acceptance through `local-remove.ts`: owner preview and expiring state-bound confirmation, explicit stopped-service maintenance, transactional content/pack erasure, selected runtime cleanup and checked WAL truncation. Affected surviving outside contexts retire without replaying admitted effects; deliberate receiving evidence survives. A surviving context with unsent items or sources blocks retirement until its author handles them. Recognized current local profiles support several memoirs and founding/last removal. Known retained formats from released versions remain removable: founding receipts may predate writing guidance, old read links use the containing page for missing origin, null worker-token fields grant no login, older developer feedback retains its original attribution, and system-retirement reconciliation stays intact. Where the report-name migration changed event references but preserved system receipts, each keeps its own original IDs. Surviving owner settings and deliberately queued scribe assignments remain exact. Known legacy startup outcomes without routing provenance retire; old name mappings remain unavailable identity reservations. Unknown historical shapes, orphan runtime files and nonempty OAuth state refuse. Only named/configured files and the known local backup directory are inventoried; external copies and retention are unverified and unchanged. The [transfer/removal guide](../docs/memoir-transfer.md#remove-the-old-local-copy-deliberately) defines the procedure and incomplete-operation resumption. This is not installed acceptance or authorization to remove real data.

- The total-storage alert is reported to owners in the human monitor ([contract](../docs/hosted-menu.md#development-checks-and-observation-contract)); it prompts the retention reassessment above only where a client displays it.
- Current stage execution uses referenced snapshots, keeping each distinct page once. Historical inline arrays remain readable as evidence and can be converted by [offline compaction](../docs/snapshot-storage.md); they are not an active review format. The one-time memory importer omits old publication packets and frozen review snapshots; it does not resume old worker tasks. A real compaction still needs rehearsal and owner approval.
- The 5,000-character refusal lands with #799. Sources admitted earlier keep their size, including some bundling several files without a boundary index; sources already unsent at its deploy are not rechecked.
- An AI reproduces each excerpt in its call, so copying errors are possible. Attaching whole files would be bulk ingestion; exact passage copying from a file, and sources from a phone, remain open.
