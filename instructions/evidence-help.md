---
name: evidence-help
title: Inspect support for a claim
requires: ["reading", "meaning"]
---
# Inspect support for a claim

Ordinary assistants usually rely on prepared memory; scribes check changed claims against retained evidence. A citation identifies evidence, not truth. A retained source is readable in full; relying on it does not require reading every byte for each focused claim.

`source_locate({source})` gives the original's description, content version and size. Add `quote` to locate exact text; follow `nextOffset` as `after` with `version` for remaining matches. Matches give no reading credit and a failed match proves no absence of evidence. `source_passage({source,version,offset,limit})` reads exact original content at those UTF-16 offsets, up to 16000 units. Read surrounding context and other relevant occurrences for authorship, dates, exceptions, uncertainty and later corrections. Expand a cut-off passage before relying on it. A passage receipt proves only that this context received that range.

In `publication_review`, include relied-on source IDs in `sources` and selected passage receipts in `evidencePassages`. A successor rereads the supporting passages for fresh receipts; earlier receipts and handoff summaries supply no reading credit. Neither receipts nor full-source reading certify semantic support.

`source_read` reads a complete source; `source_reference({page,reference,revision,locate:true})` gets a footnote’s source identity/version without loading it; omit `locate` for the complete source. If whole consultation is needed but one result is too large, `source_read_part` delivers exact source JSON from offset 0 through its version/next offsets. That route's full-source credit remains separate from passage receipts. Partial reading stays partial.

External callers use their connection's corresponding commands. Access to a citation does not open a private parent task. For how wording reached the page, use → [[sys_history-help]].
