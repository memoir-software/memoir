# Inspect failure and settlement records

The old shared-instance failure preview/settle CLI and failure-reply
reconciliation wrapper are retired. The candidate's native operator interface
supports [inspection and reviewed task stop](local-recovery.md) and [specific interrupted-stream settlement](local-recovery.md#settle-a-report-after-an-interrupted-subscription-stream). General failure settlement and structural repair remain unavailable.

Inspect what actually happened through [recovery inspection](recovery-inspection.md).
A publication, reply, retained draft and task completion are separate effects.
A task can have saved a page before losing its execution context. Preserve those
distinctions, the unanswered originals, child responsibilities, usage and private
cause evidence. Elapsed time or an uncertain response does not establish failure
or permit replacing the task.

Known temporary provider retries and funding-only pauses keep their normal
same-task behavior. Administrator-held sessions, unknown usage, faults and
stranded protections require investigation; they do not gain a continuation route
from a copied database or old receipt. Establish cessation and prevent new
launches before any separately authorized recovery work.

The read-only `previewFailure` library and engine domain settlement routines
remain source components. Their scripted tests check effects, attribution,
responsibilities, stale review, ownership and notice privacy; they do not expose
a supported native settlement command or establish installed recovery acceptance.

Existing `failure`, `failure-settlement`, `failure-reply-settlement` and related
records remain evidence with their original IDs, attribution and audiences.
Private cause text stays off ordinary account exports and notices. Existing
system failure answers are distinct from an AI's successful completion and from
a deliberate stop; retiring an old producer does not erase or recreate answers.

## For host developers integrating account notices

Account-authenticated `failureNotices` remains a bounded durable observation with
a cursor. It reports the selected account's actionable task state using safe
cause/count fields. Same-process `engine.onWorkChange(callback)` is a hint to
refresh that view; durable notices remain the source after restart or a change
from another process. This supplies no polling service, human acknowledgment or
administrative recovery authority.
