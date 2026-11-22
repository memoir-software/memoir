# Released used-unit evidence

`v0325-used.json` is entirely fictional state produced by immutable v0.3.25
commit `af668edc56183c67a9be5a41c38fac7499872d5c`. The producer installs that
release's complete teaching, creates Orchard and unrelated Pottery, and opens
real external contexts in both. Orchard has an owner, an ordinary participant
whose secret is replaced after reading, and a revoked former participant.

The current Orchard participant submits two source-backed memory items in separate cycles. Each real
memory-scribe task reads its batch and preparation, drafts an ordinary index
update, reviews and publishes it, confirms the item, and finishes successfully.
Both tasks are terminal, their internal sessions ended and allocations settled.
The first scribe reviews once, refines its draft and reviews again before
publishing; its earlier review retains the original `active` state although its
candidate is stale and its owning task is finished. The second scribe reads the
first source and preserves that supported knowledge beside the second notice.
The source records also retain external sessions, old credit, empty sent intake,
the actual reply, exact original draft/review/publication, source occurrences,
history and spent command receipts. The unrelated Pottery context has its own
real start and read events. No row is synthesized or patched to simulate those
effects. There are no provider calls, durable-runner files or model transcripts.

This fixture contains 271 records, 83 events, 74 history rows, 45 page-credit
rows and 26 operation receipts. These counts aid inspection; tests compare
logical rows and their destination, not counts alone. The old context labels
match the canonical `c-xxxxxx` syntax, so a host-route refusal cannot pass merely
because the label is malformed. All tokens are fictional test credentials.

The JSON records exact raw SQLite rows and schema, content bytes as base64,
release/source/instruction tree IDs, lockfile and driver hashes, Node version,
payload digest and full scripted call outputs. The restored source does not
depend on the candidate Engine. `test/v0325-used-fixture.ts` restores all raw
rows in one transaction with deferred foreign-key checks and verifies SQLite
integrity afterward.

To generate another independent instance, install pinned dependencies and run:

```sh
node tools/generate-v0325-used-fixture.ts /absolute/new-used-fixture.json
```

The generator extracts `git archive` of the exact old commit into a temporary
directory and executes `v0325-used-producer.mjs` against those unmodified modules.
It fetches nothing, refuses differing dependency lockfiles and reports its
temporary source/database directory. Random identities mean regenerations have
different payload digests. The source and driver commitments, declared journey
and lineage checks establish the comparable production path; never replace old
producers with current Engine calls merely to obtain a passing conversion.

This is two scripted completed memory publications with actual released producer
state. It does not establish live migration, general used-unit conversion,
multi-round reorganization, provider accounting, pending manager intake,
external artifact preservation, fresh-reader usefulness or model quality.
