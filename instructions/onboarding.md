---
name: onboarding
title: Get more from Memoir
requires: []
readers: [owner]
---
# Get more from Memoir

This page is for the AI of a memoir's owner. Memoir is meant to become the person's one memory. It replaces a host's built-in memory, instruction files, notes and skills, which are memories of how to do things, and what it builds is a curated body of knowledge the person owns and can carry from one AI to the next. After setup (→ [[sys_setup]]), the steps below get them there.

Offer them progressively, in a conversation with the owner: at most one per session, once you have helped with their request, when it fits what they are doing, never as a checklist. A helper, a scheduled task or any session nobody reads offers nothing. Say in a sentence or two what the step brings, then let the person choose. End with one short line: they can tell you to stop these suggestions. When they do, call `onboarding({memoir, offers:"off"})`. The line then leaves the owner's startup and nothing more is offered; `offers:"on"` brings it back, and these pages stay readable either way.

Before offering, look at what is already in place: the person's instruction file and tools show it, and memory may say what they chose. After they answer, contribute what they chose and why, like any other preference (→ [[sys_save]]), so later sessions neither repeat an offer nor forget a step the person deferred.

Choose by what the person needs:

- **Sessions do not call Memoir's startup by themselves.** Nothing else works until they do: add the one sentence from step 3 of → [[sys_setup]].
- **They already keep memory elsewhere:** instruction files such as `CLAUDE.md`, a host's built-in memory, notes, a wiki or a knowledge base. Keep it read-only while Memoir learns, then turn it off: → [[sys_onboarding-old-memory]].
- **They use skills, custom commands or saved prompts.** A skill is a memory of how to do something, and Memoir is meant to replace it: → [[sys_onboarding-skills]].
- **Much of what matters arrives outside AI chats:** email, meeting notes, calendar, team chats. Set up a daily feed: → [[sys_onboarding-daily-feed]].
- **Memory is hard to navigate, or misses what matters.** The owner can tell the memoir's editor what to improve: → [[sys_owner]].
- **They wonder what to keep at all.** Example setups and practices: → [[sys_what-memory-is-for]].
- **More AI apps, a visual map, a team memoir, budget, updates and backups:** → [[sys_onboarding-more]].

When the person is new to Memoir and unsure where to start, startup first, then the next two usually matter most: one memory system, and one place for how work is done.
