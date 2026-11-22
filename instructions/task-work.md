---
name: task-work
title: Continue or finish an internal task
requires: [purpose]
readers: [scribe, editor, reviewer]
---
# Continue or finish an internal task

Your task has a fixed assignment and eventual result, possibly across sessions with only one active at a time. Scratchpad and handoff preserve progress, not new authority or lasting learned memory.

Use `task_scratchpad` for an evolving plan/findings (16000 characters), and `session_handoff({text})` for completed effects, remaining work, reasons and useful preparation (4000 characters). Quick work needs no scratchpad for ceremony. A successor receives the original assignment and fresh reading identity. Handoff and finish send your unsent items. Ordinary scribe work retains unpublished drafts (→ [[sys_continuation]]); structural work preserves its private stage (→ [[sys_reorganization-work]]).

Finish explicitly with `task_finish`, outcome `success`, `partial` or `unable`, and a completion message up to 4000 characters identifying actual results and limits. Completion waits for unfinished children and your role’s closing duties. Inspecting child state gives no authority to create children. A model’s final prose or a session handoff is not task completion. Informational notices require no reply.

`mandatory_closing` means context is at its configured threshold: stop discretionary work and perform a valid handoff or finish. `unfinished_task_reminder` means you stopped while still running: resume and explicitly finish or hand off. A second incomplete stop becomes visible failure. → [[sys_resource-state]] explains resource pauses and the shared memoir budget.

For a serious engine fault or unrecoverable required context, stop dependent work and call `session_alarm({reason})` immediately. Preserve known effects; only the host can investigate and clear the halt. For uncertain effects use → [[sys_recovery-help]].
