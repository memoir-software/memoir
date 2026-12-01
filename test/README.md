# Tests

Behavioral tests for the server, the MCP client and the worker runtime. They use Node's built-in test runner on fictional data and make no provider call. [Testing Memoir](../docs/testing.md) maps behaviors to the tests that own them and says which checks a change needs. The viewers and the Obsidian export keep their own tests under [`clients/`](../clients/README.md).

## Run them

From the repository root, after installing dependencies:

```sh
npm run check                                           # typecheck
npm run test:core                                       # seven files, a few seconds
node tools/run-tests.ts test/e2e-sending.test.ts        # one file
node tools/run-tests.ts --test-name-pattern='one report keeps knowledge' test/e2e-sending.test.ts
npm test                                                # every file except *.slow.test.ts
npm run test:slow                                       # the *.slow.test.ts files
npm run test:conversion                                 # the import from v0.3
```

`tools/run-tests.ts` gives each run a private temporary directory and removes it afterwards. The pull-request workflow runs the typecheck, `test:core`, `e2e-sending` and the clients' tests. The wider suites are run by the author and maintainers as the testing guide prescribes.

## How the files are named

All tests sit in this one folder. A file is `SUBJECT.test.ts`, or `SUBJECT.slow.test.ts` when it starts real processes, kills and restarts them or runs release scripts, and takes seconds. Files without `.test` in their name are support modules, among them `helpers.ts`, `native-helpers.ts`, `preparation.ts`, the `*-fixture.ts` loaders the `*-child.ts` programs that tests start as separate processes, and two Python helpers for the release job's tests (`native-release.py`, `native-release-host.py`).

Most names start with the part of the system they cover. The larger families:

| Prefix | What it covers |
| --- | --- |
| `unit-` | One memoir's unit: creation, access, processing, backup, restore, movement, update and packaging. |
| `native-` | Tests written against the unit engine directly: history, page names, review snapshots. `native-release*` covers the release job for installed Linux units. |
| `e2e-` | Whole journeys through the MCP client with scripted internal workers: sending and readback, idle sending, and editor intake with private saving. |
| `client-`, `mcp-` | The MCP client: chains across servers, startup, availability, configuration. |
| `delegated-`, `worker-` | Signed reading between servers and reading by internal workers. |
| `local-` | The foreground processor and the private administration commands. |
| `manager-` | The editor role. "Manager" is its earlier name, kept in these file names. |
| `removal-` | Removing a memoir and what must survive it. |
| `deploy-`, `release-` | The scripts in `deploy/` and the release archive. |
| `v04-` | Contracts introduced with v0.4 that span several of the families above. |
| `legacy-`, `v0325-` | The one-time import from v0.3. They read the large fixtures described in [`fixtures/`](fixtures/README.md). |

Numbers such as `(#551)` in comments and test names refer to the tracker used before the repository was published.
