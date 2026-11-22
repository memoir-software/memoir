---
name: editorial-rules
title: Write editorial rules
requires: [source-integrity]
readers: [editor]
---
# Write editorial rules

Rules belong to a page and follow its tree. Use the ordinary document commands with `document:"editorial-rules"` and that page’s name. Follow → [[sys_editor-work]] for source investigation, protection and preparation before drafting. `read` sees your staged rules when present; `base_read` sees the published rules. `draft_read` explicitly opens your retained draft. `draft_write` replaces the document and `draft_edit` replaces exact passages. `draft_revert` withdraws an unpublished change. Publish through the same independently verified workflow as prose.

The Markdown has exactly these two top-level headings, in this order:

```markdown
# This page

Open with what the volunteer program does and who coordinates it, then this season's sessions, then how to join, so a newcomer meets the work before its logistics. Rewrite each session to its current state rather than adding dated updates. Keep the route to session preparation in the opening, since returning volunteers start here. Reopen this if most readers arrive to prepare rather than to learn about the program.

# Everything below

Keep dates and uncertainty with equipment measurements, so readers distinguish observation from permission. Reconsider if the equipment or its operating rules change.
```

This page applies only here. Everything below applies here and to all descendants. Either part may be empty; both empty removes the rules. Rules have no ordinary narrative minimum. Use `#` headings, not underlined headings, and no raw HTML outside code fences. Malformed structure is refused without replacing your prior draft.

Each rule states a decision, why it matters and what would reopen it. Mostly decide how the page reads: what it opens with, how its sections follow one another, and the writing errors it invites, such as dated updates layered instead of rewritten, disclaimers on settled facts or an opening about the page's role rather than its subject. Add placement and routing where readers depend on them; rules made only of placement leave later writers no idea how the page should read. Name a general writing duty only where this page is prone to break it. Rules follow no template, and they cannot supply context the page's prose lacks.

Only the owner may exclude offered knowledge. Declare every exclusion at the end of its scope under `## Exclusion (owner message: m-abc123)`, replacing the example handle with the retained owner message. Put the exclusion’s text below it; several exclusions may follow. Ordinary subheadings belong before these declarations. The server checks the message’s owner origin; you and the reviewer still check its interpretation. A reference grants no permission to copy private message content into public rules.

Moving pages can change inherited policy. Preserve its purpose and scope or explain a deliberate policy change within your authority. Relevant changed rules require fresh preparation and review. Existing per-page protection applies to editor prose and rules; it does not lock unrelated branches. Retained drafts survive handoff, but reading credit belongs only to the context that received them.
