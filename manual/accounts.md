# The Memoir Manual — Accounts, Tasks and Funding

Read the shared root first. This branch explains who uses a memoir, how bounded work continues across contexts, and how authority and money constrain that work. [Reading](reading.md) owns information-flow permissions. [Runtime](runtime.md) owns execution, interruptions and recovery. [Editor](editor.md) supplies the specific internal management workflow.

### I.2 Accounts and Learned Behavior

A credential represents one independent participant in one memoir. It carries ordinary or owner permission and one current secret, which can be replaced or revoked. Each memoir has exactly one owner credential. Invalid or revoked secrets give no access. Multiple active secrets sharing one identity are not part of this model; they require a concrete later need and a new product decision.

A stable internal identifier preserves attribution for contributions, tasks and messages across secret replacement. It is not a separate user-facing account to create or manage. Existing implementation references to an **account** mean that internal participant identity, not a second permission-bearing concept. A person can use a credential through assistants; a collector has its own ordinary credential and cannot receive owner questions or use owner-management powers. Reading a page about someone does not adopt their identity.

Reading inherited through an authorized memoir connection does not create participation in the source. The client uses an already-loaded destination account when available, otherwise inherited reading access. Sending memories or reports requires independently authorized participation there. A receiving memoir's workers cannot borrow an outside person's source account. [Reading](reading.md#account-access-and-directional-connections) owns transitivity and this access boundary. Independent-server authorization follows Reading's [temporary signed permission](reading.md#temporary-signed-reading-authorization), without source participation.

Credentials for different memoirs are independent. An assistant can bundle a personal-memoir owner credential and a shared-memoir owner credential; a collector uses two distinct ordinary credentials. Bundling is a connection convenience, not a global identity, merged inbox or permission grant. Existing directional information-flow grants remain governed by [Reading](reading.md). Secret replacement preserves history but invalidates prior secrets and their sessions and OAuth access. Revocation retains the identity and history for deliberate replacement; it does not silently transfer ownership.

A connector that cannot send a static bearer header signs in through a small
page of the Memoir MCP client where the person pastes an existing connection
token once. Because any host may register and send a person there, the page
always tells them to continue only a connection they started themselves.
OAuth access and refresh tokens grant exactly what that connection
token grants. A server offers no such page: its one command surface accepts
its memoir credentials as bearer tokens. The Memoir MCP client accepts
a token for one privately configured bundle of endpoint-bound credentials and
keeps that bundle's memoirs and startup selection, with no cohost privilege.
For example, two people using one MCP client cannot reuse each other's context IDs.
Rotating or removing one MCP client login token ends its OAuth access without changing
another bundle. Backend revocation remains enforced by that backend, while
other prepared memoirs remain usable. Grants are revocable and stored hashed.
There is no separate account system, password or third-party identity provider.

Personal memory is optional. Creating a credential does not automatically create a memoir. Useful preparation comes from the memoirs being used and task-specific pages. Learned guidance can live with the subjects and people it concerns instead of an account directory. Legacy installations may still have several secrets for one identity until an explicit administrator cutover. No automatic migration can infer which former keys belonged to the owner or a collector, or divide their shared historical attribution. See the [credential cutover guide](../docs/credentials.md).

**Behavior memory** is ordinary memory about how to act. It belongs with the facts and experiences that explain it. General correspondence advice can serve many tasks; a client's preferences and their history can live beneath it. Rough know-how can be useful before it is polished. Where something was learned does not determine where future readers should find it.

Accurate testimony is not purged. “Always write short emails” is remembered with its date, scope and evidential standing, without erasing earlier preferences. Direct words about a preference carry more weight than inference from reply lengths. That evidential weight differs from authority to change system rules or permissions.

Not knowing is not itself an error. Learning that the owner has a brother supplies new information; lacking the brother's name is no defect. A path that misleads a reader is a quality issue. Critical work still calls for appropriate evidence and, when needed, checking the world.

AIs imitate nearby examples. **Own Your Memory** is the counterforce: reason from principles and future readers' needs, not prevalence. Five catalog-shaped pages do not make a sixth good. Rules Precede the Graph makes a conflicting editable page a problem to report, not a precedent.

#### Administration and ownership

Administration belongs to whoever controls the server, such as an organization's IT team. A private server-side interface creates memoirs and credentials, configures access and directional connections, and supplies provider resources and funding rules. It is separate from ordinary MCP/tool access. Administrative authority comes from server control, not ordinary account access. The server interface speaks in the server's own units: memoirs it hosts and the accounts each memoir has, never persons. Activity inspection reports counts and dates only, never page text, record contents or credentials. The same interface delivers a notice from Memoir's developers to every memoir's editor, once per notice key, after a dry run listing the recipients ([Editor](editor.md#incoming-information-and-useful-results)). This lets an administrator see whether and how much a memoir is used without reading its private content. A separately authorized [memoir transfer](cutover.md#transfer-an-existing-memoir) preserves the selected memoir's private records for its destination; it is not activity inspection.

A human may give an assistant server access and an administrative assignment. That delegation is outside Memoir's ordinary account model; Memoir need not create another approval system for it. Editors and scribes cannot enlarge their own permissions, create organizational accounts or manufacture funding.

#### One memoir and access lifecycle

Administration should make adding or removing a memoir, and granting or revoking
access, straightforward requests through one supported interface. Creation,
connection changes, transfer and removal must agree about the identities and
configuration they manage. Use one standard representation for each purpose;
obsolete setup layouts are transition inputs, not permanent alternatives.

A completed operation leaves the managed configuration consistent with its
result. Interrupted work must remain identifiable and recoverable without
creating duplicate memoirs or silently repeating access changes. Removing one
memoir preserves the access and retained evidence of the survivors. Removing an
unused connection-file copy does not revoke a credential another connection uses.

Creation binds one request to one operation key. Retrying finishes that creation;
changing its request refuses. Private staged credentials bridge database commit
and file delivery. A completed retry preserves later authorized configuration
changes. Removal retires the key, so retrying cannot recreate the erased memoir.
Creating a memoir supplies no funds, new provider permission or service restart.

Access changes also bind one request to one operation key. Grant creates an
ordinary participant; replacement keeps the participant's identity and history;
revocation ends its current secrets. Retrying reports that operation's result
without repeating it. For example, retrying an old revoke after a new replacement
must leave the new secret valid. A changed precommit credential state refuses
rather than silently redirecting the original request.

Credential delivery is separate from installed MCP client configuration.
Its immutable files can describe a superseded secret and remain recognizable for
removal. A completed retry identifies supersession without restoring old access.
No access command implicitly edits an MCP client login or restarts a service.

Installed client configuration lives outside backend instance and native unit
directories, including their credential deliveries. It has its own private
operation key. A replacement
checks the expected file and validates the whole desired MCP client setup, hosted or stdio,
before publication. Retrying completed work never overwrites a later change.
Retiring the file leaves its spent keys, OAuth and context records intact.
For example, retrying an old login removal cannot delete a replacement setup.
The operator separately restarts or stops the client and verifies access.
File completion alone does not establish that a running login was revoked.

*Why: a configuration edit and the process that loads it have different lifetimes.*

Old generated connection packages can be retired as explicitly obsolete copies
during owner-authorized removal. The declaration selects exact files in that
source instance; it grants no authority over another installation. Deleting a
shared-token copy leaves that participant's access unchanged. Completed trial
setup metadata retires with both associated packages; an incomplete trial stays
guarded. New installations use the ordinary creation, access and client commands.

For example, an MCP client login may reach Workshop and Research. Removing Workshop
must not erase Research or revoke its participant's credential. The operator
must also be able to tell whether a failed Workshop creation committed before
retrying it.

*Why: independent setup and cleanup procedures otherwise accumulate obsolete
files, incomplete creations and access that no longer matches the intended use.*

The Memoir MCP client, hosted or as a local stdio process, remains the standard client path
([Runtime](runtime.md#the-external-contract)). This objective does not add a
global person identity, ordinary-account administration powers or provider
spending authority. The existing [removal authorization](evidence.md#removing-one-memoir)
and preservation requirements continue to govern destructive operations.

A **memoir owner** supplies higher direction. The owner’s AI can inspect editorial records and convey direction through owner messages ([Editor](editor.md#the-owner-directing-care)). The editor performs the resulting work in its own task. The owner sets the default idle time for automatic sending. Each account may choose its own idle time instead ([Requests](requests.md#automatic-idle-sending)). New outside information keeps the ordinary source-backed memory route. Resource limits and existing protected work can delay launched work. That role remains subject to system rules and information boundaries. The built-in menu and custom UIs use the same commands as AIs, through the server's one command surface, so rights follow the credential: owner-only operations stay owner-gated, and memoir ownership stays distinct from server administration. The **server administrator** controls deployment configuration and resources. The **Memoir project owner** decides changes to the product’s governing design through [Governance](governance.md). One person may hold several roles, but a request made as a memoir owner is not an amendment to product law. The first deployment has one server, potentially hosting several memoirs; full delegated administration for independently owned memoirs remains to specify. The credential model is selected above; exact owner-contact representation is governed by [Editor](editor.md).

### III.4 Bounded Tasks Across Sessions

A task exists to carry one undertaking of Memoir's internal work beyond an AI context limit without compaction. Its original assignment states the goal, relevant context, desired result, constraints and stopping condition. A session is one continuous context working on that task. The original assignment remains fixed and is supplied again to every successor; a handoff must not gradually replace it.

All self-guided execution managed by Memoir belongs to a task: ordinary scribes, editors and publication reviewers. Interactive use has no tasks. A person's own long-running work belongs to their host and files, with lasting learning sent to memory ([Requests](requests.md#what-belongs-in-memory)). Several tasks can run under one account, but a task has at most one active session. Creating a bounded investigation therefore needs no new account, inbox or private learned memory.

*Why: Memoir handles memory; continuing a person's outside work belongs to the host that runs it.*

The internal task service has inspection, wait, continuation and explicit completion operations. Its launch supplies:

| Input | Contract |
|---|---|
| Original assignment | Complete goal, context, result, constraints and stopping condition; immutable after launch. |
| Review children | The publication workflow starts independent reviewers under the writer’s account and shared memoir budget. Editors perform their own writing. |
| Additional required pages | Optional, default none; supplied pages must be read, in addition to ordinary preparation. They grant no access. |
| Batch or message IDs | Optional, default none; exclusive responsibility for one batch or selected messages, not a task inbox. |

Creating the task and claiming the specified messages must succeed together or leave no partial task state. A brief pre-launch reminder asks the launcher to check assignment clarity and immutability. An additional review/confirm ceremony is deferred unless use shows that it is needed.

Independent review is part of publication, not delegated writing. The engine starts a reviewer when publication requires it; a writer does not launch arbitrary child tasks. The reviewer receives only the work and authority needed for that review. To ask another account to do work, use an authorized message route; do not impersonate that account.

A task uses its permitted tools and strong contextual evidence to resolve ordinary ambiguity. It should do useful independent work when that will not create more problems than it solves. If materially different interpretations remain and a wrong choice could cause harm, omit that part with an explanation or conclude early when useful work cannot proceed. There is no general live clarification chat, arbitrary task modification or task inbox.

#### Selected work and durable responsibility

A task starts with fixed intake: a scribe task its one batch, an editor task its selected messages. New arrivals do not enlarge it or refill its intake on the next session. Claims prevent competing tasks from answering the same batch or message. The task can receive IDs and open them rather than loading every body automatically.

Claims describe responsibility, not a new access boundary. A task still has its account's ordinary rights when it needs to inspect other messages. Scribe assignments have narrower reading and writing authority. An ordinary scribe receives neither an editor’s conversation nor private editorial memory merely because both work on the same memoir.

A batch goes to its scribe and is concluded only by its reply; a message stays addressed to its recipient. If a task ends without replying, its batch or messages remain for later handling, with prior work and effects preserved; an administrator's deliberate stop instead answers it, as [Runtime](runtime.md#deliberate-stop) describes. Responsibility can be reassigned within that account; it is never transferred to another recipient. Exact failure and reassignment mechanics remain to implement.

Code dispatches unattended work. It chooses when eligible work warrants a task and which inputs to assign. No continuously running AI is needed to watch an inbox. Editor eligibility is specified in [Editor](editor.md); generic recurrence, thresholds, fairness and external collection schedules remain open. An idle retained account or memoir must not generate model expense merely because it exists.

#### Continuation without losing the assignment

A continuing task has a bounded editable **scratchpad** for its plan, findings, reasons, uncertainties, progress and remaining work. A short **handoff** tells the next session what to do next. Lasting knowledge belongs in curated memory, not only these task records. Scribes use task state without creating private learned memory for future unrelated scribes.

A successor receives the original assignment, continuing required pages, current scratchpad if present and latest handoff. It does not routinely load forty earlier handoffs. Scratchpad revisions and session history remain available for a concrete investigation. Exact size cap and editing API remain open; no automatic compaction mechanism is selected.

Task depth follows its assignment and useful progress. A quick one-session task need not create a scratchpad or handoff merely for bookkeeping. Necessary plans and role-specific saving still apply. When continuation is needed, introduce that guidance progressively and preserve the current state before moving to a fresh context.

Internal actors retain their role-specific saving duties. Ordinary scribes may carry unpublished drafts through a same-task handoff; the successor reads and reviews them afresh under [Scribes](scribes.md). This closes a context without claiming saving or task completion. Other internal roles retain their existing saving barriers, including the editor's required memory saving ([Editor](editor.md#editorial-policy-and-private-editor-memory)) and [Reorganization](reorganization.md)'s structural workflow. Internal workers need not await every independent report they raised.

A lightweight warning remains intended when a self-guided session ends without a meaningful action beyond reading. Sending a batch, replying, saving memory or leaving a useful handoff can count; reading bookkeeping does not. The warning is not a productivity score or automatic failure: a justified no-change conclusion can be correct. Exact delivery and the action list remain to implement.

#### Children, results and completion

Child launch is nonblocking and returns an ID immediately. A parent can continue useful work or wait through native task tools. Completion must wake waiting work without assuming a terminal. At each task-session start, a brief reminder identifies unfinished children. Notices belong to the continuing task, not one transient session.

Normally a parent cannot finish until its children finish and their results can be considered. A simple low-risk success notice can be sufficient; a material limitation needs examination. An editor must receive every ended child’s result before finishing. When an approval becomes final without change, [publication can deliver that confirmation](editor.md#incoming-information-and-useful-results). The parent judges its own goal rather than mechanically adopting the worst child outcome. A failed attempt can coexist with parent success if another approach fulfills the assignment.

Every task explicitly submits a durable **completion message**. It describes what was done, what was not, useful findings, limitations and output references against the original assignment. It is not simply the last session response. Success, partial success and unable-to-complete are the accepted outcome categories; exact enum spellings remain open. The message has a 4,000-character maximum, not a target. Partial success tells the launcher to inspect the result; it is not a correctness certificate.

Inspection and completion show the task tree. Small trees appear in full; larger trees have a bounded expandable overview with IDs, short labels, states/outcomes and clear undisplayed descendants. The initial default is at most 20 displayed task rows, not a limit on task count. Automatic completion notices provide this overview and a result pointer. Explicit task reads provide the completion message and tree, with a short invitation to inspect the scratchpad or session history when needed.

A finished task is terminal. It cannot be restarted, modified or topped up to resume ordinary work. The launcher can create a new assignment after inspecting the result. Normal continuation and recovery of unfinished work are different from restarting a finished task.

#### Exceptional stop and parent failure

An authorized launcher, owner or inherited supervisor may deliberately stop a task and its unfinished descendants. The interface first shows affected work and warns that effects are not rolled back and cleanup may be needed. Confirmation can come from an authorized AI; knowing an ID alone supplies no authority.

Requested stop and confirmed cessation remain distinct while actions are in flight. An already-started operation may finish. Preserve records and actual effects. If interruption prevents an AI completion message, the engine records the stop and known state rather than inventing a report. Normal saving or cleanup may be incomplete. Exact interruption and confirmation mechanics remain open.

Ordinary parent failure has different semantics: existing children continue under their assignments and the shared budget. Review responsibility moves to the nearest unfinished ancestor and ultimately the owning account. This adds no money and creates no replacement task. A serious alarm may pause work without cancelling those children. An error stops work at the memoir or instance boundary defined by [Runtime](runtime.md#serious-alarm). Children keep their assignments and effects while paused; no failed task is relaunched automatically. A runtime dependency's default cancellation policy must not override this rule.

#### Outside work and collection

Email review, document monitoring and importing old memory are work a person or host runs with an ordinary credential, not built-in collector types; each saves what it decides to remember, with excerpts. Their procedures and learned experience can live in memory. Their tools and records must distinguish processed, new and unfinished material well enough to support the promised coverage. A partial scan cannot be called complete.

The external host owns outside tools, credentials, provider/model choices, action permissions and the continuation of its own sessions. A mail collector’s memory access gives it no mailbox access. Outside connections, including Claude Code and a small Codex app bridge, offer memory access through the one Memoir tool; [Runtime](runtime.md#the-external-contract) keeps further adapters small. The separate Pi-based internal runner retains its own task and funding controls.

A general assistant product is outside Memoir’s mandate. Memoir can support such products without supplying their scheduler, outside tools or permissions. A daily email-collection assignment illustrates the boundary; it commissions neither a collector nor a scheduled job.

Compatibility requires authorized preparation, whole `memoir read` page delivery, suitable compaction/reduction settings, saving, and a fresh startup after context loss. It does not require an independent audit of every outgoing model request. Internal maintenance uses a controlled runner; choosing that runner cannot force external assistants to adopt it. Cooperation with external recurrence and exception-reporting routes remains to design. [Dated reviews in pages](writing.md#dated-reviews) are scribe-owned memory care paid from the memoir's budget. They grant no outside tools or general reminder service.

### III.5 Funding and Its Limits

This funding policy governs Memoir’s internal work. Inference in an outside runtime remains under the host’s usage, billing and resource controls. Batches sent from those sessions still incur internal scribe work. A B worker reading A uses B's internal inference budget; an outside assistant uses its host resources. Ordinary remote reading does not launch source-side scribe work, but source serving still has costs. Cross-operator charging and rate policy remain unselected; read-only access is no pricing promise.

Money constrains the amount of work undertaken, not the required quality of accepted maintenance. Funding is never an instruction to spend. An adequately maintained memoir may need little work even when ample funds are available.

Use API-equivalent dollars as the common accounting unit across models and providers. Price each response from reported token usage and explicit model rates, including cached input and reasoning output. A fixed charge per successful response cannot compare different workloads. For example, a short cached reply should cost less than a long uncached response at the same model rates. Preserve historical synthetic charges under their original meaning; moving to dollar accounting requires explicit new funding, not a numerical relabeling. Subscription limits can be opaque or change; a configured dollar allowance is not a provider entitlement. Begin conservatively within known external constraints and adjust from experience. Funding configuration can express top-ups and renewals without hardcoding a provider, billing model or conversion rate. No numerical allowance or calibrated session cost has been selected.

| Work | Attribution |
|---|---|
| Ordinary external inference | The external host’s usage, billing and resource controls; no bridge accounting mapping or usage enforcement. |
| Ordinary reports and dated memory reviews | The destination memoir’s budget; no separate charge to contributing accounts. |
| Editorial work and publication review | The same memoir budget, including structural work, private editor memory and companions. |

Each memoir has one first-version budget covering all Memoir work. Different memoirs keep separate budgets even when one subscription supplies inference for several of them. A shared provider resource neither merges those budgets nor grants private-memory access.

A subscription request that fails after dispatch, with provider usage unknown, receives a recorded charge of zero. Its unknown usage and all failure evidence are retained. Zero here is an accounting convention, not proof that no work occurred or a statement about any bill; it creates no retry by itself. A request on a metered API route that fails after dispatch without reported usage (a 503, a timeout, a dropped connection) receives an explicit configured estimate at once, as a request lost in a crash does. Retain its unknown usage and identify the amount as an estimate, not measured API-equivalent cost. Reported valid usage is priced normally. Its charge is then known, so a classified temporary failure may retry within the bounded recovery window. An exhausted model-call window or lasting provider problem requires administrator repair under [Runtime](runtime.md#pauses-stops-and-serious-alarms); the call limit and the funding check still stop a runaway loop. A request refused before dispatch costs nothing.

*Why: an unknown charge blocks every request of the memoir until someone reviews it, so even a brief provider error would stop all processing. Metered failures use an estimate rather than waiting for a manual charge. Subscription failures instead retain the explicit zero-charge convention above.*

A request still running when the processor stops deliberately, as for a deploy, is cut off after a short grace and settled at once as a failed request under the rules above: zero on a subscription route without reported usage, the estimate on a metered route, priced if the provider reported usage. Its usage record names it as cut off by a processor stop, so the convention stays visible beside measured charges. The session resends it at the next start as a new request with its own charge. A request lost in a crash or for an unknown cause instead receives the estimate when its session resumes, on every route (decided under delegation, 2026-10-23).

*Why: a deliberate stop knows that it ended the request, so it is a failure like any other. Charging the estimate and then the resend would double-charge every deploy on a subscription route, where a failure otherwise costs nothing.*

Composing a report still consumes the sender’s own model tokens. Reports carry no separate investigation charge, so cost does not discourage useful feedback. Saving also has no separate initial account charge: contributions and maintenance draw on the memoir’s budget.

The memoir budget exists independently of an active editor task. The editor sees available funds, spending, in-flight call reservations and relevant activity. It uses that picture to plan responsibly and can explain persistent pressure to the owner. Every temporary shortfall need not create an automatic owner message.

#### One total budget and honest exhaustion

All ordinary saving, editorial work, private editor memory and independent review share one total memoir budget. Tasks and children receive no allocations. Starting a task or handing it to a fresh session does not reserve a slice of the pool or create more funds. Configure generous headroom deliberately; no particular amount is selected here.

The engine reserves funds for each in-flight model call, so concurrent actors cannot all spend the same available balance. On settlement it records the actual charge and releases the unused reservation. Each usage record retains its task, actor, accounting basis and measurement or estimate. Historical synthetic units remain distinct from measured API-equivalent cost and unknown usage.

For example, a pool with eight units and a five-unit call in flight has three available. A second five-unit call waits. If the first call costs two units, six become available. This reservation protects concurrent spending; it does not promise that a provider's reported charge cannot exceed the estimate. An actual overrun remains charged and visible.

Insufficient funds produce an explicit resource-pause error and prevent further spending. Reading and durable intake remain available while the engine is sound. Retain unfinished tasks, drafts, sources, claims and actual effects; funding exhaustion is neither successful completion nor permission to discard work. Replenishment resumes the same unfinished work without clearing unknown usage, provider restrictions or integrity holds.

Actors judge proportionate effort and preserve the quality their assignment requires. They may continue across contexts with a useful handoff, without a money-derived last-session instruction. Context limits, provider limits and runaway-call controls still apply. The engine, not a writer's guess, admits each further request.

*Why: one shared limit keeps spending bounded without making actors manage nested allowances or sacrifice required care to an estimate.*

#### Initial policy and later cost sharing

The first version uses each memoir’s actual budget, generous trial headroom, visible costs and editorial judgment. It has no separate editor reserve that throttles other necessary maintenance.

If per-account saving attribution is introduced later, a batch's scribe cost is attributed to its sending account, since one batch comes from one context. This conditional rule does not introduce account charging in the first version.

A future proportional contribution based on usage could fund mandatory management and broader reorganization. Its basis, coefficient, earmarking and enforcement remain unselected. Reading charges and account workload guards are also future work.

Maintenance should scale with actual use, not simply the count of dormant accounts or memoirs. Commands request different amounts of work, so no linear-cost theorem follows from counting calls. The total-cost aspirations are 1.5 times underlying AI work ideally, twice that work acceptably, and perhaps three times feasibly. They include all Memoir operation and occasional expensive maintenance. They are neither measured results nor spending permissions.

### III.6 The Owner and Outside Actions

Only the owner messages the editor, apart from a developer notice delivered by server administration, and the editor, or the owner acting as editor, can message any account; accounts do not message each other. Any other account escalates through a report, its report scribe and that scribe's outcome to the editor, which involves the owner when needed ([Requests](requests.md#iii2-replies-responsibility-and-inspection)). Questions, their actual deliveries and replies remain identifiable so “yes, go ahead” cannot approve a different later proposal. Lasting questions and reasons can also enter curated memory.

**Silence never answers.** No response is evidence only of no response. Dismissing a notification would not approve a request. Avoid repeating a pending question unless severity changes materially; broader delivery and reminder mechanisms remain open. Ordinary owner contact should be deliberate and quiet most days. Serious execution alarms have their separate immediate duty.

The owner can grant outside reading, investigation, file editing, sending, spending or publishing within a stated scope. Memoir access supplies none of those grants by itself. An external assistant must use its host's actual authority. An internal editor or scribe has no independent outside-action route at all.

When a consequential ambiguity cannot be resolved within authority, involve the appropriate owner. Ordinary editorial decisions should still work without a human approving every tradeoff. Remembered guidance, task instructions and owner direction remain subordinate to system rules. Administration changes configured access through the server interface; a page edit or message cannot manufacture that authority.

### Current limits

- Connected readers and workers use the read-only authority described in [Reading](reading.md#account-access-and-directional-connections). Its [current limits](reading.md#current-limits) distinguish source-tested chains from installed acceptance; cross-operator funding remains unselected.

- The v0.4 candidate's private `local-admin unit-create` command creates a clean
  ordinary/editor unit with recoverable owner-credential delivery. Its factory
  and command share the same bound installation; retries preserve later work,
  credential changes and lifecycle authority. Host activation, delivered
  connection files, installed client configuration and running services remain
  distinct facts. Its private `unit-access` command grants ordinary participation,
  replaces secrets and revokes access through the same operation used by the
  legacy adapter. It selects one admitted unit and preserves later access changes
  on retry. For example, retrying an earlier Workshop revoke cannot revoke the
  participant's newer replacement secret. Movement retains spent keys and current
  credential state; completed private delivery files stay at their source.
  Converted legacy access keys remain spent in their original receipt namespace.
  Unit access refuses their replay before writing files or changing credentials.
  For example, retrying an old revoke cannot end a later replacement's access.
  Its exact historical files stay with the original private host capture.
  Private `unit-fund` adds funds through the existing funding receipt
  without reinterpreting the budget basis or overwriting later spending on retry.
  It remains available while a foreground processor owns that unit. Private
  `host-resource` explicitly creates or selects a marked host-private resource
  store outside unit directories and changes one named availability switch.
  Foreground unit processing requires that existing selected store and resource;
  it never enables one implicitly. These commands supply no provider credentials
  or entitlement. Clean candidate units begin with the legacy synthetic budget
  basis. The private reviewed dollar cutover selects one admitted unit and
  explicitly replaces that balance with approved USD funding. It requires drained
  internal work, settled charges and exclusive processor ownership. Preview binds
  the proposal, current pool and placement; exact apply replay preserves later
  spending. Portable receipts retain local accounting facts and a proposal digest,
  keeping host-private configuration outside the unit. The command installs no
  processing configuration and starts no worker.
  These commands do not convert an installed v0.3 instance, enroll a provider or
  restart a service. The separate private
  [one-time memory importer](cutover.md#one-time-v03-to-v04-transition) reuses the
  installer to create a fresh owner with zero funds. It retains current memory,
  exact sources and reviewed compatible history under their original audiences;
  old credentials and funding supply no current authority. Broad import coverage,
  live cutover and the remaining installed administration paths are still release gates.
- Private signed-reading grant and revoke select one admitted native unit. The
  explicit source identity must match its ordinary memoir; revoke accepts only
  that memoir's delegated-reading grant. For example, selecting Workshop cannot
  grant access to its private editor memory or revoke Research's grant. Operators
  still authenticate public descriptors through their authorized channel. Each
  successful grant creates a new identity, so an interrupted call needs effect
  inspection before repetition. These commands replace the raw-database form in
  the candidate; they do not update installed access or retire every legacy path.
- The unified lifecycle is partially implemented. `unit-create` is the candidate
  creation path for both the first memoir and another memoir on the same host.
  The old shared-instance `init` and `create` commands are retired. Historical
  creation receipts and delivery files remain interpretable for conversion and
  removal custody; they grant no current creation authority. `local-admin access`
  provides retry-safe ordinary grants, secret replacement and revocation, with
  canonical credential delivery and removal classification. `local-admin
  client-config` installs, replaces or retires canonical MCP client files
  with exact-state checks and recoverable operation keys. Runtime activation
  remains separate. Explicit legacy package retirement uses the existing
  authenticated removal plan; it neither converts active clients nor revokes
  their credentials.
- The MCP client stores configured token-to-connection bundles.
  Backend access changes have an operation-keyed private command. The separate
  legacy cutover command only adopts a deliberately selected existing secret.
  Configuration administration uses the same private command entry point but
  never changes backend credentials. The current MCP client is not evidence that the older
  server-authentication proposal has been fully implemented.
- A processor stop cannot tell whether a request it cut off had reached the provider (for example, one still fetching its credential), so it is settled as failed after dispatch; on a metered route that charges the estimate. The stop's grace is a 10 s constant (`stopLimits.interruptAfterMs`), not a configuration field.
