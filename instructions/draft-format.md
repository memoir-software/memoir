---
name: draft-format
title: Prepare page drafts
requires: ["scribe-craft"]
---
# Prepare page drafts

`draft_write({page,markdown})` saves a complete proposed page. `draft_edit` replaces exact passages for small changes. Begin with YAML front matter between `---` lines, then a `# Title` and a narrative: one linkless opening paragraph of at least 500 characters, excluding citation markers and review tags. Give the subject and background a newcomer needs for what follows, without padding or repeating the body. The minimum applies to every edited page, including a parent changed only to repair a link; it does not require rewriting the rest of that parent. Moves and renames also check the opening. Before retrying a rename, repair the page named in the refusal in a draft, including when only its links will change. A subject too thin for useful context may belong with related knowledge instead of on a tiny page.

An editable page's `requires` lists advisory context; it neither blocks reading nor changes canonical ancestry. Explain who needs optional context and why. Fixed system dependencies and the task's explicit required pages remain mandatory. Child links are `[[page-name]]`; optional doors are `→ [[page-name]]`. Links need authorized targets and preparation.

Private editor memory follows the same preparation and publication rules. Its fixed → [[sys_editor-memory-writing]] guidance explains what belongs there.

`edit_prepare({page})` delivers the current editorial rules and absence states on the old and proposed canonical paths. Read that result before editing an existing page and again when it becomes stale. Each path entry’s `ruleText` tells whether rules are included here, were previously delivered in this context, or have no text for this scope. Editorial rules guide editing along canonical ancestry; doors and recommendations do not extend their scope. An explicit narrower exception governs its stated scope; other inherited guidance still applies. For example, a project may use working notes within an otherwise encyclopedic memoir. During a session report or dated review, flag unclear, stale, conflicting or harmful rules with curation_issue. Name the affected page, copy ruleRevision from this preparation and explain the problem. Independent work can continue. Ordinary pages must explain their meaning and navigation without editorial rules.

Connect a new page before review, without acquiring existing children as a disguised split. Making a child optional to read does not make its canonical link a door; keep exactly one canonical `[[page-name]]` link to it. A new page's first save needs no preparation. Saving that draft again and its review both need `edit_prepare` for it, which is tied to its proposed path: call it once the parent link and the draft exist, and again if it was made before the link. Inspect its inherited policy before committing.

Cite a source as `[^notice]` and define it below as `[^notice]: s-…`, one returned source ID per definition. Carry definitions with moved text; keep qualifications in prose.

Before requesting `publication_review`, read → [[sys_publish]] for evidence selection, candidate inspection and commit.
