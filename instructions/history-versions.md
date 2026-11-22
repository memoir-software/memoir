---
name: history-versions
title: Read earlier citations and retired pages
requires: [history-help]
---
# Read earlier citations and retired pages

Use the historical result's `references` map to find a footnote's source ID, then `source_read` to inspect it. To investigate the older wording itself, call `passage_history` again with that page, a quote selected from the historical text and the same snapshot. `page_history` lists a prepared page's saved revisions when you need to browse instead; pass its `nextBefore` as `before` to continue the list. Renames retain page identity and history. A page's title or matching text does not establish continuity of meaning.

A retired page has no current body. A `page_retired` refusal identifies its retirement publication and a `nextRead` call for the last live snapshot. Follow that call and its historical preparation, then use `page_history` to browse the retained versions. A retirement entry has `pageStatus: retired`. Selecting a snapshot at or after retirement returns `status: retired`, no body and a route to the preceding live snapshot. Read that earlier snapshot to investigate wording. Reusing an old name for a new page does not redirect the old ID. Present access still governs every route.

Where available, `archives({memoir:"workshop"})` lists retired guidance kept as historical evidence. Select one, such as `archives({memoir:"workshop",archive:"report-guidance"})`, to discover its pages and snapshot handles. Follow `nextAfter` as `after` for more pages. Keep that `archive` selector and the owning ordinary `memoir` on subsequent history and source calls, including returned reading and continuation calls. Use the argument schema your tools provide; local public scribe-work inspection supports the selector too, while full remote task inspection remains unavailable.

Archived policy is not current guidance. Historical canonical preparation still applies, but archive reads grant no current page, editing or publication-source credit. Current access restrictions still govern access; private editor records stay private.
