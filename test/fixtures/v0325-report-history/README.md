# Released report histories

These 14 fictional histories are produced by unchanged v0.3.25 commit
`af668edc56183c67a9be5a41c38fac7499872d5c`, through its real `Engine` and
`loadSystem` APIs. `producer.mjs` performs no SQL writes. It retains the exact
calls/results and final original schema/cells; the generator verifies all 744
tracked source blobs before and after execution and binds the source, teaching,
lockfile and driver digests. Random identities deliberately vary on regeneration.

Run `node tools/v0325-report-history-fixture.ts /absolute/new-output.json VARIANT`
from an installed source checkout. The output parent must exist. The generated
source tree and original SQLite remain outside the checkout beside that output.
The tool does not overwrite an accepted fixture or fetch a release.

The corpus covers changed/unchanged reports with handled or attention outcomes,
mixed report items, no-source unchanged work, unsuccessful no-change completion,
replaced confirmations, equal confirmation clocks, unpublished-draft continuation,
post-publication continuation, two ordinary publications in separate sessions,
an actual exact-edit rebase, and one send creating memory and report batches that
share an explicitly admitted source. The memory batch also gets item-testimony
sources; the report batch does not.

`outcome-matching` publishes page A, hands off, then confirms the report with
pages A and B in a successor context while B is read but not yet published by
that task. The successor publishes B and replaces the confirmation with pages
B and A and a different outcome. This binds the final outcome to a compatible
whole-effect matching rather than merely finding its text in some receipt.

Each completed report retains exactly one pending manager outcome per final
item. Earlier confirmation effects remain in events and receipts; outcome text
and disposition are absent from the old `item_confirmed` event. Receipt storage
order is not a clock. The converter must not manufacture the missing chronology
or erase the pending outcomes to describe the work as drained.

These are scripted zero-provider histories, not model judgment, manager execution,
installed behavior, general funding preservation or complete conversion evidence.
An unrelated fictional memoir exercises exclusion. The old source database is
never opened by the candidate runtime; tests restore immutable cells separately.
