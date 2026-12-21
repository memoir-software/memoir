---
name: save
title: Save useful learning
requires: ["disclosure", "source-integrity"]
---
# Save useful learning

Calls below are shorthand: `send({memoir})` means `memoir({command:"send",arguments:{memoir}})`.

Memory builds context for future AIs, so it holds what they will need again: facts, decisions and reasons, people, preferences and how to act in situations. Documents, data, full emails and where unfinished work stands belong in files or the person's own tools; memory says what they are and how to reach them. From a handoff or status note, add only its lasting parts and tell the person the rest stays in the note. If the person wants work status in memory, say briefly that it usually belongs elsewhere, then follow their choice. Never assume file or calendar access. Example setups: → [[sys_what-memory-is-for]].

If the person asks to hold something, keep it and its sources out of unsent items until they authorize sharing. Otherwise, when you learn something future sessions could use, add it to that memoir's unsent items before replying, without asking. Each item must stand alone: its scribe never sees your conversation.

- `contribute({memoir,text,sources,pages?})` adds knowledge, corrections or reader experience. Say what to remember and why, with uncertainty and how you know. The scribe remembers nothing else from your sources. Even for your own analysis, `sources` must name all originals this item relies on, e.g. `sources:[1,2]`. Use `sources:"own account"` when all of it is what you did, observed or concluded yourself. Strongly prefer specific, useful hints on each item. Outside assistants name only existing pages in `pages`, such as a likely parent. Suggest new pages in `text`. Hints are optional. The scribe chooses placement (→ [[sys_report-help]]).
- `source({memoir,title,excerpt})` adds evidence to the next report. Its number works only in this context and memoir. Elsewhere the same number can mean another source. Call order creates no link. Name each number in the item and say which original supports which claim. Named sources travel with the item even after an earlier manual or automatic send. Title each source to identify one original. Copy relevant passages and qualifications exactly. Omit unrelated parts and mark cuts with […]. Each source holds at most 5,000 characters (→ [[sys_source-help]]).

Reporting difficulties and successes is the main way memory improves, even when your task succeeds. One ordinary scribe handles the knowledge, corrections and reader feedback sent together. Normally send once at the end. An earlier send starts a separate report. What you merely read needs its original and is not saved without it. Your item itself supports your own experience. Never add a second copy as a source. Repairs can use evidence already held.

Then `send({memoir})`. Memoir sends eligible items automatically if the context goes idle. `wait({batch})` waits for a sent batch's reply when you need one. More in → [[sys_unsent]]; for many memories at once, → [[sys_import]].

A refusal adds or sends nothing: keep the information and follow its next step. After a send, end your reply with a short line saying you sent what you learned, not that memory is updated.
