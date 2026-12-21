# Temporary provider failures

An ordinary provider outage should delay memory processing without requiring a
manual restart. The foreground processor now schedules another attempt when a
failed generation executes no tools, has a known internal charge under the configured accounting policy, and is classified as a temporary provider
failure. It continues the same run and session with earlier results and effects.
A failed request's internal charge is known at once: the configured per-call
amount on the API-key route, zero on the subscription route,
with provider usage still unknown; neither is a provider bill. Both connections
report the transport facts the classification below reads (HTTP status,
connection failure, opened stream, terminal event). Before October 15, 2026 the
API-key route reported neither a known charge nor these facts, so no failure on
that route retried. Raw failed responses
remain in history; no tool result or completion is invented.

The subscription Responses gateway sometimes wraps an authentication-service
503 (`Too many concurrent requests`) inside a 401. That exact overload envelope
uses the same bounded shared backoff as a direct 503. All other 401 responses
retain the authentication stop described below.

Explicit exhausted-quota, billing, authentication and permission errors take
precedence over retryable status codes and remain attention-required
(`explicitProviderDiagnosis`, shared with catalog reads).
Recognized failures are HTTP 408, 429, 500, 502, 503, 504, 520–524 and 529
(`TEMPORARY_HTTP_STATUSES` in `src/provider-retry.ts`, the one list every route
reads); the pinned Pi
adapter's explicit overload or temporary-unavailability error; and trusted fetch
connection failures such as connection refusal/reset, DNS unavailability and
connection timeout. The provider SDK's own request deadline is one of these
timeouts: the SDK enforces it by aborting the request's own controller, so at
the fetch boundary it is an abort that the session's signal did not ask for,
recorded as `client_deadline`. An abort the session did ask for (a stopping
processor) stays an operator stop with no fact. Every other rejection of
`fetch` before a response, which the session did not abort, also qualifies,
whatever the network error was (for example `EPIPE` on a stale socket). The
fetch boundary records it as `transport_rejected`, and it is temporary when
the attempt has no HTTP response and no terminal stream event: the provider
said nothing, so the failure cannot be its verdict. This was decided
on November 30, 2026: a request that got no answer is retried on the
usual schedule within the thirty-minute window below, the memoir pauses only
when that window ends, and a recovery that lasts is shown to people
([Human monitor contract](#human-monitor-contract)). An answer Memoir does not
understand still stops at once, as described below. A credential rejection (401 or 403) and an
explicit diagnosis above still win, and an error that reached no `fetch`
leaves no such fact, whatever its text says. An OpenAI Responses error with the pinned adapter's
exact “stream ended before a terminal response event” diagnostic also qualifies
when an HTTP-200 response and opened stream were observed and no terminal event
was observed. It can retain partial text or tool-call proposals: Pi Durable
dispatches tools only from a successful `toolUse` response and excludes failed
assistant messages from the next provider input. The proposals remain in raw
history; they never become tool effects or replayed calls. OpenAI's generic
mid-stream server error also qualifies after HTTP 200 and an opened stream,
in either of two forms. A `response.failed` or `error`
stream event whose structured error code is `server_error` qualifies; the
connection retains only that short code, never the provider's message. A named
`error` stream event is intercepted by the pinned OpenAI SDK before Pi observes
any event, leaving no terminal event or code (here `code` is null) and only the
provider's message. That form qualifies only when the message begins exactly
“An error occurred while processing your request. You can retry your request”.

After the parser delivers a successful `response.completed` with a response ID, the adapter releases the remaining response body. A later socket reset cannot turn that completed generation into a failure. The worker still interprets the parsed response and applies its usual tool and accounting checks.

A socket failure while reading the response body can occur after fetch has
already returned HTTP 200. The transport also observes body reads and retains
the allowlisted network error code or Node's typed body termination before the SDK reduces it to a message. It observes the body even when the streaming endpoint omits its event-stream content type.
An interrupted Responses stream can then retry under the same safeguards.
A bare `terminated` message supplies insufficient evidence for automatic retry.
For a report faulted by an older release, see
[reviewed stream-fault settlement](local-recovery.md#settle-a-report-after-an-interrupted-subscription-stream).

The subscription route's transient access check arrives in this same form and
qualifies only when the message is exactly “Unable to verify model access right
now. Please retry.”
Generated text or tool proposals do not change these classifications. The
safety boundary is the intact prior context, no tools dispatched from the failed
response and settled internal charge; empty content is not an additional proof.
An unrecognized error from a provider that returned an HTTP response holds the single assigned report for administrator review when its durable session is intact, the failed generation executed no tools, and all charges are settled. Its pending batch, evidence and drafts remain inspectable. If the editor that sent a private report waits for it, that editor also yields its slot until the hold ends or the batch is answered. Only the report needs administrator review. Other reports can use the released slots, including after restart. Three independently held reports on the same resource with matching provider, model, connection, HTTP status and structured error code (or exact message when no code was retained) within one minute pause the memoir. Uncertain effects, missing context, unknown charges and failures outside this verified report boundary retain the serious incident path. An unknown service failure makes the memoir unavailable. A request the provider
did not answer at all is neither: it is the recognized temporary failure above. Known lasting provider rejections,
such as a revoked credential or exhausted quota, pause all AI processing for the
memoir, including its auxiliary memories. Reading and durable intake remain
available only when the service is known sound. The same rule applies before a
session starts; it does not create a processor restart loop.

Inference recovery has a thirty-minute elapsed window. Its persisted `startedAt`
begins at the first failure of the request, survives restart and is not reset by
another request's success. Exhaustion creates a visible whole-memoir processing
pause. A lone failing request therefore cannot retry indefinitely. Time during
which the processor observed its host suspended is not part of the window (next
section); on a host that never sleeps the window is thirty minutes of elapsed
time, as before.
An arbitrary error string, user abort, unknown allocation, serious incident or
uncertain tool boundary does not qualify for automatic retry.

## A suspended host

A laptop that sleeps and a process that is stopped (SIGSTOP) or frozen by its
container both freeze the processor while clocks keep running. At the thaw every
timer is overdue at once, connections are dead and elapsed-time budgets are
spent, so whatever was in flight fails in a shape that was collected on no
awake host. Four pauses of one memoir in six days (November 25 to 30, 2026) had
this one cause and four different shapes. The processor therefore observes the
suspension itself instead of listing its symptoms (`src/host-suspension.ts`).

A one-second heartbeat runs on the clock Node's timers use. A gap of more than
ten seconds between two observations is recorded as a suspension. The check is
also made synchronously whenever the dispatcher or a failing session asks, so a
failure handled at the thaw, before the heartbeat's own overdue tick, still
sees it. That clock counts a stopped or frozen process on every system and
system sleep on macOS. It does not count Linux suspend-to-RAM, where timers do
not come due during the suspension either. It is not the wall clock: setting
the clock is never read as a suspension. The observation lives in the
processor's memory; a suspension while the processor is not running is not
seen, and that time counts as before. The processor log has one
`host_suspended` line for each suspension recorded.

Three behaviours use it. None acts on a host that is never suspended, with one
exception: an event loop blocked for more than ten seconds is recorded as a
suspension too. That holds new work for fifteen seconds and lets a request
that got no answer in that time be resent once more than it otherwise would.

- **A request in flight across a suspension is resent.** When a model request
  fails and a suspension lay between its admission and its failure, or ended
  at most fifteen seconds before it was admitted (the network is still coming
  up), the runner adds the trusted fact `host_suspended` to the attempt. That
  fact makes the failure temporary whatever its shape, provided the provider
  said nothing: no HTTP response with a status other than 200, and no terminal
  stream event. What the provider did answer is classified as on an awake
  host, and a credential rejection or an explicit quota, billing, identity,
  permission or model diagnosis always wins. The independent proofs are
  unchanged: a known charge and no dispatched tool are still required before
  any retry, and the retry resends the same input. A request that fails again
  on an awake host takes the ordinary path.
- **Suspended time does not count against the thirty-minute window.** Each
  failure adds the suspended time observed since the previous failure of the
  same recovery to `suspendedMs` on the retry record, and the window ends at
  `startedAt` plus thirty minutes plus that total. The two clocks are compared
  by their present difference, so a wall clock corrected since the processor
  started costs no credit. A lid closed overnight no
  longer exhausts a recovery that had thirty seconds of running time; a
  processor that is awake and failing on schedule still pauses after thirty
  minutes.
- **Nothing starts until the process has run for fifteen seconds since the
  last suspension.** The dispatcher starts and resumes no work during that
  settle period; it still freezes or sends idle unsent items, which touches the
  database alone. A drain waits the period out before it concludes. A two-second maintenance wake then puts no catalog read, token
  refresh or model request in flight for the next sleep to cut. A session that
  was already running continues: its next request can still start inside a
  short wake, and is covered by the first rule.

A fetch rejected before any response, without an abort by the session, with a
failure on no list (for example `EPIPE` on a stale socket) leaves the fact
`transport_rejected` with the error's name and code when they are short
identifiers. Until November 30, 2026 it was evidence only, and on an awake
host such a failure raised the alarm described above. It now makes the failure
temporary by itself, suspended or not, when the attempt has no HTTP response
and no terminal stream event (the recognized failures above). The name and
code remain evidence for the administrator and decide nothing.

Catalog reads and token refresh are covered in the same way: a request of
theirs that got no response at all is temporary whatever its error (below).

Not covered: a response cut after its headers arrived, with an error on no
list. That still stops a model call on an awake host (the report hold or alarm
above). For a catalog read it makes the memoir unavailable, and for a token
refresh it pauses processing as a failed sign-in, suspended or not. A connection that
dies silently after response headers still waits for the body timeout. A
processor that is not running observes nothing and retries nothing. Source
tests freeze a real process (`test/host-suspension-drill.slow.test.ts`); they
do not establish macOS sleep and wake, which remains installation acceptance.

Authenticated read-only catalog GET failures use the shared resource delay before
creating a runner, session or usage record. This pre-run lookup has a thirty-minute
budget of scheduled waits, including provider-requested delays. Each probe counts
awake time up to its scheduled deadline. If the probe receives no HTTP response
and the running processor observed sleep since its previous failure, the whole
interrupted wait is excluded. Brief maintenance wakes can lose connectivity
without demonstrating a continuous provider outage. Earlier counted waits are
retained, and retries keep their normal backoff. A temporary HTTP response
counts the awake portion of the wait. Time after the deadline adds nothing. The stored total survives restart.
An older retry record without that total contributes its elapsed time at transition.
After thirty minutes of scheduled waits, a subscription catalog GET with no
response moves to a shared 15-minute interval while work is waiting. The same
applies if DNS or connection establishment fails before the token refresh can
be sent. The adapter identifies these cases as `models` and `token_connect`
in the private retry event. A missing status alone proves neither. A busy
credential lock, ambiguous refresh, interrupted response body or temporary
HTTP status still requires administrator repair at exhaustion. A rejection
keeps its usual immediate effect. No existing incident is released.

The persisted wait total stays at thirty minutes during these checks. Only
normal admission can start an inference. A later response does not grant a
fresh retry window to a failed model call. Concurrent catalog reads for the same
canonical credential directory share one active GET; completed results are not
cached. A catalog GET that got no response at all is one of these failures
whatever its network error, and so is a refresh whose token, identity
configuration or signing-key request got no response (since November 30,
2026; `unansweredFetch` in `src/chatgpt-auth.ts` marks those rejections).
Temporary identity-origin failures and a peer holding the refresh lock
past the bounded wait retry too. Refused refreshes, invalid identity claims and
catalog answers Memoir does not understand (an unlisted status, a success that
is not the expected JSON, or a body cut after the headers with an unlisted
error) require [operator diagnosis](local-processing.md#drain-watch-and-stop).

The delay is 30 seconds, then 1, 2 and 4 minutes, capped at 5 minutes. A model
call's isolated temporary failure, such as one connection error, delays only its
own task, with that task's own backoff; other work keeps starting and resuming.
The existing configured resource (the availability switch named in processing
configuration) shares the delay across its workers, including new intake, only
when failures cluster: an explicit overload or rate-limit signal (HTTP 429, 503
or 529, a Retry-After header, the adapter's overload or unavailability message,
or an identity-origin Retry-After), or the third temporary failure on the
resource within 60 seconds (`PROVIDER_CLUSTER_FAILURES` and
`PROVIDER_CLUSTER_WINDOW_MS` in `src/provider-retry.ts`). A successful response
from a request admitted after a failure removes that failure from the count.
While the shared delay holds, queued work cannot issue another request on that
resource. A later model failure can extend the shared wait but cannot shorten
it. If its delay ends earlier, the resource keeps the longer retry record,
including any scheduled catalog wait already spent. The runner keeps its own
deadline and recovery window. The resource remembers the last failed
inference separately in this case, so the order of retries stays the same.
When a delay passes, other waiting work on the resource starts before
a task with its own retry, and before the task whose request failed last under
the shared delay, so a request that keeps failing cannot take every turn; with
nothing else waiting, it retries alone within the same elapsed window. Catalog failures
keep the shared delay: they occur before any session, and concurrent catalog
reads for a credential share one request, so one failure already affects every
start.
Catalog and identity-origin Retry-After hints (seconds or an HTTP date) can extend
the delay up to five minutes, never beyond the recovery deadline; malformed hints use the normal backoff. A model
call's own Retry-After value is not yet read: its presence makes the delay shared,
with the normal backoff. A catalog failure retains safe timing, status and
when known the offline stage in a task event, with no response body or credentials. Pending tasks
and existing runs remain unchanged, and no inference charge is invented.
After the deadline, catalog success permits worker admission; it does not itself clear backoff.
Every failed catalog read is a new real attempt and is counted from the shared
record as it stands: the processor replaces that record only if its retry time
is still the one the task was admitted under, inside one host-state
transaction, so coalesced failures count once. When exhaustion requires a pause, each affected
task records its observation. They point to one host incident for that
memoir, resource and retry deadline, even when both ordinary and private
editor work are waiting. See [local recovery](local-recovery.md#resume-after-repair). No receipt answers a catalog
failure from an earlier one. Until November 30, 2026 one did, keyed by task and
admitted retry time: a task that met a second outage after a success had
cleared the first delay was given the first outage's outcome, so no delay was
written and no attempt counted, and a different status failed the read with
`operation_key_reused`. An administrator's release
of an exhausted catalog recovery leaves the spent record as it is: the next
failed read outside the offline exception pauses the memoir again, unless a model call has cleared the
record by succeeding, or replaced it by a clustered failure, since.
A successful inference response clears the backoff it observed when admitted; a late success
from a call already in flight cannot clear a newer failure’s delay. Other resource and funding checks still
apply. The processor's existing call, invocation and duration limits still bound
attempts; exhausting one remains a visible processing stop.

The [foreground commands](local-processing.md#drain-watch-and-stop)
`watch` and `drain` have different lifetimes. `watch` uses one timer for the earliest recorded retry deadline. It makes no
provider calls while waiting. A clean stop cancels the timer; restarting restores
the deadline from SQLite and cannot reset the delay. `drain` processes only
currently runnable work, so it can exit with a future retry pending. A stopped
processor cannot perform a scheduled retry. No new service or heartbeat is added.

## Visible stopping and reviewed recovery

Startup and batch status show ordinary pending work while recovery is working.
The human monitor does too, and from the second consecutive failure also
reports the recovery in a separate field while it lasts
([Human monitor contract](#human-monitor-contract)).
All three show the shared availability state once recovery fails: `processing_paused` permits reading and
queued contributions; `unavailable` refuses ordinary reads and contributions.
Neither response exposes private cause text, task IDs from private work or
credentials. Inspect the cause and retained effects through the
[private recovery boundary](local-recovery.md#resume-after-repair). The old
availability-resume and held-session continuation commands are retired; the
candidate exposes no native general incident-release command. Repairing a setting
or restarting the processor does not clear the hold.

Legacy unfinished administrator-held sessions without an explicit report-only scope are converted to active incidents
when the engine opens; upgrading never releases them. Legacy unclassified active
incidents conservatively mean unavailable. Integrity and restore holds remain
fail-closed; inspection supplies no clearance. No backup is restored automatically.

## Human monitor contract

The [authenticated human monitor](hosted-menu.md) keeps
`format: memoir-monitor-1`. `availability`, when present, contains `state`,
`since` and a safe `message`. `processingHealth` reports `attention_required`
for either serious availability state. In `unavailable`, it returns only safe
status with empty request/worker lists; detailed ordinary inspection is stopped.
In `processing_paused`, requests and retained replies remain readable.

A recovery is quiet for its first failure and its first retry, about thirty
seconds later: most recoveries end there. From the second consecutive failure
(`VISIBLE_RECOVERY_ATTEMPT` in `src/provider-retry.ts`), the `open` and `done`
views carry one optional field, `processingHealth.recovery`. It holds `since`,
when the oldest recovery under way began; `attempt`, the highest count of
consecutive failures; and, while it is still ahead, `nextRetryAt`, the
earliest visible retry time. Take the later of each task’s own deadline and
its shared resource deadline. Exclude times already due and deadlines
visible only to the processor, such as a first failure’s later deadline.
Take the earliest time left. If none qualify, omit `nextRetryAt`.
The processor still needs a free slot and normal admission to try again.
The recovery notice covers every automatic recovery that lasts past its
first retry, not only unanswered requests: a rate
limit or an overload that keeps failing, where the provider did answer, shows
the same way, as do model calls and catalog reads alike.

The field is not a problem. `state`, `problems` and their messages are exactly
what they were before it existed, so a client that ignores the field behaves
as before; no `retry_scheduled` problem is produced for a recovery. Only when
`recovery` is present, the state is `no_recorded_problem` and the processor is
not reported stopped does `message` change, to: “Memoir is retrying the AI service automatically. Check your connection if the delay continues.”
The sentence names no time: a client renders `since` in its own time zone.
With any other state the existing message stays and `recovery` is still
present.

The field is one aggregate over the unfinished work the account may see. It
names no task, provider detail or cause. A member sees it only for work in
their own audience; the owner also sees it for private work. It is cleared by
a successful request and replaced by the availability pause when recovery is
exhausted. Work held for an administrator, a paused memoir and a resource
switched off show those conditions and no recovery. A record stays reported
until ten minutes after its retry time (`VISIBLE_RECOVERY_GRACE_MS`, the
longest one request can stay in flight), so the last retry of a window is
still shown while it is made; after that nothing has tried or succeeded since,
and an idle memoir can show an old recovery for at most ten minutes after its
last retry time. Batch status, startup and the waits shown to AIs are
unchanged: they show ordinary pending work. This is the visible half of the
decision of November 30, 2026 stated above; until then nothing reported a
temporary retry. Explicit resource
controls remain `resource_paused`. Terminal unanswered requests can still show
`attention_required` with `reason: task_failed` or `task_stopped`; these are
unfinished responsibility, not proof of an active service fault. A recorded
reply does not clear an active incident.

`processor` is `running`, `stopped` or `unobserved`. The reader checks the local
ownership file on demand and never reports a PID. Running means the recorded
local processor exists, not that a model is answering. `no_recorded_problem`
is likewise not a health certificate. Owners may see safe aggregates for private
work; members never gain private task identifiers or contents. Everyone affected
by an availability stop sees its safe status.

Installation alone proves neither that a process loaded the release nor that a
separately maintained companion displays new fields correctly. Check both before
claiming installed acceptance.

## Verification limits

Fictional provider and service tests check classification, delayed retry, elapsed
exhaustion, the monitor's recovery field, retained context/effects, availability scopes and reviewed recovery.
Scripted responses do not establish real-provider availability or live recovery.
Use the exact tested revision and recorded test results for release acceptance.
