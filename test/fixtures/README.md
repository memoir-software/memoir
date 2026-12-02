# Test fixtures

Fictional data and helper programs that the tests read. Nothing here comes from a real memoir, account or provider: names, credentials and content are invented, and strings shaped like keys or tokens belong to accounts that never existed outside a test.

| Files | What they are | Read by |
| --- | --- | --- |
| `v0325-*` (about 290 files, 221 MB) | Raw records written by the unmodified v0.3.25 release in scripted scenarios: founded units, drafts, publications, reorganizations, interrupted work and a complete installation. Each set has a README beside it (`v0325-README.md`, `v0325-drafts-README.md`, `v0325-corrections/README.md` and so on) that says how it was produced and what it proves. | The tests of the one-time [import from v0.3](../../docs/v04-conversion.md): `test/legacy-*.test.ts`, `test/v0325-*.test.ts` and a few others, through the `test/v0325-*-fixture.ts` loaders. `npm run test:conversion` runs the main group. |
| `content-store-v2/` | A gzipped SQLite dump of an instance written by the last storage-version-2 release. | `test/content-store-v2.test.ts` |
| `migration-0.1.68/` | A gzipped SQLite dump of a 0.1.68 instance. | `test/migrate-0.2.test.ts` |
| `command-surface.json` | The recorded tool and command definitions of each surface, compared with what the code produces. | `test/command-surface.test.ts` |
| `*.ts` | Helper programs and modules for tests that need a separate process (to interrupt, kill or observe from outside) or a scripted worker. | The tests that import or start them |

## Why the v0.3.25 fixtures are large, and why they stay

A memoir made with v0.3 is brought into v0.4 by a one-time import that must not lose or alter anything. The tests therefore convert files that the old release itself wrote, not files this code wrote backwards. That takes most of the checkout: the fixtures are 221 MB on disk, though Git stores them in about 16 MB.

They cannot be regenerated from this repository. The generators in [`tools/`](../../tools/README.md) (`generate-v0325-*-fixture.ts`, `v0325-*-fixture.ts`) extract the v0.3.25 source at commit `af668edc56183c67a9be5a41c38fac7499872d5c` and run it; that commit is not in this repository's history, and the generators stop when they cannot find it. Treat the files as frozen: do not edit them, and do not replace them with output from current code.
