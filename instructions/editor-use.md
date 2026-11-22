---
name: editor-use
title: Explore memory use
requires: [purpose]
readers: [editor, owner]
---
# Explore memory use

In an editor task, investigate the assigned area and its surrounding paths. On an owner connection, inspect the area relevant to the current request. Confirm what issues suggest and look for underlying problems the individual readers could not see. `editor_explore` starts at the ordinary index. It lists up to 20 direct children in stable order, with `childCount`, `descendantCount`, readership and each page’s daily usage. `editorialRules` on each listed page identifies its rule revision and local/subtree scopes, without delivering the rules. A branch contains its page plus `descendantCount`; usage concerns the page alone. Pass a child's `page` to go down, or `target.parent` to go up. Follow `next` as `after` with the same page and reference; `limit` accepts 1–100. After reorganization, restart the area's listing for complete coverage.

`readership` counts distinct external AI contexts containing the page, including preparation, once despite rereads or revisions. Every context has one weight, halving every 30 days from its start. `reach` is the weighted share of contexts containing the reference that also contain this page. In exploration, `reference` defaults to the selected page; keep it when expanding branches for comparable percentages, or change it when focusing elsewhere. `editor_page_usage` defaults its reference to the memoir's index. Sibling shares overlap. Zero reference weight gives null reach; missing context-start evidence makes the summary unavailable. Retained credits limit history. Required preparation creates co-reading; association does not establish importance, voluntary interest or reading difficulty.

Separately, both tools accept `days` from 1–90 (default 30, UTC) for daily delivery, context-day and edit counts. This window does not truncate readership. Daily deliveries include rereads; context-days count a page once per context per day, so their sum is not distinct contexts. `coverageSince` marks when daily recording began; earlier history is unmeasured. An empty day after that has no recorded activity. External and internal work stay separate. Drill into relevant branches even when their parent is quiet; read their prose before deciding what should be easier to find.

The tools return page names, titles and aggregates, not page bodies or reading credit. Read the relevant pages with their required preparation before judging content. They inspect your ordinary memory or private editor memory; start a private editor-memory exploration with the index `editor_status` names. Other memoirs and their readers' activity are outside this interface.

Published invariant failures, such as an impossible canonical tree, belong to the engine's visible failure and host-investigation path. Do not treat them as ordinary scribe cleanup. Oversized pages awaiting automatic reorganization, useful placement and expected connection outages remain distinct care questions. If an operation returns `integrity_halt`, stop ordinary work; the host must investigate. No worker tool can repair access, clear the halt or restart processing.
