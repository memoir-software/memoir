# Dated memory review

A current list can become misleading after its deadlines pass. Scribes can publish
`#remind/YYYY-MM-DD` beside a passage and explain what needs another look. The host
then dispatches a report scribe, an internal writer assigned to investigate and
repair existing memory. It examines current pages and retained evidence.
A passed date never proves an event happened or a task remains incomplete.

This is implemented in the TypeScript development build. It creates no calendar
reminder, outside action or launch of the broader maintenance editor. It has no exact-day guarantee.
The optional host helper must be running, or restarted with the `reconcile()` calls shown below.

## What publication retains

`draft_write` adds an identity comment immediately after each new tag:

```markdown
Review this last-known preparation after its deadline.
Return the borrowed stands by 2026-10-06. #remind/2026-10-07<!-- memoir-review:dr_0123456789abcdef0123456789abcdef -->
```

This identifier is illustrative; use the real `datedTags` output from `draft_write` or full candidate
from `publication_review`. Scribes preserve the comment when rewriting or moving
the passage. A move removes and inserts it in one publication. Duplicate identities
and identities from another memoir are refused. Ordinary readers see the date tag
without the identity comment; scribes receive the stored representation. Identity
comments do not count toward prose-size limits.

Only published tags schedule work. The page changes and their schedule records
commit atomically. Each scheduled review has a record of its page revision, tag offset and task.
Pending records follow edits and moves; an assigned task keeps its original
snapshot while the worker tool `dated_review` reports the tag's current location separately.
Human-readable purpose stays in the page, with its full history. Code does not
certify that a writer kept the same meaning beside an identifier.

Removing a tag marks pending work withdrawn and retains its record. Publication
review warns about every removed identity. Dropping an identity and adding a new
plain tag creates a separate schedule, so the writer must check these warnings.
Removing or rescheduling an assigned tag never cancels its task. Changing the date
creates another record, which waits for the previous assigned review to end.
An unchanged date/identity stays consumed after success, inability, failure or stop.
There is no automatic retry or recurring daily review. A withdrawn identity cannot
be reused; a deliberately new plain tag receives a new identity.

Active tags use real dates in four-digit `YYYY-MM-DD` form. Common punctuation can
follow them. Ordinary backtick/tilde fences, inline code, indented code,
HTML comments, blockquoted lines and footnote source-definition lines (`[^note]: s_...`) are treated as examples, not schedules.
This scanner is a small documented syntax, not a complete CommonMark interpreter.
Nested list items and their prose continuations remain eligible. Examples in the shipped worker instructions never enroll maintenance. Earlier stored pages are not
scanned automatically; this build schedules tags through subsequent scribe publication.

## Host inspection and dispatch

The following calls are private host methods on an existing `Engine`, not worker
tools or ordinary account administration. Use the selected editable memory's ID;
The `memoir`, `editor` and `guidance` IDs returned by `Engine.found` identify
ordinary pages, private editor memory and local report guidance respectively.
Each has its own queue; all three draw on the ordinary memoir's budget. Select
each memory you want this host to service explicitly.

Supply a unique operation key for each intended dispatch; retain that key when
retrying a lost acknowledgment so it returns the same task.

```ts
const next = engine.tasks.datedReviewStatus(memoirId);
// Earliest pending review with no assigned predecessor, including future dates.
// Returns {review, date, notBefore}, or {review: null} if none is eligible.
// notBefore is its midnight-UTC timestamp; null does not mean all work finished.
const result = engine.tasks.launchDatedReview(memoirId, operationKey);
// {task, status: 'pending'}, or {task: null, status: 'not_due'}.
```

Task creation checks the shared memoir budget and claims one due record in the same transaction. It creates no task allocation. Each later model call reserves funds and records its actual usage. Reusing a successful operation key returns that task; use a new key for distinct work. Concurrent connections cannot assign the same due record twice.

Eligibility begins at midnight UTC on the date. This explicit first-build convention
is separate from the host's local timezone. Due records are ordered by date then ID.
The deadline lookup uses an index over pending records, without loading page bodies
or retained history. Claimed predecessors may make it visit several pending entries.
A publication examines the changed and retired page bodies and their tag records;
it adds no periodic whole-memory scan. Existing publication validation still has
broader graph costs.

A task uses the report role, its normal local guidance and additional immutable
[dated-review preparation](../instructions/dated-review.md), identified as `sys_dated-review`. It has no original message and no editor-outcome
obligation. The `dated_review` worker tool returns only assigned/current metadata,
without satisfying any page-reading prerequisite. Normal page/history reads enforce their respective preparation
and permissions. For example, if a page requires connected memory whose access was withdrawn,
its body remains blocked. The scribe can record a no-change inability result. A no-change finish does not validate or certify the old graph.

## Run one review at a time

This composition assumes an `engine`, a selected `memoirId`, loaded runtime
`config`, resolved `connections`, previously authorized runner `limits`, and an explicitly funded memoir budget. The configured-runner setup is
described in the [foundation README](implementation.md). Import the helpers from `src/`
when writing a driver in `tools/`:

```ts
import {Dispatcher} from '../src/dispatcher.ts';
import {runConfiguredWorker} from '../src/configured-runner.ts';

const dispatcher = new Dispatcher(engine, {memoirs: [memoirId], ordinary: [],
  capacity: 8,
  run: (task, resumeRun) => runConfiguredWorker(engine, task, config, connections,
    {...limits, ...(resumeRun ? {resumeRun} : {})}),
  onError: (id, error) => console.error('Processing failed', id, error)});
await dispatcher.reconcile();
```

The callback promise spans one worker invocation. The host owns model capacity and
actual provider selection. The dispatcher executes one dated review at a time per
memory, beside the memory's other work; it supplies no distributed process
fencing. A faulted review task is unfinished and holds later reviews of that
memory. A terminal failed task has already been settled and is not retried. To
investigate and settle a confirmed execution failure, follow
[host failure recovery](failure-recovery.md).

The dispatcher subscribes to local publication/task hints and resource changes. It
uses one timer for the earliest future deadline, dated reviews included, capped at
the JavaScript timer maximum for far-future dates. With no deadline it has no
timer; overdue unfunded work waits for a funding notification instead of polling.
Local `Engine.fund` and `setResource` calls emit resource notifications; after
another process changes funding, call `reconcile()` explicitly. Missed hints are
safe when the host calls `reconcile()` at startup and after other processes
write. It also resumes already paused intact contexts. It replays no uncertain
effects and retries no terminal task.

`idle()` waits for currently dispatched work, not future dates. `dispose()` removes
subscriptions and the timer without stopping an active worker. For a normal
shutdown, call `dispose()`, await `idle()` so active callbacks have returned, then
close the engine. A callback that remains active needs the existing controlled
stop/recovery procedure; disposal alone does not confirm cessation. Native
[exact held-snapshot restore](unit-restore.md) preserves a healthy, settled unit
at the same placement under its surviving current host catalog. It does not
restore unfinished handoffs or accept routine database copies. Historical
complete-instance restoration remains covered by the legacy lifecycle test;
that coverage does not establish native restoration of unsettled work.

## Verify the boundary

From the repository root, run `node --test test/dated-review.test.ts` for deterministic lifecycle,
publication, permissions, deadline and restart checks. The following drill is
a programmed exercise of released tools, with fictional data and no inference:

```sh
node tools/dated-review-drill.ts checks/dated-review-unique
```

Its parent directory must exist and the output directory must be new. It preserves the fictional source,
exact tool outputs, code and worker-instruction snapshot. It uses a native unit,
reopens an unfinished dated-review task in place, finishes that task, then captures
and restores an exact post-hold snapshot at the same directory and generation.
It keeps the current host catalog, checks admission refusal while held, and
compares the restored page, review and tags. Routine-copy recovery and installed
service recovery are not exercised.

These checks are programmed execution, not model judgment or a deployed service.
That scripted round did not verify a real worker's evidence interpretation.
The later dated-care rehearsal tests actual public
processing and fresh native use, with its fixture and remaining limits explicit. No migration of existing personal memory is performed.
