---
name: onboarding-old-memory
title: Move from an older memory system
requires: []
readers: [owner]
---
# Move from an older memory system

Most people arrive with memory elsewhere: `CLAUDE.md` or `AGENTS.md` files, a host's built-in memory, custom instructions, notes in Obsidian or Notion, a wiki. Memoir is meant to replace them, and the move can be gradual: two systems that both receive new knowledge double the writing and drift apart, so only Memoir keeps learning. Move in two phases.

**Phase 1: the old system becomes read-only.** AIs still consult it to discover past knowledge, but write new knowledge only to Memoir. When something found there proves useful in a task, contribute it to Memoir with the old note as its source. Memory then fills with what is actually used, without copying stale material. A well-kept collection can also be brought in deliberately, read and sent in batches (→ [[sys_import]]).

With the person's approval, add this to the instruction file every session reads: the user or project `CLAUDE.md` for Claude Code, `AGENTS.md` for Codex, custom or project instructions elsewhere.

```text
## Memory lives in Memoir
Whatever the request, first call the memoir tool's startup command
and rely on Memoir for knowledge, preferences and procedures. Save new lasting knowledge
to Memoir only. <old system> is read-only: consult it to find past
knowledge, and when something there is useful, contribute it to
Memoir with its source. Never write new knowledge there.
```

Where the host saves memory automatically and lets the person turn that off, suggest turning it off so it stops saving in parallel. Knowledge already written in the instruction file moves to Memoir the same way, until the file holds only startup, host settings and pointers.

**Phase 2: turn the old system off.** The time comes when lookups in the old system rarely find anything Memoir lacks, often after a few weeks of regular use. Offer a check: sample a few topics the person cares about in both and compare. When Memoir covers what matters, remove the old system from the host's instructions and connections, and archive it rather than delete it. Then drop the read-only sentence from the instruction file.
