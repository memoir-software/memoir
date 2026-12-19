# Inspect retained work and stop a healthy paused task

The private native recovery interface supports inspection, the targeted incident procedures below, and reviewed deliberate
stop of one eligible report in ordinary memory, or a report held individually for an unclassified provider response in private editor memory:

```sh
node src/local-recovery.ts inspect --unit UNIT_DIR TASK_ID
node src/local-recovery.ts task-stop-preview --unit UNIT_DIR TASK_ID
node src/local-recovery.ts task-stop-apply --unit UNIT_DIR TASK_ID REVIEW "REASON" KEY \
  --processes-stopped --effects-reviewed --stop-selected-task
```

Use the matching reviewed checkout and pinned dependencies with Node 24.4 or
later in series 24. Select an existing admitted unit; an ordinary credential or
copied database supplies no administrative or current writer authority.
[Task stop](task-stop.md) defines eligibility, confirmations and exact replay.
[Recovery inspection](recovery-inspection.md) supplies bounded discovery and full
retained evidence. Keep assignments, transcripts and operator evidence private.

Inspection checks the selected private family, descriptor and existing host
binding without constructing an Engine. It can observe restrictive holds but
cannot release them. Apply rechecks current placement under cooperative ownership,
preserves saved effects and answers the unanswered batch with the system stop
reply. It starts no worker and proves no process cessation.

## Establish cessation and inspect effects

Prevent new launches and account for the selected worker's actual execution,
including unrecorded processes or other hosts. These commands terminate none.
A dead recorded PID alone is not a complete cessation check. Inspect publications,
replies, drafts, children, usage and incidents before choosing a disposition.
An uncertain response is not permission to replay a contribution or replace work.

Funding-only pauses and known temporary provider retries keep their normal
[automatic behavior](provider-recovery.md). A lasting processing pause or serious
availability stop remains restrictive after a restart or configuration edit.
Native inspection and task stop do not clear incidents or repair their cause.

## Resume after repair

The old shared-instance availability preview/resume command is retired. One
task-less host incident (for example `unexpected_error` recorded by a processor
whose provider configuration was wrong) can be released after its cause is
repaired, by the server administrator only. It needs filesystem custody of the
private unit and is never an account, outside-assistant or worker command:

```sh
node src/local-recovery.ts incident-release-preview --unit UNIT_DIR INCIDENT
node src/local-recovery.ts incident-release-apply --unit UNIT_DIR INCIDENT REVIEW "EVIDENCE" KEY \
  --processes-stopped --cause-repaired
```

When a catalog outage requires a pause, it produces one host incident per memoir,
resource and retry deadline. Check the private `catalog_recovery_exhausted`
events for affected tasks and verify the configured catalog for each workload.
Stop the processor and use the incident preview and apply commands above.
The shared delay remains spent until successful inference. No tasks restart
during release. A failed catalog probe can pause processing again. An unanswered subscription
catalog GET or failure to connect before token renewal instead keeps checking
every 15 minutes after ordinary recovery. This never clears an existing pause.

Older releases could attach the same outage to several tasks. For running
tasks on automatic retry, the preview can match a shared final scheduled wait
to an active editor cycle and a pending report in its private memory. Each
must have a settled failed call with no tool dispatch and known usage.
Review the original tasks, saved effects and durable sessions. Preserve a
closed copy. Release each incident separately, repeating preview after each
apply. Processing stays paused while any incident remains.

An older catalog-exhaustion incident can also identify an assigned report that never
started. Verify that the same configured workload now resolves its authenticated
catalog. Preview admits this case only for the original pending batch and task
with a recorded catalog retry and no sessions, runners, charges or child tasks.
Stop the unit's processor first. Apply checks current ownership and the review,
preserves the pending assignment, and clears only the selected incident.
A report already waiting for an automatic model retry can also exhaust the
catalog budget while resolving the model for its next call. For this case,
review the original pending batch and runner, verify the same configured
model is available, then use the incident release commands above. The preview
checks the existing automatic retry, settled failed submission, charge and
catalog retry evidence. Apply preserves the session and its retry schedule.
It resolves only that incident, keeps the evidence on it and starts no work.
There is still no general emergency-stop-clearance command. Preserve the selected causes, affected work, operator findings and any
emergency marker for separately reviewed engineering recovery; do not remove a
hold or edit state to make startup pass. Fixing a provider setting alone does not
settle a faulted task or establish that an earlier effect failed.

## Retry a report held by an overloaded authentication service

A subscription provider can return HTTP 401 when its own authentication service
answered 503 with `Too many concurrent requests`. New workers put that exact
response through bounded overload recovery. An older release may have left an
intact ordinary report held for administrator review. Check the configured
subscription route, stop launches, verify cessation, and preserve the unit,
host state and durable conversation before applying recovery. From the
reviewed checkout, with the same unit and an operator-chosen unique key:

```sh
node src/local-recovery.ts overload-retry-preview --unit UNIT_DIR INCIDENT
node src/local-recovery.ts overload-retry-apply --unit UNIT_DIR INCIDENT REVIEW EVIDENCE KEY --processes-stopped --effects-reviewed --cause-repaired
```

Apply checks the original pending report, session, failed generation, known
zero allocation, unexecuted tools, durable submission and absence of other
holds. It schedules one ordinary retry window on the same runner. The processor
starts through the normal service entry point. Check progress on the original batch.

## Settle a report after an interrupted subscription stream

A report in ordinary or private editor memory can fault after HTTP 200 and an opened stream
when the adapter records `terminated` without a trusted interruption fact. The terminal runner can already have
removed its conversation. The same procedure admits one other recorded shape: a
root report whose request ended by the provider SDK's own deadline before any
response, as releases up to `8803ac7` recorded a call the host slept through
(the SDK's exact text “Request timed out.”, the subscription route and an
invoked transport as the only facts, a zero subscription charge, no tool
dispatched). Later releases retry that failure and do not fault.
`--cause-repaired` asserts that the condition which produced the fault no
longer holds, for example that the host is awake and will stay awake until the
repaired release is installed; say which in the evidence text. This procedure settles the original as failed with
a system reply, preserves its drafts and earlier effects, and resolves the
selected incident. Check the drafts locally before deciding whether a new
report is needed.

Prepare a reviewed checkout containing the transport repair and its pinned
dependencies alongside the old release. Stop the reader, processor and their
automatic restarts, verify cessation and retain a private backup of the unit
and host state. Run these commands from the repaired checkout against the
existing unit. The normal updater refuses an active incident, so run this
review before the update. No processing starts during review or apply.

```sh
node src/local-recovery.ts stream-fault-preview --unit UNIT_DIR TASK INCIDENT
node src/local-recovery.ts stream-fault-apply --unit UNIT_DIR TASK INCIDENT REVIEW "EVIDENCE" KEY \
  --processes-stopped --effects-reviewed --cause-repaired
```

Read the preview, check the batch, retained draft count and effects, and use
its review digest. Supply your own private account of those checks and a
unique operation key. Apply validates the evidence again under exclusive
ownership and returns the prior receipt for the identical operation. It
refuses other active incidents, uncertain charges, a changed report or
missing evidence. Keep any refusal for investigation. After a successful
settlement, follow the [native update procedure](local-update.md), point the
services at the repaired release, and verify the original batch reply and
progress of queued work.

The same stream-fault preview and apply commands can settle a root editor cycle when the recorded subscription response completed with usage, its body then reset with ECONNRESET, and the failed generation dispatched no tools. This path requires a known charge, an active cycle, no retained drafts, no child or structural responsibility and the exact fault evidence. Settling marks the cycle failed and returns unfinished editorial work through normal editor recovery. It preserves the recorded charge and never executes the old proposal.

## Release a reviewer halted by an unreadable stage review

A reviewer task halted (`fault`) because its stage review could not be read whole
in one session, before it gave any verdict, can be released after the cause is
repaired and deployed, by the server administrator only:

```sh
node src/local-recovery.ts review-release-preview --unit UNIT_DIR TASK INCIDENT
node src/local-recovery.ts review-release-apply --unit UNIT_DIR TASK INCIDENT REVIEW "EVIDENCE" KEY \
  --processes-stopped --cause-repaired
```

Stop the unit's processor first: the review digest binds the global event head.
Preview names the stage review, the writer task and its review round, and
refuses a task that is not a halted reviewer, an incident of another task, any
other active incident of the task, a recorded verdict or part verdict, a stage
review the writer has since replaced, an active host hold and an unverified
runner. Apply resolves the incident, stops the reviewer with no verdict,
abandons its unjudged stage review and returns the writer to its earlier review
round, because a review with no verdict used none. The writer's drafts,
protections and published pages are unchanged; its next `publication_review`
prepares a current candidate and starts a fresh reviewer. The same KEY replays
the receipt. Nothing is published, replayed or relaunched.

## Continue a Pi Durable session held for review

The old held-session continuation commands are retired. Current automatic retry
for a known temporary cause remains distinct from an administrator-held session.
No private native continuation command, Pi capture/replay or conversation
reconstruction is provided here. Preserve its current conversation and effect
evidence; a historical runtime path is provenance, never a fallback file to use.
A healthy paused ordinary root can be stopped only when the task-stop checks pass.

Normal native runner closure uses the host's selected durable directory and may
clean up its own completed conversation. This does not authorize following a
stored old path or resuming a copied conversation.

## Clear reviewed leftover local ownership

The old ownership-preview/clear command is retired. Preserve leftover ownership
and the operation's evidence for investigation. Native task-stop apply refuses
existing ownership and provides no override; it does not infer that every writer
has stopped from an absent local process. Current creation/update/lifecycle
operations keep their own documented, bounded retry and ownership rules.

## Settle confirmed failure without replacement

The general private failure-settlement and host-repair commands are retired. The reviewed interrupted-stream procedure above settles only its verified report. Native
inspection can show failure, incident and stranded-stage evidence; no general operator
command here concludes failed work, abandons its stage or releases protection.
[Failure records](failure-recovery.md) and [repair records](host-repair.md) retain
the distinction between domain evidence and an exposed administration capability.

## Conclude originals from an already-settled failure

The old failure-reply reconciliation command is retired. Existing replies,
original claims and settlement receipts remain inspectable under their existing
audiences. Opening a unit or retrying an uncertain command does not authorize a
replacement reply, task or session.

## Evidence and limits

[Exact held-snapshot restore](unit-restore.md) is a separate narrow operation at
the same host, canonical path and generation under surviving current host
authority. Its only unfinished-work exception is a naturally closed ordinary
same-task handoff: known usage, no active session/reservation/owner, matching
native runner and absent or empty current durable directory. A resumed task uses
a fresh session and current reading/edit preparation. Movement still requires
terminal tasks. These rules supply neither general recovery nor authority from
an arbitrary older backup.

[Historical backup](local-backup.md), [raw legacy removal](memoir-transfer.md#remove-the-old-local-copy-deliberately)
and [one-time conversion](v04-conversion.md) retain their own preservation limits.
They do not restore a writer or revive the retired commands. Historical failure,
repair, ownership and availability-recovery records remain evidence, with private
editor and host testimony kept under their original audiences.
