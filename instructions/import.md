---
name: import
title: Save many memories at once
requires: [unsent]
---
# Save many memories at once

Memoir does not support bulk upload of files, collections or databases, and mass upload isn't the right way to build memory anyway. Importing means you read the material, decide what is worth remembering, and send that as ordinary items, each with the excerpts that support it (→ [[sys_source-help]]). Begin with the destination index and the owner's intended scope; → [[sys_what-memory-is-for]] helps choose what belongs. Understand the material's main structure and send the high-level memory first. Then add detail progressively: triage the material yourself and send batches sequentially, waiting for earlier ones before sending more. Each account currently has at most 10 memory batches still being processed per memoir; further sends are refused until earlier ones finish.

## Choose useful items

Choose item boundaries by what a writer needs to understand together. A correspondence policy and its grant-letter exception fit one item; independent travel guidance and laboratory equipment notes can be separate items or batches. Neither a document nor an intended page fixes the boundary. Give helpers independent work where possible; each helper's context sends its own batches.

Scribes cannot open your files or recover the surrounding conversation, and they remember only what an item asks. Each item therefore says precisely what to remember and why; its sources are the passages that support it, not the material to process. Old instruction files are evidence of the guidance they contain, not proof that obsolete tool names still work or that every statement remains the owner's preference. Distinguish current direction, history and uncertainty.

For example, after reading the configured `personal` memoir's index:

```javascript
source({memoir:"personal",title:"Fictional owner's message, 2026-10-12",excerpt:"Use plain language in all correspondence. Grant letters should also explain the requested research clearly."})
contribute({memoir:"personal",text:"Preserve the owner's general correspondence guidance and the grant-letter guidance. Readers of grant-letter guidance need the general plain-language guidance first. Keep that preparation relationship if these subjects become separate pages.",sources:[1]})
send({memoir:"personal"})
```

## Explain preparation and organization

Describe what a future reader must understand before using the new material, and why. If a prerequisite page exists, name it in `pages` and explain the relevant content. If not, describe the subject and supply its evidence: “grant-letter guidance needs general correspondence guidance first” communicates the intent without guessing future page names. The scribe chooses placement and valid preparation links.

Starting an empty memoir does not require a proposed tree first; ordinary scribes create pages for new knowledge. Structure follows from their work and editorial maintenance; avoid requesting consolidation of material still being processed. Anyone can raise an organizational concern as a report (→ [[sys_report-help]]). Editor direction is not an import gate; continue independent items unless their meaning depends on that decision.
