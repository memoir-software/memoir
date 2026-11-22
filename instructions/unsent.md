---
name: unsent
title: Use your unsent items
requires: [save]
---
# Use your unsent items

Unsent items belong to one context and one memoir; a new context starts with none. After 30 minutes without a Memoir call, or the configured idle time, Memoir sends eligible items. Your next call reports the result once. Refused items stay in your account’s inbox as a held batch with the reason (→ [[sys_inbox]]).

Only change the idle time at the person’s request. The owner sets the memoir default with `idle_time({minutes})`. Any account can set its own with `scope:"account"`, or use `minutes:"default"` there to follow the memoir again.

`contribute` returns the item's number, `source` the source's. `pages` takes page names; a connected memoir's as `[[memoir-name:page-name]]`. They are suggestions, not edit addresses; a page the recipient cannot find is refused with the reason. `unsent()` lists what is unsent, and `unsent({remove:{item}})` or `unsent({remove:{source}})` removes one entry. Deletion is the only edit: delete a wrong item and add it again.

`send()` sends everything: memories and reader feedback form one session-report batch, answered by one ordinary scribe. A send means accepted, not saved. Put logically dependent knowledge in one item; independent items need no combining. When a later item needs an earlier change to exist, send it only after reading the earlier batch's reply and checking the relevant current pages with their preparation. Imports and helper teams use this same discipline.

`wait({batch})` holds until the reply, a pause or needed attention, and starts no other writer. The reply confirms each item, where it was saved or why not, and lists claims left unsaved for lack of support. Each result says what its `progress` means; tell the person only what it establishes. `updates` gives timed points to relay when waiting takes long. `sent({after?})` lists this account's sent batches, newest first.
