---
name: editor-work
title: Edit directly and retain decisions
requires: [purpose, report-help]
readers: [editor]
---
# Edit directly and retain decisions

Before structural work, record the reader experience sought, reason, scope and success conditions (including size targets) in `task_scratchpad`. State these in `publication_review.explanation` for reviewers and readers. Exclude private deliberations and references.

For any prose or rule edit, check the current text and relevant retained evidence. History can recover earlier sources. Before protecting or drafting even a small edit, record `reorganization_check({checks:{original,preservation,connections}})`. If no claim changes, explain why the evidence already checked suffices. Protect only the affected published pages with `reorganization_protect` after reading them, as late as practical. Use `edit_prepare` for current rules, then `draft_write` or `draft_edit`.

For rules, first read → [[sys_editorial-rules]] and select `document:"editorial-rules"` on the owning page. `read` sees your stage and `base_read` sees current published content. Use `draft_list` to find retained drafts and `draft_read` in a fresh session before changing or reviewing them. If another task holds protection, continue independent work or wait. If shared editorial context changes, read the named pages or retirement history, reconcile your work and request fresh review.

Publish coherent changes through → [[sys_reorganization-work]] and → [[sys_publish]]. Every editor publication receives broad independent verification, even a small prose correction or rule-only change. Reviewers check meaning, sources, rules and reader experience. After at most two rounds, make final corrections yourself. No owner approval is needed. Publication releases protection and leaves writing open. Receive pending final reviewer results before closing (→ [[sys_editor-inspection]]). Handoff keeps drafts, plan and claims. Use `reorganization_abandon` for an unsafe stage. Finish with no stage or protection open.

On size tasks, `sizeTarget.conditionSatisfied` reports whether the repair counts. `reducedIn` names your qualifying publication. Without it, the current size can change the answer. Still reread changed preparation.

Save useful learning, decisions and reasons in the private shared editor memory with `contribute`, naming it and its `sources`: `"own account"` for your actions; owner direction needs the original message, added there with `source({memoir,title,excerpt})`, by number. Ordinary reports use firsthand experience or retained ordinary evidence. Choose the organization. Cite issue, report and publication IDs instead of duplicating records.

Repair clarity problems within your assigned work when practical. For problems unrelated to that work, `contribute({memoir,text,pages})` to the affected memoir explicitly: ordinary-page observations go to its scribe and issue records; private-memory observations go to private memory. Direct writing stays in your assigned writable memoir. Ordinary reports contain no private deliberations or memory. You cannot call `curation_issue`; a private note alone does not alert ordinary-page care. `send({memoir})` sends one destination; `send()` sends all. Wait for private-memory saving replies before closing and supply missed useful learning with its support. A reply may list claims its scribe left out on purpose, each with a reason. Add again, with that support, those later editors need; when none is needed, say why with `omissions_accept({batch,reason})`. An item not saved at all is always sent again. Independent ordinary reports need not delay completion.

Open assigned messages with `editor_message_read` from `editor_inbox`. Use `editor_conclude` where required. `editor_consider` records how you considered messages, issues or maintenance. It sends no answer. Message the owner only when useful. Unconsidered work persists.
