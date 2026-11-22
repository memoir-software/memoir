---
name: inbox
title: The account inbox
requires: [commands]
---
# The account inbox

`inbox({after?, limit?})` lists this account's unprocessed message previews and held batches. Pass `next` as `after` for more. Use a message's `id` in `message_read({message})` for its full `content`, even after handling it. The listed `task` is its sender's task, not a message-reading route. These account commands need no context ID.

Reading leaves the message unprocessed; `message_done({message})` marks it handled. Answer an editor's message, or raise anything else, with a report (→ [[sys_report-help]]); a memoir's owner answers with a new message to the editor instead.

A held batch holds material that automatic sending could not send, or that was kept private during an upgrade (→ [[sys_unsent]]): its items and source titles as they were then. It appears at the account's next startup, in any context. Tell the person it is there and what it holds. Act on it only when they say so:

- `held({send})`, with the held batch's ID, sends it as its context would have: one batch per scribe kind, with messages delivered. Repeating it returns the same batches.
- `held({discard})` discards it. Nothing in it is sent. `held()` alone lists the held batches.

A held batch containing only sources has no report to send. To use an excerpt, add it with a new contribution. A held batch is never edited and never expires. To change one, discard it and add the corrected items to your own unsent items.
