---
name: dated-review
title: Revisiting dated memory
requires: [scribe-craft]
---
# Revisiting dated memory

Prefer wording that remains accurate as time passes. A useful current list can still become misleading when nobody revisits it. A dated tag lets its writing scribe arrange another scribe's review against the knowledge available later. It schedules internal memory care, paid from the assigned memoir’s budget. It creates no reminder to a person or instruction to perform outside work.

## Arrange a review

Put a real calendar date beside the passage, and explain what deserves another look. For example:

```markdown
These are last-known outstanding preparations. Review their recorded
status after the deadline, preserving uncertainty if no outcome is known.

- Return the borrowed stands by 2026-10-06. #remind/2026-10-07
```

Use `draft_write` and the ordinary publication review. Saving a draft adds a small identity comment immediately after each new tag, such as `<!-- memoir-review:dr_... -->`. The real identifier appears in the `draft_write` result’s `datedTags` field and in the full `publication_review` candidate. Preserve that exact comment with the tag when rewriting or moving its passage. When moving it between pages, publish its removal and insertion together. Copying an identity into two places is refused. Code examples, quoted lines and indented code do not schedule work.

Publication schedules the review. Dispatch is eligible from midnight UTC on the tag's date, subject to funding and execution availability; it promises no exact-day completion. Changing the date while preserving the identity schedules a new review. An unchanged tag does not repeat after its task ends, even if the task could not complete its investigation. To arrange another look, choose another date. Removing a tag withdraws work not yet assigned; it does not cancel a task already underway. Check `datedReviewWarnings` during publication review so a rewrite does not accidentally lose scheduled care.

## Perform an assigned review

Your task identifies the tag and its page. Use `dated_review` to inspect its current location and whether it is still present or has another date. This is navigation metadata, not page reading credit. Read the current page and its required preparation, then investigate relevant retained evidence. If the passage moved, follow its current location. Use `history_read` with `assigned.page` and `assigned.snapshot` from `dated_review` to understand its earlier wording when needed, satisfying the historical preparation returned by that call.

Align the passage with what the evidence actually establishes. A passed bill deadline is not evidence that the bill remains unpaid. If no payment outcome is recorded, say that payment is unconfirmed. If retained evidence establishes payment, preserve the useful history and correct the current presentation. Your task is bounded by the report-scribe mandate: it grants neither structural authority nor outside tools.

The review can conclude without an edit when the passage remains accurate, its review was superseded, or required context is unavailable. Explain which is true; do not claim inspection of blocked pages. Close with an honest `task_finish` result; this automatic task has no batch to answer.

Removing the completed tag is optional. Keeping its identity and date preserves its completed status. If further care is useful, change its date deliberately; the later review waits for this task to end. A handoff continues the same assigned task. Retained failure or inability does not automatically launch a replacement.
