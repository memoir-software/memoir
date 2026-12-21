# The Memoir Manual — Runtime, Completion and Recovery

Read the shared root first. This branch owns external integration, controlled internal execution, context limits and failure recovery. [Accounts](accounts.md) owns task and funding semantics. [Requests](requests.md) owns message effects; [Scribes](scribes.md) and [Reorganization](reorganization.md) own publication.

### III.7 Compatible Contexts and Controlled Work

#### The external contract

A Memoir server has exactly one command and authentication surface,
`POST /v1/commands`: the canonical command API. Every caller is a client of it:
the Memoir MCP client that AI hosts use, the personal menu and any custom UI.
AIs never call a server directly. A server answers no MCP, OAuth login, icon or
other route (project owner, November 16, 2026).

The Memoir MCP client is bundled with the server. It is installed beside it by
default but runs as its own process and works the same when hosted elsewhere,
with the same private configuration and login. Older records call it the
"gateway". Each connection token selects one person's configured backend bundle
and separate client contexts. The MCP client needs no cohosted memoir database
or account.
A cohost is an ordinary configured endpoint, with no added authority or priority.

Hosts use the token directly or paste it on the existing OAuth login page.
Backend credentials go only to their configured servers. A hosted MCP client holds
those credentials and handles their traffic, so its operator needs that trust.
For example, a Workshop MCP client can connect Personal and Research even when it
hosts neither memoir. Moving its process beside Research changes no login rule.
Nothing requires hooks or a new user account system.

New AI connections use this coordinating client's MCP adapter, including when
all accessible memoirs are on one server. Connecting other servers is an
additional capability of the same interface, not a different product. Give a
host one Memoir connection; check for an inherited connector before adding a
separate native entry for the same access.

The server's former direct MCP entry, with its OAuth pages and icons, and its
separate account/export route were removed. Exports are operations of
the command surface. Nothing redirects or translates credentials from them.

*Why: one default keeps single-server setup simple and avoids competing tools.
One server surface keeps authentication and permission checks in one place;
host-specific framing such as MCP and OAuth belongs to clients.*

The client owns host bootstrap, routing, separate backend contexts and delivery
coordination. Servers own canonical teaching, permissions, preparation and
internal processing. Independently installed releases can work together when
their command contracts are compatible. The current client uses a supported
version series as its protocol gate; patch versions and instruction fingerprints
are not additional gates. That implementation is not a compatibility promise
for future patches. An incompatible redesign requires the explicit transition
described in [Governance](governance.md#deliberate-and-lean-engineering).

The client selects common teaching from the newest accessible compatible server
among its configured account connections, without cohost priority. This bounded
selection does not crawl optional reading chains. It falls back when that server cannot supply the teaching.
Later system-page reads use the selected source. Each destination still enforces
its own permissions and ordinary-page preparation; newer teaching grants no new
operation or account right. [Reading](reading.md#ii3-reading-and-required-preparation)
explains how shared system preparation records the text actually delivered.
The client handles [temporary reading permission](reading.md#temporary-signed-reading-authorization) automatically, including bounded renewal after expiry. Renewal preserves the intact context and exact pending request. It does not repeat an uncertain contribution. The external host retains its tools, credentials, files and action permissions.
Several independent AI contexts can use the same configured accounts.

The outside connection shows one Memoir tool, `memoir`; each call names a command and its arguments. It keeps reading and writing together. The tool declares non-destructive, closed-world behavior, without claiming to be read-only. Connector descriptions explain what Memoir holds and ask for startup at the beginning of every conversation, whatever the topic, so a person need not name it in each request. Other hosts receive a short startup instruction, and their instruction files, skills and memory carry nothing more. Memoir's system pages teach the commands and when to use them; exact help is available on demand. A copy of that teaching in a host misses every later change. Internal workers keep their own sealed tools.

External setup must deliver the page output of `memoir read` whole. Configure a suitable tool-output limit for direct page delivery. When the host stores a read output in a file, the AI opens that file to read the page fully. A preview is not a whole-page read. This relies on supported setup and the AI following the full-read instruction, without independent proof or a receipt for each output or file opening. Normal engine access and preparation checks remain in force.

Other commands should return concise useful results by default. Supply long content when the AI explicitly requests it; if a display is shortened, the AI can open the rest when useful. Such shortening is a tool-design concern, not a bridge failure or acceptance gate. Retained source material remains available under its ordinary access rules.

The page-size reorganization trigger is not an output cap: a page can exceed it while maintenance is pending, and tool results can contain more than page prose. Choose practical headroom for the host and verify representative page-read outputs. No universal character limit is selected.

External bridges should disable native compaction and other context-reduction features wherever the host supports it. This is strongly preferred because compaction discards useful preparation and adds rereading. The plugin can apply supported settings, or setup can explain the manual steps. Verify the selected controls; a prompt asking the AI not to compact is not a setting. A host without those controls can still use Memoir through the fresh preparation described below.

The external bridge does not independently supervise every outgoing model request or repeatedly prove that the full earlier history remains present. Wire capture, mandatory request proxies and exact history comparisons are not acceptance prerequisites. For example, a host can deliver a workshop page directly under its configured output limit without a second controller comparing every later request with that page.

After external compaction or context replacement, stop dependent work and establish fresh preparation. Call startup again and use the new context ID. Read the returned pages and the further memory needed before continuing. For example, a summary replacing a previously read workshop page cannot authorize the next dependent operation. Fresh reading does not establish whether an interrupted contribution took effect; inspect sent batches before repeating it.

An interrupted process can resume the same session when its context and rules remain intact. This differs from a prepared fresh session. Different helpers need different reading records even when they share an account and funding.

A server finds an outside context by its authenticated account and the
context ID issued at startup ([Reading](reading.md#ii3-reading-and-required-preparation)).
A server restart preserves reading, unsent items and the idle deadline.
The coordinating client maps one AI context to separate backend contexts. Its
command API retains complete responses for startup and commands whose durable effects need recovery, replaying
an unresolved retained response before new work. A protected command's reservation,
local effects and complete response commit in one transaction, as startup's do. An
interruption before that commit leaves no effect and no reservation: the context is
not left waiting for a result, and the same request runs for the first time when its
client sends it again. A safety stop recorded while the command ran is recorded again
after such a rollback. A request that an earlier release reserved without a complete
response keeps uncertain effects and is not executed again.
Ordinary reads retain no source response or acknowledgment proof: repeated requests
check current permission and may return current contents. The requester can retain
its outstanding input and any output actually received until its adapter accepts it.
That local output can be delivered again without claiming source replay or proof of
understanding. Other
destinations remain usable. The configured MCP client, hosted or local, retains context mappings, pending requests,
complete undelivered output and delegated reading keys in private durable state.
An intact AI continues with the same context ID after a restart. For example,
Workshop reading and unsent items remain available after an MCP client update.
A crash during startup returns retained partial results before continuing startup.
Unknown or damaged state never creates reading credit. Backend effects remain
retained; an interrupted contribution needs effect inspection before another
contribution to that destination. Ordinary validation refusals need no such recovery. Signed identity hooks and tunnel wrappers
are not required. A helper starts with its own context by instruction; Memoir
does not audit each later model input or track host-session lifecycle signals.

Every reader with participation rights is expected to report what would have made memory serve it better ([Requests](requests.md#reporting-is-how-memory-improves)). Ordinary interactive AIs save through their unsent items with automatic sending at their account's idle deadline ([Requests](requests.md#automatic-idle-sending)). Internal roles retain their own saving, publication and report obligations.

In opted-in developer test mode ([Teaching and Testing](document-craft.md#designing-teaching-and-testing-behavior)), internal workers give their feedback at their clear end, before handoff or finish; missing feedback after interruption remains missing.

Claude Code and Codex use the same Memoir MCP client interface, through an inherited connector or native configuration as chosen for that host, with host-specific setup for startup, optional hooks and compaction prevention. Further adapters reuse the engine without forking it, follow the compaction preference, fresh startup after context loss and whole-read rules, and stay small. A CLI-only or synthetic test is not app support. The [integration guide](../docs/bridge-building.md) holds host-specific mechanisms. External inference usage, billing and resource controls stay with the host.

The maintained client and independent-server setup are core development; optional host customization remains the implementing person's choice.

The external host retains its outside tools and permissions, and external scheduling stays outside Memoir. A general assistant product is outside Memoir’s mandate. Model changes need not erase task state. Compatibility requires authorized access, complete preparation, suitable host settings and a fresh context ID for each context. Selecting Claude Code alone does not establish those capabilities.

#### One source of teaching

Reusable system behavior and operational explanations belong in immutable system memory. Learned local advice remains in editable memory under those rules. Core code supplies operations, enforcement and live data: identity, task IDs, assigned inputs, budgets, results and warnings. Runtime adapters deliver those outputs and translate provider events; they must not independently invent behavioral supplements.

A short fixed statement identifies the actual role and its system-memory entry point. Reading another role's pages grants no tools. System preparation cannot depend on editable editor memory or guidance. That independence is essential to diagnosing and repairing poor learned memory.

The harness delivers required initial pages automatically before the role's first dependent action, using [Reading's dependency and revision rules](reading.md#system-memory-and-progressive-teaching). Later mandatory guidance is named by an existing operation or notice before its decision, for the AI to read explicitly. A review result, for example, names publication guidance before the writer confirms publication. Optional guidance stays discoverable through the ordinary reading interface.

Capacity checks must account for the complete delivered result, including instructions and their preparation. An interrupted replay must return the complete retained composition, not only the operation's underlying result. Reading credit belongs to actual complete delivery in the intact context. Refusal or context pressure cannot silently omit required teaching and allow the dependent action. Fresh contexts prepare again. A compatible instruction update names changed mandatory preparation for explicit reading before dependent internal work. An outside context that prepared once is not stopped or forced to reread: its next result says Memoir was updated and some earlier instructions may be out of date, names the changed pages, and advises it to continue, tell the user if something seems wrong, and reread those pages if something does not work. It says so once per update, so intact outside work can continue while the AI has a route to changed guidance. The coordinating client accepts those changes within its supported series and preserves pending requests whose effects need recovery. It does not poll all servers before each read. Release compatibility and rollback need implementation checks, not merely a prose claim.

A capability invitation should explain why the AI might need it. Routine results stay small; requested pages and evidence remain complete. An unavailable operation must say what actually happened and offer an honest next step.

Partial startup must distinguish missing preparation from incompatible servers.
If no common startup contract was received, dependent calls ask for startup
with the same client context before discovering or using a reading route.
Advertised routes alone establish no preparation. An ordinary call never
silently completes startup; an actual unsupported contract remains a separate refusal.

#### The internal runner

Internal editors and scribes use a controlled runtime, separate from the external Claude Code adapter. The core and Pi runner use TypeScript on Node.js as distinct components in one production language. Prefer a supported Node LTS release; no exact Node version is selected, while the Pi packages are pinned exactly. Reuse suitable open-source components behind clear interfaces. [Pi](https://github.com/earendil-works/pi) is an open-source agent toolkit with provider, model/tool-loop and durable-execution libraries. Reuse it as an upgradeable library where practical, with supported interfaces and Memoir policy kept separate. Avoid a deeply modified private fork that makes upstream improvements difficult to adopt.

Pi AI supplies provider communication. Pi Durable, Pi's durable-execution layer, runs every internal session: it writes the conversation and each step to the session's own file before acting, so after a crash it resends a model request cut off mid-answer and reruns a tool cut off mid-call, and a model or connection change applies from the next request with no transition procedure. Memoir adopts it rather than growing its own checkpoints and resume machinery, accepting its experimental API changes as they come: an exact version pin, one adapter file and a crash drill on every upgrade contain them.

*Why: a widely used library that exists to solve exactly this problem will stabilize faster than a mechanism of Memoir's own, which would grow into a beast over time; while Memoir is in active development, repairing what an upgrade breaks is cheap.*

Memoir retains its own task policy and durable contracts. Pi Durable owns the conversation and the position within a turn. Memoir decides whether each request may go out (funding, call limits, context room), records evidence and charges, owns every effect and keys it to the tool call so a rerun returns the stored result, and keeps tasks, sessions, reading credit, alarms and process ownership. A request lost in a crash and resent receives its configured unknown-usage estimate, identified separately from measured cost, since both requests really happened; the call limit and funding check apply to resent requests, so a crash loop stops at the limit. A request cut off by a deliberate processor stop is instead settled at the stop as a failed request ([Accounts](accounts.md#iii5-funding-and-its-limits)) and resent at the next start. A library's task ownership, cancellation or replay behavior must be mapped to Memoir's own authority, funding, parent-failure and publication rules. A session held for administrator review after a provider failure continues in the same conversation once an administrator has repaired the cause and released the hold; session files are not yet in the backup.

A processor stop releases pending internal waits and removes their subscriptions and timers. For example, an editor waiting for a child keeps that unfinished call for the same session's restart. Interruption records no artificial tool result; already committed effects and results remain available for exact replay. The closed runner must not later receive or record the child's answer.

The current host selects the durable-file directory. Execution, recovery review
and cleanup locate a conversation there by its run identity. A recorded absolute
path preserves where the run began; it cannot authorize access to that old
location. For example, inspecting a copied Workshop database must not open or
delete the original Workshop conversation. Missing local context remains a fault,
even when the old file still exists. Selecting a directory proves neither the
authenticity of its files nor permission to activate a restored writer.

The runner removes its local conversation when its session ends. A waiting
reviewer whose task ends after its runner closed can retain that file until the
host next reconciles its durable directory. Task records do not delete host files.
Permanent work evidence remains in the memoir database in both cases.

The server supplies internal provider access and configuration. Sessions do not own provider keys or silently substitute caller credentials when that resource fails. Selecting an external assistant profile does not reconfigure internal workers. Nothing about providers is hard-coded: the model for each role, the subscription or API-key connection and its credentials are configuration, and the core worker receives resolved provider-neutral inputs. Switching to API keys or another provider must remain possible. A connection may declare its model capacity (`contextWindow`); the declaration supersedes the provider registry or account catalog for admission against the context ceiling. The context ceiling remains the operator's cost and session-length control and stays the same across routes; a stale registry must not force it down when the route changes (decided 2026-11-17). Interchangeability is not proof that every backend satisfies the same recovery contract.

The selected model for ordinary scribes, editors and independent reviewers is Sol 6.2 with medium reasoning (decided November 17, 2026). This choice changes neither their mandate nor their publication and preservation duties. Other roles retain their configured selections. Applying it requires checking the running configuration; the documented choice alone does not establish what a service has loaded.

The subscription connection remains an available host profile; the actual configured subscription or API-key route must be inspected before an operational model change, and a model change alone preserves that route. Several instances may share one subscription sign-in, one credential profile: one refreshes the shared token while the others wait for it, retrying automatically if it takes too long, and one sign-in at a time may replace it. An abandoned lock is retained until an operator verifies that all profile users have stopped and removes it; an old timestamp or absent PID is not authority to steal a possibly replaced lock. No provider entitlement, account eligibility, quota conversion or shared-use allowance is established by the Manual. The concrete approved setup must be checked when implemented. A shared memory server and the resource funding each actor's inference are separate choices.

Internal sessions keep all Memoir calls and outputs fully in the actual context throughout the session. A missing required record cannot retain reading credit; unrecoverable required context raises a serious alarm.

Internal tools remain sealed: no arbitrary shell, browser, files, network tools or unrelated skill injection. The engine binds identity and task authority. Current application-level restrictions are not a claim of complete adversarial OS isolation; stronger process, credential and network isolation remain engineering work.

Workers choose optional remote reads for their current assignment, such as checking a local door's description or applying shared methods to local work. Access alone launches no exploration or polling. An outage may prevent that investigation without blocking unrelated local work.

Configured remote reading uses those sealed tools and the separate capability
defined in [Reading](reading.md#account-access-and-directional-connections).
The source checks current access and records sent-page credit without retaining
response packets or waiting for acknowledgments. The receiving runner checks
capacity before admitting output and recording its normal durable effect receipt.
Rejected output supplies no local observation or receipt. If a response is lost,
the requester retries the pending read against the current source before choosing
new work; the returned contents may have changed.
An intact resumed session keeps its remote contexts; successors receive fresh
ones. A response that cannot fit the current context requires a fresh session,
without claiming that the missing text entered the earlier context.

The implementation is a fresh build with no code-preservation priority. Prior ideas, components and failure cases can earn reuse. Retired interfaces impose no compatibility obligation; active consumers need a deliberate transition before retirement. Keep durable records independent of language-specific objects and isolate execution dependencies. This limits future replacement cost without promising a cheap rewrite or planning one. Real memory and evidence still require preservation; building or deploying needs its own authorization.

### Task Execution and Context Limits

The context thresholds, usage admission and funding controls in this section govern the internal runner.

Every internally managed execution session belongs to a task. A task has at most one active session, but different tasks can run concurrently. A **scheduler** decides what starts next through one interface: given all pending work (batches, automatic size reorganizations, dated reviews, editor cycles and launched tasks), capacity and funding, it chooses the next work to start. The first implementation is first in, first out. Capacity is a configured number of parallel AI calls, sixteen, distinct from the number of tasks; in-flight calls reserve funds, while tasks receive no private worker slots. First come, first served, whatever the kind of work or memoir: batches and reorganizations for the same memoir run concurrently within that capacity, and stale or conflicting edits meet the existing publication and stale-review checks. No memoir, including its private editor memory and companion work, executes more than a configured limit, eight, at once; its further work waits while other memoirs' work starts. Children a waiting parent needs start beyond both limits. The native unit descriptor binds ordinary and private editor work to that one concurrency owner, even when editorial activation is disabled.

*Why: one interface lets a better policy replace first-in-first-out later without changing the workers or the dispatch code around them.*

The owner wants processing to run continuously, without a duration or run-count cutoff. Only very high call ceilings remain, to pause obvious runaway work; they must rarely produce false positives. Integrity, funding and provider controls are separate and stay in force. Reaching a foreground process's invocation bound refuses new invocations but lets already admitted independent work continue; refused work stays pending, and the process pauses at once only when an admitted task needs the refused work.

New messages do not refill an existing task's assignment. Child-result notices and waits belong to that continuing task. At a successor session’s start, provide its original assignment, required preparation, current scratchpad/latest handoff as applicable, and a brief list of unfinished children. Exact race-free notice/wait delivery remains implementation work.

The current context-control policy uses a 400,000-token configured ceiling for the entire session, including closing: warning at 50%, mandatory closing at 60% and final boundary at 100%. Those are percentages of the configured ceiling, not necessarily the provider's maximum. Closing therefore begins at 240,000 tokens; 400,000 is the final boundary. No extra context allowance appears merely because closing has begun.

Internal execution adapters must admit compatible model capacity, report actual usage and prevent silent compaction. Unknown usage is not zero; the accounting conventions for failed requests are in [Accounts](accounts.md#iii5-funding-and-its-limits). Document token counts are not runtime measurements. Model fallback, context changes and hook failures must not silently preserve invalid reading credit.

Routine five-percentage-point notices and result-size refusals belong to controlled execution and name no reading; the context warning, or mandatory closing when pressure skipped the warning, names any unread task lifecycle, continuation and resource guidance before the closing decision, and the unfinished-task reminder names unread lifecycle guidance. A worker runtime event names only teaching its recipient received at startup or is given as that event's required reads. Startup supplies lifecycle and continuation guidance after a handoff and resource guidance after a resource pause. Consequential warnings and mandatory closure may need the owner to know. Productive reasoning should not stop merely because it lasted a long time. A hang detector is a separate intended safeguard, with exact signal and duration still to design.

Unattended roles follow their own required lifecycle. Ending a provider turn or producing final prose is not an explicit task-completion operation.

When an internal unattended model stops before the required protocol is complete, the bounded safeguard is one finishing reminder in that same conversation. A second incomplete stop becomes visible failure and pauses processing. Reaching the final context boundary without the required safe close also fails visibly. A proper handoff to a successor is normal continuation, and a funding-only interruption is a resource pause, not either of these protocol failures. The Pi Durable runner has scripted checks for the reminder, visible failure and same-session funding recovery.

A task that continues must preserve its state before a new context. Ordinary scribes can hand off unpublished drafts under [Scribes](scribes.md); other roles retain their required saving barriers. A remaining-context refusal must direct the ordinary scribe to that feasible handoff, not require publication that the same guard refuses. Closing admission must retain room for the bounded handoff and, in opted-in tests, final feedback; the terminal handoff receipt does not reserve another response after the context has ended. A quick one-session task need not create a ceremonial scratchpad. Every session preserves room for required review and closing. A funding pause retains that same unfinished work.

Normal task completion waits for children and records a bounded durable completion message. An ordinary unsuccessful task leaves existing children under their assignments and moves result-review responsibility to the nearest unfinished ancestor or owning account. A serious availability stop pauses those children without cancelling them. These rules must survive a runtime library's different default child-cancellation behavior.

### Pauses, Stops and Serious Alarms

Memoir uses one error policy for reading, contributions and internal processing.
A cause determines whether recovery continues quietly, AI processing pauses,
or the memoir becomes unavailable. Task records preserve what happened; they
must not define a second, narrower stopping policy.

| Situation | Required behavior |
|---|---|
| Known temporary failure with safe recovery, including a request the provider did not answer at all | Recover within a bounded window, preserving the same work. Quiet at first; any recovery whose first retry also fails is reported in the human monitor while it lasts, without becoming a problem or an alarm. |
| One unclassified provider response on an assigned report with intact context, settled charges and no tool dispatch | Hold the report for review. Its batch stays pending. An editor [waiting for that private save](requests.md#waiting-and-progress) yields its slot while the hold lasts. Independent work continues across restart. Matching failures across three independent reports on the same resource in one minute pause the memoir. |
| Recovery exhausted, a known lasting failure with a sound service, or a serious alarm raised for one task | Pause all AI processing for the memoir. Keep reading and durable intake available, and visibly require administrator action. |
| Unknown service error, or compromised stored or published integrity | Stop serving the affected memoir. Preserve evidence and visibly require administrator action. |

A memoir's processing boundary includes its private editor memory and companion
work. A failure that cannot safely be isolated stops the whole server instance.
For example, a revoked model credential pauses Workshop's scribes and editor.
A failure of Workshop's unit database stops its reading and contributions; it does
not require opening Research's separate database. Host or provider failures can
still affect both. A raw historical shared database is preservation input, not
an independently serving unit.

*Why: a lasting problem requires repair at its source. Holding one task conceals
its effect on other work, while guessing that unknown failures are safe risks
further damage. A task's failure endangers further processing, not the committed
memory people read, so stopping reading for it removes service without
protecting anything.*

Expected permission refusals, missing preparation, stale review tokens and invalid
candidate edits are normal checks, not service failures. A SQLite lock conflict
before writing, or after the complete operation has rolled back, returns
`memoir_busy` and asks for the same call again. For example, a history read may
conflict with the processor while recording delivery credit; retry supplies the
whole page without retaining credit from the refused call.
A failed validator, corrupt retained content or an impossible published
graph is a serious failure. A clean rescan alone never releases that stop.

#### Quiet bounded recovery

Automatic recovery requires a known temporary cause, intact context, known
internal charge and no tools dispatched from the failed response. Retry the same
work with delayed backoff. An isolated failure delays its request; an explicit
overload or clustered failures delay the shared resource. These internal delays
are normal processing and raise no alarm.

When shared waits overlap, the later deadline governs. Each model request
keeps its own retry history. Suppose one scribe's second overload delays
everyone for a minute. A second scribe's request was already in flight.
It fails a second later and calls for a 30-second wait. Both scribes still
wait until the full minute has passed.

*A shorter delay on another request gives no evidence that the service
has recovered.*

A model request, catalog read or sign-in renewal that got no answer at all from
the provider has a known temporary cause, whatever the network error was:
silence is not a verdict. An answer Memoir does not understand is not
temporary and stops at once under the rules below. A recovery must not stay
invisible either, whatever its temporary cause. Its first failure and first
retry stay quiet. Once that retry has also failed, the human monitor reports
that Memoir is retrying the AI service and when recovery began. When a request
succeeds, its recovery drops out of the notice.

The monitor shows the earliest visible retry still ahead. For each task,
both its own wait and the shared wait must end first. In the example above,
the second scribe cannot retry halfway through the minute. Another task on
a different resource could retry sooner. A first failure can delay a retry
without revealing its own time.

The notice stays separate from problems and health state so older clients
keep working. Startup, batch status and the waits shown to AIs still show
ordinary pending work.

*Why: a request that got no answer carries no verdict of the provider's, so
stopping the memoir for it demands a repair where nothing is known to be
broken. A retry nobody can see leaves people waiting without knowing why.*

When the subscription gateway reports that its own authentication service was
overloaded, the worker treats that specific response as a temporary provider
failure, even when the gateway wraps it in HTTP 401. Credential rejections
still require administrator review.

An inference request has a thirty-minute recovery window from its first failure. For a pre-inference model-catalog lookup, thirty minutes of scheduled retry waits consume the budget. Known sleep is excluded from scheduled waits. When a catalog probe gets no HTTP response and the host slept since the last probe, that interrupted wait adds no time to the outage budget. A missed deadline while the processor was stopped contributes at most its scheduled wait.
Persist its start across restarts; another request's success cannot reset it.
Retry delays, including provider hints, cannot extend the window. Exhausting it
pauses all processing for the affected memoir and requires administrator repair.
A lone model request cannot retry all day merely because no other request succeeded.

One exception applies before inference. If the subscription model list never
answers, or a connection to renew its token cannot be established, keep one
shared check every 15 minutes while work waits. This lets a laptop reconnect
without an administrator. The ordinary budget stays spent. An HTTP error,
ambiguous token exchange or credential lock gets no extra time. Success
permits the usual admission checks. No probe releases an existing incident. [Provider recovery](../docs/provider-recovery.md) defines the trusted
classifications and scheduling details.

#### Funding and deliberate resource limits

Funding exhaustion and deliberate resource controls remain separate from errors.
Pause the affected AI work while retaining reading, durable intake, task identities,
sessions and actual effects. Funding-only pauses resume when funds return.
Each call reserves available pool funds before dispatch. Actual overruns remain
charged and visible; no further call runs without available funds. Neither replenishment nor a retry clears a serious incident
or unknown usage.

#### Known lasting failures

A known lasting provider or configuration failure pauses the entire memoir's AI
processing, including when it happens before a session exists. People may still
read and send requests. Accepted requests retain their IDs and remain queued;
acceptance does not imply saving. Startup, batch status and the account monitor
make the pause visible without disclosing private diagnostics. An administrator
repairs the cause and explicitly releases the selected hold before work resumes.

When a complete first request cannot fit the configured context capacity before
any provider call, processing pauses while reading and intake remain available.
The administrator corrects the capacity or required preparation. The faulted task
still needs reviewed settlement; changing a setting does not revive it. Missing
or damaged retained context remains a serious alarm.

#### Deliberate stop

The stop interface shows affected work and warns that effects are not rolled back and cleanup may be needed. The launcher, authorized owner or inherited supervisor confirms it. An authorized AI can confirm; possession of a task ID is insufficient.

Stopping may race with in-flight actions. Preserve what actually completed and do not call a requested stop confirmed cessation prematurely. When interruption prevents normal saving or a completion message, record known state and limitations rather than fabricating an AI result. Finished tasks remain terminal; stopping does not provide restart or modification. When an administrator stops an internal scribe's task, its unanswered batch receives a final reply from Memoir, not the AI, saying that the work was stopped and will not be retried; the sender decides whether to send it again. Releasing it would restart the work the administrator chose to end.

#### Serious alarm

Every actor can raise an alarm for a serious engine failure. An alarm raised for
a task, by its worker or by the runner (for example lost required context or an
unrecognized provider failure), faults that task and pauses all AI processing for
its memoir. Reading and sending continue; the task's incident holds processing
until an administrator repairs it, and nothing relaunches automatically. Task
incidents stored before this rule hold processing the same way.

Unknown errors the service itself detects (in a reader, a worker's tool call,
the processor or a transaction), compromised storage or published integrity, a
restore hold and an emergency stop make the affected memoir unavailable.
Ordinary reading and contributions stop. Callers receive a simple explanation
that an administrator needs to fix Memoir. The coordinating client preserves
that safe availability refusal without relaying backend diagnostic text. For
example, Workshop can report stopped reading while an independently prepared
Research memoir remains usable. Private diagnostics remain on the
administrative path.

Preserve earlier sessions, drafts, queued requests, replies and possible effects.
A healthy sibling encountering the stop pauses intact; it does not record another
fault merely because processing is unavailable. No new task or fresh context
silently replaces the failed work. A final answer already recorded remains an
actual effect, even while ordinary access to the memoir is stopped.

Unread evidence exceeding a fresh session's capacity is an ordinary inability,
not lost context. The scribe answers honestly with its actual result. A handoff
cannot combine source-reading credit across contexts.

Active incidents supply the common availability state for readers, workers and
status displays. If incident storage itself fails, retain an emergency stop outside
the database. Every process must honor it across restart. If that also fails,
stop affected work and expose the inability to record the stop; never claim it
was durably saved. An unread notification cannot be a condition for stopping.

Repair and restore are administrator decisions. Memoir never restores a backup
automatically. Investigate and fix the root cause; preserve repair work and its
evidence instead of silently discarding them through rollback. A private reviewed
recovery binds to the exact selected causes and affected retained work, requires
stopped processes and explicit cause/effect checks, and releases only those causes.
It starts no AI work and cannot revive a terminal task, invent a reply or discard
a draft. Failure settlement and abandoning a stranded publication stage remain
separate actions when that work cannot continue.

*Why: an error does not establish that earlier effects failed, or that an older
backup is the right state. The administrator must choose from the actual evidence.*

The error policy applies to every installation. A development-only error overlay
is unnecessary; deployment maintenance holds remain separate operational controls.
The [recovery guide](../docs/local-recovery.md) gives the private procedure.

### Recover Actual Work, Not a Fictional Retry

An unexpected interruption should resume the existing context wherever possible. A deliberate prepared handoff to a fresh session is a different operation. Durable transcript restoration is the normal recovery direction, not an infallibility or exactly-once guarantee.

Before retrying a tool effect, inspect its retained state. A lost acknowledgment can conceal a successful write or reply. Preserving a transcript alone does not determine whether an interrupted external or internal action took effect.

| Recorded boundary | Recovery obligation |
|---|---|
| Unpublished ordinary edits | Preserve drafts and context; restore the existing session when possible. Missing required context raises an alarm rather than silent fresh replacement. |
| Private reorganization stage | Preserve branch, plan, freeze ownership and review state; recover the same unfinished task under its authorized stage. |
| Interrupted publication | Inspect the retained candidate, publication state and history; finish only the exact authorized recovery, without overwriting unexpected content. Legacy file-based recovery also inspects its intent and installed files. |
| Published or durable no-change finish | Keep that effect and editing boundary; finish missing handling without republishing. |
| Recorded reply or task completion | Preserve the result; a later provider error cannot erase or replay it. |

Memoir does not automatically rerun a failed report or reviewer. It makes the failure visible and retains the recorded effects. Editorial conditions that remain unresolved can become eligible again through the normal trigger lifecycle, with unconsidered observations still available. The old terminal task is never revived. Reviewed failure settlement gives an unanswered batch an honest system failure reply; it does not invent an AI completion or clear an incident. For a report in ordinary or private editor memory with a verified interrupted subscription attempt,
the private administrator may review and settle the fault and its selected
incident together. The system records failure, preserves all drafts and
earlier effects, and starts no replacement. New verified transport failures
before a terminal response use bounded same-task retry. A parsed successful completion ends the response body. A socket reset after completion cannot revoke the result. A historical root editor cycle halted at this exact boundary can be settled through reviewed stream-fault recovery with the actual charge and prior work preserved. A mechanical fault still halts affected work until its cause is repaired through the separate host repair route. Ordinary inability should instead finish with the actual unable or partial result.

Serious recovery remains administrator-controlled. Workers cannot remove locks, edit status records or invent completion to bypass it. An investigation by a new assistant records that assistant's contribution rather than impersonating the lost worker. Exact restoration, claim reassignment and authority for a recovery actor to finish replies after editing has closed remain implementation work.

Unanswered batches, uncertain effects and interrupted freezes remain visible. A funding pause preserves these commitments; a deliberate stop may leave cleanup unfinished; neither is evidence that the intended task succeeded.

During dogfood mode, described in [Founding, Trials and Import](cutover.md#dogfood-mode), the owner accepts losing in-flight internal sessions and tasks on a restart. Outside contexts retain their reading and unsent items across restart: a later call with the same context ID continues them. An in-flight call may still fail and needs effect inspection before retry. The relaxation of internal recovery ceremony remains a developer choice that must be explained. Dogfood mode does not permit discarding published memory, retained evidence or recorded replies, except as a version's deploy rule states. An unexpected missing required durable conversation is a serious context-loss fault, not a presumed restore or deliberate deployment discard. A reviewed database-only restore may authorize loss of its exact omitted run/session contexts; that authorization cannot cover later work.

### Existing Components and Operational Evidence

The TypeScript engine, internal Pi runner and supported host integrations are documented in the [implementation guide](../docs/implementation.md). A source commit and passing component tests do not prove a running service loaded the change. Record observed operation separately from checkout tests.

Use the [processing guide](../docs/local-processing.md) for internal execution and the [hosted macOS menu guide](../docs/hosted-menu.md) for account-authorized inspection. [Founding, Trials and Import](cutover.md#versions-and-updates) defines update policy; the [deployment guide](../docs/deploy.md) gives the current procedure. The superseded Python interfaces remain historical evidence.

The owner operates their personal assistant conversation and reconnects it. Development assistants investigate and explain recovery, using fictional instances for tests unless separately authorized. Manual host closure must preserve transcript, sources, drafts and unsent items without sending them or stopping the external AI process by implication. Memoir does not watch whether an outside session is alive; losing contact acts only through the idle rule.

### Local macOS service boundary

The supported local macOS arrangement uses separate per-user login-session
LaunchAgents for reading and processing, so closing a terminal or AI app does
not stop the server. It promises neither pre-login/logged-out service nor
availability during sleep. Intact processes resume on wake; existing durable
recovery remains authoritative, without wake polling or keeping the Mac awake.
The processor observes that its host was suspended, and treats a model request
the suspension interrupted as a known temporary failure whose time asleep does
not count against the recovery window; the
[recovery guide](../docs/provider-recovery.md#a-suspended-host) gives the rule.
An explicit unit target reuses the native reader and processor admission paths.
Its processor requires an existing private host-resource state file. Preparing
service files neither activates a unit nor enables its provider resource.
For example, Workshop's prepared jobs still refuse after its source is fenced.

Persistent Mac and Linux processors select either a private subscription
directory or a private API-key file through the runtime configuration.
The key file belongs to the processor's operating-system account and stays
outside the service profile. The processor reads only the selected key for
a provider request. A missing or invalid key refuses that request.
The [installation guide](../docs/install.md#3-select-openai-credentials-and-set-processing-limits)
describes both routes.

Only a proven clean processor duration window renews automatically. Unexpected
termination, startup failure and spending holds require administrator review and
explicit rearm, including after login. An unfinished adapter admission also
holds: losing its process cannot erase a stop or create a new spending allowance.
A supported service stop removes launchd demand before graceful shutdown.
Rearm clears only the adapter hold; task, integrity, resource and uncertain-usage
recovery keep their existing rules. This conservative initial crash policy avoids
unattended failed-start loops while preserving independent reader availability.
Unit processing may omit duration and run-count cutoffs while retaining finite
call ceilings. A healthy invocation then stays open until an existing stop applies;
it receives no automatic renewal after a spending hold.
The [macOS service guide](../docs/macos-service.md) defines installation controls.

### Lean Operation and Honest Observation

Memoir runs on real machines with limited battery, CPU, memory, storage traffic and attention. Resource efficiency is a standing objective, never at the expense of quality, correctness, evidence or reliable recovery. With no active requests or due maintenance, Memoir should use close to zero CPU and background I/O and a small bounded resident footprint. Costs should follow actual reads, writes and justified maintenance, not dormant users or retained history.

Plan for at least 100 times current usage across the whole product: ordinary use, saving, search, maintenance, backup, update, restart and restore. Acceptance needs representative workloads with operating headroom; barely fitting a limit in a small test is not acceptance. Scaling work must not discard information: exact transcripts, sources, intermediate work and logical occurrences stay preserved, so savings come from removing duplication rather than evidence. Tens of thousands of simultaneous users on perhaps one CPU is an ambition requiring defined benchmarks, not an established capacity.

Background work needs a concrete trigger. Recurring health checks should be cheap programs, not AI sessions. Idle sending is deadline-driven: each call with a context ID records its last activity, and the processor wakes at the earliest idle deadline instead of polling. Check for changes before reading large bodies, embedding or reconstructing history. Routine status should stay small.

Durable requests and records are authoritative. Notifications, subscriptions and bounded caches are hints; missed notifications and restart must remain safe. Read-only inspection must not acquire a write transaction, migrate storage or validate the whole database merely to show status.

Prefer removing unnecessary work to adding infrastructure. State which growing quantity an operation visits, and give unavoidable full scans an explicit trigger and honest limit. Test absence of work alongside correct results. Before each internal provider call, check that the resource has not been paused since work was admitted. An in-flight response may finish without authorizing another call.

Slow-operation observations and warnings are not a watchdog, a semantic-health certificate or proof of enterprise capacity. The [processing guide](../docs/local-processing.md#verification-and-operating-limits) documents checks and operating limits. Report measured runtime results separately from code inspection and do not invent CPU savings, global scalability or exactly-once effects.

### Current limits

- The v0.4 [unit foundation](../docs/v04-foundation.md) is a development
  candidate, separate from the installed v0.3 setup. Its explicit factory
  opens one descriptor-bound ordinary/editor unit and reuses the command
  adapter and durable worker. Normal reader and processor entrypoints require
  that native model. Positional legacy database/directory launch is retired.
  `memory-service.ts --unit` starts a loopback reader for an admitted unit,
  serving only `/v1/commands`; it does
  not activate a staged placement. Optional `--host-state EXISTING_FILE --test-mode`
  enrolls outside contexts in developer feedback, using that explicit private
  host store. Without test mode, ordinary use creates no feedback obligation.
  The foreground `local-process.ts drain|watch --unit` path now processes an
  admitted ordinary/editor unit through the existing dispatcher and durable
  runner. It requires an explicit existing private host-state file and configured
  resource, retains that operator switch and scopes runtime files to the unit.
  The host-state opener rejects unmarked or content-bearing databases before
  writable construction. Resource lookup, retry effects and scheduler deadlines
  use only the explicitly attached host authority; portable resource rows are
  not an alternative. Runner entry refuses a missing host before connection
  resolution, inference or durable-work allocation. The processor attaches the
  same explicit host file for feedback, with enrollment separately selected by
  `--test-mode`. Batch and account status use attached host
  availability without provider diagnostics, retaining owner-only private-care
  aggregates. A reader without that attachment cannot observe host resource
  switches; the reader CLI has no resource-store selector yet. Historical
  shared-Store recovery cannot release native host resources. Sharing resource
  authority does not create aggregate cross-process capacity limits. Ordinary processing can omit invocation and
  duration cutoffs while retaining finite call ceilings, including in test mode.
  New ordinary/private scribes, editors and reviewers receive the reflection
  duty when enrolled. Earlier tasks keep their original preparation; enrolled
  continuations retain their duty when new enrollment is disabled. Native
  feedback is directly inspectable and is not forwarded to GitHub.
  Live source fencing returns a held processor result without creating
  an incident. An explicit reviewed dollar cutover now prepares a drained unit's
  ordinary/editor pool for Standard USD processing. Its receipt keeps the local
  accounting fact and a digest of the private host proposal. The macOS adapter
  now prepares explicit unit reader/processor jobs using that same host-state
  selector. Its preparation and status are filesystem-only, not health or
  placement certificates. Runtime admission remains authoritative at each start.
  An explicit offline same-schema unit update reuses the routine teaching planner,
  task settlement and consistent database backup. It checks current placement
  independently of the old teaching fingerprint and preserves restrictive holds.
  Only the private updater can change current system teaching; prior revisions,
  events and update evidence remain immutable. The [candidate unit setup](../docs/unit-setup.md)
  joins those native commands with the standard client.
  Private `unit-inspect` observes fixed native metadata and a projected local
  placement snapshot without an Engine, full-content scan or hold release.
  For example, Workshop's source fence stays inspectable while serving refuses.
  Unit and catalog observations are separate; a matching local head establishes
  neither global freshness, availability, service health nor restoration authority.
  The fixed system metadata record uses its normal logical codec, including
  referenced system-view text/packs, without returning that text or selecting
  ordinary/private-editor records.
  Missing or inconsistent authority refuses rather than enrolling copied files.
  Readonly SQLite may change SHM; retained backups use disposable-copy inspection.
  Its Linux
  [systemd preparer](../docs/systemd-service.md) writes private files only, pinned
  to the existing non-root service identity and immutable code. It uses the
  existing Linux bounded restart policy and processor exit-20 hold, without
  importing macOS rearm state or releasing a unit/resource hold. Each native
  start still checks admission. Source file/subprocess checks do not establish
  actual systemd loading. An opt-in fictional Linux acceptance driver exercises
  the real parser, loaded services, account reading and intake, reader restart
  and graceful cessation on a disposable hosted VM. For example, Workshop's
  reader restarts while its processor configuration and host resource are absent.
  The paused processor makes no model calls. This does not establish boot,
  shutdown or provider behavior. Unit-aware deployment and general restoration
  still need supported operating paths.
  The private [native routine backup](../docs/unit-routine-backup.md) command
  provides online database copies with a dedicated short rotation and retained
  failure evidence. It opens no Engine, catalog or sibling content and creates
  no scheduled job. [Founding](cutover.md#versions-and-updates) states its
  preservation boundary. Installed scheduling, off-server copying and broader
  restoration remain unfinished.
  A [complete macOS installation](../docs/release-install.md#install-or-update-a-complete-mac-installation)
  selects one stable or verified development revision for a local reader, processor,
  scheduled backup, signed-in stdio client and both viewer apps. Its update keeps
  the prior release and checks the unit's lifecycle before switching.
  A private [database capture](../docs/unit-backup.md) preserves one selected
  native database without updating teaching, settling tasks or rotating backups.
  It uses a consistent SQLite snapshot and validates its incomplete output before
  publishing a byte-checksum manifest. Read-only source opening can change SHM.
  For example, Workshop can retain committed WAL data while its catalog is
  unavailable; the capture cannot prove Workshop is the current serving copy.
  Runtime, configuration and host authority are excluded. Failed or uncertain
  output remains for inspection; it is never overwritten automatically.
  The separate native database-copy check validates
  retained unit data without opening the source, host catalog or sibling. It
  reports content integrity separately from current placement, capture
  completeness and restoration/activation authority. Its explicit schema mode
  also compares the copy's tables, indexes, constraints and triggers with this
  code's schema, generated in memory from the same native SQL producers.
  For example, Workshop's extra trigger refuses that comparison even when its
  retained data passes. A match establishes release-specific schema equality,
  not general SQL safety or current serving authority. Default capture/checking
  remains data-only. Held or fenced copies remain inspectable without releasing
  their restrictions. The retained backup itself stays unopened; SQLite
  inspection uses a disposable copy. Neither mode is a deployment or restore gate.
  Clean-unit creation now uses a durable host
  reservation, unit commit and private credential delivery before activation;
  ordinary opening cannot reconstruct missing placement authority. Private access
  administration uses the same unit admission and local ownership boundary.
  Interrupted credential delivery resumes its committed operation; a missing
  authority record cannot become a new grant. Conversion,
  supported installed administration,
  complete structural companion review, evolving reader-quality acceptance and
  the [whole-Manual reconciliation](../docs/v04-manual-map.md) remain release
  gates. Every operational Engine requires an admitted native descriptor. Old
  four-memory founding, descriptor-free construction and same-Store foreign graph
  traversal are retired. Required one-time conversion remains raw inspection
  into a native installation; historical storage is no second runtime. Fictional
  source checks do not establish live migration or deployment acceptance. A private local source fence now
  stops ordinary serving and unit writes, including already-open supported
  handles. It preserves committed state and does not create a failure incident
  or release through generic recovery. For example, fencing Workshop leaves
  a separate Research unit usable. Already-admitted inference may still finish;
  unknown usage remains unknown, and its final response may not be retained.
  Runtime files must be drained and settled separately before transfer.

  Native reader startup and processor page changes trigger search indexing only
  within the selected unit and existing provider-disclosure selection. Indexing
  rechecks current placement and reading availability before loading pages and
  each provider dispatch, including after a provider-queue wait. Fencing permits
  no next call; it neither releases the hold nor creates an incident.

  The one-time [legacy converter](../docs/v04-conversion.md) preserves protected
  memory without importing old runtime conversations. Separate captures retain
  their own evidence. A handover can still interpret previously committed legacy
  runtime-custody provenance when checking supported local artifacts; that does
  not open an old host path or revive its session. Complete installation
  restoration and rollback remain unverified.
  The experimental [named-root capture](../docs/installation-capture.md) can retain
  a stopped unit and explicitly selected catalog, client, runtime and configuration
  roots, then reconstruct an inert numbered-blob quarantine when original paths
  are unavailable. SQLite validation uses disposable copies of both raw families
  and consistent snapshots; retained artifacts stay unopened by SQLite. For
  example, Workshop's private editor history survives alongside ordinary sources
  without making the copied catalog current authority. This format establishes
  preservation of declared roots, not complete installation coverage or serving
  restoration.

- Unit service requires current host placement authority outside the unit's
  copied files. Ordinary opening never recreates missing authority or adopts a
  directory because its descriptor says active. A private restoration-hold
  primitive stops that placement before an administrator restores files. It
  checks surviving committed host evidence and the complete descriptor without
  opening the content database, so damaged or missing contents do not prevent
  the hold. Missing host authority cannot be reconstructed by this operation.
  Recovery needs independently verified lifecycle evidence.
  For example, restoring Workshop's old database cannot override its host's
  retained source hold, while an unrelated Research placement remains usable.
  The content-free host catalog retains placement generations and current routing
  in SQLite. Activation and the current head commit together; ordinary opening
  cannot reconstruct missing authority from authentic old files. A damaged
  catalog affects the host's admission, while an individual content failure
  remains local. A private [exact snapshot restore](../docs/unit-restore.md) can
  capture a healthy unit with closed work after its durable restore hold and reinstall
  only that bound state. It requires the same host, path and generation, an
  independently surviving current catalog, unchanged other files and an absent
  or empty current durable directory. Historical snapshot files remain bound
  and unchanged. It preserves the damaged database family before
  installation and releases only its exact hold after verification. A completed
  retry observes its receipt without replacing later writes or releasing a later
  hold. For example, Workshop can rehearse recovery while Research stays usable.
  This first path permits one restore operation per placement generation.
  Arbitrary older backups, catalog loss and general restoration remain unfinished.

  Closed work includes a deliberately handed-off ordinary scribe task
  whose native runners have closed and released ownership, with known usage,
  exact account/session/handoff evidence and no active session or reservation.
  Its assignment, drafts and permanent evidence continue in the same task through
  a fresh session with current preparation; old reading and ordinary review credit
  do not transfer. Unstarted or API-only pending work and retained current
  conversations remain unsupported. Movement still requires terminal tasks.

  *Why: authentic old files prove earlier state, not that no later move occurred.*

  These checks protect supported entry points. Privileged replacement of both
  host authority and unit files, or an unsupported old binary, can bypass that
  boundary. A local catalog cannot establish global freshness after its own
  rollback. The [foundation guide](../docs/v04-foundation.md) defines the current
  layout, interruption behavior and limits.

- Private handover preparation can verify a reserved destination's placement key
  without sending participant credentials. It then fences the source and signs
  a final snapshot commitment. The destination checks the received state and
  remains staged, with ordinary serving and writes refused. For example, a
  prepared Workshop copy cannot accept contributions while its move awaits
  activation. Independent predecessor trust, exact operation binding and fresh
  endpoint proof are required for moves that publish a route. A private,
  destination-initiated move instead requires independently pinned placement
  keys and expiring signed proofs of reserved and staged custody. The source
  signs an activation permit only after verifying the exact staged commitment.
  It issues no public movement notice for the destination's loopback address.
  The [private pull procedure](../docs/unit-move.md#pull-into-a-private-local-reader)
  carries the signed inventory over authenticated SSH.
  The [foundation guide](../docs/v04-foundation.md#private-handover-preparation)
  defines the bounded artifact inventory and refusal cases. Process cessation
  remains an administrator precondition, with settled-work checks supporting it.
  A separate private activation installs the verified successor under its bound
  host and path. It preserves the frozen incoming snapshot and advances the
  catalog head only after the working unit is ready. A completed retry observes
  its receipt without overwriting newer data or undoing a later move. Workshop
  can move within a host or return to an earlier host at a higher generation.
  The source retains its final signed commitment outside the portable unit, so
  restoring only old unit files cannot bind that operation to a different result.

  Old-copy retirement verifies the successor's activation receipt and retires
  only that placement. It keeps the source files held; it neither deletes the
  continuing memoir nor changes its credentials. Historical operation records
  cannot move a newer head backward. The [handover guide](../docs/v04-foundation.md#successor-activation-and-old-copy-retirement)
  describes these development primitives. Private phase commands now expose
  reservation, preparation, staging, verification, activation and retirement.
  A temporary loopback responder proves the explicitly reserved endpoint without
  serving memoir content. For example, Workshop can stage its exact selected
  snapshot before its destination becomes a serving unit. The administrator
  carries that snapshot through an independently authorized private filesystem
  transport; these commands supply no network package upload. Process cessation
  remains an administrator precondition. General restoration release, content
  erasure and installed lifecycle acceptance remain unfinished.

- Movement produces a compact signed notice without private unit descriptors or
  artifact paths. An offline recipient can explicitly reconcile a complete chain
  into its private route store. New account and worker configurations use the
  accepted placement and prove the endpoint is active before sending credentials.
  For example, Workshop can learn Research's new location after reconnecting,
  while Research's revoked grants still refuse reading. Exact repeated notices
  have no new effect. Historical notices remain evidence after another move;
  their endpoints must still prove current admission before use.

  Private [operator commands](../docs/unit-move.md) expose route pinning, recipient
  registration, notice export/import and selected-recipient editor delivery.
  These commands provide no automatic notice delivery, global recipient directory or idle poller.
  Existing contexts and pending work stay bound to their original routes; use
  fresh contexts and tasks after configuration changes. The [route guide](../docs/v04-foundation.md#movement-notices-and-recipient-routes)
  describes the implemented boundary and separate installed acceptance gates.

- Private logical deletion commits a signed terminal statement and permanent
  host fence together. It accepts only the current active placement and prevents
  later activation of that identity. Exact replay and terminal export use only
  retained host evidence after the unit directory and key are removed.
  For example, a disconnected Workshop can later verify that Research was
  deleted without Research retaining its private signing key for notice delivery.

  Recipient reconciliation marks that connection deleted before credential use
  and retains one editor delivery obligation. Other configured connections stay
  usable. Explicit delivery retries through the receiving unit's existing effect
  receipts and ordinary editor intake. It edits no prose and launches no AI work.
  [Reading](reading.md#changing-or-unavailable-connections) defines the distinction
  from an outage or old-copy retirement; [Editor](editor.md#incoming-information-and-useful-results)
  defines local editorial care.

  Private `local-admin unit-delete` exposes that existing operation through an
  exact private request. It requires independently bound placement signing
  authority. Private `local-admin unit-bind` exposes the existing initial
  generation-1 binding with an explicitly supplied private key and returns public
  trust only. Clean creation and ordinary opening do not bind it. Binding preserves
  current host admission and immutably publishes that key; it cannot rotate a pin,
  reconstruct host authority or certify a restored copy as globally current.
  For example, Workshop's changed-key retry refuses and leaves its first pin intact.
  An error can follow publication; retain the exact request/key, unit and host
  evidence before investigation and same-input retry. A later lifecycle change
  can make that retry refuse. Binding does not check database-level holds or
  content health, settle work, measure cessation or release restrictions.
  Deletion never creates the required key.
  Deletion's stopped-process field is an administrator attestation. It checks
  selected retained work under cooperative ownership; it does not stop services.
  An error can follow terminal commit, so preserve the request and host evidence
  before exact retry. For example, repeating Workshop's deletion after a lost
  answer returns its retained notice without admitting another writer.
  Logical deletion leaves held files; physical erasure and the complete
  owner-facing administration journey remain unfinished.
  Conversion, exact-state approval/backup procedures and installed acceptance
  remain separate gates. The [deletion guide](../docs/v04-foundation.md#logical-deletion-and-recipient-care)
  documents the explicit API and fictional evidence limits.

- Private native task inspection and reviewed stop select one unit explicitly.
  A healthy paused ordinary scribe root uses the existing narrow stop
  rules. Its saved effects remain, and its unanswered batch receives the system
  stop reply. For example, stopping Workshop's scribe after publication keeps its
  page and answers that the task was stopped, without inventing AI completion.
  Read-only preview can observe a restore hold. Apply requires current placement
  admission and refuses that hold. An unrelated integrity halt may remain during
  an eligible stop; this operation never repairs or clears it. It starts no worker
  and does not establish actual process cessation. Native continuation, ownership
  clearance, failure settlement and repair remain unavailable through this command.
  The [private procedure](../docs/task-stop.md) states review and replay limits;
  scripted source checks are separate from installed recovery acceptance.

- Old shared-Store held-session continuation and general availability recovery
  commands are retired. Native inspection and reviewed healthy-root stop remain
  narrow operations; general native incident release and Pi-session recovery are
  unavailable. Historical recovery evidence keeps its original audience and
  supplies no current writer authority. Retained transfer packages cannot be
  imported through the retired per-memoir exporter/importer.

- macOS service source/subprocess checks do not establish actual login, launchd cleanup, desktop closure, provider or sleep/wake acceptance. Process crashes require manual investigation and rearm.

- Connected reading and sealed-worker chains have source tests, with capability limits in [Reading](reading.md#current-limits). Installed and native-host acceptance remain separate from those checks.

- The coordinating client bounds ordinary network waiting and total startup time. It still serializes calls within one context, including intentional long waits. Startup can defer healthy peers after earlier attempts consume its budget; an explicit startup with the same client context initializes them. A timeout leaves possible server effects and exact response recovery intact. See [client availability](../docs/client.md#bound-unavailable-connections). Full cross-server failure isolation remains unfinished.
- New canonical protected startups commit their local context, session,
  preparation and complete response in one transaction. A thrown error or process
  interruption before commit rolls back that new state. An exact retry after
  repair can execute the original request. Returned partial or refusal outcomes
  retain their complete packets; committed responses replay in full. Every other
  protected local command commits the same way: reservation, effect and complete
  response together, with nothing awaited inside the transaction. A stop that
  refuses the command, a busy database or a process interruption therefore leaves
  nothing behind, and a stop the command itself raised outlives its rollback.
  Packetless records written by an earlier release still require administrator
  investigation. The client never discards them or invents a replacement context.
  Optional update-check metadata uses a separate host sidecar. Its check or notice
  suppression may survive a startup rollback; this transaction supplies no
  cross-database notice-delivery guarantee.
- Why the processor sometimes holds the write lock longer than the reading service's 5 s wait is not yet known; its slow-transaction log is how to find out. A longer wait is no fix, since the reading service waits synchronously and every outside call waits with it. An ordinary `read` stopped by `memoir_busy` supplies no prerequisite bodies or new reading credit.
- A stage reviewer's `review_page` and verdict decode and verify only the frozen pages they reach, but `review_stage` still decodes both frozen versions whole for its stage map, and a reorganization writer's `publication_review` still passes over the whole readable memory several times.
- Multi-memoir reads use the same one-page and update-notice behavior as single-memoir reads; changed teaching is named for explicit reading.
