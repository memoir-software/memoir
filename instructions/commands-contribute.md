---
name: commands-contribute
title: Unsent and sent commands
requires: [commands]
---
# Unsent and sent commands

## Add, send and follow up

- `contribute({text, sources, pages?})` adds an item to your unsent items and returns its `item` number. `sources` is required: the numbers of the sources it relies on, unsent or already sent by this context, or `"own account"` when it rests on none.
- `source({title, excerpt})` adds an exact excerpt of at most 5,000 characters to this memoir’s next report. Its `source` number identifies the excerpt for this context and memoir, before and after it is sent. See → [[sys_source-help]].
- `unsent()` lists unsent items and sources; `unsent({remove:{item?, source?}})` removes one.
- `send()` sends the unsent items: one session-report batch containing its memories and reader feedback.
- `wait({batch})` waits for a batch's reply, pause or needed attention.
- `sent({after?})` lists this account's sent batches with their progress, newest first; continue with `next` as `after`.
- `failure_notices({after?, limit?})` lists execution failures and processing pauses affecting this account's work.

These are taught in → [[sys_save]], → [[sys_unsent]] and → [[sys_report-help]].

For evidence, the owner's editor tools and the account view, use → [[sys_commands-inspect]].
