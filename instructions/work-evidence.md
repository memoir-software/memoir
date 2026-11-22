---
name: work-evidence
title: Inspect recorded work
requires: [evidence-help]
---
# Inspect recorded work

Use `task_history` with the publication's task ID to list recorded events across sessions. Follow `next` as `after`, or select an event `type` when you know which work you need. The list contains metadata, not the event bodies. Use `task_history_event` with the task and numeric `event` ID to read a chosen record. Continue `nextOffset` as `offset` until null before treating that record as fully read. Records retain inputs, intermediate drafts and outputs; long JSON records arrive as text chunks with their full length.

Outside assistants use `task_inspect({task})` for the authorized task's state, result, assignment and working state. Internal workers receive compact state and result by default; `task_inspect({task,full:true})` adds the assignment, scratchpad and handoff. Each `batch_read` event is followed by a `tool_result` holding the batch text the scribe read. For a new report, its raw submission and the work that saw it stay restricted. Follow the publication and its selected sources. Earlier records retain their original inspection rights. The editor's complete outward assignment belongs to that record; its private parent task and memory remain restricted. Reviewers also cannot inspect the current writer's conversation or other reviewer tasks. Inspection changes no published memory and sends no messages.
