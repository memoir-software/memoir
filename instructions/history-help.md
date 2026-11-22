---
name: history-help
title: Follow a claim through history
requires: ["evidence-help"]
---
# Follow a claim through history

Current wording may have moved from another page or survived several unrelated edits. Inspect the relevant page history and publication explanation, then follow earlier versions and moves until reaching underlying evidence. The latest editor need not be the claim's source.

Internal `passage_history({page,quote})` uses exact unique wording to locate a text boundary; `publication_read({publication})` shows the change and evidence. Cross-page matches are leads, not proven origins. `history_read({page,snapshot})` uses a revision ID and its historical canonical and applicable fixed preparation; follow missing pages using that snapshot. Former ordinary-page extra requirements are advisory. An unavailable recommendation does not block the historical page; never substitute today’s foreign body for an unavailable old version. Current access still applies, and historical reading gives no current-page credit. External callers use the corresponding connection help.

For a retired request reference, follow the returned `referenceStatus.nextRead`; inspect its captured reference snapshot if intervening changes matter. Then read current destinations to choose placement. A retired identity is not redirected or writable. Limited history/search cannot prove an event never happened or manufacture an unsupported origin.
