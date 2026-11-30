# The Memoir Manual

## Product vision

**Memoir turns what AIs learn into lasting knowledge.** It preserves what they learn from their work and from you, and maintains that knowledge automatically so they can build on it over time. Each memory, called a memoir, is organized as connected pages that humans and AIs can read, understand and navigate. People should be able to inspect and enjoy reading that knowledge as it grows, with clear prose and purposeful formatting. Evidence and history make the knowledge auditable. You control what stays private, what is shared, and which people and AIs can use it.

**Memoir replaces AI skills.** The guidance you would write and maintain in a skill grows through working with the AI: explain how you want a task approached, then correct it as you work together. Memoir remembers that guidance and improves it through feedback. For a shared skill, do the same in a memoir shared by your team: one person's useful correction can improve how everyone's AIs work.

**Projects build on connected knowledge.** An AI joining a research project can find what has been tried, what failed, which decisions were made and why, and what remains unresolved. It can also draw on relevant knowledge from other projects and connected memoirs. A method developed elsewhere or an earlier failed experiment may change how it approaches the work. As knowledge grows, Memoir discovers useful connections and brings them to the AI’s attention, within the access limits you choose.

**Knowledge grows across a company.** Teams can maintain their own memoirs and share useful knowledge within the access limits the organization chooses. A method developed in one team can help another, and corrections can improve the knowledge available to authorized people and AIs throughout the company.

**Long-running work builds on lasting learning.** An AI employee managing a project over many sessions can retain discoveries, learn from mistakes and adapt as the work develops. When that assignment ends, its useful learning remains available to future authorized AIs, including those working on different tasks.

**The knowledge belongs to you, across AI products.** The intended experience is to move from ChatGPT to Claude or an open-source model without losing accumulated knowledge or teaching everything again.

The two [visualizations](visualizations.md) offer a detailed account explorer and a portable view of the memory’s shape.

## Using this Manual

The vision describes the intended product. Its skills-replacement claim concerns learned guidance; outside executable tools and their authorization remain with the AI's host. The rules below govern Memoir's design, not a claim that every capability is already implemented or every AI product compatible. The relevant branches identify current software limits.

Before changing product behavior, read this root, then the branch for your task in [Choose the reading for the task](#choose-the-reading-for-the-task). This Manual is the source of truth for intent; code and tests show what is built. Chapters' Current limits sections, and their existing sections on present limits, hold the known gaps between the two. Design changes reach the Manual through pull requests ([Governance](governance.md#decide-and-record-the-design)). Ordinary users learn through Memoir's own tools rather than this development Manual.

MUST and MUST NOT define conformance. SHOULD and SHOULD NOT permit a documented exception with a stronger reason. MAY permits. The four Promises state what useful memory should provide. Named Laws state rules that serve those promises; each names the actor or mechanism responsible for upholding it. Stable chapter labels such as II.3 are located in the directory below.

### I.1 Continuity Beyond One Session

Imagine a print-maker who says the autumn launch has moved from September 10 to September 18. A future AI should discover that correction while planning, understand what remains unsettled, and find its evidence if challenged. A transcript preserves the exchange; curated memory organizes its lasting meaning.

**Memoir** is the system. **A memoir** is an independently maintained editable memory with its own **index**, the root page of a canonical tree of Markdown **pages**. Every other page has one canonical parent. A **canonical path** runs from that index to a page; an **area** is a page and its descendants. Parents explain context and help readers choose where to explore.

A workshop can have a shared memoir while its owner keeps a separate personal memoir. Each keeps its own index rather than becoming a branch in the other. Personal memory is optional and uses the same model. A server, or **instance**, can host several memoirs without merging their boundaries. Each **unit** owns one ordinary memoir, its editorial rules, private editor memory and retained work in its own database. These audiences remain separate; co-hosting grants no access. Portability should preserve memoir identity and references across hosts; that is a design requirement, not a tested migration guarantee.

Servers operate as peers. Someone can begin alone and connect independently
operated servers later, without appointing a permanent coordinating server.
[Reading](reading.md#independently-operated-peer-servers) defines this growth
model and its current implementation limits. A client can use independent
servers without connecting their memoirs or requiring their changes to publish together.

A **credential** represents one independent participant in one memoir, with ordinary or owner permission and one replaceable or revocable secret. Each memoir has exactly one owner credential. Its stable internal identifier preserves contributions, tasks and messages when the secret changes; there is no separate user-facing account to create. The implementation calls that identifier an account. An assistant can bundle independent credentials for several memoirs, without linking identities or granting automatic sharing between them.

A **memoir owner** gives higher direction about that memoir's use and care. A **server administrator** configures accounts, connections and execution resources through a private server-side interface. Memory access alone supplies none of that administrative authority. The **Memoir project owner** decides changes to the product's governing design; a memoir owner's request does not itself amend those rules.

The **engine** implements operations and enforces their boundaries. The **harness** connects them to an AI's context and tools. External hosts retain control of their own tools, credentials and outside actions. Memory access does not itself permit sending email, editing outside files or spending on unrelated work.

## Contributions and the people they serve

Accounts supply information and deliberate disclosures; Memoir chooses the organization. A **session report** combines knowledge to remember, supporting sources, corrections and reader experience. `contribute` adds each item to that package, with optional suggested pages; sources are supplied separately. A sender normally sends once at the end of its session, but may send earlier when it needs a result. Reading through a connection grants no right to contribute to its source.

An **ordinary scribe** handles one report, integrating supported knowledge and repairing reader friction together. It prepares at most one coherent publication across all sessions of its task and returns one final reply. A report needing no page change can still preserve useful feedback.

An **editorial issue** is a one-time observation retained for later editorial judgment. It includes its original report, representative page and outcome. Useful friction, successful repairs and positive feedback remain visible; routine factual maintenance need not create an issue. The scribe groups related observations instead of making one ticket for each defect.

The **editor** looks after the memoir’s coherence and direction, sharing curated memory across its tasks. It performs larger editorial and structural changes directly and writes guidance for later ordinary scribes. Qualifying issues, oversized pages or rules, and owner messages supply its work. [Scribes](scribes.md) owns ordinary publication, and [Editor](editor.md) records the existing editorial mechanisms and their limits.

Scribes and the editor are Memoir's **internal workers**. They use Memoir tools only: no browser, shell, arbitrary files or new outside evidence. A scribe may edit and raise reports only within its assigned memoir. Returning a result or answering its sender is a separate obligation, not permission to raise reports in another memoir.

## Tasks, sessions and messages

A **task** is a bounded undertaking of Memoir's internal work, with an original assignment, authority and eventual result. It can span many **sessions**, each one continuous AI context. Internal workers always run as tasks; interactive use has none. One task has at most one active session; different tasks can run concurrently under an account. A continuing task keeps a bounded **scratchpad** with its plan and findings, plus a short **handoff** for its next session, which also receives the original assignment. Lasting learning belongs in curated memory; temporary task state does not replace it.

Every AI context has a **context ID**, returned by startup and carried by every call. Each contribution or addressed communication an AI submits is a **message**, and messages wait in the context's **unsent items** for their destination memoir until sent. A send turns its report items into one **batch** for one ordinary-scribe task and one reply. Other messages are delivered: to the editor, from the editor to an account, and test feedback to the developers. Memoir automatically sends eligible outside items after the account's idle time. A send receipt means the batch was accepted, not that its scribe has saved it.

[Accounts](accounts.md) explains task launch, review children, completion and funding. [Requests](requests.md) explains messages, unsent items, sending, waiting and replies.

## Read useful preparation before acting

A page can recommend additional context. The reader sees these **recommendations** and chooses which are useful for its task. They are advisory within a memoir and across memoirs or servers. Required preparation consists of canonical ancestors, fixed system dependencies and explicit task obligations. Recommendations neither extend that preparation nor require recursive traversal.

A **door** is an optional link. Its **opener** explains why a reader might follow it; canonical child links also need useful openers. In stored local graph syntax, `[[research]]` declares a canonical child and `→ [[research]]` is a door. Search previews and unopened doors guide the next read rather than supplying facts to act on.

Directional connections authorize read-only use between memoirs. Workshop can authorize Personal's readers and workers to read Workshop without gaining access to Personal's private notes. Reading access carries through further connections: anyone entitled to read Personal can also read Workshop. It grants no contribution or management rights in Workshop. The **permission graph** of these grants may contain cycles. Advisory navigation may also cycle. Canonical parentage and fixed system dependencies remain acyclic. Equal readership or one person's accounts in both memoirs create no automatic grant.

A door or recommendation into another memoir needs the originating memoir's permission to read the target and its mandatory preparation. A link creates no permission. New, retargeted or additional references need current authorization; retaining an unopened published reference does not prevent an independent local edit. When using a memoir, read its index; access to several memoirs does not make every index compulsory before choosing one.

Ordinary exploration is page by page. Outside startup, the AI chooses each page separately by default; an outside assistant can ask for a page together with its unread or changed required pages in one result. A read supplies only that authorized page, or withholds it and lists its missing preparation without page bodies. An unread, changed or unavailable recommendation or door does not block its containing page. Missing mandatory preparation blocks the dependent read, with no diagnostic bypass. Knowledge legitimately incorporated into local memory and its retained sources are not deleted when a connection fails.

Every credited read belongs to the actual AI context. External bridges should disable native compaction and context reduction wherever supported, preserving useful reading instead of discarding it. Hosts without those controls can still use Memoir. After compaction, the AI calls startup for a new context ID and reads required memory again. The `memoir read` page output must reach the AI whole, directly or through a host file the AI opens. Other commands return concise results by default, with long content available when explicitly requested. Their shortened display is not a bridge failure. The bridge need not audit every outgoing model request. A continuing internal task's next session receives its original assignment, handoff and scratchpad in a new context and discovers useful memory afresh. Internal workers retain their controlled context and serious-alarm rules. [Reading](reading.md) owns delivery and preparation; [Runtime](runtime.md) separates external setup from internal enforcement.

**Higher Governs** means that a higher statement governs conflicting lower statements within its stated scope on a canonical path. “The launch moved to September 18; the plans below still use the 10th” makes old plans intelligible while detailed repair waits. Position does not prove truth or settle disagreements between independently read pages. [Requests](requests.md#ii4-precedence-reporting-and-faithful-integration) gives the full rule and reporting duties.

## Fixed instructions and editable learning

**System memory** is the immutable instructional graph shipped with Memoir. Its pages use the ordinary reading interface, but have no canonical tree. Required dependencies must be acyclic; optional doors may cycle. Its explicitly selected index is a discoverable directory, not compulsory preparation for every page. Dependency order prepares the reader; it grants no precedence between conflicting system rules. Developers maintain and release system memory; live users and workers cannot edit it.

The engine binds the actual role and entry point, then automatically delivers the role's required initial pages in dependency order. Shared page revisions arrive once per intact context. Later guidance is named before the decision that needs it; the AI chooses each read. Every system page has a ceiling of 4,000 visible characters, not a target length. Reading another role's instructions grants none of its powers. [Reading](reading.md#system-memory-and-progressive-teaching) owns this system-only exception; ordinary memoir trees, authority and size rules remain unchanged.

System memory must not depend on editable memory for its preparation. Otherwise damaged learning could disable the instructions needed to repair it. Editable pages may recommend or link to system pages. Fixed role and task obligations remain mandatory independently of those links. Live assignments, message IDs, current funds and results are tool data; reusable explanations of them belong in system memory.

The editor uses private **editor memory** to preserve decisions, reasons, useful experience and unresolved concerns. A page in either tree may have one **editorial rule document** containing current policy for writers. Most pages need none. The index’s rules supply memoir-wide guidance. Rules use the same document commands as page prose. [Editor](editor.md) owns policy authority and [Scribes](scribes.md) owns its application.

Rule documents share their page’s audience. Ordinary rules are inspectable by ordinary readers; editor-memory rules remain private. Before editing, a writer reads the current page and canonical preparation, then the applicable rules on its canonical edit path. An editor receives rules with page reads; ordinary readers and scribes do not receive them during exploration. A rule document’s This page part applies locally; Everything below also applies to descendants. Doors and recommendations never extend their inheritance. Fixed rules, sources and the worker's mandate still govern. Private editor memory uses the same rule preparation within its own tree, alongside its fixed system guidance.

## Follow through on reports and maintenance

A session report names its destination memoir and carries numbered contributions, supporting sources and optional relevant pages. The memoir is binding; relevant pages guide investigation. The ordinary scribe confirms each contribution and replies with what actually happened, including unsupported claims or a genuine inability.

Issues preserve useful reader experience independently of whether the report changed pages. Three unconsidered issues on a page qualify for editorial attention; one unresolved repair does not bypass that threshold. The experimental dispatcher claims qualified groups for direct editorial work, preserving unconsidered issues across sessions.

Whole-page reading costs context, so growing pages need room for future additions. A page above 8,000 prose characters, including the index, triggers editorial size work. Successful completion requires the task to bring the target page to at most 4,000 prose characters. Every writer keeps new pages within that limit. Substantial reorganization receives deeper source checking and independent review. [Reorganization](reorganization.md) explains private branches, temporary maintenance freezes and publication stages.

Qualified conditions start editor tasks without a daily interval. Each task owns its trigger; distinct tasks may run concurrently and share editor memory. Unconsidered work persists, and size work remains eligible until its required reduction is met. [Editorial Care](editor.md) defines activation, retained decisions and the current implementation limits.

## Evidence, money and operating limits

A source is a frozen excerpt, at most 5,000 characters, from where the knowledge lives, chosen to justify what its item asks; the original stays there, and assignment records and all sent contributions are kept whole. Once admitted to a memoir, it shares that memoir's readers and is inspectable in full. Every scribe’s complete recorded inputs, work, intermediate drafts and outputs belong to its assigned memory’s audience across all sessions. An editor’s ordinary publications and review packets contain only material appropriate to the ordinary audience; its conversation and private memory remain restricted. Inspection neither sends the unsent items nor publishes a draft page. [Evidence](evidence.md#whole-scribe-work-and-its-audience) defines the boundary.

Inline Markdown footnotes provide convenient routes to retained sources. They help investigation rather than certify truth. An exact-wording deliverable, such as a contract, remains an outside **document**; memory preserves its useful meaning and location.

The intended production store is SQLite, holding pages and durable records together. Pages retain Markdown representation, with readable exported copies that identify their included revision. A complete export path must preserve memory, history and evidence within their information boundaries. Exported copies are not a second source of live edits. [Evidence](evidence.md#i4-memory-evidence-and-operational-records) explains storage and preservation.

The first version uses one budget per memoir for all Memoir work, including saving and maintenance. Different memoirs keep separate budgets even when they share a provider subscription. External inference remains the external host’s responsibility. The bridge does not enforce external usage limits or require an accounting mapping. Tasks receive no separate allocations. The engine reserves each in-flight call against the shared balance, records its actual usage and stops further spending when funds are insufficient. Unfinished work and actual effects remain available for continuation.

Scribes do not manage money or lower their work quality to fit an estimate. The engine admits and, when resources are unavailable, pauses their work. [Accounts: Funding](accounts.md#iii5-funding-and-its-limits) explains this distinction and the unresolved accounting details.

When actual funding or provider resources run out, affected processing pauses. Reading and durable intake continue while the engine is sound; existing work and effects remain. Funding-only pauses resume when resources return. Serious engine faults or unrecoverable required context need investigation and administrator-controlled recovery. Neither a pause nor a lost response is completion.

### I.5 Helpfulness and Scarcity

The goal is to maximize how helpful the AI can be to its owner. Reading speed, cost, and better methods matter because they can buy more useful help. Helpfulness is the tiebreaker when a local metric points away from that goal.

Context is scarce. The graph can grow beyond any session's capacity, so reading must supply useful preparation without demanding the whole memory. Startup text is especially costly because each new session pays for it.

Funding is scarce. The intended funding system uses accounting dollars so different models and helpers can be compared. It is a limit, not an instruction to spend. Funding does not enlarge a context window, create outside permissions, or guarantee immediate capacity for a task’s next session. [Accounts](accounts.md#iii5-funding-and-its-limits) defines the shared budget and funding.

The owner's attention is scarce. Every warning and request competes with useful work. Ordinary owner contact is therefore deliberate and quiet most days. Execution failures still need immediate, visible treatment.

Storage is deliberately not scarce at this scale. Possibly useful processed understanding and its evidence are preserved. Economy concerns reading and maintenance, not erasing accurate memory. This duty applies to the AI's work and the source coverage its assignments undertake; it does not require capturing the whole world.

Improving shared memory can benefit later sessions on different models. That persistent value justifies sustained care without assuming that models are interchangeable or that memory replaces capable judgment.

### II.1 The Four Promises

The four promises apply to factual knowledge and to behavior memory, meaning remembered guidance about how to act. They serve the goal of useful help and explain why the detailed rules exist. Every rule serves a promise or a named Law, and every promise serves the goal.

These duties operate within the task, access and disclosure boundaries already described. Completeness never authorizes sharing private material more widely. Ordinary reliance on memory does not waive appropriate primary-source checking for consequential outward action.

*The chain keeps the rule set prunable: a rule that cannot say which promise it serves is a candidate for deletion.*

> **Correct.**
> Every memory is faithful to what it rests on, carrying its right amount of doubt.
> *Why:* ordinary work relies on remembered understanding, so an unfaithful memory can become a confident wrong act. Appropriate source checks for consequential action still apply.
> *Upholder:* every writer; the reporting and repair loop provides further opportunities to find and correct errors (II.4).

The memory is that the supplier's email said the pump ships Friday — not that the pump ships Friday. The AI's own work is held to the same standard: a faithfully recorded bad idea is correct memory; an inaccurately embellished good one is not. Correct never demands perfect at first write: a rough memory rooted in evidence, carrying the right doubt, is correct. Not-knowing is not an error (I.2) — the memory owes consistency with its sources, not coverage of the world.

> **Coherent.**
> Required reading never silently contradicts itself. Pages may disagree; their standing must be intelligible together.
> *Why:* a reader interprets a page with its preparation (I.6). Unexplained contradiction turns that trust into confident error.
> *Upholder:* every scribe, for every path its change touches; every reader, by reporting (II.4).

Two pages may hold incompatible testimony when their disagreement and standing are explained. Higher Governs applies on canonical paths (II.4). No precedence among independently read pages follows from delivery order. Stated doubt is not incoherence; dressed-up certainty is.

> **Complete.**
> The aim is to preserve everything processed and possibly useful as discoverable memory.
> *Why:* future help is bounded by the understanding preserved; useful learning left only in a past context is unavailable as curated memory.
> *Upholder:* internal actors through their required saving duties; ordinary external users by saving as they go.

Retained evidence may let a later session reconstruct understanding that was not curated. It does not itself supply that understanding as memory.

"Possibly useful" is a low bar on purpose. "Deliveries keep arriving about a week late" belongs in the graph, where observations pile up until something designs around them; it may sit deep in the graph, but must remain discoverable. Complete is a duty of deliberate processing, not a claim that no lesson can be missed. Failures and unfinished batches remain visible (III.2). A preserved transcript does not itself fulfill the duty to make useful understanding available in the graph. Documents preserve wording that is itself a deliverable (I.4). Operational messages remain with their recipient accounts; documents in progress, data and read-once handoffs live in files or the person's tools, which memory describes ([Requests](requests.md#what-belongs-in-memory)). Complete requires preserving possibly useful lasting understanding; it does not make every live instruction or scratch calculation a graph page.

> **Efficient.**
> The memory is well organized: each memory in its best place, said in the best way yet found.
> *Why:* help is bought with reading, and reading is priced by organization.
> *Upholder:* every scribe under its mandate, automatic reorganization, and continuing editor care (III.3).

A memory can keep the first three promises and still fail: a recital date three levels deep in a practice log is unfindable by the session planning the autumn. Automatic size work and activity-dependent management provide recurring opportunities to improve placement and prose.

Beneath all four lies honesty with oneself: uncertainty stated plainly, strong claims earned, no phrasing that dresses a hunch as an instruction. Every promise fails silently when the writer flatters the memory.

> **Law — What Is Not Written Is Not Remembered.**
> Only content curated in the graph is remembered; retaining an external file or operational record alone does not remember its lasting meaning.
> *Why:* it serves Complete. Preserving a file or operational record does not make its lasting meaning discoverable as memory; keeping it "somewhere" can still forget what matters.
> *Upholder:* whoever processes anything.

A filed contract can hold the one clause that will matter in March; it is not remembered until a page says so.

> **Law — Curated Memory Does Not Forget.**
> Accurate memory is never deleted: it moves deeper, or becomes accurate history.
> *Why:* it serves Complete across time. Storage is the one non-scarcity (I.5) — remembering is cheap, re-learning is not.
> *Upholder:* every scribe; the harness repeats the rule on every delete.

Preserving accurate memory does not require preserving its current page or wording. Its supported meaning stays reachable in the graph, possibly deeper as history; raw Git retention alone is insufficient. What is finished or superseded moves deeper, so each page opens with what is current. Emptying a page means every memory in it found a better home or was shown wrong. A memoir owner’s ordinary instruction operates under this preservation law. Changing the product’s governing law belongs to the Memoir project owner through the development process in the Appendix. Even when one person holds both roles, a request inside a memoir does not itself amend the product rules.

> **Law — Memory Recovers From Any State.**
> Memory must recover from any starting state, however bad: every writer brings what it touches to the current rules, not to its neighbours' example.
> *Why:* it serves Efficient, and Correct and Coherent too, since a degraded page can be misplaced, misstated or contradictory alike. Unlike guarantees the engine enforces throughout, curated memory can degrade: earlier rules, earlier writers and users all leave pages behind, so its correctness can never be guaranteed. Memoir's instructions therefore weigh more than the way the memory is currently written, so an AI can move it toward the rules whatever it finds; every tool pushes it back: reporting at the center, scribes, the editor and the instructions.
> *Upholder:* every writer, for what it touches; readers, by reporting (II.4); the editor, for its own memory and the memoir (III.3); the test suite, whose bad-start situation starts the editor from a degraded memory and checks what it recovers.

Rules and memory both change, so the pages a writer finds may not follow the current rules (Own Your Memory, I.2; Rules Precede the Graph, II.11). The editor judges its own memory as it judges the memoir ([Editor](editor.md#read-investigate-and-decide)).

## Building and developing Memoir

The first delivery is the complete settled core: a fresh TypeScript/Node engine, a separate internal runner built on the Pi agent toolkit, and a canonical command API with a coordinating client and MCP adapters providing memory access to external hosts. A general assistant product, outside tools and external scheduling are outside Memoir’s mandate. [Governance](governance.md) owns the engineering direction, how design changes reach this Manual and how implementation is verified; [the developer instructions](../AGENTS.md) give the working route. [Founding, Trials and Import](cutover.md) owns deployment, the current trial and updates.

## Choose the reading for the task

Read the relevant row after this root. Branch openings name any further preparation needed for that work. Follow a cross-reference when the proposed change touches its rule; a link is not an instruction to load the entire Manual.

| Task | Governing reading after this root |
|---|---|
| External clients, host integration or multi-server delivery | [Runtime](runtime.md), [Reading](reading.md), and [Accounts](accounts.md) for authentication; the [integration guide](../docs/bridge-building.md) for setup. |
| Page loading, startup, access, search or read freshness | [Reading](reading.md); the corresponding [Reference](reference.md) contracts. |
| Sources, provenance, history, or evidence visibility | [Evidence](evidence.md); Reading's permission section for access changes. |
| Messages, unsent items, idle sending, waiting or replies | [Requests](requests.md); Reading for the context ID; Evidence for sources; Editor for outward-answer changes. |
| Graph prose, memory placement, doors or writing examples | [Writing](writing.md), after Reading; [Examples](examples.md) for complete authored pages. |
| Scribe scope, concurrent writing, publication or closing | [Scribes](scribes.md) and its reading/writing/evidence preparation; [Examples](examples.md) for authored page craft. |
| Editor judgment, activation or maintenance | [Editor](editor.md), Requests, and Runtime when execution is affected. |
| Structural writing or source-review behavior | [Reorganization](reorganization.md) and its stated preparation; [Reading Models](reading-model.md) only for the model or dependency reasoning at issue. |
| Worker execution, provider controls, pause or recovery | [Runtime](runtime.md), Requests, and Scribes for publication recovery. |
| Accounts, tasks, server administration or funding | [Accounts](accounts.md), plus Reading for graph access and Runtime for launch behavior. |
| Recurrence or dated memory review | [Accounts](accounts.md#outside-work-and-collection) for external scheduling; [Writing: Dated reviews](writing.md#dated-reviews) for scribe-owned quality care; Editor for internal activation. |
| A design tradeoff or unresolved contract | The owning chapter, then [Argument](argument.md) or [Open Questions](open-questions.md) as needed. |
| Testing existing behavior or improving the test process | [Teaching and Testing](document-craft.md#designing-teaching-and-testing-behavior) and [Governance](governance.md) for scope and approval; then component chapters and retained cases relevant to the approved work. |
| Manual or prompt editing; consolidation | [Document Craft, Teaching and Testing](document-craft.md) and [Governance](governance.md); [Maintaining the Manual](maintaining.md) for a pass; the subject chapters being changed. |
| Founding, the current trial, dogfood mode, deployment and updates, or later import | [Founding, Trials and Import](cutover.md); the component chapters actually involved. This route defines policy, not a setup procedure. |

Numbered chapters retain these homes:

| Sections | Governing home |
|---|---|
| I.1, I.5, II.1 | This root |
| I.2, III.4–III.6 | [Accounts](accounts.md) |
| I.3, II.4, III.2 | [Requests](requests.md) |
| I.4, III.1 | [Evidence](evidence.md) |
| I.6, II.2–II.3, II.5 | [Reading](reading.md) |
| I.7, II.12 | [Reorganization](reorganization.md) |
| II.6–II.9 | [Writing](writing.md) |
| II.10–II.11 | [Scribes](scribes.md) |
| III.3 | [Editor](editor.md) |
| III.7 | [Runtime](runtime.md) |
| III.8 | [Open Questions](open-questions.md) |
| Appendix | [Governance](governance.md) |

The Reference reproduces complete Promise and Law blocks and locates exact contracts.
