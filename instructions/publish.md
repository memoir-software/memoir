---
name: publish
title: Review and publish drafts
requires: [meaning, source-integrity]
views:
  - readers: [editor]
    replace: "If available, use `source_excerpt` for mixed material in this batch. Give a safe title and an exact passage preserving attribution and conditions. Cite and select the new ID alone for that passage. Omit the original’s receipts."
    with: "An excerpt has its own ID. Only receipts for that ID apply to it."
---
# Review and publish drafts

In `publication_review`, give a public summary and explain the intended outcome and why. For structural work include scope and success conditions. Keep private work out.

Check before/after passages against the exact baseline read here. For a bounded overview, follow `next` through the page list, evidence and warnings. Open every `inspectionRequired` page in any order with `publication_review_part({token,page})`, following `next` to the end. Any page opens this way.

Does each opening introduce its subject given the path so far? Check the draft against old meaning, retained sources and required context. Keep useful superseded proposals and reasons discoverable beyond the sources. Check who did what, conditions, uncertainty and attribution. “The supplier confirmed; Ana is the contact” does not establish Ana confirmed. Equally, add no qualification a source does not call for. An unnamed actor stays unnamed; a passed temperature check is stronger than merely heating.

`incomingLinks` shows introductions from read/drafted pages, always including each parent. Repair any now-misleading introduction; you need not hunt every incoming link. A bare door needs a useful reason to visit. Check that relocated meaning remains in preparation where readers rely on it.

Readers get the full title and text of every ID in `sources`, even uncited testimony. Exclude `citableHere:false`. Check permission even when true. If available, use `source_excerpt` for mixed material in this batch. Give a safe title and an exact passage preserving attribution and conditions. Cite and select the new ID alone for that passage. Omit the original’s receipts. Omit claims without permitted support.

List sources relied on. Include each source your drafts cite more often than the published pages, even by one marker. Follow `citedMoreOften.next` on saves for any beyond eight. `commit_evidence` names omissions. Check support for every changed claim and qualification. For scoped reads, `evidencePassages` takes this context’s receipts only for IDs in `sources`, or a `version` for all matching passages read here from those IDs. A full read needs no receipt.

Use `reviewerWaits` or `task_wait` on each reviewer ID before commit. Approval can precede publication. Editors receive the final result before finishing. For nonstructural scribe edits, only a local This page rule triggers rule review. Editors follow → [[sys_editor-work]]. On `lastReview`, weigh the findings, make final corrections, then call `publication_review` for a current mechanically valid candidate. `finalJudgment` means no third reviewer runs.

Changed drafts or published dependencies require a fresh review. Unrelated publications and further evidence reading leave the token valid. Follow the named reads: `changesSince` shows the concurrent changes against your exact baseline when possible. Check how your edit fits. Review reapplies compatible passages. Rewrite or revert pages in `conflicts`. `draft_revert` keeps history but removes the draft from publication. Redraft it if needed, repairing links to a recreated new page.

A citation decrease warns of possible accidental loss. Removing citations can be right after rewriting, moving or consolidating passages. Keep each claim cited where it lives. Restore accidental losses from the old passages and review again. Confirm intended removals at commit. `datedReviewWarnings` names removed care tags. Keep their identity comments with moved or reworded passages unless withdrawing care intentionally. See → [[sys_dated-review]].

When satisfied, call `publication_commit` with the review token. List each current intentional removal warning ID once in `intentionalCitationRemovals`. Check the actual effects. A refusal publishes nothing and preserves earlier successes.

Ordinary scribes publish all active drafts together, closing writing. Each report allows at most one publication across handoffs.
