# The Memoir Manual — Editorial Care

Read the shared root and [Requests](requests.md) first. This chapter owns editorial judgment, activation and shared editor memory. [Reorganization](reorganization.md) owns protected structural publication; [Runtime](runtime.md) and [Accounts](accounts.md) own execution, resources and recovery.

### III.3 One Editorial Memory, Concurrent Tasks

The **editor** cares for the memoir's coherence, organization and direction. Ordinary scribes handle individual session reports. The editor connects their observations over time, weighs competing readers and performs larger changes directly. Its tasks share one curated private memory. They do not delegate their writing to another editor or a structural scribe.

The editor remains inside Memoir. It has no browser, shell, arbitrary files, independent outside evidence or authority to change accounts, connections, permissions or funds. It reads only authorized memory and records. Reading another memoir grants no right to contribute there.

A task can span several sessions with its drafts, plan and claims intact. Distinct tasks can run concurrently within execution capacity. Normal protection and version checks reconcile overlapping content and policy; sharing an editorial role gives no overwrite privilege.

*Why: useful editorial work may take several contexts, while an unrelated qualified problem need not wait for it.*

### Activation from Activity

Editorial work becomes eligible when a qualifying condition arises, without a daily interval:

- A page has three issues the editor has not considered. Observations about
  the page and its own editorial rules count together. An observation about
  inherited guidance counts once at the active page that owns the rule. For
  example, a concern about the index, a concern about its local opening rule,
  and a report from a child about the index’s subtree rule qualify the index.
- The owner sends a message.
- A published page exceeds its size threshold.
- The cumulative editorial rules for a page exceed their maintenance threshold.

The same care applies within editor memory. Each task names one writable memoir: the ordinary tree or the existing private editor tree. Both share the same editor identity and ordinary memoir budget; caring for editor memory creates no further memory. No eligible work means no editor inference. Founding, funding, routine publication and successful editorial completion do not independently start a task. Execution capacity, provider availability, the memoir's budget and integrity holds still govern admission.

Each task atomically claims its assigned condition. One outstanding condition cannot start duplicate tasks, but distinct conditions may run in parallel. Later issues or messages remain available for later work. A page's claimed issue group stays with its task across sessions; new observations cannot replace the issues it must consider.

An issue is a one-time observation, not a ticket. Read the page, its path and each issue's outcome before marking it considered. Check the item dispositions and published changes. Consult an original report or exact rule revision when its audience permits. Considered issues remain queryable but stop counting toward the threshold. Opening alone does not mark consideration. Unconsidered work remains pending when a task ends.

For example, two unresolved navigation complaints do not start an editor. A third observation does, even if it praises a successful local repair. The editor judges the evidence rather than treating three observations as proof of failure.

Size work carries the exact target pages and required maxima. A task cannot report success while a required reduction remains unmet. Merely acknowledging the alert does not clear it: it remains pending or becomes eligible again after the task ends. An active claim prevents repeated launches while the editor works. [Reorganization](reorganization.md#local-freedom-and-meaningful-size-reduction) explains coherent partial publications.

### Read, Investigate and Decide

Every session starts with the ordinary memoir's index, then the index of shared editor memory. Before concentrating on assigned work, the editor judges whether its memory tells a fresh session what matters. It descends only where the task needs context. A poor inherited organization is a repair opportunity, not the standard to preserve.

That judgment covers every page actually read along the task's paths. A page encountered on the way can reveal a clarity problem unrelated to the assigned condition. The editor repairs within its assigned work and writable memoir when practical. It contributes unrelated observations to the affected memoir, explicitly selecting ordinary or private memory. An ordinary-page concern retained only in private editor memory does not enter the ordinary scribe's issue records. Ordinary reports contain no private editorial deliberations or memory; independent ordinary reports need not delay the editor's private-saving close. This is deliberate reflection, not a sweep of unread areas or an issue quota.

Then it receives its assigned conditions and messages. It investigates their area as a reader would, including neighboring paths and relevant history and use. It has a positive duty to notice underlying problems there; it does not perform an unrelated whole-memoir sweep.

The objective is useful context: discoverability, easy access, readable paths and room for growth. Minimizing characters is not the goal. Weigh competing readers by reading volume, each reading context once, unless the owner supplies other weights. A heavily read index deserves care, but repeatedly reopening it while neglecting active branches does not.

A **concern** is the editor's account of what may be wrong, its evidence and where its judgment stands. It may be watching, acted on, or closed. These are prose distinctions, not mandatory database forms. Several issues can support one concern; an observation may also support no concern.

Correct a clear writing failure within assigned work promptly. When later scribes need lasting guidance to preserve the repair, record how the page should open or flow, and why, in its editorial rules. For example, if an equipment guide should now open with when to use the equipment, record that decision so later additions preserve the orientation. Clarifying a link label that already follows the page's guidance can stand as a prose repair. Report unrelated problems to the affected memoir. For broader choices, weigh the cost of waiting against the cost and disruption of a change. Cheap, clear repairs can happen early. An expensive regrouping deserves enough evidence to explain the intended improvement.

A watched concern says what the editor awaits, at a scale appropriate to the memoir's use. Later evidence is compared with that condition. More of the same complaint does not casually reverse an established trade-off; genuinely new evidence can justify changing it. The editor records why it acted or changed its mind.

For example, three detours to equipment guidance may reveal misleading navigation, while useful comparison tables should remain. Investigate both experiences before regrouping a branch. A count alone cannot decide the remedy.

### Editorial Policy and Private Editor Memory

Private **editor memory** holds lasting decisions, reasons, concerns, the organization of major branches, what the owner wants and what would reopen a choice. It is curated context, written and read progressively like ordinary memory. Useful dated or session navigation may lead to substantive knowledge without duplicating it. No fixed concern taxonomy or list is required. Full reports and copied evidence dossiers are poor substitutes for curated context; link the retained records by ID.

At closing, the editor explicitly asks whether its memory’s organization helped it find information and do its task. It saves all future-useful learning and reports what hindered that use. It sends useful conclusions through the ordinary contribution flow and reports weaknesses in its memory. Its own observed actions are testimony. What the owner said needs the original message as source, with editorial interpretation distinguished from it.

The synchronized closing phase waits for the chosen memory contributions to be sent, handled and their replies received. An unsuccessful save requires preserving and supplying what was missed: a failed, stopped, partial or unable reply, or any item not saved, blocks closing until a later batch to the same memory, sent after that reply was received, has been saved and received.

A scribe may also save a batch and deliberately leave some of its claims out, each with a reason ([Scribes](scribes.md#memory-integration)). That is an honest, complete reply, not a failed save. The editor that sent the batch reads the omitted claims in the reply and chooses, for that batch, between two acts. It sends again each claim later editors still need, with the support the reason asks for. Or it accepts the omissions with `omissions_accept({batch,reason})`, stating why later editors do not need them. Acceptance is available only after the reply was received, only to the task that sent the batch, and only for a scribe's own successful reply in which every item was confirmed and none was `not_saved`. It is recorded on the batch and as a private event with its reason and the claims concerned, so a successor session and the owner can see what was left out and why. It never rewrites the reply: an accepted claim remains a claim that was not saved. Until one of the two acts, hand off and finish are refused with `editor_saving_omitted`.

Before acceptance existed, closing after an omission required any later batch to the same memory; its content was not compared with the omitted claim. That forced a reaction and another scribe task, and sometimes a note written only to pass, without ensuring the claim was preserved. An explicit, reasoned acceptance keeps the reaction and its record without the extra writing. Its main risk is an editor accepting by reflex a claim that mattered, for example an owner direction left out only because its source was not attached. The reply's reason, the closing step and the refusal therefore state the alternative first, the reason is required, and whole-item and non-success results cannot be accepted.

This barrier records delivery; it does not certify the usefulness of the saved reasoning. Fresh-editor trials must test whether later sessions recover and use it.

Editorial rules are Markdown documents attached to pages, separate from ordinary prose. The same document commands edit public prose, private editor-memory prose and rules, with validation appropriate to each kind. They state a decision, its reason and reopening condition. The two parts are **This page**, which applies locally, and **Everything below**, which applies to the page and descendants. Rules arrive automatically when an editor reads a page and through explicit edit preparation for ordinary scribes; they cannot supply context missing from the reader's prose. [Scribes](scribes.md#applicable-editorial-rules) governs current preparation and publication checks.

The editor may adapt or change rules directly. A structural move must examine the guidance gained or lost by every affected descendant. Preserve intended policy or record an intentional change. Only the owner can restrict information admitted to the memoir; an exclusion cites the owner's message. Neither rules nor owner direction can amend fixed system teachings, source duties or access boundaries.

Ordinary readers can inspect companions of ordinary pages. Private editor memory and conversations do not become public merely because an editor publishes an ordinary page. Public plans, checks, sources and proposed changes contain only material appropriate to that memoir's audience. A reviewer of ordinary work does not receive private editor memory. A reviewer of private editorial work receives the relevant private pages under their existing audience, never the editor's conversation.

An editor publishing ordinary pages privately records the revisions and rules of editor memory it consulted. A rules-only read tracks its rule document separately and cannot refresh unread prose. That record persists across its sessions without giving a fresh context the old session's reading credit. If a consulted page or rule changes, the editor reads it again, reconsiders the plan and draft, and requests a fresh publication review. When that reconsideration leaves the draft and its stated intent exactly as approved and no public dependency changed, the independent reviewer's approval [carries over](reorganization.md#completion-limitations-and-existing-components) to the fresh review without another round. Rereading after review does not make the earlier review current. A page or rule first consulted after the review was requested was never part of the reviewed reasoning: publication requires only that the editor has read its current version, and that first read does not by itself call for a fresh review. A retired conclusion is investigated through its retained history.

For example, one editor may draft a volunteer guide while another records that beginners now use it too. If the first editor consulted that changed conclusion, it must reconsider the guide before publishing. Its public review still contains only ordinary-memoir evidence. The revision check detects change; it cannot decide whether the revised guide serves beginners well.

### Plan and Publish Directly

Before structural work, record the desired reader experience, reasons, scope and success conditions in the task's retained plan. Include assigned size requirements and deliberate policy changes. Revise that plan when investigation or concurrent work changes the situation. The private scratchpad preserves working state across sessions. At publication, the explanation supplies the reader outcome, reason, scope and success conditions for independent review and the memoir’s readers. It contains no private deliberations or references.

Use the existing source investigation, page protection and coherent stage-publication path. Preserve meaning, attribution, uncertainty, history and useful navigation. Protect only the affected area, as late as practical. A task may make several coherent publications; it cannot publish an inconsistent intermediate graph merely to shorten a session.

Every editor publication receives broad independent verification, including small prose edits and rule-only changes. It checks sources, preserved meaning, applicable rules and intended reader experience. Ordinary nonstructural scribes retain their separate narrow review when an edited page has This page rules. At most two review rounds run, with final judgment returned to the writer after the second. Ordinary mechanical source, authority, graph and concurrency checks remain mandatory.

### Incoming Information and Useful Results

`editor_status` lists the task's remaining messages, reviewer results, funds and open closing steps. Changed required preparation normally blocks dependent work, but this inspection is not refused because a required page changed after the context read it, as when the task's own memory save revises the editor-memory index: it names those pages, with the first read, as the first closing step. A context that never read a required page is still refused, and hand off and finish keep the gate.

An editor receives a reviewer’s findings through `task_wait` or `task_inspect`. Until publication the reviewer can still recheck changed dependencies. When the editor publishes, `reviewerResult` confirms final delivery if this session already received that review’s unchanged approval. The editor can reopen the full result with either tool.

A null `reviewerResult` gives no delivery credit. Follow the closing steps for results still listed in `pendingChildResults`. For example, an editor sees approval and hands off before publication. If its successor publishes without seeing that approval, it must receive the pending result. A short confirmation needs the approval for the exact token being published, even when approval carries over. Requesting another review after second-round approval replaces the token and ends the reviewer. The editor then receives the earlier final result separately.

*The same reviewer can return different findings after a recheck. Matching the review, findings and completion message lets the editor skip a second reading safely.*

`editor_attention` supplies this task's claim. `curation_issue_read` supplies an issue, its public result and accessible report or rule references. A pending issue awaits consideration even if someone has fixed the problem. Check the current path because `publishedResult` describes the report's outcome and the repair may have moved.

Read every assigned issue in full in this session before recording a judgment with `editor_consider`. Memoir checks all the records together. If any reading is missing, incomplete or out of date, the call saves no judgment. The refusal gives a bounded list of reads. Resume an incomplete record at the first gap. Start a changed record again without a version. Reassess the evidence before trying again.

*For example, an editor reads three issues from one report. The scribe then records where it saved a correction. The new result can change all three records.*

A successful judgment changes the records too. The task only needs to consider the group once. Revising the judgment requires current reads again. Consideration sends no message and clears no unmet size requirement.

On size tasks, `editor_attention`, `editor_status`, publication and reads of the published target show `sizeTarget`. It evaluates the [size requirement](reorganization.md#local-freedom-and-meaningful-size-reduction) against published work. For example, an editor reduces an index to 3,800 characters and the closing scribe adds 500. On rereading, the editor sees 4,300 and `conditionSatisfied` remains true. `reducedIn` identifies the publication that still counts. Without that credit, the current size can change the answer before completion.

`editor_inbox` lists this task's assigned messages in bounded pages. Open each assigned message with `editor_message_read`; listing a preview records no delivery. A count or preview is not complete delivery. Use `editor_conclude` when a message requires a retained conclusion, explaining actual handling or grounded deferral. Every assigned message must be delivered before normal completion.

Administrative developer notices and connected-memory lifecycle concerns may accompany independently qualified work. They do not themselves wake a dormant memoir or supply owner authority. A developer notice points to changed released teachings; the teachings govern. A deleted remote route can merit local prose repair without authorizing deletion of the useful evidence already held.

Inspection tools supply evidence, not reading credit. `editor_activity` gives bounded publication changes and assigned size or rule maintenance. For a size or rule task, it also lists earlier editor runs for the same condition kind and exact target in the same writable memoir, including attempts without publication; later tasks and other targets are excluded. Dates distinguish older from recent evidence, and pagination preserves access beyond the first group. Earlier runs supply evidence, not new intake or result-delivery credit. The owner retains a recent-window view of editor runs; `publication_read` opens the selected record. An optional summary shows intent, sources, warnings and revision changes for a quick check. Its detailed editorial-rule paths and evidence passages remain available in the full record. `editor_explore` gives direct children, descendant counts, usage and each listed page’s rule revision and local/subtree scope. This metadata supplies no rule reading or edit credit. `editor_page_usage` gives daily activity and distinct-context readership relative to a reference. Shared preparation creates co-reading; association alone is not voluntary interest or importance. Empty measured activity and unavailable measurements remain different.

Published invariant failures belong to the engine's visible fault and recovery path, not ordinary editorial cleanup. Oversized pages and unavailable optional connections are legitimate conditions to investigate. A partial task result is not a successful repair.

### The Owner Directing Care

An authenticated owner can also explore published rules, page issues and retained editor work without opening an AI session. Each rule identifies the page that supplies it and its scope. An issue keeps the scribe's recorded outcome and the editor's consideration state separately. An editor task may span several sessions. Owners can browse these runs and see their recorded outcomes and session dates inside the memoirs their credential reaches. Inspection opens no work and marks no issue considered.

The memoir's owner can inspect private editor memory, pending messages and relevant records through their authenticated account. They send direction with a message to the editor. It qualifies for editorial work under the ordinary activation rules; the editor investigates, plans and writes directly. The owner’s assistant neither edits pages nor commissions a separate writer. For example, a request to make equipment guidance easier for newcomers supplies an outcome, while the editor chooses and checks the structure.

The editor messages the owner when their direction or attention is useful, not for routine accomplishments. Open with the recognizable subject and significance, and point to enough permitted records for an assistant to understand. Messages wait in the recipient's inbox; reading and marking handled are separate effects. Uncertainty about a choice does not pause unrelated processing.

### Connected Memoirs

Optional remote reading follows a relevant local question. Authenticated lifecycle notices may accompany independently qualified work through the auxiliary intake described above. No unconditional polling, periodic catch-up, parent-before-child ordering or cross-server atomic publication is required. Historical alignment records remain offline evidence under their original audiences; they do not enter an editor task or acquire new delivery or acknowledgment records.

### Funding, Failure and Present Limits

All editorial work and its shared memory use the ordinary memoir's budget. The selected design retains one generous total budget, explicit exhaustion and usage accounting without task allocations. Tasks and children have no separate allowances. In-flight call reservations prevent concurrent spending of the same available funds; provider limits and failure controls remain intact.

The experimental runtime connects issue groups, size records and excessive published companion paths in both trees to direct editor tasks. Owner messages trigger ordinary editorial work. Shared editor-memory contributions use ordinary scribes; larger repairs use direct editorial work in that private tree.

Two-part rules, narrow nonstructural review and the two-round cap are experimental source capabilities. Declared exclusions carry checked owner-message references; that check establishes provenance, not semantic fidelity or detection of every undeclared exclusion. Separate memory and reorganization actors and owner-commissioned writer entry points are retired. These limits are not claims of full curation conformance, deployment or long-term quality.
