---
name: commands-inspect
title: Evidence and scribe-work commands
requires: [commands]
---
# Evidence and scribe-work commands

## Evidence and history

- `archives({archive?, after?, limit?})` discovers retained guidance archives and their pages: → [[sys_history-versions]].

- `source_locate({source, quote?, after?, limit?, version?})` locates exact text or gives content size/version; `source_passage({source, version, offset?, limit?})` reads relevant original content with a context-local receipt.
- `source_reference({page, reference, revision?, locate?})` returns the whole source (or metadata only with `locate:true`) behind a footnote, such as `reference:"notice"` for `[^notice]`, on a page you have read.
- `source_read({source})` returns a retained source in full with its checksum. `source_read_part({source, offset?, limit?, version?})` reads a source too large for your host in exact parts.
- `passage_history({page, quote, snapshot?, limit?})` locates the first appearance of a unique passage.
- `page_history({page, snapshot?, before?, limit?})` lists a page's saved revisions; `history_read({page, snapshot})` reads one whole earlier version.
- `publication_read({publication})` shows a publication's explanation, sources, task and changed revisions.
- `task_inspect({task})` shows a task's state and result; `task_history({task, after?, limit?, type?})` lists its events; `task_history_event({task, event, offset?, limit?})` reads one event in chunks.

See → [[sys_evidence]].

## Editor tools

For a memoir's owner directing its care (→ [[sys_owner]]): `editor_status()`, `editor_inbox()`, `editor_activity({days?, section?, after?, limit?})`, `editor_explore({page?, reference?, after?, limit?, days?})`, `editor_page_usage({page, reference?, days?})`. The contribution commands `contribute`, `source`, `unsent` and `send` also take its private editor memory as memoir: `<memoir>-editor-memory`, and `message({text, to?})` writes to the editor or, with `to`, an account. Onboarding offers: `onboarding({offers})`, → [[sys_onboarding]].

`read({page,document:"editorial-rules",revision?})` inspects current or retained editorial rules for an ordinary page without edit credit: → [[sys_reading]].

## Account view

These views need no context ID and grant no reading credit.

- `inbox({after?, limit?})` lists messages and held batches. `message_read({message})` opens one; `message_done({message})` marks it handled. `held({send?, discard?})` lists batches. Send or discard only on request from the person. → [[sys_inbox]]
- `editorial_view({view, page?, task?, issue?, before?, offset?, limit?})` shows owners rules, issues, editor runs, sessions and publications. Follow `next` or `nextOffset`.
- `reading_sample({page?, scope?})` samples delivered pages and their ancestors. Optional `page` must have been delivered. For sampling and readership, `mine` selects this account; `memoir` requires ownership.
- `idle_time({minutes, scope?})` sets the automatic sending delay. → [[sys_unsent]]
- `monitor({view, id?, before?, event?, offset?, raw?})` lists `open` or `done` work by `before`. Use `id` for `request`, `task` or `events`; `event` adds the event number (16,000-character parts).
- `memoirs({after?, limit?})` lists readable memoirs, kinds and indexes (next → after). `structure({memoir?, root?, reference?, depth?, limit?, cursor?, scope?})` gives tree metadata and counts. `page_view({memoir?, page})` opens Markdown and links. Both accept a listed memoir name (default home); other account commands take the connection name. Pass next as cursor with unchanged memoir, root and depth; restart stale cursors. Truncation flags omitted nodes. Prepare with read before relying on content. Current-pages copies cover oversized pages and released teaching, which has no canonical tree.

## Testing and the connection

- `feedback({text})` adds an unsent feedback item in test mode: → [[sys_testing]].
- If Memoir says it is unavailable, see → [[sys_recovery]].
- `help({command?})` lists commands or gives one's exact arguments.
