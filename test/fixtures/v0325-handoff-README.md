# Released ordinary handoff evidence

These four wholly fictional fixtures were produced through the unmodified
v0.3.25 Engine at `af668edc56183c67a9be5a41c38fac7499872d5c`, with that
release's full system teaching and a clock advancing on every `now()` call.
No row was fabricated or edited after production, and no provider, model,
runner or durable transcript was used.

An Orchard participant sends one source-backed memory item about Friday and
Saturday delivery deadlines. The first drafting session creates a Delivery times
child and index navigation, saves a scratchpad and hands off the unfinished
draft. Its successor reads that draft and source again, adds the Saturday
deadline, opens a review, saves its findings and hands off. The final session
receives the same original assignment and latest scratchpad/handoff, rereads the
complete candidate and source, creates a fresh review, publishes, confirms the
item and finishes. Every draft stays in the original continuation namespace;
reading credit stays in each actual session. The unused earlier review retains
its authentic `active` state. The task ends `finished`, with no active session,
no reserved allocation and no provider spending. Earlier sessions remain
`handed_off`, and the final one remains `ended`.

`v0325-handoff.json` has three sessions and two handoffs.
`v0325-handoff-empty-first.json` adds an initial session which hands off before
creating any draft or scratchpad: four sessions and three handoffs. In that
variant the preserved draft owner is the first, non-drafting session. This
proves that continuation ownership is not inferred from the first draft or a
fixed session count. A separately founded Pottery sibling has an independent
owner, funding and an ordinary reader context in all fixtures.

`v0325-handoff-review-only.json` has three sessions and two handoffs, but
omits both final-session draft previews. The actual old full review supplies
its complete candidate and grants that session its own draft credit. Separate
`draft_read` calls are a valid option, not a mandatory predecessor to review.

`v0325-handoff-post-review-edit.json` adds one genuine draft save immediately
after the middle session's review and before its handoff. That session's latest
draft credit and the successor's final candidate name the revised draft; the
earlier active review retains the exact older wording and revision. This
positive preserves the producer trajectory behind the stale-credit regression.
Receipt row order is not a substitute for the recorded causal sequence.

| Fixture | Records | Events | History | Credits | Receipts |
|---|---:|---:|---:|---:|---:|
| handoff | 273 | 86 | 74 | 50 | 24 |
| handoff-empty-first | 288 | 101 | 74 | 61 | 26 |
| handoff-review-only | 272 | 84 | 74 | 50 | 24 |
| handoff-post-review-edit | 273 | 87 | 74 | 50 | 25 |

The files retain raw SQLite schema and rows, content bytes encoded as base64,
producer/source/instruction tree IDs, dependency lock and driver digests, Node
version, logical payload digest and every scripted call/result. Counts help
inspection; acceptance compares exact logical values and destinations.
`test/v0325-handoff-fixture.ts` verifies the digest and restores the raw rows in
one transaction without invoking candidate founding or task APIs.

Install the pinned dependencies, then generate fresh evidence without overwriting
accepted fixtures:

```sh
node tools/generate-v0325-handoff-fixture.ts /absolute/new-handoff.json
node tools/generate-v0325-handoff-fixture.ts /absolute/new-empty-first.json empty-first
node tools/generate-v0325-handoff-fixture.ts /absolute/new-review-only.json review-only
node tools/generate-v0325-handoff-fixture.ts /absolute/new-post-review-edit.json post-review-edit
```

The generator extracts an immutable `git archive` into a private temporary
source directory, checks the old lockfile against the installed pinned lockfile,
and executes the driver there. It fetches nothing and reports the source/database
location. Identities are randomly produced, so payload digests differ on each
run. All accepted fixtures use the same final driver; the original earlier
single-variant, two-variant and three-variant evidence remain in the external round-eight
evidence folder.

These are complete scripted ordinary memory handoffs and their conversion
acceptance evidence. They do not establish live migration, normally used-state
conversion, structural or reviewer handoffs, provider accounting, runtime-file
preservation, model quality or fresh-reader usefulness over evolving work.
