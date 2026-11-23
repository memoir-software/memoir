# The Memoir Manual — Document Craft, Teaching and Testing

This branch governs writing the Manual, designing delivered AI teaching, and checking both understanding and actual use. Read it before editing the Manual or prompts, or planning a test of Memoir behavior. The house style and verification sections apply to Manual changes; “Designing teaching and testing behavior” also covers role-specific preparation, trials and development feedback. [Governance](governance.md) supplies product authority and engineering principles.

The style below is binding: a violation is a defect, as a wrong cross-reference is (constitution rule 6, Appendix). [Writing](writing.md) owns graph prose craft, and [Examples](examples.md) supplies complete pages. The closing annex preserves requirements for teaching that craft to scribes.

## The house style

Six rules, and one more about where checklists may live. Every writing rule gets its bad/good pair — here as everywhere. Conceptual diagrams and mathematical models state their assumptions and limits; visual polish never promotes a proposal into law.

**Rule one — short sentences, plain words.** One idea per sentence; most sentences under twenty-five words. The test: a sentence carrying two asides, or three clauses chained by dashes, gets split.

Bad: "The runner — which owns the lifecycle, though never, of course, the judgment, which stays with the AI — spawns, captures, and ends scribes, and also notifies."
Good: "The runner owns the lifecycle: it spawns, captures, notifies, and ends. Judgment stays with the AI."

**Rule two — rule first, reason after.** State the rule plainly; give the reason set apart — as a short italic paragraph when it can stand alone. Reasons are never dropped (constitution rule 4); they are separated.

*Why: a rule buried inside its own justification is easy to misread and hard to quote.*

Bad: "Because two pages that each claim the same fact drift apart as edits land on one and not the other, every atomic memory has one home."
Good: "Every atomic memory has one home. *Why: a memory written twice becomes two copies updated apart.*"

**Rule three — show, don't only state.** Every load-bearing rule gets a concrete example; every writing rule gets a bad/good pair. Examples come from the imaginary instance — never a real person's life, because the Manual ships with the engine and contains nothing personal.

Bad: "Uncertainty is written plainly."
Good: "Uncertainty is written plainly: 'Northfield's email of 2026-08-10 says the regulators are backordered; the order portal still showed 2026-08-22 as of 2026-08-14 — unconfirmed.'"

**Rule four — coin few names.** Coin only when a term recurs across chapters; otherwise the plain phrase. Every coined term is bolded once at its definition and gets one line in the reference branch's glossary. The glossary growing is a warning sign, not a convenience. Two tests keep the pressure on. The citation test asks whether another chapter cites the term or the teaching needs it to name an actor or object. Either reason can justify a bolded name. A coinage used once merely to decorate an already clear concept becomes a plain phrase. The usage test concerns how the owner uses a name. If that use differs from its definition, or the owner uses another name, the AI points out the mismatch. The owner accepts or rejects the name. A rejected name becomes a plain descriptive phrase, unless the actor or object needs a replacement name for teaching.

Bad: coining "the envelope" for the header fields, used once.
Good: "the header fields."

**Rule five — one home per concept, terms before use.** Each concept has one authoritative definition in its owning chapter. The root and task branches may briefly recap it to orient their readers, with a pointer to that home. A recap must preserve the definition's meaning and limits, never supply a competing version. Each reading route introduces necessary concepts before using them: problem before design, design before contracts.

*Why: divergent definitions leave readers unsure which governs. A limited orientation recap can make a task route usable without requiring unrelated chapters.*

Bad: system memory explained afresh in three chapters, slightly differently each time.
Good: defined in II.3; a task route briefly calls it “the immutable instructional graph” and points to that definition.

**Rule six — repair by rewriting, never by patching.** When a reader stumbles, reorder, simplify, or cut — never bolt a defining parenthetical onto the passage that failed. And no self-commentary: the Manual never remarks on its own prose — it just says the thing.

*Why: accreted glosses are how a document becomes dense enough to need a full rewrite.*

Bad: "One honesty note on the surface itself: what follows is somewhat simplified."
Good: the simpler statement, said directly.

**The checklist rule.** Compressed checklist-sentences belong only in the reference branch and in tables. The narrative chapters stay prose, written for a reader who arrives with no prior knowledge and reads once, in order. A budget is met by carrying less, never by compressing what is carried — fewer sentences, not denser ones.

## Designing teaching and testing behavior

Tool responses carry only what the calling AI needs for its next decision or action. Long IDs, internal state and complex JSON stay out of ordinary results; anything complex, such as a source ID, is obtained through progressive discovery with dedicated commands. Routine results do not echo the submitted text or repeat instructions already supplied: adding an unsent item confirms it briefly, and listing the unsent items shows the items. Full records and further guidance belong behind discoverable inspection commands and help, or at the phase that needs them. Keep necessary context, errors and consequential state changes visible. This rule removes repetition; it does not truncate requested pages or evidence.

*Why: every field in a result costs context and invites misuse, and a value needed rarely is cheaper to fetch when needed.*

Begin with the reader's job and governing constraints before using existing modules as an outline. Identify every intended recipient: ordinary interactive and unattended accounts, ordinary scribes, editors and reviewers have different duties. Common wording must fit each actual recipient. Designing immutable system memory is a substantial part of implementation and develops alongside capabilities. It prepares each role; editable pages supply relevant learned context. General teaching must work across personal and organizational memoirs without imposing the test graph’s taxonomy or depending on editable memory for its own validity.

System instruction pages follow [Reading's graph and delivery contract](reading.md#system-memory-and-progressive-teaching): one authored home per shared instruction, automatic initial preparation, and explicit later reads before the decisions they govern. Each page must fit within 4,000 visible characters. The ceiling limits growth; it does not justify dropping needed explanation or filling short pages. Keep the exact visible-text counting method with release validation.

Measure the whole delivered journey, including initial preparation, required later pages, tool definitions and any test-mode teaching. Report these separately from knowledge, evidence and live task data. Moving text to another compulsory page does not reduce the total. No combined startup character target replaces the per-page ceiling. For example, a short writer startup still pays for publication guidance when the writer reads it before publication.

Before repairing a failed interaction, reconstruct the actor's actual path. Inspect its assignment, available tool descriptions, ordered page and source deliveries, calls, results and feedback. Locate the decision where its experience diverged from the intended work. Separate observations from the actor's explanation and from your causal hypothesis. “The instruction was delivered but not followed” identifies a failure, not its cause. Investigate information, framing and tool design before attributing the result to model weakness. A capable model still needs an intelligible task and discovery path.

Repair the root cause, not the symptom. Ask why the failure happened, then why that cause existed, about five times, until the cause can be changed where it arises. An independent AI with time to think and the governing Manual chapters performs that analysis, so the fixer's first hypothesis is tested rather than confirmed. When the root cause is a product question, the project owner decides it.

*Why: a symptom fix adds an instruction, special case or message that every later change must carry, while the cause keeps producing new failures. With many issues now fixed automatically, these patches accumulate as technical debt.*

Use that diagnosis to choose what belongs in initial preparation, at a decision point, behind discoverable help or in a justified checklist or engine check. For example, if a reader guesses citation syntax without opening available help, inspect the tool-choice moment before adding a reminder to closing. Compare plausible explanations and use a bounded test that could distinguish them when the cause remains uncertain. Actor feedback and cold reads help reconstruct the experience; neither proves a private mental cause. Prefer removing confusion to accumulating safeguards around it.

Verify the summarized brief against original instructions, including exclusions and rejected alternatives. An informed reviewer forms an independent needs list before seeing the author's plan for meeting those needs. The writer then composes the complete delivered experience: startup, real preparation pages, help, command responses and closing. Module factoring has one purpose, maintaining shared rules without losing role clarity. A capability needs useful help at the point it is needed, not a help topic merely because a source file exists.

Preserve teaching of Memoir’s purpose, ordinary reliance on curated memory, and why memory items and reports matter. Teach the memory boundary from its goal, in one paragraph saying that Memoir builds context for future AIs and what therefore lives in memory or elsewhere ([Requests](requests.md#what-belongs-in-memory)). The discoverable page `system:what-memory-is-for` is a broad guide: many example setups and good practices for organizing a memoir, from which a person decides with their AI, for example during onboarding. An unavailable operation must accurately report any effects and offer an honest next action at the capability. Do not turn implementation bookkeeping into the reader's assignment. Clarity outranks length; reduce irrelevant topics before compressing necessary explanations.

Reusable scenario-testing machinery is a first-build requirement alongside ordinary tests. It must let developers select an isolated test memory, define a scenario and assess what happened as the memory changes. This supports repeated scribe, repair and evolving-memory experiments without rebuilding bespoke infrastructure each time. It does not require anticipating every future scenario. Start reusable recording early.

Every behavioral change receives focused checks for its affected contracts,
including relevant scripted end-to-end and failure/recovery cases. Shared engine,
authorization, publication, teaching, dependencies, test infrastructure or uncertain
impact requires the complete scripted suites. Inert prose changes receive document
checks; executable instructions and tested setup examples are not inert prose.
For example, a wording change to an overview needs a factual and link check,
while a changed install command needs its installation test.

Run complete fast and slow coverage once on the integrated runtime candidate
before merging to the release branch or deploying, and for every release candidate.
Required checks must pass. A failed, cancelled or unexecuted required check
blocks promotion, including a failure present on the predecessor. Keep optional
model checks visible as separate evidence and follow their own trial requirements.
This retains coverage of unsent items, sending, waiting, idle sending, held-batch
recovery, restart after compaction and every message kind. Reuse passing evidence
only while the relevant code, dependencies, runtime and environment stay unchanged.
Do not run competing full suites on one development machine. Keep isolated fixtures,
the current regression guarantees, failed evidence and the distinction between
focused and full acceptance. Reassess affected tests whenever a contract or its
test harness changes, and use the pre-version Manual audit to review coverage.
Consolidate or retire a test only when a named executable witness preserves its
current guarantee, or a recorded product decision retires that guarantee. The
[contributor guide](../docs/contributing.md#propose-a-change)
gives the selection procedure and resource controls.

*Why: repeating unrelated suites on each small edit consumes developer time and
machine resources without examining new behavior. Focused checks shorten iteration;
complete integration gates retain protection against interactions.*

Real-AI scenarios in a fictional memoir run before each version. The editor also has situation tests: fictional memoirs that each state what a good editor does, run with the configured editor and graded by an evaluator AI against that expectation. Run them before and after changing editor teaching; mechanics checks alone, such as an outcome reaching the editor's inbox, say nothing about its judgment.

Testing and prompt/tool tuning deserve a significant share of development time; they are a core part of finishing, not a final polish. Passing code tests does not establish reliable model behavior or memory quality.

Code checks, cold understanding and actual use answer different questions. A cold reader receives its actual role, task and preparation, never an answer key or the writer’s desired interpretation. The machinery must support fresh readers following different actual system-memory paths, so each role’s delivered preparation can be tested for coherence and usefulness. A separate actual-use actor exercises the relevant interface without hidden desired outcomes. A source-aware evaluator distinguishes successful protocol from faithful content and retains contradictory or negative evidence. Give each claimed result its actual source version, model and scope; local wording rechecks are not fresh reruns.

Judge usefulness over repeated contributions, reading and repair as well as individual results. Perfect prose at every edit is not the objective. Stronger checks can reduce mistakes while increasing latency, context, calls and complexity; later information and reports can support effective correction. Compare those costs with the consequence of the error and how reliably later use discovers and repairs it. A recoverable stale description and a privacy failure do not warrant the same tradeoff. Preserve the governing faithfulness, history, authority and serious-failure rules. An imperfection alone selects neither a launch blocker nor a new safeguard, and a working repair loop is something to test rather than assume. Bounded system-memory pages help resist instruction growth; they do not certify clarity.

For inexpensive development trials, judge the total cost of obtaining a useful
result, including the development sessions needed to prepare, diagnose and repeat
work. Restrictive artificial call, invocation or elapsed-time caps can make that
total higher by stopping actors before their review and saving finish. Use active
supervision instead: observe progress, recurring errors, elapsed time and available
usage, and stop for an actual problem or unexpectedly large resource use. Existing
status and graceful-stop operations should normally suffice. Small limits remain
useful in deterministic tests whose purpose is to verify those limits.

Preserve unsuccessful attempts and inspect their effects. Once a failure is
understood and a repair verified, continue testing within existing authority;
an earlier attempt ending does not itself require another development session or
owner prompt. This supervision does not waive context capacity, product funding,
permissions, source preservation, serious-fault handling or provider limits.

Optional test mode, a trial and dogfood mechanism, records instruction, help and tool feedback from every participating role: ordinary readers and contributors, scribes and the editor. The official release does not ship it, including the `feedback` command, the `sys_testing` page, the developers' inspection command and its wrapper, and the stored host and sender fields. Startup announces it in one line. Feedback is the unsent-item kind addressed to the developers ([Requests](requests.md#messages-unsent-items-and-sending)), stored in the instance database for development inspection rather than duplicated as ordinary reports. When the process accepting an unsent feedback item has a stamped installation, the private feedback inspector can show that commit. The item can describe an experience on a different build. Unknown intake versions stay unknown. Each feedback item records its host: the client identity an outside host reported when its context started (the HTTP User-Agent of the endpoint's startup request, sanitized and bounded), or `internal` for Memoir's workers. It also records its sender: the account and memoir of the session that sent it, so a developer can trace a problem to the host or memory that holds it. Host and sender belong to the developer audience, including private feedback intake; ordinary readers and AIs do not see them. The AI is told that developers see its account and memoir. Since a host's identity seldom names its model, an outside reflection names its host app and model itself. A send from a context with no feedback item yet returns a one-line reminder to add a reflection. In an owner-run trial this feedback remains invisible in ordinary replies; it does not turn the owner into a supervising test AI.

A reflection concerns Memoir itself. It names suggestions and missing capabilities that would have helped the task, and at least one system instruction, system passage, tool field or step that cost time, misled, or was read and not needed for this task, with what it cost, or says none was (D-525, revised in #869). It reports the actor's experience, not a hunt for duplication in the text it was given. Most of what an actor reads is memoir pages, so an open "passage" drew memoir content into the developer channel; a memoir's pages are improved only through its own reports (#996). A reported problem quotes the exact call and what Memoir returned, since attribution names the memoir but does not let a developer read it. Normal stored-page reporting and serious-failure stopping still apply.

The supervisor checks that the reflection was retained before calling the trial complete. Submitted feedback follows the private GitHub intake contract in [Founding](cutover.md#learning-through-trials), with its current implementation limits. Human triage assesses usefulness, duplicate reports and labels. References to private runs or outputs are not attached automatically. The older development feedback register is frozen history. Request a missing reflection while the supervised trial can safely continue. When a deliberately finite test exhausts its selected limit, or a concrete problem requires stopping a supervised trial, record missing feedback as an unmet requirement; never manufacture the response.

For an owner-paced demonstration, show real commands and outputs in the shared console, explain each step and pause when the owner asks to advance with “next.” A prepared demo is not permission to race through its sequence.

The changing-memory acceptance guide, retired with the superseded clients, documented reusable changing-memory tests. Earlier fixed-graph Python trials remain in the retired source snapshot; their frozen-input checks do not establish changing-memory behavior. Writing and runtime tests use their component interfaces and preserve legitimate changes alongside the initial snapshot. Preserve frozen inputs, source timing, actual code/teaching, exact outputs, failures and unsuccessful versions. Actor feedback can misremember its tools or exaggerate coverage; it is evidence to assess, not a new rule. Obvious authorized fixes receive proportionate checks; consequential or uncertain remedies return to the owner. Save reusable lessons with their trigger, prevention step, check and contrasting example, then test transfer rather than declaring general reliability.

## Verification

A consolidation or consequential redesign receives independent decision-coverage review, a full-root cold read, and branch routing checks (constitution rule 8, Appendix). After those reviews, a structural repair receives a fresh scoped read of the changed text with the preparation needed to understand it. Small wording repairs require checks against their findings, not another full-root cycle. Check ordinary documentation changes against their source decisions and requested scope, without a broad review of unrelated pages.

### The cold read

The first cold reader has zero project context and reads the complete root in order. A scoped repair reader receives only the repaired region and the preceding material needed by its intended reader, never the writer's explanation or source decisions. Both use the fixed brief below, with the review-input path filled in, and log confusion before reading ahead. Use the fixed brief so successive readers follow the same protocol.

```text
You are reading a technical manual you have never seen: <path>. You have no
other project context, and that is your value — do not acquire any first.

Read it start to finish, in order, a few paragraphs at a time; never read
ahead. After each chunk, before reading on, log:
- any term used before the text has defined it;
- any sentence you had to read twice;
- any rule whose reason you could not find near it;
- any abstract rule that needed an example and had none;
- any contradiction with something earlier;
- any project history: a decision date, who chose a rule, or when it changed
  (this document describes only the present system);
- any structural surprise: content that seems to sit in the wrong chapter.

Then judge the style against the Manual's own house style (in its
document-craft branch): sentences short and plain; the rule stated before
its reason; examples where rules are abstract; few coined terms, each
defined before use; no passage commenting on the document's own prose.
Quote every passage you flag.

Close with a teach-back: explain the system in your own words — what it is,
what its parts do, who may write what, what happens on one ordinary day.
A misreading that never felt confusing surfaces only here.

Deliver, in order: the chunk-by-chunk log; the teach-back; the style
verdict with quoted passages; the three worst passages overall. Do not
soften anything — unresolved confusion is the most valuable thing you
can report.
```

### The routing check

The routing check verifies the branches, and its reader is the cold read's kin: zero project context, judging only what the text itself promises. For each branch, the reader states when it would open it and what it expects to find behind it; then it opens the branch and reports where the expectation broke. A broken expectation is the defect itself: the branch's name and its line in the root promise one thing and the branch holds another, or holds material no reader would think to seek there.

*Why: the cold read catches what confuses; the routing check catches what misleads without confusing — a branch line that reads smoothly and routes wrongly never feels like a stumble, so only opening the branch surfaces it.*

One editing practice rides beside the check, practice rather than verification: the session that made the edit re-walks every name and pointer it touched — each cited name to its one defining home, each pointer re-derived against the document as it now stands, coined terms reconciled with the reference branch's glossary (rules four and five).

## Annex — requirements for system-memory teaching

Reusable teaching lives in the immutable system-memory graph defined in [Reading](reading.md#system-memory-and-progressive-teaching), using ordinary page reads and required preparation without a canonical tree. The engine binds the role and entry point; reading another role's instructions never grants its tools. Its own preparation cannot depend on editable memory. The high-level content map covers common purpose, reading/evidence, messages, tasks/sessions, ordinary assistants, shared writing craft, ordinary report work, direct editorial work, publication review and recovery. Exact structure, prose and tests belong to an authorized implementation task.

### Mandates and information boundaries

Teach why each scribe works from one assigned memoir and a self-contained batch or assignment. It receives authorized sources and preparation rather than all of its sender's memory. A memory batch carries numbered items, sources, optional relevant pages and the sender's filtered reading trail. Relevant pages start investigation but do not determine placement; the trail gives no reading credit. The scribe writes only supported claims and confirms every item.

Ordinary scribes integrate source-backed knowledge and repair reported problems together, recording useful experience as editorial issues. Editors investigate larger problems, perform structural work and change rules directly. Their broader authority grants no permission to violate sources or fixed rules. Scribes are not told whether an interactive session is watching and do not adapt their work or voice to that distinction.

All scribes writing ordinary memory prepare the applicable companions on the canonical edit path. Ordinary reading does not require companions, and recommendations do not extend their inheritance. Guidance can express local needs, not replace general system rules. Companions and the scribe’s complete recorded work are inspectable by that memoir’s audience; private editor memory remains restricted. Inspection neither sends an unsent report nor publishes a graph edit.

### Integration and writing craft

Read the relevant pages and actual preparation first, then investigate relevant paths, doors, history and sources. An obvious placement needs no artificial search; uncertainty deserves care. Rewrite affected prose coherently, repairing required context within authority. Preserve useful information, its uncertainty and source distinctions instead of obeying proposed wording blindly.

Use the complete contrasting exhibits in [Examples](examples.md): an index, project history, a decision story, distinct faces of one person, behavioral guidance and recommended context. Their variety teaches judgment instead of a universal page template. Teach the [article standard](writing.md#ii9-the-craft-of-writing) as enjoyable human reading as well as clear AI preparation. Headings, paragraphs, tables, lists and selective emphasis serve the page's meaning; they are not decoration or a quota. Clear attribution, absolute event dates and Own Your Memory remain central.

Teach durable writing together with its purpose: useful memory should age without unnecessary repairs. A clear current task list can still become misleading. [Dated reviews](writing.md#dated-reviews) let its scribe arrange later care instead of waiting for a reader to report the foreseeable problem. Explain that reason and the task-list example; contributors need not request tags, and tags create no user-reminder service.

Teach the 500-character linkless narrative minimum together with its purpose: useful introductory context and fewer fragmentary pages. It applies to every edited page, including incidental parent edits. Meet it without padding or repeating the body; usefulness remains a judgment. Ordinary memory growth must not lead to destructive compression. Explain structural maintenance's size trigger, 4,000-character target/new-page rule and headroom goal to the roles that use them. Exclude citation machinery from prose-size calculations without hiding meaningful qualifications there.

Doors explain why an arriving reader might continue. An optional opener supplies no fact to act on until the target is read. New, retargeted or additional doors and recommendations need the originating memoir's current authorization, including mandatory preparation. Retained unopened references permit independent edits. Canonical, fixed system and task preparation still blocks dependent reading when missing, even during diagnosis. Neither examples nor tool help may imply a private-access shortcut.

References follow useful information through movement and history. Scribes edit full Markdown footnotes; ordinary readers see prose and markers without definitions. Teach sparse useful selection and preservation, not citation quotas. A source cited more often needs commit evidence; a source cited less often triggers a review warning and requires intentional-removal confirmation at publication. These checks support judgment rather than certify truth.

### Tasks, publication and results

Continuation is task state, not message transfer. Ordinary session-report scribes prepare one coherent publication per task or hand off unfinished drafts without a commit. Reorganization keeps its private branch across sessions and publishes reviewed stages. The original assignment remains fixed, while the bounded scratchpad holds the evolving method and the latest handoff supplies immediate direction.

Teach source-first investigation before restructuring, then preservation and connection checks. Significant changes receive thorough source comparison and independent review of the combined stage. Supply an early overview and current-stage instructions, with a separate short statement for each required checkpoint. Do not duplicate the plan or request commentary on every routine edit.

A session report stays with its ordinary scribe until replied to. It receives one final reply and may produce several grouped editorial issues ([Requests](requests.md#editorial-issues-and-the-report-reply)). Editorial tasks retain their own results and save useful conclusions in shared memory. Unmet size conditions remain eligible; completion creates no automatic review-of-the-review task. No message-transfer command belongs in the intended teaching. Scribes send their own reports through their unsent items and never wait on them.

Publication, no-change finish, item confirmation, batch reply, session handoff and task completion are distinct effects. Preserve actual results after failure and inspect uncertain acknowledgments before retrying. Lost required context is a serious alarm; funding-only pauses retain the same work and resume when resources return. Scribes do not cut quality to fit an estimate.

### Testing the intended experience

Implementation tests must include a new memoir with almost no learned content and an editor facing poor editable organization. Verify that fixed preparation supplies the role, constraints and repair route, and that later sessions can benefit from saved understanding. These are acceptance goals, not evidence that the current runtime meets them.

Editor inspection should be available through useful descriptions and suggestions at the point of need. Do not preload every activity summary, analytic view or tool explanation. Let the editor choose what to inspect within its information boundaries. No fixed readership or correlation suite has been selected; exploration returns subtree counts and context readership on demand.

Keep mechanical checks, cold understanding and actual use distinct. Reorganization’s independent production review is part of its chosen process; optional general-purpose semantic classifiers remain deferred. Test exact delivered instructions and outputs for each role rather than only source fragments. Retain failures and do not promote a successful example into a universal quality or recovery claim.

## Current limits

- The isolated external-reader trial selects actual outside command definitions, including startup, with a default memoir. Its restricted tool set still omits operations named in startup teaching. It supplies the actor with its Pi trial host and model identity. This exercises that selected journey, without qualifying resident-host behavior or reliable feedback-channel choice.
- Scripted end-to-end and scenario suites exercise protocol and state changes. They do not establish real-model judgment; before-version fictional AI trials remain a separate requirement. The source-evidence drivers' provider-free preparation checks use native units, retained fictional sources and pending scribe tasks. For example, a continuation fixture retains provisional drafts and gives its successor fresh reading obligations; preparation alone supplies neither publication nor model-quality evidence. The direct-acceptance and editor-exploration drivers instead seed native memory through actual scripted publications. Their provider-free checks exercise HTTPS contribution and fresh-context recall, or an explicit owner-message trigger and editor inspection while retaining reader feedback as an independent issue, with explicitly separate host feedback; they do not establish real-model judgment.
- The [report-repair baseline](../docs/report-loop.md) composes a supplied report, an actual configured report scribe and independent before/after readers. Its reporter testimony is scripted and its editor outcomes are observed without running the editor. It does not establish spontaneous reporting, structural escalation, interruption recovery or learning across editor runs. Actor completion is not a semantic quality grade.
