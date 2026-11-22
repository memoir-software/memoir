# Process a native memoir unit

Normal processing has one storage model: an ordinary memoir and its private
editor memory in one descriptor-bound unit, with provider resources in separate
host state. The command installs no service. Use Node 24.4+ in the Node 24 series
and this checkout’s pinned dependencies.

Processing can perform real inference. Select authorized models and an existing
connection through [models and connections](implementation.md#select-models-and-connections).
Keep provider credentials outside Git, Drive and test evidence. For persistent
jobs, use the [macOS](macos-service.md) or [Linux](systemd-service.md) service guide.
Source tests establish neither provider access nor installed operation.

## Process an admitted v0.4 unit

The foreground command requires an already admitted native unit and explicit host state:

```sh
node src/local-process.ts drain --unit /private/units/workshop /private/processing.json --host-state /private/host/state.sqlite
node src/local-process.ts watch --unit /private/units/workshop /private/processing.json --host-state /private/host/state.sqlite
```

Create the unit through [unit creation](v04-foundation.md#recoverable-clean-unit-creation)
or the separate converter first. The command never creates or adopts a unit,
activates a staged placement, releases a hold or enables an inference resource.
It checks current host placement, private files, fixed teaching and existing
holds before dispatch. The selected scope is exactly that unit's ordinary memoir
and private editor memory. Omit `ordinaryMemoirs`; if supplied, it must contain
only that ordinary memoir's ID. A sibling's database is never opened.

The host-state file is separate from both unit content and the content-free
placement catalog. Explicit private administration supplies its resource switch:

```sh
node src/local-admin.ts host-resource /private/host/state.sqlite local-subscription available
node src/local-admin.ts host-resource /private/host/state.sqlite local-subscription paused
```

Its parent must already be private. Only this administration command creates a
new host-state file. Processing requires an existing marked host-state file and
an already configured resource matching `processing.json`. Reuse the same file
for units sharing that resource authority. A pause remains a pause across starts;
no command here establishes provider entitlement. The host file and its sidecars
must be private, with no symlink components, and outside every unit directory.
Existing unmarked, legacy, unit, catalog or mixed-content files refuse before a
writable Store is constructed. Read-only SQLite admission may still use WAL/SHM
coordination files; it is not a forensic no-write opener for held originals.
An interrupted new file without its format marker stays for investigation rather
than being adopted on retry. Filesystem pathname races have the same trusted-local-
filesystem boundary as the other private administration commands.

Funding uses the unit's existing budget meaning and the ordinary funding receipt:

```sh
node src/local-admin.ts unit-fund /private/units/workshop AMOUNT_IN_EXISTING_BUDGET_UNITS RECEIPT_KEY
```

Keep the key and amount. An exact retry returns that top-up's original receipt
without changing later spending; changed input refuses. Funding can replenish a
running foreground processor and starts no worker itself. It neither selects a
provider nor changes the accounting basis. Clean candidate units still begin with
the legacy synthetic basis. Before Standard API-equivalent processing, prepare a
private proposal with the completed `processing` configuration and `balances`
containing exactly this ordinary memoir's approved new microdollar balance.
Then use the explicit [drained-pool cutover](dollar-accounting.md#review-and-apply-an-explicit-cutover):

```sh
node src/dollar-cutover.ts preview --unit /private/units/workshop /private/proposal.json
node src/dollar-cutover.ts apply --unit /private/units/workshop /private/proposal.json REVIEW_TOKEN
```

The proposal file must be private. Preview binds the selected placement, pool and
configuration; apply requires stopped processing and drained internal work.
It replaces the synthetic balance with the explicitly selected USD balance,
without changing historical amounts. Apply returns the processing configuration
but does not install it. Save it to the private `processing.json` used above.
Resource availability, provider authorization and starting the processor remain
separate actions.

The dispatcher, durable runner, call limits, recovery and graceful signal
stop operate on the selected unit. Ownership, load snapshots and durable
conversations stay in the selected unit directory. Configured remote-worker
reading also keeps its `worker-read-holders/` beneath that unit, while provider
credentials still resolve from the private processing configuration's
`privateStateRoot`. Host resource changes wake the selected processor through
filesystem hints and its existing version backstop. An unchanged check compares
the unit and host SQLite versions without a page/history or sibling scan.
Capacity and invocation/call ceilings remain per foreground process; sharing the
resource store does not impose an aggregate cross-process turn limit.

A live source fence stops this processor with `reason: "unit_fenced"` and held exit
status 20, preserving existing work without recording a new incident. Append
`--test-mode` to enroll newly created internal tasks in purpose-written developer
feedback, retained in the explicit host-state file. Existing tasks preserve their
original participation through restart. `MEMOIR_FEEDBACK_CONFIGURATION` still
refuses: native intake has no GitHub forwarder. The
[feedback guide](owner-and-feedback.md#opt-into-shared-dogfood-feedback) explains
reader enrollment and direct inspection.
Ordinary unit processing accepts `maxRuns: null` and `durationMs: null` for
continuous operation. Keep `maxCalls` and `maxCallsPerRun` finite; their existing
ceilings still pause runaway work. The [macOS service adapter](macos-service.md)
can select this same unit and existing host-state file for separate reader and
processor jobs. Preparation is file-only; each start rechecks native admission.
An [offline same-schema unit update](local-update.md#offline-same-schema-v04-unit-update)
installs released teaching while processing is stopped. The candidate
[systemd preparer](systemd-service.md) writes native unit profiles without
registration or activation; [unit setup](unit-setup.md) joins creation and the
standard client. Native Linux acceptance, general restoration and the complete
installed operator lifecycle remain separate work.

## Configure foreground processing

The supplied example selects Standard API-equivalent USD accounting. Its null funding values and empty prices deliberately require administrator choices before it can run. Follow [dollar accounting and cutover](dollar-accounting.md), then copy the completed configuration to a private configuration directory:

```sh
cp processing.example.json "$HOME/Library/Fictional Memoir/processing.json"
chmod 600 "$HOME/Library/Fictional Memoir/processing.json"
```

Edit `runtime` to the absolute path of your selected runtime JSON and
`privateStateRoot` to the container holding its credential directories.
For the subscription profile with `credentialRef: "chatgpt"`, that root contains
`chatgpt/`; do not give the child directory itself. Relative paths resolve against
the processing configuration file. For an API-key profile the root is still
the private provider-state container. A service names its owner-only key file
directly inside that root with a `file:NAME` reference. See
[model and credential selection](implementation.md#select-models-and-connections).
Signed worker-reading state lives inside the selected unit. Signed worker
reading accepts an existing operator-owned container
with no group/world write permission or symlink components, including 0755. Its
`worker-read-holders/` child stays 0700 and its files 0600. Keep the same selected unit for
intact restarts; see [worker reading and recovery](remote-worker-reading.md).
No credential belongs in either JSON file.

A task is one assigned piece of work, such as saving a group of contributions or
investigating a report. It can continue across sessions (AI contexts). The editor
can commission child tasks, for example a scribe saving its findings. A retained
runner keeps one session's conversation across a resource or process pause.

Review the remaining example values before authorizing inference:

| Setting | Meaning |
|---|---|
| `ordinaryMemoirs` | Omit it, or supply exactly the selected unit’s ordinary memoir ID. Empty, sibling, editor and system selections refuse before workers start. |
| `parallelTurns` | Optional integer from 1 through 16; omitted means 16. Up to that many model/tool turns run at once within this foreground process, and the dispatcher keeps at most that much work executing, beyond the children of running tasks. |
| `perMemoirLimit` | Optional integer from 1 through 16; omitted means 8. At most that much work of one ordinary memoir, its private editor memory included, executes at once, beyond the children of running tasks; other memoirs' work starts instead of waiting behind it. |
| `resource` | Name of a durable operator-controlled availability switch. All selected internal tasks use it. |
| `accounting` | Standard API-equivalent USD from reported token categories and an explicit model price snapshot. One dollar is 1,000,000 integer microdollars. Unknown-usage estimates and subscription-failure zero allocations remain separately labelled. See [prices and cutover](dollar-accounting.md). Existing `configured-per-call` mode is legacy synthetic accounting only. |
| `maxRuns` | Maximum worker invocations in this foreground process, including resumed invocations, or `null` for no invocation cutoff. A finite value also bounds how many contexts this process can retain. |
| `maxCalls` | Maximum admitted model turns across this foreground process. |
| `maxCallsPerRun` | Cumulative ceiling for one retained runner across pauses; exhaustion needs inspection, as explained below. |
| `contextCeiling`, `responseReserve` | Whole-session limit and response headroom. Admission combines measured tokens with a conservative byte allowance; [budget startup preparation](#internal-context-and-closing) before choosing them. |
| `durationMs` | Maximum time admitting new work, or `null` for no duration cutoff. Shutdown still waits for an actual in-flight response to settle. |
| `recoveryIntervalMs` | Cheap committed-change check recovering missed filesystem notifications. The example uses 30 seconds. |

All work draws on the selected memoir's total budget. Only in-flight model calls reserve funds; tasks do not. Actual usage is settled per call, with unknown usage and estimates retained under their existing accounting meaning.

The processor rejects obsolete `sessionEstimate` and `allowances` configuration fields. For a separately authorized update, remove those fields from the private processing file, retaining its resource, accounting, provider and execution limits. This source change does not edit any installed configuration or add funds. Existing unfinished tasks retain their work and spending; historical task allocations are no longer execution limits.

Ordinary processing requires positive integer call ceilings. `maxRuns` and
`durationMs` may independently be `null` for continuous operation without test
feedback enrollment. When finite, duration is at most 24 hours and invocations
at most 1,000. Admitted turns are at most 100,000 per process and 10,000 per
retained runner. The recovery interval is 100 ms–1 hour. These engineering limits constrain this command, not Memoir's task
lifetime or a promise of available provider capacity. A parent releases its turn
slot while waiting for a child or reviewer, so waiting parents cannot occupy all
of the children's capacity.

One dispatcher ([`dispatcher.ts`](../src/dispatcher.ts)) serves every selected
memoir. On each committed change it reads the pending work through indexed
queries: sent batches, owner commissions, automatic size reorganizations, due
dated reviews, eligible editor cycles, launched tasks and paused sessions. The
scheduler ([`scheduler.ts`](../src/scheduler.ts)) starts it first in, first out
within capacity, the per-memoir limit and funding. A child of a running task starts at once, since its
parent may be waiting for it. First come, first served, whatever the kind of
work or memoir: several batches of one memoir can run at once, and stale or
conflicting edits meet the usual publication checks. Work of a memoir already at
its limit is skipped, so later work of other memoirs starts. Launched work that
has not started, such as a task refused during a provider pause, counts toward
its memoir's limit for new work: a pause launches no burst of tasks that cannot
start, and those tasks show as waiting, not in use. The processor
rewrites a private `processing-load.json` in the unit directory (slots in
use and waiting work by memoir ID) when that load changes, at most every two
seconds, and every 30 seconds. It is an observation, not admission authority. The
dispatcher keeps a single timer for the earliest provider retry, editor start,
alignment check, dated-review date or idle unsent items; nothing polls.

Outside contexts' idle unsent items are handled here too. A context is idle once the
memoir's idle time, 30 minutes by default, has passed since its last Memoir
call; the endpoint records that time only while the context has open unsent items,
and at most once a minute. At the deadline the dispatcher sends eligible items and holds refused items in the account's inbox, and the
context's next call is told once. The deadline survives restart: it is re-armed
from the retained unsent items.

A memory, report or reorganization writer can bind `session_handoff` to the exact page
protections returned by `under_maintenance` or `draft_list`, or reported beforehand as `protection`
by `read` and `draft_read` from the same check. Its task remains pending with its
originals, drafts and reports intact. Dispatchers skip it until each of those
protections changes, using read-only point lookups on ordinary work hints or startup
reconciliation. No timer or polling loop is added. A failed protector still
holding the freeze does not wake it; host repair retains its explicit
[reconciliation step](host-repair.md). Waiting still counts toward the existing
unfinished-task admission bound. Already admitted independent tasks can run.

With parallel turns enabled, each provider call reserves the configured per-call
allocation from its memoir's actual remaining balance before dispatch. Four calls
charging one unit each therefore require four available units. Reservations are
shared by the ordinary memoir and its supporting memories, but not other memoirs.
A response settles its reservation at the existing configured charge. Missing
allocation, a failed settlement or a process crash leaves unknown usage blocking
further work; the reservation never treats missing usage as zero. This bounds
internal allocations only, not provider billing or subscription capacity.

A worker invocation is counted before asynchronous provider resolution and
session admission. Once resolution finishes, session admission briefly acquires
the same capacity used by model/tool turns. At capacity it waits for a released
slot before checking resources and starting its session. Live calls with backed
allocation reservations can coexist with startup; unresolved usage cannot.
Startup consumes no model-call allowance and releases capacity even if admission
refuses.
Unsettled allocation charges, missing funds and an operator pause still refuse
admission. Connection failures can still consume an invocation without creating
a runner. The growing-memory trial records the earlier
dispatch race and the scope of its offline repair.

Reaching `maxRuns` refuses additional worker invocations while already admitted
independent work continues within the remaining call and time limits. For example,
with one invocation and unrelated memory and report tasks waiting, one worker can
finish while the other task stays pending. The result is still `run_limit`, not
completion of all requested work. After clean exit, a new authorized processing
command can continue that same pending task without repeating completed effects.

If the refused invocation is a child or reviewer for which an admitted task is
responsible, the whole foreground process pauses and settles instead. This also
covers inherited child responsibility after a parent failure. The pause prevents
a parent waiting indefinitely for work that this process cannot admit; it neither
starts another worker nor creates replacement work. Call, time, operator and
failure stops still apply while admitted work settles.

## Internal context and closing

`contextCeiling` covers the whole internal session, including its closing work.
The approved internal policy is 400,000: warning at 200,000, mandatory closing
at 240,000 and final stop at 400,000. The example's smaller value is an illustrative
operating limit, not the model's maximum capacity. The runner requires every
selected role's model to support the configured ceiling.
It sends progress notices at five-percentage-point crossings of that ceiling,
warns at 50%, and requires the worker to start closing at 60%. Closing includes
reviewing and publishing changes, answering originals, releasing reviewed reports,
and either finishing the task or handing unfinished work to a fresh session.
Ordinary memory and report scribes can retain unpublished drafts and unsent reports
through that same-task handoff; the successor must freshly read and review them.
Those worker actions use the remaining 40%; closing adds no extra allowance.

Before another model call or tool delivery, the runner starts its estimate from
the last provider-reported token total. Material added since that response is
conservatively charged by its serialized UTF-8 bytes, including
JSON escaping and message framing. Startup includes Pi's system and tool
declarations. This estimate can exceed the eventual token count; notices distinguish
the measured total from the estimated current input. Tool results can trigger
closing before the next provider measurement arrives.

Budget the complete startup preparation before choosing the ceiling. Before the
first response, there is no measured token total: the whole request uses that
byte allowance. Required pages include their ancestors and requirements, so a
small assignment can bring a large preparation bundle. Admission requires
`inputAllowance + responseReserve < contextCeiling`, with room left for work and
closing. For example, 97,000 of startup allowance plus a 4,096 response reserve
does not fit a 100,000 ceiling, even if the text would tokenize much smaller.

For the subscription connection, the authenticated account catalog's positive
integer `context_window` supplies ordinary capacity. Missing or invalid values
fall back to Pi's pinned registry. `max_context_window` never enables an
experimental context size. API-key connections retain their registry capacity
unless the connection profile declares `contextWindow`, which supersedes both
the registry and the catalog.
An operator must check the catalog and selection for scribe, editor, reorganization
and reviewer roles; a different API product's advertised limit is not evidence
for this route. A catalog capacity is admission metadata, not a successful long
inference or semantic-quality test.

After a graceful processor stop, a larger ceiling applies when intact retained
sessions resume, preserving their conversation and reading credit. A previously
delivered closing instruction remains in that conversation: such a worker must
still close. New sessions receive the new thresholds. Increasing the limit does
not revive failed tasks or clear incidents.

Check every selected worker model's supported context capacity before increasing
the shared processing ceiling. A supported 200,000 ceiling admits that example;
it also moves warning, closing and per-result thresholds proportionally. Verify
representative complete startup requests with fictional data, including Pi's
system and tool declarations. Counting only page prose misses that framing.
These checks do not change the estimator or remove required preparation.

A task refused this way faults before its first inference. Its owner's
`failure_notices` item (`cause`) and `task_inspect` (`stopCause`) give the counts
`measuredTokens`, `newMaterialAllowance`, `inputAllowance`, `responseReserve`,
`ceiling` and `shortfall`, with the setting to change; no private content.
A corrected configuration does not clear the incident or revive the task; inspect its retained work through [native task inspection](task-stop.md). Native continuation and failure settlement are not exposed by that command.

Each complete tool result is limited to 20% of the configured ceiling in that
conservative byte allowance: 20,000 at the example setting. This is half the
40% runway remaining when mandatory closing starts, so a single result cannot
consume that whole runway. The runner also keeps room for two response allowances
and the serialized refusal and closing notice. The two responses preserve an
opportunity to choose a closing action and respond after its result. A successful
`task_finish` or `session_handoff` ends the session and need not reserve another response.
For opted-in ordinary memory/report tests, a successful final feedback receipt
reserves one response plus control messages: the next action can be handoff.
This preserves the reflection requirement without requiring another saving step
that may not fit. Other roles keep their existing saving barriers and reserves.

Checks happen before a synchronous operation commits. A withheld page earns no
reading credit: it cannot count as preparation for a later operation. A withheld
mutation commits neither its effect nor its successful receipt. Complete pages
and sources are delivered whole or withheld. Search instead
returns at most ten ranked previews, each bounded to 1,000 encoded UTF-8 bytes,
with `totalMatches`/`returned` counts and `previewShortened` indicators. `weak: true`
means no match contains any query word, so meaning alone ranked them. Refine the query
when the desired subject is absent. Search previews supply no reading credit.
Asynchronous search and child waiting hold no database transaction while waiting;
a child result is acknowledged only after its final delivery passes the check.

`context_delivery_full` means the complete result would consume closing headroom:
ordinary memory and report scribes can use `session_handoff` with their remaining
work and next steps, preserving unpublished drafts and sending their unsent items. Other roles
retain their own required saving before handoff. The fresh ordinary successor
uses `draft_list`, reads current published bases and retained candidates with
their preparation, and obtains a new review. Changed bases require explicit
re-authoring; a fresh read alone cannot make an old draft current. The processor starts that successor automatically after a valid handoff;
the operator does not manually replace its conversation.
`delivery_too_large` means the item exceeds the per-result allowance even in a
fresh session. The worker can request fewer history entries or refine a search.
For a required whole page or source that cannot fit, preserve the item and refusal
details for developer investigation. For an oversized publication review, revert independent deferred
drafts and review a smaller coherent candidate if room remains. There is no
automatic source slicing or partial-page reading workaround.

`responseReserve` is an admission allowance, not a guaranteed generation cap.
The configured subscription adapter does not send the unsupported provider output
limit. A provider overrun or inherently oversized tool-call envelope can therefore
still cause a visible fault before tool effects. The guard does not guarantee that
arbitrarily long closing work fits. It preserves the full earlier transcript;
the runner cannot rescue an already overfull faulted conversation by dropping its
last result. Use [recovery inspection](recovery-inspection.md) to check the task's
actual publications, replies and retained context before the responsible operator
chooses a recovery through the linked reviewed commands.

## Drain, watch and stop

`drain` processes currently runnable work and returns; a future provider retry
may remain pending. `watch` first reconciles retained work, then waits for
committed changes and genuine maintenance deadlines. An unchanged unit/host
version check performs no dispatcher reconciliation or page/history scan.
Filesystem notifications are disposable hints, never acknowledgment of a request.

Ctrl-C or SIGTERM stops new dispatch and allows in-flight requests ten seconds
to answer. Actual effects remain. An unanswered request is interrupted and its
session remains for the next admitted start. Unknown usage remains distinct from
zero usage. Inspect failed or uncertain work before another operation; a restart
never clears an integrity, provider, placement or restore hold.

Ownership uses `processing-owner.json` in the unit directory. Another live owner
refuses. A provably dead same-host predecessor can be cleared by ordinary startup;
unknown or foreign ownership requires review. Native [task inspection and reviewed
stop](task-stop.md) expose a bounded operator path. They do not provide native
held-session continuation, general failure settlement or restore release.

## Pi Durable sessions

Internal sessions use the pinned [Pi Durable](https://github.com/earendil-works/pi)
library. Each retained conversation lives in the selected unit’s `durable/`
directory, named by its runner identity. A historical absolute path grants no
access to that old location. Terminal sessions remove their local conversation;
permanent work evidence stays in the unit database.

On an admitted restart, intact sessions resume their existing conversation.
Memoir retains its tool effects under call IDs, so replay returns the committed
effect. Lost provider requests use the configured unknown-usage estimate. Funding
pauses resume when funds return; provider recovery follows its own classified
[policy](provider-recovery.md). Missing required context remains a visible failure,
never permission to manufacture a fresh replacement session.

Model and connection changes apply from the next request. The library’s own
retry and output truncation are disabled; Memoir owns funding, context admission,
privacy and task policy. Backing up only the unit database does not capture these
conversation files or grant restoration authority.

## Verification and operating limits

For ordinary contribution, complete delivery, companion and unit ownership
changes, start with `npm run test:core` and the owning tests. It uses native
fixtures without provider calls, HTTP servers, child processes or historical
conversion matrices. See [contributor verification](contributing.md#propose-a-change)
for when full coverage is required.

Processor work also needs its admission, parallelism, startup, provider-failure,
held-task and crash checks. Native `unit-processing.test.ts`,
`local-processing.slow.test.ts`, `durable-processing.slow.test.ts` and the native
service/package tests exercise their owning contracts. A passing script does not
establish model judgment, installed services or broad editorial quality.

The old shared-database processor, positional database reader and processor test
feedback mode are retired from normal entrypoints. The previous operational
walkthrough and historical measurements remain in the
pre-retirement source.
A running older installation stays on its installed release until a separately
authorized cutover. The [one-time converter](v04-conversion.md) preserves required
memory separately; these commands never convert or adopt old files.
