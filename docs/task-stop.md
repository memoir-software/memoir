# Deliberately stop one healthy paused task

Use this private administrator route when you intend to end a healthy paused
ordinary session-report task or a private editor-memory report held individually for provider review. A stop preserves effects
and releases its unfinished responsibility. It does not mean the task succeeded.
For example, if a scribe published its changes but had not yet replied, the
pages and recorded observations remain; its report receives a reply saying that
an administrator stopped its task and that Memoir will not retry it. The
requester can send it again if it is still needed.

Select a native unit created through [unit setup](unit-setup.md) with `--unit`.
The old positional shared-instance form is retired; native selection is required.
Use Node 24.4+ in the Node 24 series and the checkout's pinned dependencies, from
the repository root. Replace `UNIT_DIR` and `TASK_ID` with the selected unit and task.
This is a private host operation: account access or possession of an ID supplies
no administrative authority. A human administrator may delegate this operation
to an assistant. Output and receipts are private; keep them out of Git and public
logs. Tested source does not prove a running service loaded it or authorize a live stop.

## Establish cessation and review the selected work

Prevent launchers from starting more work. Verify that the selected worker and
any unrecorded or external execution have ceased, using the responsible host's
process controls and launch records. These commands terminate no processes. A
dead recorded local PID is only a conservative stored check, not proof that all
execution ceased. Recorded runner ownership identifying another host, an invalid
PID/host, or a known live PID refuses apply; ask the responsible host administrator
to resolve that evidence rather than asserting it away.

Use [private recovery inspection](recovery-inspection.md) to find the task ID and
inspect its publications, replies, held work, sources and evidence events. The
`inspect` command below supplies the selected task summary; the linked guide
supplies detailed record and event commands. Resolve uncertainty about effects
before proceeding.

```sh
node src/local-recovery.ts inspect --unit UNIT_DIR TASK_ID
node src/local-recovery.ts task-stop-preview --unit UNIT_DIR TASK_ID
```

Native selection checks the private unit files, descriptor, embedded identity and
existing host binding through [metadata observation](unit-setup.md#inspect-selected-native-metadata).
That observation does not admit a writer or certify a restore. The preview then
opens a committed read-only snapshot without migrating storage or starting workers.
It shows task role/state, original report assignment/reply states, children,
retained child responsibilities, runner owners, protections, restore hold,
blockers and a `review` hash. It omits transcript and published-body contents;
use inspection for those. Copy this preview's `review` value into `REVIEW` only
after you have inspected the selected work and established cessation.

Eligible work is a root report in ordinary memory, or a private editor-memory report with an explicit report-only provider hold, still recorded running, with one matching active session and exactly one
unfinished runner, paused. Its conversation is in its Pi Durable file and every
effect is stored under its tool call ID, so the runner is checked for cessation
only; you must establish actual cessation and inspect effects. This includes a
session [held for review](local-recovery.md#continue-a-pi-durable-session-held-for-review)
after a provider failure. The next processor start deletes the stopped session's
conversation file.

Any child history or retained responsibility for reviewing a child's result
blocks this root-only route. Unstarted or parented tasks, editors, reviewers,
reorganization, structural stages/protections, selected-task incidents that make
it unavailable, faults, terminal tasks and unknown allocation also refuse.
A known processing-pause incident may remain during an eligible stop; its record
stays active and unchanged. The preview names
specific `blockers`; if any remain, do not apply. Actual faults and ineligible
work need the responsible developer's separately reviewed recovery; the candidate
exposes no native failure-settlement, repair or held-session continuation command.
Preserve the [failure evidence](failure-recovery.md);
do not reclassify healthy work as failed to bypass a refusal.

Processing, update and recovery mutations exclude each other through local
ownership. Existing ownership refuses apply. The old ownership-clearance command
is retired, and no native override is exposed. Preserve its file and operation
evidence for separate administrator investigation.
A restored instance
under review hold permits preview but refuses apply. An unrelated global
integrity halt may remain while a healthy selected task is stopped; this command
neither repairs nor clears it. Native apply rechecks current descriptor-bound
placement admission under local ownership. A host restore hold, source fence,
retired or superseded placement, or deleted identity refuses mutation. Preview
may observe held work; it grants no permission to reactivate it.

The selector requires `--unit` and supports only `inspect`, `task-stop-preview` and
`task-stop-apply`. Continuation, ownership clearance, failure settlement and repair
remain unavailable through that selector.

## Apply the exact reviewed disposition

Choose a fresh nonempty `KEY`, such as a UUID. Write a factual `REASON` stating
why the selected healthy task is being stopped and what cessation/effect review
established (at most 4,000 characters; key at most 200). Then run:

```sh
node src/local-recovery.ts task-stop-apply --unit UNIT_DIR TASK_ID REVIEW "REASON" KEY \
  --processes-stopped --effects-reviewed --stop-selected-task
```

All three flags are required assertions, not ways to override blockers. The last
confirms deliberate disposition of this exact selected task. A changed selected
record or any newly recorded event, including unrelated work, makes the review
stale. Obtain a fresh preview and inspect the change before applying; do not
blindly repeat effects.

Apply records a private administrator contribution and known cessation, sets the
task to `stopped`, ends its active session and runner bookkeeping, clears runner
ownership without changing the shared memoir balance or recorded usage. Tasks
have no separate allocation. Original worker
attribution, published pages, replies, held drafts/reports, sources, history,
and evidence events remain. Held work stays unpublished/unsent.
Task-local processing-pause metadata is cleared; the report stays assigned to
the stopped task. No AI completion,
infrastructure failure or failure notice is invented.

Each unanswered original that requires a reply then receives a final reply from
Memoir itself, not from the AI: *Not completed: an administrator stopped the
task handling this request before it answered. Anything it had already saved
stays in memory. Memoir will not retry it; send the request again if it is still
needed.* The reply records the stopped task's ID and `stopped: true`, never the
private reason; the requester reads it like any other reply, and the menu shows
the request as *Stopped*. The original keeps its ID, recipient and handling
record, so no later processor start gives it to a new task. A stop ends work you
chose not to continue, for example a task that looped: releasing the request
would start the same work again, while leaving it pending would leave the
requester waiting on work that will never happen.

The stopped worker's intended saving or cleanup may remain incomplete; a successful stop confirms the disposition, not completion of that
unfinished work.

The result reports `status: "stopped"`, `completion: null`, `effectsRetained: true`,
the originals it `answered` and the private record ID. It starts no successor, replay or replacement,
clears no incident and releases no protection. Stopped tasks remain terminal.

If the acknowledgment disappears, inspect retained state. Repeating the exact
arguments and key returns the original receipt without repeating settlement or
changing funding. Native retry still requires current placement admission;
a later fence or deletion refuses. Reusing the key with different inputs refuses. Stop if you
cannot establish what happened. The local ownership file excludes cooperating
operations on this instance; it cannot stop another host or establish whether
unrecorded processes are still running.

Source verification uses fictional engine and subprocess cases only; it makes no
live cessation, deployment or provider-reliability claim. The implementation is
[the native task domain](../src/engine/tasks.ts), [read-only preview](../src/task-stop.ts),
[review projection](../src/task-stop-state.ts)
and [local wrapper](../src/local-recovery.ts), with
[native domain checks](../test/task-stop.test.ts) and
[native command checks](../test/unit-task-stop.slow.test.ts).
