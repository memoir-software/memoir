# Released concurrent draft and review evidence

These fictional histories were produced entirely by unmodified v0.3.25
`Engine`/`loadSystem` APIs at `af668edc56183c67a9be5a41c38fac7499872d5c`.
SQL only reads the final cells. No candidate runtime or edited database rows
create a positive fixture. All tasks end, provider spending is zero, and a
separate unrelated memoir supplies the preservation/isolation control.

The same inert `memoir-v0325-drafts-fixture-1` envelope records source/tree/lock,
Node and producer-driver commitments, exact final SQLite cells and the original
calls/results. The JSON payload and trajectory have independent SHA-256 digests.
Failures in the authentic conflict and stale-review paths are recorded alongside
successful recovery; they do not produce invented successful receipts.

| Variant | Actual released journey |
|---|---|
| `simple` | Another writer changes a different paragraph; review re-applies the held exact edit. |
| `repeated` | Two successive competitors change the base; an older commit refuses, then a second review rebases again. |
| `handoff` | A fresh context reads current pages and the held draft before review rebases it. |
| `edit-after` | The writer edits its newly rebased draft, reviews again and publishes. |
| `write-after` | A whole-page write follows the rebase, retaining its earlier edit chain as history. |
| `discard` | The writer reviews the rebased draft, discards it and finishes without publication. |
| `conflict-recovery` | Conflicting same-paragraph edits refuse review; explicit revert and fresh editing succeed without automatic rebase. |
| `multipage` | One review rebases two held pages, in original draft order. |
| `list-lines` | Complete list-line edits rebase while another line in the same paragraph changes. |
| `unchanged-other` | A prior review delivered two drafts; later review rebases one and omits unchanged text for the other, retaining its dependency changes. |
| `source-handles` | A raw source-ID edit receipt normalizes its old passage to a reading handle; the exact chain later rebases. |
| `noop-after` | A no-op exact edit after rebase preserves the same text and revision while its updated envelope changes; a new review legitimately omits the repeated text. |
| `late-founding` | A different memoir is founded after all selected work ends; its later history cannot become an earlier review cutoff. |
| `child-links` | Concurrent writers create different canonical children; rebasing the parent preserves both children and their links. |

Regenerate a new reviewed artifact without replacing an accepted one:

```sh
node tools/generate-v0325-rebase-fixture.ts /absolute/private/new.json simple
```

The named Git object and pinned dependencies must exist locally; the tool does
not fetch. It retains the extracted original source and closed SQLite beside the
new output, outside the repository. Random producer identities make a regeneration
new evidence, not a byte-identical reproduction. Compare commit/tree/lock/driver,
teaching, table counts and command sequence as well as conversion results.

`test/v0325-rebase-conversion-acceptance.test.ts` checks original effects, exact
selected records/order/history/events/receipts/credits, original audiences,
retired old authority, source immutability and interrupted-installation retry.
Fresh inspection grants no reading credit. Fresh writing still needs current
v0.4 companion preparation. These controls establish neither complete used-unit
conversion nor model quality, scale, provider accounting or live cutover.
