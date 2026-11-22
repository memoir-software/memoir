# Inspect interrupted work

When a worker stops unexpectedly, first establish what it actually saved. A task can fail after publishing a correction but before answering its request. A writer reorganizing pages can leave an unpublished proposal and protected pages that other writers cannot edit. Restarting either assignment blindly could repeat work or discard evidence.

This guide is for a developer or administrator with private access to the SQLite database used by this TypeScript implementation. The commands expose private task assignments, drafts and evidence, including editor work. Keep their output private. They are host commands, unavailable to ordinary accounts and internal workers; access to a memoir does not grant access to this interface.

Inspection reads committed SQLite records without opening the engine, migrating storage, reserving a write lock or starting inference. It works while a restored instance is held for host review: that hold allows inspection but blocks normal engine opening until the separate restore activation step. It changes no task, message, publication, protection or recovery hold. It does not check whether an operating-system process has stopped.

For a native unit's selected task summary, use
`node src/local-recovery.ts inspect --unit UNIT_DIR TASK_ID`. This checks native
private files, descriptor and existing host binding before the read-only task
inspection. It observes held state without authorizing restoration or service.
The detailed commands below take a database path; for a current native unit that
is `UNIT_DIR/unit.sqlite`. They check the storage marker, not native placement
admission, and cannot authorize any mutation. Never point them at protected
originals or retained backups; inspect those only under their separate copy rules.

## Find the work to investigate

Run from the repository root with the Node version in the [build setup](implementation.md#run-the-checks). Replace `PRIVATE_DIR/instance.sqlite` with an existing database path. A nonexistent path is refused without creating a database.

```sh
node src/recovery-inspection.ts list PRIVATE_DIR/instance.sqlite incidents
node src/recovery-inspection.ts list PRIVATE_DIR/instance.sqlite protections
node src/recovery-inspection.ts list PRIVATE_DIR/instance.sqlite tasks
```

An **incident** records a detected failure. A **protection** prevents other writers from changing pages assigned to a structural task that reorganizes pages. An active protection may be healthy ongoing work; it is not proof of failure. The task list includes unfinished tasks (including those still recorded as running), failed tasks and stopped tasks. Use it to discover an interrupted task when no incident or known task ID is available. It includes healthy pending work and historical failures, so appearing there is not proof that a problem remains unresolved. Recorded running state is not proof of a live process.

Results contain `items` with IDs and recorded states. Incident rows identify their `task`; protection rows identify their owning task in `actor`. Each list returns at most 20 rows by default. If `next` is a number, use it as `AFTER` to continue; the final `20` is the result limit:

```sh
node src/recovery-inspection.ts list PRIVATE_DIR/instance.sqlite incidents AFTER 20
```

`next: null` means that query has no further rows. Cursors are insertion positions, not counts or task IDs. Each command sees one consistent committed snapshot. If work changes between commands, repeat discovery before making a recovery decision.

## Follow one task and its actual effects

Replace `TASK_ID` with the selected task's ID:

```sh
node src/recovery-inspection.ts task PRIVATE_DIR/instance.sqlite TASK_ID
```

The report includes its original assignment, scratchpad, latest handoff, recorded outcome and original requests with their assigned task IDs (`task`) and replies. `restoreHeld` identifies a database awaiting host review. The report also supplies bounded lists of sessions, runners, children, incidents, protections, publications, page drafts, review candidates, held messages, host repairs and allocations. Allocation rows separate the settled
internal amount from policy metadata: a failed-subscription zero can have
`allocationState: "known"` with `policy.providerUsage: "unknown"`. That means the
budget charge is settled while provider usage was not observed; it is not a bill. A **runner** is the retained execution record for an AI session; it is not evidence of a currently live process.

Ordinary page drafts belong to individual sessions, while structural drafts belong to the continuing task. The report follows both arrangements. Publications are actual saved effects; drafts and review candidates are proposed changes. A pending original request remains unanswered even when its page correction has been published. A held message remains unsent.

Each section has its own cursor. For example, to see later drafts:

```sh
node src/recovery-inspection.ts records PRIVATE_DIR/instance.sqlite TASK_ID drafts AFTER 20
```

The section names are `sessions`, `runners`, `children`, `incidents`, `protections`, `publications`, `drafts`, `reviews`, `held-messages`, `host-repairs`, `task-stops`, `review-releases` and `allocations`. All bounded commands accept a final limit from 1 to 100. Omitted cursors start at zero.

To read a selected draft, publication, original message or other supported evidence record in full, take its ID from the report:

```sh
node src/recovery-inspection.ts evidence PRIVATE_DIR/instance.sqlite RECORD_ID
```

Full evidence delivery is deliberate and unbounded. A runner record includes its retained conversation and can be large. Stage reviews and publications are delivered with [shared snapshot references](snapshot-storage.md) expanded to their inline pages. Supported record kinds are `task`, `incident`, `freeze` (page protection), `draft`, `retire-draft`, `review`, `publication`, `message`, `source`, `reorganization`, `maintenance`, `verdict`, `runner`, `failure`, `failure-settlement`, `host-repair`, `task-stop`, `ownership-recovery`, `availability-recovery`, `teaching-update`, `usage` and `failure-allocation`. Authentication and session records are not supported by this command. The interface is still private: excluding those record types does not make other evidence safe to share.

For a chronological route through a task's recorded events, use the event list and then the chosen event's numeric `seq`:

```sh
node src/recovery-inspection.ts events PRIVATE_DIR/instance.sqlite TASK_ID
node src/recovery-inspection.ts event PRIVATE_DIR/instance.sqlite TASK_ID SEQ
```

The list returns event metadata and a cursor; the second command delivers that event's full logical payload, reconstructing [shared model inputs](model-input-storage.md) and refusing incomplete references. A child has its own task ID and event history. No report reconstructs unrecorded provider or outside effects.

## Continue or end the work

Inspection supplies evidence, not clearance, reassignment, termination or current
writer authority. Native processing keeps its existing automatic provider-retry
and funding-pause behavior; restrictive incidents and ownership survive restart.
Do not infer recoverability from a copied database or historical runtime path.

| Inspection shows | Current supported disposition |
|---|---|
| `processingPause.next: "automatic_retry"` | [Automatic provider retry](provider-recovery.md) keeps the same task within its existing bounds. |
| Active availability incident, emergency marker or administrator-held session | Investigate the cause and retained effects. General native incident release and held-session continuation are not exposed. |
| `fault`, including initial context-admission refusal | Preserve evidence and the setting/cause named by the record. No native failure-settlement or repair command is exposed. |
| Active protection held by a terminal task | Preserve the stranded stage and child responsibilities; no native abandonment command is exposed. |
| A healthy paused ordinary root to end deliberately | [Reviewed native task stop](task-stop.md), only if its checks pass. |
| Naturally closed ordinary same-task handoff | The separate [exact held-snapshot restore](unit-restore.md) may preserve it within that operation's narrow eligibility; this is not conversation replay or general recovery. |

Existing failure/repair receipts retain their original meanings and audiences.
Retiring their old producing commands does not erase prior effects or authorize a
new reply, replacement task or clearance. Detailed engineering recovery requires
its own reviewed disposition; the inspection interface performs none.

## Cost and verification limits

Discovery uses record indexes and bounded results; it adds no timer, cache or background scan. Task inspection follows the selected task and its sessions. Held-message discovery also examines held messages to match session ownership. SQLite may visit or sort more rows than the returned limit. The selected task's assignment and originals are delivered in full; explicit evidence reads can consume memory proportional to their retained record. No command performs a whole-database integrity check.

`node --test test/recovery-inspection.test.ts` covers held restores, a concurrent write transaction, cursor continuation, ordinary and structural draft ownership, stranded protection, subprocess interruption after publication and the CLI. These deterministic and mock-worker checks establish inspection behavior, not live-provider recovery or a policy for replacing a lost worker.
