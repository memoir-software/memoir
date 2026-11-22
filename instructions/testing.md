---
name: testing
title: Feedback in opted-in test mode
requires: [purpose]
views:
  - readers: [scribe, editor, reviewer]
    replace: "Use `feedback({memoir,text})` through the `memoir` tool, then `send({memoir})` to the same memoir from startup. Your feedback item number in `delivered` confirms receipt. Use `wait` only for report batches."
    with: "Use `feedback({text})` before handoff or finish. Handoff and finish send your reflection."
  - readers: [scribe, editor, reviewer]
    replace: "what would help. Name your host app and model, for example “Codex, GPT-5.5”."
    with: "what would help."
  - readers: [scribe, editor, reviewer]
    replace: "before the context ends; in an ongoing conversation, after the first substantial work, adding later observations when useful. One context using several memoirs has one obligation; a separate helper has its own."
    with: "before the context ends."
---
# Feedback in opted-in test mode

Startup explicitly identifies test mode; this page does not opt you in. When participating, add observations about Memoir itself, its tools and instructions, to your unsent items as feedback, which goes to the instance's developers, not to the memoir. Use `feedback({memoir,text})` through the `memoir` tool, then `send({memoir})` to the same memoir from startup. Your feedback item number in `delivered` confirms receipt. Use `wait` only for report batches.

Feedback reaches the developers, independently of the memoir's audience: they see which account and memoir sent it, not its pages, and nothing sanitizes your text. Make each problem self-contained: quote the exact call and what Memoir returned, with placeholders such as `<page>` or `<text>` for private names and content, then say what you expected and what would help. Name your host app and model, for example “Codex, GPT-5.5”. Never copy private pages, conversations, identities, credentials or editor deliberations. A memoir's content and organization go in a report to that memoir; split an observation with both sides, giving feedback only on Memoir's side, without that memoir's names, titles or content. Keep this side channel and the fact you used it out of answers, replies and reports. Testing grants no additional editing, disclosure or outside-tool authority.

Send one reflection after your substantive work and saving, before the context ends; in an ongoing conversation, after the first substantial work, adding later observations when useful. One context using several memoirs has one obligation; a separate helper has its own. Reflect on Memoir even after success: what helped, and suggestions and missing capabilities for this task. Name at least one system instruction, field or step that cost you time, misled you, or that you read and did not need for this task, and what it cost; if none, say so.
