# The Memoir Manual — Appendix — Product Governance and Engineering

This appendix governs Memoir's design authority, technical documentation and implementation principles. The root and subject branches govern the product, its teaching and its data. Neither changes silently.

The **Memoir project owner** has final authority over the product's governing design. A **memoir owner** directs the care of a particular memory within those rules. A **server administrator** configures deployment, access and resources. One person may hold all three roles; an ordinary request inside a memoir is still not a product-law amendment.

## Decide and Record the Design

The project owner supplies the vision. Developers maintain the Manual, make independent recommendations and own documentary coherence and implementation quality. The runtime editor is a separate internal role caring for one memoir and its associated editable memories.

The Manual is the source of truth for intent: what Memoir is meant to do. Code and tests show actual behavior, GitHub issues and pull requests hold work, and reasons and history are kept outside this repository. A design decision changes the Manual in a pull request, together with its code or alone when code follows later. Historical D-numbers identify earlier decisions. Contributors can propose changes using the current Manual and executable tests.

Every pull request description carries one Manual line: `Manual: <chapter/section> updated`; `Manual: divergence, issue #N`, when code and stated intent knowingly stay apart and that issue tracks the gap; or `Manual: unchanged`, naming the sections checked and saying in one sentence why no intent changed. A pull request is merged only with the Manual updated wherever intent changed, whatever its line claims; the reviewer or coordinator checks this.

Intent is what any actor is meant to do or guarantee: an outside AI, a scribe, the editor, the engine, the server, or the deploy and its backups. Teaching, refusals, the data kept and for how long, information boundaries, costs and resource use, and deployment, backup and recovery guarantees are all intent. A change to any of them updates the Manual where it is stated. Where the Manual should state it and does not, the same pull request adds it or names an issue for the gap. Operations and tooling means how intent is carried out: code structure, tests, developer tools, scripts and administrators' procedures. Such a change may claim `Manual: unchanged` only when every rule, guarantee and behavior the Manual states stays true. Being operations is not itself the reason.

For example, a scribe's behavior is intent, because its mandate and teaching are product law. A shared store for developers' dependencies is tooling. Compressing older server backups is unchanged, because [Founding](cutover.md#versions-and-updates) states the backup rotation, the immediate-rollback copy and the off-server copy, not their file format; dropping one of those would change the Manual.

*Why: the Manual states operational promises, such as backups and lean operation, so "operations only" cannot separate a change from the Manual. Naming the checked sections makes an unchanged claim verifiable.*

Each chapter's **Current limits** section, or its existing section on present limits, registers known gaps between the Manual's intent and the code. Before each version, starting with 0.2, an AI audits the Manual's chapters against code and tests. Roughly weekly, an AI steps back and asks whether the Manual is still what the project wants and still useful rather than bloated. [Maintaining the Manual](maintaining.md) describes both passes.

The project owner decides changes to product vision, user-facing behavior, stored or trusted information, autonomy, safety, attention demands, scope, irreversible architecture and system rules. Developers own drafting, tests and reversible implementation detail within the assigned authority. A command's syntax is a detail only while actor powers, records and enforcement remain unchanged.

Distinguish owner direction, interpretation, evidence and recommendation when explaining a consequential change. Surface contradictions. Existing code and an AI-authored working note supply no new authority. For example, a plugin already capturing transcripts does not by itself authorize capturing a new class of private conversation.

## Maintain and Verify the Manual

A design change updates its owning chapter and every statement it makes stale. A full consolidation is warranted when accumulated or foundational changes leave the Manual misleading throughout. The [consolidation runbook](maintaining.md) defines its technical verification.

Consolidation cannot resolve an open design choice merely to make prose complete. Preserve governing decisions, reasons and uncertainty. The Manual describes current law and explicit limits; it is not a development schedule. Historical evidence stays in Git and linked records.

Keep preparation proportionate: read the root and relevant branches, including their current limits, then stop when the task and governing constraints are clear. The Manual has a 100,000-token upper bound and should be smaller where clarity permits. Report document sizes with their counting method, separately from actual runtime context measurements; character estimates do not establish a model's context usage.

## The Manual's Constitution

1. **Read before working.** Before changing product behavior or the Manual, read the root in full, then the branches relevant to the task and their current limits. Expand when a dependency matters; do not load closed history by default.
2. **Surface divergence.** Compare owner statements with current law and flag conflicts or accepted changes. The owner need not reread the Manual to detect drift.
3. **Describe the present system.** Keep decision dates, conversational history and who-chose-what out of product law. Preserve reasons; keep provenance outside the Manual, in pull requests and records outside this repository.
4. **Give every rule its rationale.** Connect it to a promise, Law or purpose. Explain a process's principles, inputs and outcomes, using a flowchart where flow matters.
5. **State doubt where it matters.** Unresolved mechanisms do not silently grant authority or waive a rule.
6. **Follow the house style.** [Document Craft, Teaching and Testing](document-craft.md) governs prose and verification.
7. **Change the whole affected document.** Reconcile every consequence rather than append a contradictory patch.
8. **Verify after change.** Consolidation or consequential redesign receives independent decision coverage, a full-root cold read and branch routing checks. Structural repairs get a fresh scoped read with necessary preparation; small wording corrections need checks against their findings. Check documentation changes against the source decisions and requested scope.

## Deliberate and Lean Engineering

The intended system is open-source, shareable and capable of growing beyond one personal installation. The production implementation uses TypeScript on Node.js, with core and Pi runner kept distinct. Prefer a supported Node LTS release; exact versions and packages remain engineering choices. Typed task/message contracts, direct Pi library use and one build ecosystem support this choice. The language itself guarantees neither correct permissions nor durable effects.

Memoir development includes the server, canonical command API, coordinating client
and independent-server installation. The client owns connection bootstrap,
routing and delivery coordination; servers own teaching and enforce preparation
and permissions. Host-specific apps and optional hooks remain separate choices.
Maintained setup guidance and supported operating commands should let a coding
agent install and update a server without patching its core.

The independent-server architecture follows Reading's
[peer-server contract](reading.md#independently-operated-peer-servers).
Validate growth from one server to changing collaborations before optimizing a
particular installation. Independent access and optional read-only connections need no universal distributed
publication graph. Additional page references are advisory within and across
servers; canonical, fixed system and task preparation remain mandatory.

This repository is the maintained source for Memoir. Memoir source and documentation are distributed under the [MIT license](../LICENSE.md). Contributors propose changes here and maintainers cut releases from reviewed commits on its main branch. It includes the server and coordinating client, the Manual, guides, test infrastructure and both [visualizations](visualizations.md). Optional host-specific applications may be developed independently. Use synthetic examples for development and keep account connections, live memories, execution evidence and deployment configuration outside the repository.

*Why: independently operated memoirs need one supported connection and installation
path, while unrelated host apps should not enlarge the core's maintenance scope.*

While Memoir is at version 0, structural quality and coherence guide development.
There is no backward-compatibility guarantee, including within a minor series.
Prefer a clean standard to retaining obsolete interfaces or setup layouts.
An incompatible change still needs an explicit transition for active consumers,
with wanted memory, evidence and access preserved. The [v0.3-to-v0.4
transition](cutover.md#one-time-v03-to-v04-transition) makes a specific exception
for difficult historical records: favor simple reliable import over exhaustive
historical fidelity, while keeping current memory, sources and audiences intact. A matching version series
alone does not prove that two releases can operate together.
For example, replacing a setup format requires moving its active installations
to the replacement before retiring their old entry points.
There is no shim or parking of retired code or data. A superseded
mechanism's executable paths, teaching, setup instructions, deployment support
and records are deleted together, and Git keeps the history. The retirement also lists the copies people installed outside the repository, such as host instruction files, hooks, plugins and memory guidance, which must be updated or removed with it. Memory and its evidence are preserved, except as a version's deploy rule states. Server administration and supported consumers must be checked before removing shared infrastructure.

*Why: every compatibility layer adds states that each later reader, test and AI must consider, and a parked mechanism or a forgotten installed copy keeps teaching what the design no longer means.*

Mechanisms follow poka-yoke: the server catches what is mechanically knowable, such as an oversized source or an unconfirmed item, and judgment stays with the AI. Block only what is certainly wrong; warn about or teach the rest.

*Why: a block on a judgment call refuses legitimate work, while a missed mechanical check lets a certain mistake through.*

Prior code has no preservation priority. Reuse must earn its place through useful ideas, components or failure cases. The retired Python implementation remains historical evidence in Git, not a constraint on the current design. Keep stored records independent of language-specific objects and execution dependencies behind clear interfaces. These boundaries contain replacement costs; there is no planned later language rewrite.

Demonstrate supported end-to-end behavior as capabilities develop. Keep reusable test recording and system-memory teaching alongside the implementation. Routine engineering choices belong to the implementation team; consequential policy changes return to the owner.

Restoring a stopped service is recovery, not completion of a reliability fix. Address the cause for future users and verify the intended journey across representative inputs. A larger limit or a clearer refusal can help recovery, but does not establish that the underlying work is now supported.

Memoir delivers memory access through a canonical command API and its MCP adapters, the separate internal Pi runner, reusable changing-memory tests and progressive inspection. External usage and billing stay with the host; internal task funding remains separate. Claude Code and Codex use the same endpoint; optional host-specific customization remains a host choice. A general assistant product, external scheduling and outside-tool permissions are outside Memoir’s mandate. Deployment and updates follow [Founding, Trials and Import](cutover.md#versions-and-updates).

SQLite is the initial authoritative store for pages and durable records; [Evidence](evidence.md#i4-memory-evidence-and-operational-records) owns its readable-copy and complete-export obligations. Exact command interfaces and database layout remain engineering choices.

Reusable teaching is developer-maintained immutable system memory. Live assignments and results remain tool data. System preparation cannot depend on editable memory. The engine enforces permissions and durable operations; fixed teaching supplies purpose and judgment where code cannot certify meaning.

Preserve valuable memory and evidence under backup. Derived state is rebuildable. Current capability limits belong in their subject chapters; a successful trial or existing interface is not authority for an additional design choice.

Lean, scalable operation is a standing engineering objective; [Runtime](runtime.md#lean-operation-and-honest-observation) states it and its working rules.

Continuous improvement removes as well as adds (D-525). Feedback, issues and fixes naturally add capabilities, rules and teaching, and each addition costs every later AI reader context; enough of them hurt performance without anyone noticing. So product feedback names what was missing and must name at least one instruction, system passage, field or step that cost time, misled or was not needed for the task, or say none was: an AI proposes additions more easily than removals, and a mere invitation lets it say nothing ([Teaching and Testing](document-craft.md#designing-teaching-and-testing-behavior)). The duty asks about the actor's own task, which only the actor saw; finding duplication across the teaching as a whole is the step-back's and the teaching-size review's job. A forced pick with no cost mostly produced prompt-driven merge proposals (#869). Each pull request states its net change, in tokens, in the startup teaching and tool definitions an AI must read, as printed by `tools/teaching-size.ts`. Added teaching looks for something to remove in return.

*Why: otherwise every force in the improvement loop pushes toward complexity and only the owner pushes back; over time the system would diverge.*

Memoir handles memory; it does not control development of its own software. Engineering knowledge can be remembered like other knowledge. Code, technical documentation and everything needed to repair or roll back a release remain in Git, so a broken release cannot take away its recovery instructions. Personal development coordination belongs outside the product repository. A separate development copy can test changes without touching real memory.

A memoir owner's behavioral request is remembered where it governs, with source, date and scope. An inference is weaker than that direct request and must say so. Neither kind of editable record amends the product's system rules or authorizes erasing accurate history.
