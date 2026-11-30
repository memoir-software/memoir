---
name: save
title: Save useful learning
requires: ["disclosure", "source-integrity"]
---
# Save useful learning

Calls below are shorthand: `send({memoir})` means `memoir({command:"send",arguments:{memoir}})`.

Memory builds context for future AIs, so it holds what they will need again: facts, decisions and reasons, people, preferences and how to act in situations. Documents, data, full emails and where unfinished work stands belong in files or the person's own tools; memory says what they are and how to reach them. From a handoff or status note, add only its lasting parts and tell the person the rest stays in the note. If the person wants work status in memory, say briefly that it usually belongs elsewhere, then follow their choice. Never assume file or calendar access. Example setups: → [[sys_what-memory-is-for]].

If the person asks to hold something, keep it and its sources out of unsent items until they authorize sharing. Otherwise, when you learn something future sessions could use, add it to that memoir's unsent items before replying, without asking. Each item must stand alone: its scribe never sees your conversation.

- `contribute({memoir,text,sources,pages?})` adds knowledge, corrections or reader experience. Say what to remember and why, with uncertainty and how you know; the scribe remembers nothing else from your sources. `sources` is required and says what the item rests on: the numbers of the originals it relies on, such as `sources:[1,2]`, or `sources:"own account"` when all of it is what you did, observed or concluded yourself. Strongly prefer useful page hints on each item: name specific relevant pages, or a likely parent for new knowledge. Hints are optional; the scribe chooses placement (→ [[sys_report-help]]).
- `source({memoir,title,excerpt})` adds evidence to this memoir’s next report and returns its number. Call order does not attach it to an item: the item names the number, and says which original supports which claim. A named source travels with its item even if an earlier send, yours or an automatic one, already took it. Include all relevant original content and qualifications, omitting unrelated parts. Join exact passages from one original with […] without changing their meaning. Each source holds at most 5,000 characters; its title identifies the original (→ [[sys_source-help]]).

Reporting difficulties and successes is the main way memory improves over time, even when your task succeeds. Memories, corrections and reader feedback sent together form one session report for one ordinary scribe. Normally send once at the end; an earlier send starts a separate report. What you merely read needs its original and is not saved without it: include exact excerpts. What you did, observed or concluded yourself needs none: the item is its own evidence, and no copy of your account is wanted as a source. Repairs can use evidence already held.

Then `send({memoir})`. Memoir sends eligible items automatically if the context goes idle. `wait({batch})` waits for a sent batch's reply when you need one. More in → [[sys_unsent]]; for many memories at once, → [[sys_import]].

A refusal adds or sends nothing: keep the information and follow its next step. After a send, end your reply with a short line saying you sent what you learned, not that memory is updated.
