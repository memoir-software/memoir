---
name: publish
title: Review and publish drafts
requires: [meaning, source-integrity]
---
# Review and publish drafts

In `publication_review`, give readers a public summary and explanation of the intended outcome and why. For structural work include scope and success conditions. Keep private working state out.

Check the before/after passages against the exact baseline you read here. Open pages marked `inspectionRequired` in any order with `publication_review_part({token,page})`, following `next` to the end of each. Any full page is available this way. If the overview is bounded, follow its `next` for the page list, evidence and warnings.

Does each opening introduce its subject given the path so far? Check the draft against old meaning, retained sources and required context. Keep useful superseded proposals and reasons discoverable beyond the sources. Check who did what, conditions, uncertainty and attribution. “The supplier confirmed; Ana is the contact” does not establish Ana confirmed. Equally, add no qualification a source does not call for. An unnamed actor stays unnamed; a passed temperature check is stronger than merely heating.

`incomingLinks` shows introductions from read/drafted pages, always including each parent. Repair any now-misleading introduction; you need not hunt every incoming link. A bare door needs a useful reason to visit. Check that relocated meaning remains in preparation where readers rely on it.

Readers can open every title and text in `sources`, including sender testimony. For mixed restricted intake, use `source_excerpt` with a safe title and an exact passage preserving conditions and attribution. Cite and select its returned ID alone for that passage. Omit claims without permitted support.

Exclude `citableHere:false` sources. For scoped reads, include this context’s `source_passage` receipts in `evidencePassages`, or a `version` for all its passages read here. Check the ranges support every changed claim and qualification. Include every source your drafts cite more often than the published pages, even one more marker on one page; saves list them in `citedMoreOften` and `commit_evidence` names any you omit. Neither receipts nor citation counts prove faithfulness.

Use `reviewerWaits` or `task_wait` on each reviewer ID before commit. Approval can precede publication. Editors receive the final result before finishing. For nonstructural scribe edits, only a local This page rule triggers rule review. Editors follow → [[sys_editor-work]]. On `lastReview`, weigh the findings, make final corrections, then call `publication_review` for a current mechanically valid candidate. `finalJudgment` means no third reviewer runs.

Changed drafts or published dependencies require a fresh review. Unrelated publications and further evidence reading leave the token valid. Follow the named reads: `changesSince` shows the concurrent changes against your exact baseline when possible. Check how your edit fits. Review reapplies compatible passages. Rewrite or revert pages in `conflicts`. `draft_revert` keeps history but removes the draft from publication. Redraft it if needed, repairing links to a recreated new page.

A citation decrease warns of possible accidental loss. Removing citations can be right after rewriting, moving or consolidating passages. Keep each claim cited where it lives. Restore accidental losses from the old passages and review again. Confirm intended removals at commit. `datedReviewWarnings` names removed care tags. Keep their identity comments with moved or reworded passages unless withdrawing care intentionally. See → [[sys_dated-review]].

When satisfied, call `publication_commit` with the review token. List each current intentional removal warning ID once in `intentionalCitationRemovals`. Check the actual effects. A refusal publishes nothing and preserves earlier successes.

For ordinary scribes, publication includes every active draft and closes writing. A session report permits at most one publication across the entire task, even across handoffs; finish its drafts together.
