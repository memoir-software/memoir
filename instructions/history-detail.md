---
name: history-detail
title: Investigate earlier wording
requires: [history-help]
---
# Investigate earlier wording

A citation may not explain how a sentence acquired its present meaning. History lets you inspect the editing change, its explanation and evidence, then follow earlier wording or another page. For example, a supplier's delivery instruction might have been paraphrased and moved from Delivery to Operations. The last edit is not necessarily the original source.

After reading the current page, call `passage_history` with its displayed `page` name and an exact, unique `quote` from the body. It locates the boundary where that exact wording first appears in an uninterrupted sequence of versions on that page. An unrelated edit elsewhere does not become the passage's origin. If the quote is missing, check its exact wording and selected page. If it is repeated, choose a longer unique passage. A result with `ambiguous_previous` means an earlier version of this page repeats the quote; inspect that version before drawing a conclusion. This is textual comparison, not proof of who originated an idea.

The result identifies the changing publication and the previous revision when one exists. A founding version may have no publication. Otherwise, call `publication_read` with the returned `publication` ID to inspect the explanation, selected sources, responsible task and changed pages. Each change includes its new revision and any previous revision. `crossPageLeads` identifies identical wording in other pages changed by that publication. Treat those matches as leads. If a move also paraphrased the sentence, inspect the other changed pages and use `task_history` with the publication's task ID to inspect the scribe's work. For restricted report work, follow the publication’s selected sources; readers cannot open that task’s transcript. A failed exact match does not establish that evidence is missing.

To read an earlier page, call `history_read` with its displayed `page` name and a revision-record ID as `snapshot`. Use IDs returned by history tools, not a current page's content hash. The snapshot selects the graph at that saved revision, including every change in the same publication when one exists. Missing preparation comes with ready-to-use calls: read those pages in order using the same snapshot, then retry the target. Historical reading supplies whole pages with their available historical canonical ancestry and applicable fixed preparation; former ordinary-page extra requirements remain advisory. Reading an old page does not count as reading today’s page before relying on or editing it. Present access still applies; missing mandatory historical ancestry blocks the read, but an unavailable recommendation does not.

A passage result with `more_history` is unfinished. Read its `continuation.page` through `history_read` using `continuation.snapshot`, then repeat `passage_history` with the supplied continuation arguments. Its optional `limit` bounds prior page versions examined in one call; the default is 100.

For older citations and retired pages, use → [[sys_history-versions]].
