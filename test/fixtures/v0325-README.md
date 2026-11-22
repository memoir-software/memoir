# Released founded-unit conversion fixture

`v0325-founded.json` is fictional data produced by the unmodified v0.3.25
source commit `af668edc56183c67a9be5a41c38fac7499872d5c`. It contains raw SQLite
rows and schema declarations, with binary cells encoded as base64. It is not
a database or a fixture founded by the candidate engine.

The producer installs that release's `loadSystem()` teaching, founds Orchard
and unrelated Pottery units, creates their accounts, funds them, replaces one
secret and revokes another. The main payload has no sessions or tasks. The
separate `siblingSessionRows` and `siblingSessionEvents` variant comes from
opening an actual Pottery context through the same old engine after capturing
the founded payload. It retains both session records and the start event.
The strings representing credentials belong only to these fictional accounts.

The fixture records the release commit, source/instruction tree IDs, lockfile
and driver hashes, Node version and payload digest. Random identities make
each generation distinct. The fixed teaching fingerprint and normalized
corpus commitment do not depend on those random identities or timestamps.
The acceptance test derives its expected corpus commitment from the restored
rows, independently of the converter's implementation and release constant.

To regenerate, install this checkout's pinned dependencies, ensure the exact
old commit exists locally, then write a new output for review:

```sh
node tools/generate-v0325-fixture.ts /absolute/new-fictional-fixture.json
```

The generator extracts `git archive` of the immutable commit into a temporary
directory and runs `v0325-producer.mjs` against those modules. It performs no
fetch, does not patch the release, and refuses a different dependency lockfile.
It reports the temporary source/database directory for evidence and cleanup.
The generated SQLite stays outside Git. Review a regenerated JSON before
replacing the retained fixture; do not substitute current teaching or producer
calls to make a conversion pass.

`test/v0325-fixture.ts` restores the exact raw rows into each test's private
temporary SQLite file. Corruption tests then deliberately change those
fictional rows and create a fresh preflight manifest. They test the narrower
conversion validator, not merely stale-manifest rejection.

This fixture proves a release-to-release transition for the closed founded
profile. It does not establish normally used memoir conversion, real model
quality, scale, host/client artifact preservation, writer fencing or a live
cutover.
