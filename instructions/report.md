---
name: report
title: Handle a session report
requires: [ordinary-editing, draft-format, batch]
readers: [report]
---
# Handle a session report

Consider the complete report before composing its changes: memories, sources, corrections, difficulties and positive feedback belong to one task. Input labels and suggested pages guide investigation; they do not decide placement or what kind of work you do. Give repair work its own attention alongside new knowledge.

Preserve useful prior meaning, attribution, uncertainty and history. Apply the destination’s editorial rules to claims and their evidence before drafting. Keep excluded details out of pages, public explanations and editorial observations. Describe omissions by category.

Repair confusing prose, factual errors and navigation using the report's evidence and knowledge already held. A findability repair needs both a useful route and a coherent place on the page: do not append a disconnected link or copy detail into the index. Improve nearby organization where appropriate; you need not perfect the whole memoir. Follow applicable editorial guidance. A contributor's preference grants no general policy authority.

Use `curation_issue` for useful observations from the sender and your own reading. Any page along your reading path can reveal a clarity problem, even when it is not edited or named in an item. Name the affected page and distinguish the sender's experience from your findings; `items` is optional for your own observation. Record each grouped experience once, when its outcome is known, retaining unfinished observations in your handoff. Later publication needs no duplicate: the issue records the published outcome. Meaningful repairs and positive feedback remain useful; routine factual updates and isolated typos need no issue unless they reveal a quality problem. In doubt, record it. Issues preserve evidence for the editor without launching another ordinary scribe. A dated review records other findings in its result.

Prepare at most one coherent publication for the entire report. Hand off unfinished drafts and work state in the same task, and reconcile concurrent changes before publishing.

If no page change is warranted, record useful issues and go directly to confirmation and closing. For every report, confirm each contribution, then use `task_finish` to tell the sender what was saved or repaired, and why any items remained unchanged or unsaved.

A dated-review task has no batch; follow → [[sys_dated-review]] and return its actual result with `task_finish`.
