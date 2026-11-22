# Released manager intake histories

These fictional histories are generated with unchanged v0.3.25 source
`af668edc56183c67a9be5a41c38fac7499872d5c`. They contain no live memory or
provider calls. One earlier report or maintenance producer runs first, then the
new driver reopens the same SQLite file with that exact old Engine and appends
manager work. Original and executed driver hashes, source trees, lockfile, original logical
cells, schema order and complete scripted call/results are retained. The
generator verifies every tracked old-source blob before and after execution.

From a checkout containing the immutable Git object and pinned dependencies,
run `node tools/v0325-manager-intake-history-fixture.ts /absolute/new.json VARIANT`.
The output's adjacent `v0325-source-*` directory retains the original SQLite
and exact drivers; the source extraction is removed on exit because the named
commit reproduces it. Random identities change on each
generation; compare producer commitments and behavior, not JSON identity equality.
No SQL repairs create positive histories. Restoring an inert fixture for tests
copies original logical cells and never executes candidate producer code.

| Variant | Original actions covered |
|---|---|
| `attention` | Full attention read, explicit conclusion and finished manager |
| `mixed` | Handled notices delivered by listing and attention delivered in full |
| `handled-volume` | Thirty handled messages qualify for management |
| `paged-inbox` | Fifty-five handled messages over eight count-bounded inbox pages; the original 54-item report is completely read in two parts |
| `late-arrival` | Later report cannot join the running task; next cycle receives it |
| `two-cycles` | Separate completed cycles with newly qualifying attention |
| `handoff` | A delivered attention message and fixed cohort survive a new context |
| `fixed-clock` | Equal manager timestamps retain distinct ordered events |
| `automatic-success` | Two successful automatic results consumed on manager finish without inspection |
| `automatic-inspected` | The same result duty explicitly inspected before finish |
| `automatic-mixed` | Automatic results and both report outcome kinds in one cycle |
| `required-private` | Explicit ordinary, fixed-system and private-manager required pages |
| `reread` | Full attention snapshots before and after the original conclusion |
| `owner-recipient` | A pending owner-commissioned result coexists with a manager cohort that must exclude it |
| `automatic-late-result` | A manager claims running size work and finishes before its result exists; a later cycle owns that result |

`partial-batch.json` is a preserved diagnostic from the initial driver at
`acb2d46c`. The old producer accepted its task, but the scripted actor read only
the first 8,000 of a 10,801-character report packet before confirming its items.
The converter's existing complete-inspection rule refuses it. The repaired
driver follows `nextOffset` and the original `version` until complete, then
confirms the same 54 items and retains the same 55-message inbox scenario. All
fifteen positive histories were regenerated with the repaired driver. The
diagnostic is deliberately excluded from positive driver-hash assertions; its
original driver remains recoverable from the named commit.

`owner-recipient` uses the separately bound navigation producer. The
`automatic-late-result` variant composes a small fixture-only hook at the first
automatic writer start: actual Engine calls launch and finish a manager before
automatic completion. Its exact `executed-base-producer.mjs` and digest are
retained beside the original base script. This changes test orchestration, not
the released source; all 744 tracked old-source blobs are verified unchanged.
The next appended manager receives the later results; the first manager
retains ownership of its original maintenance cohort.

Successful automatic inspection has no durable event or receipt in this release.
Its final `delivered` state can equally result from successful manager finish.
The scripted trajectory establishes which action this generator performed; the
converter does not invent inspection evidence or require a nonexistent receipt.
The launch cutoff is retained; not every eligibility clock sample is. These
checks establish preservation and current authority, not managerial judgment,
semantic quality, full conversion readiness or an installed migration.

The acceptance file compares selected records, private manager events,
receipts, credits, original ordering and source bytes, checks fresh-reader and
owner boundaries, and retries interrupted conversion after genuinely new manager
handling, funding and credential revocation. Legacy private manager writes,
child delegation, recovery/failed cycles, owner/developer messages, foreign
relationships, model input/runner files and real-provider accounting remain
outside this corpus.
