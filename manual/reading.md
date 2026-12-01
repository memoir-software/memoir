# The Memoir Manual — Reading, Pages and Access

Read the shared root first. This branch explains page structure, independent memoirs, authorized connections and preparation. [Evidence](evidence.md) owns sources and record visibility. [Writing](writing.md) and [Scribes](scribes.md) apply these rules to authored changes.

### I.6 Independent Trees and Recommended Context

A memoir must help readers discover useful knowledge as well as prepare them for destinations they already know. Each editable memoir has one canonical page tree rooted at its index. Every other page has exactly one parent. That tree organizes its memory; it is not the organization's access hierarchy. Another memoir has its own index and tree.

A canonical parent supplies context and a useful route to its children. A door invites exploration; a recommendation identifies additional context and explains why it may help. Research Email can sit under Research and recommend Email in a shared tool area. The reader decides whether its task needs that guidance. Research Calendar need not encounter email advice merely because both concern research.

```mermaid
flowchart TD
    I[Index] --> R[Research]
    I --> T[Shared tools]
    R --> E[Research Email]
    R --> C[Research Calendar]
    T --> G[Email]
    E -. recommends .-> G
    E --> S[Research Email Style]
    G --> W[Email Style]
    S -. recommends .-> W
```

Solid arrows show canonical parent-to-child links. Dotted arrows recommend additional reading. Neither recommendation opens its target or that target's children. The finer style recommendation can guide a reader who needs it without imposing it on every research task.

Required preparation includes canonical ancestors, fixed system dependencies and explicit task obligations. Canonical parentage stays an acyclic tree inside one memoir. Additional editable page references are advisory within and across memoirs and servers. They may cycle or target unavailable pages without blocking an otherwise prepared read. The reader sees them and chooses whether to follow; neither startup nor a later read recursively loads them.

*Why: additional context can help one task and burden another. Making it advisory preserves useful connections without coupling otherwise independent reading and maintenance.*

Every page encountered through normal exploration MUST contribute useful context beyond routing. Definitions, scope, qualifications and comparisons can all earn their place. A page need not contribute a fact to the final answer to have been useful. An entire page that added no value is a problem to report. An irrelevant destination found through search is the explicit exception; it still needs its preparation.

A reader's answer states what memory says at the strength memory says it. An unrecorded detail is unknown rather than absent, an offer or request keeps its status, an exception stays ahead of the step it governs, a default stays a default, and the reader's own suggestions and checks are labelled as its own. Ordinary assistance teaches this check before each answer, because a reader's audience acts on the answer as if it were memory.

For interpreting conflicting statements on a path, [Higher Governs and reporting](requests.md#ii4-precedence-reporting-and-faithful-integration) supplies the rule. Preparation order itself does not decide truth.

Recommendations cannot replace discovery. If Email is reachable only from workflows that already know they need it, a new reader may never discover that it could help. The tree and motivated doors must make useful subjects findable. Semantic zoom is a helpful organizing picture, not a proven set-theoretic invariant; [Reading Models](reading-model.md) states the conditional models and their limits.

### II.2 Pages, Identity and Permissions

#### Stored pages and stable names

A page is a place where memory is stored, not a unit of memory. Its representation is Markdown with leading YAML for structural declarations and a first heading for its title. SQLite is the intended authority; readable exported copies identify their revision and are not live edit inputs. [Evidence](evidence.md#i4-memory-evidence-and-operational-records) owns the complete export and preservation contract. Metadata should remain understandable in an ordinary editor such as Obsidian. Structural fields do not grant ordinary writers account, connection or administrative powers.

The current loader derives a public page name by lowercasing its title and replacing spaces with dashes. A title may contain `:`, `|`, `[` or `]`, but its name drops them with the spaces and dashes around them, so “Previous systems: skills” is `previous-systems-skills` and `[[a:b]]` always means page `b` of the memoir bound as `a`. Titles must be unique under that transformation within a memoir. A link spelled with a title or an older name is refused with the name to use.

A memoir's identity is its stable ID; its name is only a label. Every command names the memoir it acts on, separately from the page, so names stay short. Each namer keeps its own mapping from names to IDs: a client names the memoirs its connections and doors reach, and a memoir names those its links reach (its bindings). One name may label different memoirs for different namers or servers, and one memoir may carry different names. The namer resolves conflicts within its mapping, and a name it has issued keeps its ID for the life of a context. No name is looked up globally, and no page identifier overrides the selected memoir. Cross-memoir doors are written `→ [[memoir-name:page-name]]` in the writer's names, for example `→ [[work:tools]]`; the stored link keeps the target's IDs, and each reader sees it in its own names. A bridge whose credential permits a door's target follows it without asking the user to install or authorize that memoir again. A namer that calls a memoir `<m>` calls its private editor memory `<m>-editor-memory`. Commands address that scope by its name. Companions belong to ordinary pages, not separately named guidance memoirs. Names grant no access: each call checks the reader's authority, such as the owner's for private editor memory, and the credential's scope, and a reader without it is refused as for an unknown memoir.

An authorized link follows the originating memoir's configured access route. If the destination account is already loaded, the client uses it; otherwise it uses inherited reading access. A refusal never silently selects another route.

Stored references bind stable memoir and page identities so renaming or relocation cannot silently redirect them. Named reads select the current live page with that name, whether written plainly, qualified by its memoir, or in brackets. If Shipping becomes Delivery and another page takes Shipping, reading Shipping opens the new page. Stored links still target the original page and render its current known name; text already delivered to a context can become stale. Memoir-name mappings keep their separate identity guarantees.

*Why: a page name has one meaning at read time, without remembered aliases or an extra link-following syntax.*

Commands identify the memoir being addressed. Choosing another read target does not change a scribe's assigned writable memoir. Exact revised command syntax and metadata fields remain implementation work. AIs access the memory store through page operations, not its storage paths or arbitrary file access.

Equivalent safe YAML formatting must not count as a memory change. The implementation accepts safe representations of the same metadata values and text, including ordinary Obsidian formatting. It must still reject substantive changes made outside the authorized process. Legacy scalar/schema compatibility is an implementation detail, not an obligation to retain obsolete interfaces in the redesign.

Every editable page body opens with a useful linkless **narrative**: a paragraph of at least 500 characters, excluding citation markers and dated-review tags. It explains the subject and background needed for what follows, and supplies search previews. The minimum encourages useful introductory context and discourages fragmented pages that cost extra reads. It does not justify padding, repetition of the body or invented knowledge. “Irrigation project. See sub-pages” supplies no such context.

The engine checks the minimum and absence of links whenever a page is edited, including a parent changed only to repair an introduction or link. It also checks a page moved to a new canonical parent even if the body stays the same. Untouched pages remain readable; they are brought in line when edited, without a bulk rewrite. After the opening, the body is free. Use headings, paragraphs, lists and tables where they make the information readable. Length is not a semantic quality certificate: the narrative must be useful and true to the page. Binary images, recordings and PDFs remain external files; memory records their useful meaning and location.

A writer reading a complete existing page in its assigned memoir sees `openingCharacters` and `openingMinimumCharacters` beside the total prose count. The counts describe the exact published, staged or draft body delivered. They help the writer decide whether a narrow edit needs more introductory context. An opening that meets the minimum must still give useful, linkless context supported by the evidence.

An unmarked `[[research-email]]` declares a canonical child; `→ [[research-email]]` is an optional door. Ordinary document links create no graph edge. An editable page’s YAML `requires` field records advisory recommendations, rather than a third prose-link spelling. The current local wiki syntax is implemented; cross-memoir storage and presentation must retain stable identities without inventing new authority.

Every non-index page in editable memory has exactly one canonical parent in its own memoir. Canonical edges form one connected acyclic tree per memoir. Doors and recommendations can cross branches or memoirs when authorized. A foreign page can never be a canonical child. Unpublished drafts may temporarily have incomplete links under the writing process; publication must satisfy the graph rules.

#### Account access and directional connections

Each memoir has its own participants and authentication. An ordinary participant may contribute memory items and reports, without directly editing pages. Reading access inherited through a connection is different: it does not enroll the reader as a participant. Separate per-page ordinary reading/writing grants and account homes are not the chosen access model.

A directional connection allows a source memoir's information into a receiving memoir. Write A → B for permission to use A's information in B. B's readers and internal workers may read A, and B may author official doors to A. The grant is read-only in A. It grants no memory items, reports, other contributions, page changes, task launches or management powers there.

Reading access is transitive. If Company → Finance and Finance → Personal, anyone entitled to read Personal may also read Finance and Company. Company does not gain access to either receiving memoir. Contribution rights never propagate along this path. Private editor memory and owner-only records keep their separate boundaries.

*Why: a company can curate shared knowledge once, while teams add their own context and many readers use it. Who can read Finance determines who can read its authorized Company context; native membership or separate enrollment is unnecessary.*

An outside assistant with an already-loaded A account uses that account when accessing A. Otherwise it uses the reading access inherited through B. Following an authorized door needs no separate A signup. Independent servers use the temporary signed reading authorization described below. This creates no global identity system or permanent participant account. It does not authorize switching routes silently after a refusal.

An outside assistant may deliberately contribute to A through independently authorized A participation, within its disclosure authority. A B worker cannot borrow that person's A account or contribute to A on their behalf. Its assignment and writable destination remain B.

Official cross-memoir doors require the originating memoir's allowed information-flow path to the target and its preparation. A private account's extra access cannot justify a shared door. A text mention or ordinary document link is not an official door and grants nothing. The permission path must exist when the official door is authored and when access is checked.

Co-hosting creates no permission shortcut. Stable memoir and page identities should keep authorized references meaningful through renaming and relocation. Co-hosted grants enforce transitive reading. Independent servers apply the signed authorization lifetime below and current source-local grants. Local publication and evidence checks retain their existing rules.

#### Temporary signed reading authorization

A client reads directly from the source server using signed permission from a memoir it can already read. The issuer verifies that entitlement when issuing or renewing permission. The source authenticates the issuer's configured key and checks its current local grant. It also verifies the intended source, expiry and possession of the client key bound to the permission. A token supplied by itself is insufficient.

The permission names the source memoir, never an address. The source checks that name against its own identity. Each request's short-lived possession proof names the exact address the client called; the source compares it with the one address it is configured to answer at. A server that merely relays the request therefore cannot use it, and an address can change without new permission.

Permission lasts at most thirty minutes from the original reader-entitlement check. Valid reads require no remote issuer-status request. Removing a reader at the issuer can therefore leave that reader able to read the source until outstanding permission expires. Removing the source's local grant prevents its next admission immediately. Unadmitted responses retained at the source must pass current authorization again before replay.

For example, Finance signs permission after verifying its reader. Company serves that reader directly while the signature, expiry, client key and Company's Finance grant remain valid. Company need not contact Finance for every page. If Finance removes the reader, renewal fails; if Company removes its Finance grant, the next Company read fails.

*Why: access rarely changes within a short work session. Thirty-minute permission avoids repeated issuer work and network delay, with a bounded delay for individual revocation.*

Reading entitlement may itself be inherited. Permission issued onward must expire no later than its parent permission, and no later than thirty minutes after the original entitlement check. A chain cannot renew old authority indefinitely. Fresh root authorization is required to extend that limit. A local worker's authority comes from its active assignment, never an outside person's account.

The client and server acquire and renew permission automatically when a page operation needs it. The AI opens a page; it receives no token strings, renewal commands or token-management instructions. Expiry has a machine-readable refusal for bounded recovery. Access denial or an unavailable issuer remains an honest page-operation failure. Renewal alone neither replaces an intact AI context nor adds reading credit. Idle clients do not poll, renew or preload connected knowledge.

Names, email addresses and participant identifiers need not appear in these signed permissions. Ordinary signatures and omitted identity fields do not promise anonymity or prevent network or issuer correlation. A memoir’s private signing authority is separate from server endpoints and runtime client state. Its private administrative transfer preserves the selected memoir’s key, outgoing target/grant identities and source-owned grants, including revocations. Ordinary readable exports and model results never expose private keys.

Moving a reader preserves its cryptographic entitlement. Moving a source, or changing its address, changes only where it is reached, through the verified placement process below. Because permission names the memoir, unexpired permission stays valid wherever that memoir answers. A route change cannot extend the original entitlement or restore a revoked grant. Export/import alone does not retire the old signing copy.

#### Independently operated peer servers

A client can use several independent servers without connecting their memoirs to each other. A local personal memoir and a hosted shared memoir are useful together even when only the outside assistant deliberately transfers information. Servers can later connect through read-only grants and official doors. No server becomes a permanent coordinator because it joined first or hosts shared memory.

Additional page recommendations are advisory on one server and between independent servers. Connections create no mandatory shared preparation or atomic-publication graph.

*Why: an unavailable recommendation or door can fail explicitly while its local page remains useful. Independent servers, including sleeping laptops, should not need shared publication or availability merely to share knowledge.*

A source enforces its own authorized preparation whenever its page is read. Actual-context delivery, source boundaries and ordinary local publication and evidence gates remain binding. Opening an optional door still checks current access and the source's required preparation for that read. It cannot bypass either check. Retired distributed-publication and foreign-requirement experiments select no production protocol.

Internal workers may follow remote doors for their assigned work. A Finance scribe can find a Company method, read it to describe a useful door faithfully, and write Finance's specialization without copying the general method. A report scribe can investigate a misleading local door. An editor can explore relevant shared knowledge while improving its own memoir within its mandate.

Permission does not require loading every connected memoir, polling every door or preloading transitive knowledge. If Company is unavailable, that particular investigation may remain unfinished; unrelated Finance reading and work remain usable. The worker can report a local problem in Finance, never send Finance's experience back to Company. [Scribes](scribes.md) and [Editor](editor.md) govern its assignment.

Reading does not freeze the source. Local publication still validates its actual candidate, preparation, permissions and evidence under the ordinary rules. This design does not relax validation-time source or grant checks. It creates no guarantee that every optional remote observation stays globally current until local commit. Historical evidence retains its ordinary meaning and limits. Reorganization's explicit [maintenance protection](reorganization.md#plan-protect-and-publish-in-coherent-stages) stays within the assigned memoir; a remote reading connection cannot freeze its source.

#### Restricting a host connection

A connection may restrict the memoirs its credential can access. The server intersects this list with the account's existing rights. It never grants access through the list alone. System teaching stays available. Ordinary credentials without a restriction retain their existing behavior.

For example, a workshop assistant can receive a credential limited to Workshop, while its account's usual connection still follows an authorized Research door. The restricted connection cannot open Research through that door, a known source handle or an export. A Research recommendation or door does not block its containing Workshop page. Workshop’s canonical, fixed system and explicit task preparation still applies.

The restriction belongs to the server-side credential. Changing a startup selection or editing a client connection file cannot remove it. A connector signed in by pasting a connection token on Memoir's page receives exactly that token's access, restriction and startup selection ([Accounts](accounts.md#i2-accounts-and-learned-behavior)). A separately issued credential leaves other credentials and memoir grants unchanged. The host can inspect the restriction before loading memory.

*Why: an integration should receive the access it needs without changing what the same person's other assistants can use.*

The restriction governs access to other memoirs, not the origin of every sentence already present locally. Information legitimately incorporated into an allowed memoir, including its retained sources and scribe records, stays readable there. It neither changes internal scribe permissions nor restricts the host's outside tools.

#### Scribe authority and record boundaries

A scribe is assigned one writable memoir. It reads that memoir and the connected preparation allowed for the task, writes only its assigned memoir, and submits reports only there. It does not inherit all memoirs accessible to the sender or editor. Reading an upstream memoir supplies no upstream editing or report-raising right.

This boundary applies to representations as well as displays. For example, a sender's reading trail is filtered before attachment to a batch; a private full list must not be carried secretly and filtered only when rendered. Search, history, sources, message records and task records require their own authorized views before metadata or matches are exposed.

Scribes writing ordinary memory prepare the current page and applicable companions on its canonical path. Companions are inspectable by that memoir’s ordinary audience but grant no private editor access or policy-writing authority. A recommendation cannot import another branch's companion. The scribe’s complete recorded work, including guidance reads and intermediate drafts, belongs to the assigned memory’s audience. Inspection does not release messages or publish graph edits; [Evidence](evidence.md#whole-scribe-work-and-its-audience) owns that distinction.

A source admitted to a memoir is readable by that memoir's readers in full. Parent task associations and citations are not permission to inspect a private parent. A reference to inaccessible reasoning is not sufficient support for a public claim. Exact admission and cross-memoir record protocols remain to specify.

Remote search and read arguments can reveal interests or text to the source. Search is part of the initial design; construct queries carefully and avoid unnecessarily identifying the requesting memoir. This accepted limitation is not a claim of zero reverse information leakage.

#### Changing or unavailable connections

Removing access prevents future unauthorized reads; it cannot undo knowledge already delivered or legitimately incorporated. Retained local memory and sources are not erased because a connection changes. Exact historical-access and administrative-change mechanisms remain open.

A move preserves the memoir's stable identity. A recipient accepts a new route only through an authenticated transition from its independently trusted placement. The transition identifies the successor, and the successor proves completed activation. A name, address or self-signed claim establishes neither continuity nor access. For example, moving Research changes Workshop's route to Research; its stored references still name the same pages.

A placement's identity is the memoir, its generation and its signing key. A recipient pins that identity, never an address. The address is where the placement answers, and it can change within a generation: the placement key signs each newer address, so a recipient accepts it with the key it already trusts. A publicly routable move carries the successor’s first address. A private pull to a local reader issues no recipient route. Only the destination operator configures a local client with that placement’s pin and loopback address. Changing an address therefore needs no move. A memoir has one entry point: its placement answers possession and placement proofs only at its one configured address.

*Why: an address belongs to hosting and changes for operational reasons. Binding trust or permission to it would turn every hosting change into a move.*

Recipients retain ordered transition evidence and reject conflicting or incomplete chains. Exact repeated delivery has no new effect, and an older notice or address cannot replace a newer one. Before sending credentials, the reader obtains fresh proof that the expected placement is active and answers at the address it called. Normal account, grant and preparation checks still apply.

Reconciliation runs when requested or when an appropriate connection resumes, without idle polling or a global directory. A disconnected recipient can apply retained evidence later. If every known endpoint is lost, an administrator must supply a verified route. Route installation and activation in a running client remain separate facts. Existing pending work and preparation cannot silently transfer to a different authority context.

*Why: a signed past move proves continuity, but not current endpoint control or a reader's present permission.*

An authenticated deletion ends the memoir identity. It differs from a move or
retirement of an old hosting copy. Only the current placement can declare that
terminal outcome. Recipients verify it against their accepted placement history;
a stale old host cannot delete a memoir that has moved.

For example, Research can be deleted while Workshop is offline. Workshop later
accepts Research's terminal statement, marks its route deleted and records one
concern for its editor. Repeated delivery creates no new concern. Workshop keeps
its useful prose, historical records and independently retained Research evidence.
Its editor investigates any needed repair of current doors and recommendations
when qualified editorial work reaches that area. The notice itself edits no prose.

Deletion does not wait for recipients, their funding or their cleanup. The source
host retains a signed, content-free terminal statement after content removal.
Later delivery needs that statement and public verification evidence, not the
deleted memoir's private signing key. A timeout or revoked permission is never
evidence of deletion.

*Why: authenticated lifecycle evidence can settle routing immediately while local
editorial judgment preserves the meaning and evidence of existing knowledge.*

Authorization differs from availability. An unread, changed, unavailable or deleted advisory target does not block its containing page or an independent local edit. A prose edit may retain an unopened published reference occurrence. New, retargeted or additional doors and recommendations require current authorization, including the target's mandatory preparation. Following any reference checks current access. Changed grants invalidate an earlier publication review, so retained references after revocation need a fresh review. Mandatory preparation still blocks dependent work; there is no diagnostic bypass.

Remote failure must remain scoped to the operations that need that remote
information. Independently prepared local pages remain usable. The client can
explain a missing prerequisite and coordinate recovery; it cannot declare that
prerequisite satisfied. [Connected reading](../docs/connected-reading.md) separates
the client and server responsibilities and the remaining implementation gaps.

Historical ordinary reads preserve exact old bodies and available canonical ancestry. Former additional requirements are historical recommendations, not live prerequisites. An unavailable foreign target does not withhold the local historical page; today’s foreign body must never substitute for an unavailable historical version. Missing required historical ancestor versions remain an explicit limitation. Retained sources and snapshots are local evidence with their original audiences, not current access to their origin.

#### Page size and growth

An editable-memory page above 8,000 prose characters triggers automatic size reorganization. The index uses the same threshold. Line count is not a trigger. Reference markers and source-definition machinery are excluded; meaningful qualifications must remain in the counted prose.

A size-reorganization target must reach at most 4,000 prose characters before that task concludes successfully. Every new page must meet that limit at publication, whichever scribe writes it: more new material becomes several linked pages. Around 4,000 is also the goal for existing pages an editor significantly changes, with reasoned exceptions; it leaves useful headroom. That goal guides reorganization only. Ordinary scribes have no existing-page cap: they extend an existing page without trimming it to fit. Their teaching states the new-page limit and this absence in one rule, at `draft_write`, and does not mention the 8,000 trigger, so they never write against it.

Other existing pages use the ordinary size trigger. Necessary repairs or justified relocation may leave them above 8,000 and eligible for separate maintenance. Merely dumping bulk elsewhere to clear a target's counter defeats the job. Frequently edited pages need room to grow; a stable page may reasonably sit near the trigger.

Ordinary memory integration must preserve useful information rather than compress it to avoid maintenance. The engine detects size work. A scribe's mandate and [Reorganization](reorganization.md) determine what it may restructure. Size maintenance keeps whole-page reading useful; its trigger is not a hard maximum for pages or tool outputs. Total memory is not bounded by a page counter.

### II.3 Reading and Required Preparation

> **Law — The Cascade.**
> Within one context, no page is read before its canonical ancestors, applicable fixed system dependencies and explicit task obligations.
> *Why:* a writer relies on that context to introduce, explain, and qualify the page. Enforcing delivery protects preparation, not understanding or truth (I.6, II.4).
> *Upholder:* the harness, which checks preparation at read time and withholds the page until it is satisfied. No role is exempt.

The Law's context means one continuous AI context, such as one host conversation or one internal session. Startup returns a **context ID**, and every later call carries it; one context has one ID. Reading credit, unsent items and the reading trail belong to that ID, and preparation records actual delivery under it. Each destination's unsent items keep their own idle time ([Requests](requests.md#automatic-idle-sending)). For an ordinary page, prepare its canonical ancestors and applicable fixed system/task obligations before the page itself. System pages retain their ordered recursive dependencies. Editable recommendations are not part of that traversal. Skip current versions already delivered. Authentication and context ID are different: two contexts using the same account do not share reading credit.

A context ID is never shared: a helper or subagent calls startup itself. After compaction or any other loss of context, the AI calls startup again and uses the new ID.

*Why: an ID stands for what its context actually holds. A helper that never read a page, or a context whose reading was compacted away, would otherwise act on credit it does not have, and would mix its messages into another context's unsent items.*

Every other identifier an AI reads or types follows the context ID's form: a short handle with a kind letter, such as `t-k3x9qa` for a task, while pages and memoirs are named. A handle once issued keeps naming its target; stored identities never change for it, and earlier long IDs of handled records stay accepted.

No AI sees or types an internal page or memoir ID (decided 2026-10-26): IDs exist only for the system to follow pages through renames. One presentation boundary, used by the outside bridge, the account commands and the internal runner alike, names pages and memoirs in every result, refusal and delivered input, by name in the reader's memoir and as `memoir-name:page-name` elsewhere. Free text an AI wrote with an ID, such as an assignment, scratchpad, handoff, message or history event, reaches its reader with each accessible page as `[[name]]` under its current name, and others as `[[Unavailable page]]`; the stored text is unchanged. Page bodies, sources and authored batch text stay exact. A page or memoir ID given as an argument is refused with the name to use, and draft text naming a page by ID is refused with the names to write. A link bound to a retired page reads `[[name (retired)]]`, or `[[memoir-name:name (retired)]]`, so a plain name always means a live page. That form cannot be saved; a writer shown it links the live page now holding the name by writing the plain name, or removes the link. A writer still copying the old name is asked to reread first, so a stale copy never follows the name to an unrelated page.

*Why: an AI copies the handles it is shown. Shown IDs, it wrote them into assignments, scratchpads and reports for other AIs; named pages read as a person reads them, and a delivered name follows a rename.*

When a session uses a memoir, it reads that memoir's index and required preparation. It need not read every memoir the account can access. A task's additional required pages are mandatory when supplied; the default list is empty, not an exemption from ordinary preparation.

#### Starting with several memoirs

On a fresh installation with one connected memoir, ordinary startup delivers the common instructions and that memoir's full index. No startup preference is required. With several connections and no selection configured, each connection's index opens by default.

A person can set an ordered list of starting pages for a client. For example, a workshop assistant can start with the workshop guide, while a general assistant starts with a personal index. One startup call can supply its own ordered list in place of the saved list. The client delivers each selected page after its mandatory preparation, reusing current reading credit within the same intact context. A page in another connected memoir requires that memoir's own account access. The [client guide](../docs/client.md#choosing-startup-pages) gives both forms.

A context can also defer ordinary pages. It still receives common system teaching, any test-mode obligation and the connected memoir names. Each destination requires its own index before a contribution. Deferring another memoir’s index does not delay contributions here. Reading it once, at any revision, is enough: a later change to that index or any other page never refuses a contribution ([Messages, Unsent Items and Sending](requests.md#messages-unsent-items-and-sending)). Deferral changes when an index arrives, not the selection, preparation or any obligation; it saves context and keeps unrelated index prose out of contexts that never use it. There is no chooser listing known memoirs by description. A memoir can be added during a session; already delivered teaching and preparation are not repeated, while a fresh context prepares again.

Other memoirs are discovered through doors and recommendations. An information-flow permission alone preloads nothing. Following a reference into another memoir checks its index and the requested page's mandatory preparation, and says clearly that the AI is entering another memoir. Missing pages are listed with their sizes for the AI to read individually. A recommendation on a selected index does not open its target or change the startup selection.

If one selected memoir fails to load, the others remain usable and the failure is reported to the AI. The failed memoir is never silently dropped or the startup represented as complete. Work that actually needs its mandatory preparation stays blocked; an advisory reference from another selected index does not block that index. Permission, authentication and reachability are separate: a permitted memoir can still be unavailable because this environment lacks its connection details.

The bridge has connections and a startup selection, not a current memoir that changes as the AI navigates. Every operation and contribution names its destination memoir explicitly, so following a shared door never changes where later learning is saved. A host bridge is reusable across memoirs and servers. Authorized information flow lets the receiving memoir's scribes read and reuse source knowledge; it gives them no right to contribute to the source memoir. An interactive AI contributes there only through its own authenticated access.

Outside startup, Memoir MUST NOT deliver a page the reader did not ask for, and each `read` delivers only the requested authorized page. If preparation is missing or changed, the engine withholds that page and lists the missing pages in dependency order, without their bodies. This includes unread system teaching and applicable task requirements. Ordinary and stage-review reads give a callable `nextRead` for the first missing page. It uses the selected branch or snapshot's name and, for a stage review, its old or proposed version. The AI chooses each read, then requests the target again. Current versions already delivered are omitted. Declining a prerequisite never bypasses it.

*Why: the AI should consider its next action after each page. Automatically loading a chain prevents that progressive discovery.*

A withheld read MUST let its reader weigh what it asked for. Each missing page carries its prose size, and the result carries the total still to deliver: the missing pages plus the target. For an outside assistant reading on a server it is connected to, each missing page also names the page it prepares, as that page's parent or as a page it requires. A read through a signed route to another server keeps the sizes and the total without that reason. The list gives names and sizes only; it supplies no body and no reading credit.

*Why: a reader that arrives by search or by a link learns the depth of a chain only from this result. Knowing the sizes, it can read on, choose another page, or ask for the pages together.*

An outside assistant MAY ask for a page together with its required pages. `read_with_preparation` delivers the page's unread or changed required pages in dependency order and then always the page itself, in one result. Each page is an ordinary whole read with its own credit, usage record and delivery event, and each is led by the `read` call that opens it alone, as startup presents its pages. The pages must fit one result. Otherwise none is delivered or credited and the answer is the plain read's withheld list, with one sentence telling the reader to read the pages one at a time; Memoir never delivers part of what was asked. The command reads ordinary memory on the server that receives it. It refuses system pages, whose delivery depends on the teaching view of each read, and a signed route to another server refuses it before sending anything, telling the reader to read that memoir's pages one at a time with `read`. One page per `read` remains the default, and plain `read` behaves exactly as it does without this command. Internal workers and remote readers have no such command.

*Why: canonical ancestors are mandatory whatever the reader thinks of them, so a reader that has already decided on a page gains nothing from one call per ancestor. The choice stays with the reader: a chain arrives together only on request, and reading one page at a time still lets it reconsider after each.*

The `reading` page, which startup delivers to every outside reader and which is where that reader learns this command, MUST present the cost first: a plain `read` of a page whose preparation is missing or changed delivers nothing and shows the total, `find` shows it for a match as stated above, and the command is offered as the step after the reader has seen that total. The `commands` catalogue only lists the command. The withheld result itself does not name it.

*Why: a reader taught the command without that order calls it first for any page it did not walk to, and so pays for a chain whose size it never saw. Taught the cost first, it asks, reads the total, and then reads on, takes the pages together, or stops.*

The current graph determines preparation at the call. The engine does not push every new requirement into every active context. Read output identifies read time and last content-update time. Current small-change alerts can show diffs; larger changes invite rereading. Alerts and diffs do not grant read credit. Broader cross-memoir freshness, receipts and administrative invalidation remain to implement.

The source records sent-page revision credit under the context ID. The requester owns complete receipt, retry and compliance with preparation; the source does not retain ordinary read responses or require page acknowledgments. A retry checks current permission and may return newer contents. `read_with_preparation` is the exception. A plain read is safe to repeat because a repeat delivers again what it credited; a repeated bundle would find its required pages credited and deliver only the target, leaving credit for pages the context never held. It is therefore a protected command, as [Runtime](runtime.md#the-external-contract) defines them: its reads and its complete response commit together, and the same request receives that response again. It uses the recovery every protected command has; reading has no recovery mechanism of its own. A summary is not the delivered page. Fresh contexts and helpers need distinct context IDs and their own preparation. An interrupted process may resume the same session when its context remains intact. An outside context is found by its account and the unsigned context ID startup issued, so after a server restart, or when an intact host session resumes, calls with that ID continue its stored state. Cross-memoir checks distinguish context IDs and versions, not merely matching account names.
Across compatible servers, the client uses the newest accessible server's common
system teaching, as [Runtime](runtime.md#the-external-contract) defines. It records
the actual source, page revision and rendered presentation delivered to the intact
context. Another server may accept that system preparation without claiming its
own local revision was read. The selected source checks its system dependencies;
receiving servers still check ordinary parents, applicable task obligations and permissions.

For example, Workshop can accept newer reading guidance delivered by Research
without sending its older copy. An unread Workshop parent still blocks its child.
Different owner and contributor presentations require their actual delivery;
reading owner guidance grants no owner tools. Applicable test-mode preparation
also remains required. These host assertions record delivery, not comprehension.
Internal workers keep their own server's role teaching and preparation. Ordinary
page reading requires no source acknowledgment or response replay.

External bridges should disable compaction and context reduction wherever the host supports it. Compaction discards required reading and forces the AI to load it again. Hosts without those controls remain usable: after compaction, call startup for a new context ID and read the needed pages with their preparation again. A summary grants no reading credit. [Runtime](runtime.md#the-external-contract) owns the setup preference and startup with fresh reading.

External hosts deliver `memoir read` pages fully and directly. If a read output is stored in a host file, the AI opens it to read the page fully. This relies on supported delivery and the AI’s full-read instruction, not independent file-opening proof or inspection of every later model request.

The harness delivers page reads whole and fails visibly when loading fails. A saved packet proves what was retained, not what a model understood. A shortened `memoir read` must be opened fully before dependent work. No silent cache or summary substitution may preserve reading credit for absent page content. Other commands use concise results by default and supply long content when explicitly requested. Their shortened display is not a bridge failure; the AI can open the rest when useful. An internal worker that cannot recover required context follows the serious-alarm rule in Runtime.

The **read ledger** records delivered page versions and supports the Cascade, status, alerts and Read Before You Write. It is derived state; durable delivery evidence and recovery records must not depend solely on rotatable telemetry. Mechanical link rewrites after renaming should remain in history without changing the content time or invalidating otherwise unchanged reading. A page's revision therefore ignores link spellings and decides reading credit and freshness; withholding text as already delivered, calling it the same, and counting changed pages compare the stored text too.

#### System memory and progressive teaching

System memory is the developer-authored instructional graph released with Memoir. Every role can read it through the ordinary page-reading interface. A short fixed statement outside the graph binds the actual role and its entry point. The engine controls tools, authority and read-only status; reading a different role's page changes none of them.

A system page may declare its `readers`: groups of reading contexts (a role, `scribe` for ordinary report work, or `owner` for the owner's outside context). A page without readers has its parent's, and a parentless page is for everyone. A reader's view is relevance, never secrecy: `find` offers only pages in the view, while an explicit read of another page still delivers it, opened by one line naming who it is for. Everyone who reads a page must be able to read its parent and required preparation; the release validator refuses a release otherwise. Links to pages outside a view stay visible. For owner-applicable pages, both outside teaching views receive the same conditional applicability: owner guidance needs an owner connection, and editor instructions need an assigned editor task. A teaching view never asserts the assistant's account permissions. A page may also give some reader groups a different passage, such as the call form only internal workers can make; everyone else reads the authored text. Ordinary memory has no views.

System pages have no canonical tree. They declare required dependencies, which must form an acyclic graph, and optional doors, which may cycle. The release explicitly identifies a system index so readers can discover available guidance. That index is not an automatic ancestor or prerequisite. An ordinary-scribe page can require shared writing guidance without requiring the directory or unrelated role guidance.

The Cascade still requires each page's recursive preparation before that page. With no canonical ancestors in system memory, only its required dependencies supply that preparation. Delivery order grants no precedence between conflicting instructions. The ordinary memoir's tree and Higher Governs rule remain unchanged.

System preparation must be independent of editable memory, so damaged learning cannot disable instructions needed to repair it. Editable pages may recommend or link to system pages through authorized connections; their declarations do not weaken fixed role or task obligations. They cannot redefine system rules. Developers release validated instructions; live workers cannot edit them. A release must identify its index, resolve its authored page links and reject required cycles. Optional cycles are valid. Selectable system versions remain a future possibility.

Each system page has a hard ceiling of 4,000 visible characters. Short useful pages are welcome; the ceiling is not a target. The release validator must document its visible-text count and check the boundary. This ceiling applies only to system instructions. It changes neither ordinary-memory sizes nor whole-page delivery.

Shared instructions have one authored home, and every outside host receives the same teaching: nothing in it depends on hooks. Reading credit describes the text actually delivered. Instructions may still need to depend on how a bridge is implemented; the intended direction is modular delivery that lets a bridge shape or add to the instructions, rather than the server choosing among fixed profiles.

At startup the harness automatically delivers all required initial pages together, dependencies before dependents, omitting revisions already delivered to that same intact AI context. The AI should not have to discover its basic job by opening a sequence of help pages. A fresh context receives fresh preparation.

The coordinating client's startup describes one outside assistant, with permission scoped to each connected memoir. An owner connection does not make that assistant the owner or Memoir's internal editor. The client presents known connection permissions, test-mode applicability and consequential notices before the pages they qualify, then one final startup status. It combines intermediate preparation announcements while preserving complete page bodies and explicit failures. Index deferral describes the caller's actual selection, not an internal teaching request. Older servers without structured startup announcements retain their complete original output.

Onboarding is system teaching, not a separate guide. `sys_setup` holds the minimum setup and can be read from the checkout before Memoir is connected; `sys_onboarding` links the next steps a person can take, such as moving from an older memory system, letting memory replace skills and feeding Memoir from other sources. Both pages and their children are for the memoir's owner: not for other accounts, and not for scribes, editors or reviewers. Setup ends by making startup automatic, with one sentence in the instruction file every session reads, because a session that does not begin with startup works without memory. Until the owner says they do not need it, the owner's startup adds one line pointing to `sys_onboarding`. It asks the assistant, in a conversation with the owner, to end its first reply, and only that one, with the one step that best fits, and to say that the owner can stop these offers. The moment is the first reply because an assistant cannot know when a conversation ends. The owner's `onboarding` command with `offers:"off"` then removes the line, and `offers:"on"` restores it. That choice is the only onboarding state Memoir stores: there is no time limit and no record of progress. The pages ask the assistant to save nothing about the offers or the owner's answers into memory: what enters a memoir stays its people's decision. No other account's startup carries the line or offers the command.

Guidance needed at a later decision is named by the operation or notice before that decision. For example, the review tool points writers to publication guidance before their first review request. The result names the page if it is still unread. Resuming an intact context names changed required pages without loading their bodies. Optional guidance remains discoverable through ordinary reads. A required page must reach the context whole; a link, summary or attempted delivery supplies no reading credit. [Runtime](runtime.md#one-source-of-teaching) owns capacity and interrupted-delivery handling.

Live IDs, assigned messages, current funds, results and warnings remain tool data. Capability guidance belongs where it helps the next action. Routine successful saves should not repeat their full inputs or unrelated teaching. Clear errors must explain what happened and how to proceed within authority. Recalling help must not pretend to reread account memory or create new reading credit.

#### Search and inspection

`find` is a scoped fallback when descent and doors do not reveal a subject. Current local search combines permitted lexical and whole-page semantic matches with narrative previews. A word match is whole: each whitespace-separated query word, such as `kiln`, `#876`, `D-525` or `semantic-search.ts`, matches its letters and digits as a run of whole terms in order, never a fragment of a longer word or number; scripts written without spaces between words still match inside a run. Permission filtering precedes ranking. With the `system` memoir it searches the released system pages in the context's view, so a reader can locate the instruction it needs the way it locates memory. Previews grant no reading credit and do not prove complete coverage. An irrelevant search destination remains subject to its full preparation.

For an outside assistant, each match in ordinary memory also says what a read of it would still deliver: the number and prose size of its unread or changed required pages plus the match itself. It is the total a withheld read of that match reports, computed the same way, and one page means nothing has to be read first. The total informs a choice and grants nothing. A search MUST NOT fail or stop service because of it: a match whose path cannot be walked is returned without a total, and a later read of that page reports the reason. System matches carry none, because their preparation depends on the teaching view of the read. A search through a signed route to another server, and an internal worker's search, return their matches without it.

*Why: a reader pays for a match's ancestors before it can open the match. The price beside each preview lets it choose among matches without a wasted call.*

Pages are embedded when they change, never while a `find` waits: a search embeds only its query and must answer within an ordinary call's deadline, so search cost cannot depend on how many pages changed since the last search. Whole pages are embedded rather than arbitrary fragments. Semantic coverage must include complete ordinary pages of at least 8,000 characters, with headroom toward roughly 10,000; check limits in tokens on the actual text, since characters are not tokens. Do not shrink coverage to fit a small host or avoid a provider credential. A server-supplied embedding provider is acceptable. Missing or oversized semantic inputs remain available lexically, with coverage limits visible. [Evidence](evidence.md) describes source search and configurable indexing.

People observe memory through the same commands an AI uses, with the same names, schemas and authorization, so a person can build their own menu or Obsidian copy with only their connection token. Human observation grants no AI reading credit and creates no reader session. The complete readable export and the current-pages copy are large outputs, served as the `readable_export` and `current_pages` operations of the server's one command surface under the same account credential; neither is a command on the AI tool.

Bounded browsing is also available on the ordinary tool. `structure` returns a
selected ordinary memoir's tree metadata, direct-child and descendant counts,
and breadcrumbs, with a depth limit and node budget. Breadth-first pagination
keeps upper branches visible before their detail. Explicit truncation and a
revision-bound cursor distinguish a partial view from a complete subtree;
continuation after a publication is refused rather than mixing revisions.
A human hierarchy view should name every direct child of the selected page in
the main hierarchy. Broad indexes are ordinary use: use scrolling or explicit
sibling windows with ranges and navigation, rather than anonymous dots or a
separate list compensating for omitted labels. Reading a page and expanding its
children are distinct actions; deeper levels should be available on demand.
A graphical explorer should preserve visible parent-child connections and allow
several branches to stay expanded. Labels remain readable as neighbors move to
make room; transitions settle after each action and respect reduced motion.
A tall or crowded view can scroll or focus on a branch without hiding names.
Use the full subtree, including its root page, for size/count cues rather than
only its immediate children. Keep read activity visually distinct from size;
activity is not a judgment of importance. Prefer a compact view with deliberate
per-branch expansion over a whole-level expansion control.
A memoir can concern a person, a company or another organization, so interface
copy must not assume autobiography. Structure inspection never loads page
bodies. `page_view` inspects one identified page's Markdown,
metadata, readable link destinations and cited-source titles; it does not
follow a link, load source content or load preparation. These account operations require no context ID and apply the same
credential scope to people and AIs. An AI must still use prepared `read` before
relying on a page; inspection supplies no reading credit or diagnostic bypass.

An account may inspect how its own external AI contexts used its home memoir.
The owner may also inspect readership across the memoir. Apply the account
scope before grouping sessions, counting pages or computing timestamps.
Reading access through a door grants no telemetry for that memoir.
Each page received counts, including required preparation. Each page counts once in a context despite
rereads or revisions. One common weight per context halves every 30 days from
that context's start, so rereading cannot refresh its influence. Only retained
local delivery credits count; internal workers, human views and contexts addressed
to another memoir do not. Shared reading identities deduplicate authenticated
sessions; matching context labels alone do not establish identity.

A reference page makes co-reading useful inside a selected area: reach is the
weighted contexts containing both pages divided by those containing the reference.
The reference defaults to the focused root. Sibling percentages overlap; they are
not a partition, deliberate interest or evidence of importance. Required preparation
creates structural co-reading. A zero denominator gives an unknown percentage,
not zero. Missing context-start evidence makes the selected summary unavailable.
Expose these limits and the retained-history basis; never reconstruct context
sets from daily totals. Ordinary accounts receive no owner-only statistics,
reader identities or raw logs. Size remains a separate measure of subtree pages.

A reader can sample a retained external context from the same authorized
population, optionally choosing a page it must have received. The bounded
sample places delivered active pages in their current canonical tree and marks
connecting ancestors separately. It describes delivery, including preparation;
it records neither the reader’s purpose nor their navigation order. The sample
contains no context identifier, reader identity, page body or transcript.

The `memoirs` account command lists readable memoirs, kinds and indexes in
bounded pages, named as the connection's other commands name them (with `ids`,
beside their stable IDs). `structure` and `page_view` name the editable memoir they inspect
with `memoir`, by any name that directory lists: a connection's own, its
private editor memory's or a door's. Omission selects the connection's ordinary
memoir. There is no separate memory selector. Owner-only editor memory and audience-readable companions keep their
separate permissions and credential restrictions. Foreign IDs never override
the selected memoir. Released teaching has no canonical tree; use its
current-pages copy. A selected private editor-memory copy contains its current
pages only, never private task transcripts, and ordinary copies do not bundle it.

Current browsing limits: Exact
counts require an indexed scan of active page IDs and parents for that memoir
on each request: output is bounded, but topology work and transient metadata
memory grow with page count. Breadcrumbs and metadata strings have explicit
display bounds. Exceptional oversized pages are refused with the current-pages
copy route, not silently shortened. [The UI contract](../docs/custom-ui.md#browse-a-tree-and-inspect-one-page)
defines the limits, cursor and local-link representation. These source tests
establish bounded inspection, not whole-product capacity or deployed behavior.

Status shows this context's delivered pages and times, not all account knowledge or all outstanding work. Reorganization maps show structure without granting reading credit. Recommendation metadata must remain inspectable as advice without implying target reading. Edit preparation separately exposes the old and proposed canonical paths and applicable companion states; [Scribes](scribes.md) defines freshness and publication checks.

### II.5 The Index and Generic Beginnings

Each editable memoir's index starts its canonical paths. It explains what that memoir concerns, how its broad subjects fit together and where useful knowledge can be found. A catalog of accounts or destinations is insufficient. Its organization should emerge through use rather than a required universal taxonomy.

Shared methods need discoverability even when known workflows already recommend them. Fine details and rapidly changing status usually belong deeper, because every index read pays for them. That is placement advice, not a ban on index changes or a special size allowance.

Founding creates a generic useful index and private editor memory. Current editorial policy belongs in optional ordinary-page companions, beginning with the index when useful. Immutable system preparation supplies roles and repair capabilities even when editable learning contains little knowledge. Neither a custom founder biography nor an initial editor run is required. [Founding and Import](cutover.md) owns founding and trial policy, rather than runnable setup instructions.

### Current limits

- Editable recommendations are advisory throughout current reading, authoring, review, history and remote preparation. Canonical ancestors, fixed system dependencies and explicit task obligations remain mandatory. Historical storage fixtures no longer select a second reading policy. Contributions and editorial tasks target ordinary or private editor memory. Report and writing guidance has no live reading audience, names or permission traversal, including through retained credentials and contexts. Its sealed archive route preserves evidence. Operational engines require admitted native units; raw historical conversion creates no legacy runtime or fresh reading authority. Source checks do not establish installed behavior; [the foundation guide](../docs/v04-foundation.md) and [reconciliation map](../docs/v04-manual-map.md) separate those transition limits.

- Only possession and placement proofs enforce a memoir's one entry point. Ordinary
  account requests carry no address proof, so retiring an old route for them is
  proxy configuration. A configuration learns a changed address on its next load;
  an existing outside context follows it only when its next authenticated
  discovery names it, and a running worker task with a changed route refuses.

- Movement and address reconciliation currently use explicit private notice import and fresh
  configured readers. It verifies ordered continuity and active endpoint control
  while preserving ordinary permissions. Automatic notice delivery, active-context
  migration and supported physical erasure remain unfinished. Terminal deletion
  reconciliation and durable editor intake are source-tested private primitives. The
  [movement route guide](../docs/v04-foundation.md#movement-notices-and-recipient-routes)
  separates this development surface from installed administration.

- Co-hosted readers, the coordinating client and sealed workers have source-tested transitive reading, destination-account precedence and signed chains. The [connected-reading guide](../docs/connected-reading.md) documents their implemented surfaces. Full remote task-history inspection remains unavailable. Legacy remote worker credentials open only one ordinary source memoir and system teaching.
- Stored remote links show the latest authenticated target name available locally. Reading their containing page does not fetch remote names, so an unavailable source can leave a stale label. Named reads still select the source’s current live name. Aliases share a reader for the same authority and selected target; different targets retain separate preparation and pending state.
- Worker discovery needs an admitted remote door or recommendation, or an observed retained reference in the assigned memoir. Selected paths survive intact restarts; new chained doors validate that route against the current source at review and commit. Workers can select a reachable local ordinary issuer and remote ordinary cohosts under the signed authority. Source checks do not establish installed or native-host acceptance.
- Additional editable page relationships are advisory on all placements. Atomic peer publication is outside the adopted baseline. The [earlier publication study and retired source](../docs/peer-publication.md) remain nonproduction evidence. The model's indefinite holds and unsafe expiry counterexample do not select a replacement protocol.

- Stores and transfer packages containing retired foreign-requirement experiment records are unsupported. They are refused without deleting the records or unlocking the receiving graph. For example, an old fictional Workshop dependency fixture must be inspected with its original source revision. Protected command recovery and requester worker delivery records remain supported.
- Configured clients retain backend-context mappings and delegated reading state across restarts. Actual AI context loss still requires fresh startup. Remote workers retain mappings across intact sessions. Their `preparation` result names dependencies and delivered revisions at its observation time; a retried request obtains a current observation. Complete delivery admission records authenticated identities and revisions separately from model text, without reserving a source revision or granting local credit.
- Foreign-door review and publication validate exact source observations through the assigned worker’s route, then recheck the local candidate. Remote pages never enter the local graph. Unopened retained occurrences remain independently editable; additional occurrences require current source access. [Transfer](cutover.md#transfer-an-existing-memoir) owns disconnected-import limits. Native human door-follow remains unfinished.
- Short handles cover every long internal ID in outside and internal worker results, refusals and delivered inputs, and in the free text they carry ([integration guide](../docs/bridge-building.md#the-mcp-endpoint)): tasks `t-`, publications `e-`, history snapshots `r-`, sources `s-`, content digests such as source versions and page revisions `v-`, passage receipts `p-`, messages `m-`, reviews `w-`, citation warnings `n-`, scribe launches `l-`, accounts `a-` and any other record `i-`. Session records in metadata are dropped; authored batch text, page bodies and source content stay exact. Remote handles retain their source namespace in values, free text and generated JSON; raw authenticated identities and revisions stay private for validation. Workers read footnote definitions and the JSON text of bounded parts with handles too, while outside `source_read_part` text keeps long IDs inside its JSON. An outside source result keeps its 64-hex `contentSha256`, a checksum the outside AI can compare with a local one. Account commands answer an AI the same way, `memoirs` paging by the name `next` gives; a custom UI asks for stable IDs with `ids: true`.
- System reader groups guide `find` and the explicit-read relevance line. Server-rendered passages apply to startup and explicit page reads. Startup packages, the owner's startup notice and test mode keep their own code paths, and only the role branches declare readers so far. The coordinating client requests the presentation needed by each destination account from its selected teaching source. That rendering does not change either account's rights. Reader-specific passages apply to page reads; `find` previews and `history_read` show the authored text.
- A page body written with a bare page ID before this rule shows it until rewritten, and an internal reader whose memoir has no binding for a linked memoir reads that link as stored.
- Internal readers name their memoir and its private editor memory from its title, not as the owner's connection does, and free text crossing the two is not translated. A connection's names still feed its token identity. Account commands take no context, so where two connections' doors share a name they name it as a fresh context would.
- Word matching has no stemming or spelling variants: `kiln` misses `kilns` and `D-525` misses `D525`. Semantic ranking covers other word forms only where it runs.
