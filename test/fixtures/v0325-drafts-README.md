# Released v0.3.25 ordinary draft lifecycle evidence

These eleven fictional snapshots come from the unmodified `Engine` and `loadSystem`
at `af668edc56183c67a9be5a41c38fac7499872d5c`. The driver calls released operations;
its only SQL reads the final schema and original table cells. It imports no
candidate runtime and rewrites no source rows. Each fixture binds source/tree,
lockfile, driver, payload and complete calls/results hashes. Random identities
make fresh generations distinct.

| Variant | Actual producer path |
|---|---|
| `edit-only` | Exact passage edits, raw full source IDs normalized in retained edit batches, omitted revision, then two repeated no-op edits before publication. |
| `whitespace-edits` | One edit batch replaces a unique tab and deletes a provisional note with an empty replacement. Whitespace-only old text is valid and remains exact. |
| `write-edit` | Full write then passage edit; no edit-only chain is invented. |
| `edit-write` | Passage edit then full rewrite; old `draft-edits` metadata remains with its earlier revision. |
| `revert-new` | A new leaf is drafted, inspected and reverted, then the task finishes without publication. No current page or page history exists for the discarded identity. |
| `revert-new-branch` | A new child and a new parent linking it are drafted and inspected; both are discarded without publication. Canonical draft links are not live graph pages. |
| `revert-existing` | An edit to a published page is reverted; the old published content remains and the task closes without publication. |
| `revert-redraft` | Edit, revert, edit again, full rewrite and publish, preserving stale edit metadata. |
| `handoff-edit-revert` | Three contexts share one task: a successor reads and edits a prior draft, reverts it, drafts an unpublished leaf and hands off; the final context reads/reverts that leaf and closes unchanged. |
| `review-edit-handoff` | A successor reads a continued draft through complete publication review, then edits it and re-reviews before publication without a separate draft-read call. |
| `publication-cycles` | One task publishes, hands off, edits/reverts against the newer publication, edits again and publishes a second time. |

Each fixture also has an earlier completed source-backed publication and an
unrelated sibling memoir. No provider, runner or model-input artifacts are used.
The full historical edits, discarded text, explicit reversions, receipts,
credits, publications and replies must survive conversion. Preserving a draft
never makes it a published page or revives its writer's authority.

Regenerate with the existing Git object and pinned dependencies into a new path:

```sh
node tools/generate-v0325-drafts-fixture.ts /absolute/new-output.json edit-only
node tools/generate-v0325-drafts-fixture.ts /absolute/new-output.json revert-new-branch
```

The optional variant is any table key above. The original SQLite remains in the generator's reported scratch path; retain it
externally when the fixture is accepted. The source extraction is removed on exit
because the named commit reproduces it. `test/v0325-drafts-fixture.ts` restores exact inert
cells, without running the current engine to construct positive inputs.

The acceptance tests compare original row order and exact logical payloads,
events, history, receipts, credits and audiences; inspect discarded work through
fresh ordinary contexts without page discovery or credit; reject old tokens;
and retry interrupted installation without undoing later funding or revocation.
These are scripted preservation checks, not complete normally-used-installation
conversion, scale, model-quality or live migration evidence. Concurrent automatic
review rebase has separate [released-producer fixtures](v0325-rebase-README.md).
