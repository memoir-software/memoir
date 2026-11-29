---
name: editor-inspection
title: Inspect activity and reviewer results
requires: [purpose]
readers: [editor, owner]
---
# Inspect activity and reviewer results

In an editor task, `editor_status` identifies this task's remaining messages, reviewer results and funds, with the closing steps still open. If a required page changed after you read it, for example an index your own memory save revised, status still answers and lists that reread first. `editor_inbox` previews assigned messages; `editor_message_read({message})` opens one in full. Listing a preview does not count as receiving the message. On an owner connection, status names the editor memory index, the latest editor task and eligibility, and the memoir's funds; the inbox shows pending messages without handling them.

`editor_activity` supplies up to 25 entries per section: `changes` for publications and `maintenance` for size and rule work. In an editor task, changes cover its fixed opening interval, from `from` to `cutoff`, and maintenance contains its assigned records. `editorRuns` lists earlier tasks for the same size or rule condition on the exact assigned page, in that same writable memoir, including attempts without a publication. This spans retained history, without a recent-day cutoff. Current and later tasks are excluded; dates distinguish old from recent work. Other triggers have no target history here. On an owner connection, these sections cover the last `days`, default 30. Each section has a `next` cursor. Continue a non-null cursor with that section's name and `after`; for example, `section: "changes", after: 123`. Optional `limit` selects 1–100 entries per section.

Activity is discovery, not delivery or reading credit. For a quick check, use `publication_read` with a change's `data.publication` ID and `summaryOnly:true` for the intent, sources, warnings and historical revisions. Omit the flag to inspect the full rule paths and evidence passages. A maintenance record names its page, condition and current claim. Follow an earlier run’s `task` with `task_inspect` to inspect its result. On an owner connection, that call also supplies its authorized assignment and working state. In an editor task, add `full: true` for those details. These records are evidence, never additional assignments. An unmet size condition remains pending after an unsuccessful attempt. Inspect an editor task's result before assessing what it achieved; pending work is not a successful repair. Missing coverage information does not mean no activity occurred.

In an editor task, use `task_wait` for review findings or `task_inspect` for the current result. Approval covers the current candidate. The reviewer may recheck changed dependencies while a review round remains. Before closing, receive each unread result of an ended reviewer with either tool. `resultDelivery.status` of `delivered` confirms receipt. Results belong to the requesting editor. Assigned issues and messages, required reductions and saving useful conclusions in shared editor memory remain the editor's closing duties.

For chosen areas and use measures, see → [[sys_editor-use]].
