# Testing Memoir

## Find the tests for a behavior

Start with the behavior your change could affect. The table points to representative
tests that own those checks. Run the relevant files with `node tools/run-tests.ts`
from the repository root. Use the [verification rules below](#propose-a-change)
to decide when a change also needs broader coverage.

| Behavior | Tests to run or extend |
| --- | --- |
| A fresh reader receives whole authorized pages after required preparation. | [Preparation delivery](../test/preparation-delivery.test.ts) for read credit and withheld pages. [Reading cost](../test/reading-cost.test.ts) for what an outside read or search says is still to deliver, and a page with its required pages in one result. [Instruction delivery](../test/instruction-delivery.test.ts) for the information a worker actually receives at each step. |
| A source-backed report is saved once and can be found and checked later. | [Sending and readback](../test/e2e-sending.test.ts) for the path through the outside tools and a fresh reader. [Session reports](../test/session-report.test.ts) for reconciliation, confirmation and reopening. [Source passages](../test/source-passages.test.ts) for exact text and fresh evidence receipts. |
| Other accounts and connected memoirs only receive what they may read. | [Session reports](../test/session-report.test.ts) for local account boundaries. [Connected worker reads](../test/worker-chains.test.ts) for separate services, revocation and recovery. |
| Independent review applies to the exact proposed changes. | [Structural companions](../test/structural-companions.test.ts) for policy changes and approval freshness. [Review snapshots](../test/native-review-snapshots.test.ts) for retained frozen content. |
| Interrupted work resumes with its original assignment and fresh preparation. | [Restore and handoff](../test/unit-restore-handoff.test.ts) for durable drafts and sources. [Process interruption](../test/pi-durable-runner.slow.test.ts) for interruption during a tool call or model request. |

Extend the test that owns the behavior. Use a small scripted check when the expected
result can be stated exactly at one boundary. Use a journey through the normal
interfaces when the guarantee depends on several roles or processes. Reuse valid
fictional setup. Keep intentionally invalid or historical inputs explicit so a
refusal test can show which check it actually reached. Keep a test next to the
owning behavior under `test/`, with the existing case or file when it fits.
Use a new `*.slow.test.ts` file for a journey that needs real processes, restart,
or release scripts and takes seconds. Put reusable fictional model scenarios
under `tools/fixtures/` with their owning trial driver. Name the guarantee in
the test, and add a route to the table when it would help the next contributor
find a new test family.

For example, run `node tools/run-tests.ts test/e2e-sending.test.ts` to check
report submission through readback. A scripted worker refusal reports its role,
tool call number, expected result and actual code. To rerun just the readback
case, use `node tools/run-tests.ts --test-name-pattern='one report keeps knowledge'
test/e2e-sending.test.ts`.

Use a fictional real-model scenario when success depends on what the assistant
understands, decides or writes. The [changing-memory fixtures](../tools/fixtures/scribe-growth.md)
provide a starting point. State the task and evaluation criteria, keep the
original sources, and record the model and exact source revision. Follow the
[Manual's trial requirements](../manual/document-craft.md#designing-teaching-and-testing-behavior)
and obtain applicable provider authority before a real-model run.

On pull requests and on every push to `main`, **Scripted PR checks** runs typechecking, the core and report readback checks, both viewers’ tests, and an Atlas test using two independent fictional servers. The job identifies the tested commit. The separate **Fictional native Linux unit acceptance** workflow exercises a packaged reader and processor on a disposable VM. Maintainers can run it manually for a release candidate.

## Propose a change

Start with the [contributor guide](../CONTRIBUTING.md) and the chapter of the [Manual](../manual/README.md) that owns the behavior.

The implementation is the Node package at the repository root. It requires Node 24.4
or later in the Node 24 series. From the root, install the pinned dependencies with
`npm ci`. If you keep several worktrees, use `tools/install-deps.sh` instead: it
clones the same dependencies from one store per lockfile shared by every
worktree (`$MEMOIR_DEPS`, default `~/.cache/memoir-deps`, about 630 MB each), so a
worktree adds almost no disk, and it runs `npm ci` where cloning is unavailable. Use the verification table below to choose
`npm run check` and the smallest set of tests that exercises the changed
contract. Run your chosen files with the test runner, for example
`node tools/run-tests.ts test/preparation-delivery.test.ts`. The runner cleans up
temporary fixtures after execution. A missing literal file selection refuses
before any test runs. Node still handles quoted globs. Test options and common
preload options accept separate values. Use `--option=value` for other Node value
options. The runner limits file concurrency to four (fewer on
small machines). It still executes every selected test and assertion. Override
deliberately with `--test-concurrency=1` or another explicit value. This cap reduces
peak load, not necessarily full-suite elapsed time. Do not run several suites concurrently
on one development machine; the coordinator owns the full integration run.

For ordinary feature iteration, start with `npm run test:core`: native unit
ownership, contributions, complete delivery, companion publication and advisory
recommendation authoring with explicit preparation delivery. Its
shared factory, `test/native-helpers.ts`, creates one admitted unit with minimal
fixed teaching and no worker, listener or provider. Use `test/preparation.ts`
without importing durable-worker helpers when a test only needs reading.
A representative provider-free run on November 3, 2026 passed 37 checks in
6.07 seconds wall time (5.86 seconds in the test runner). This measures this
coverage on one development host, not a full-suite speedup or a latency guarantee.
Add the changed contract’s owning tests; this lane does not certify the whole
runtime. `npm run test:conversion` selects historical conversion coverage;
`npm run test:slow` holds subprocess, crash and package checks. `npm test` still
includes heavier in-process integration/conversion coverage, and `test:all`
retains all current coverage. `test/helpers.ts` composes the same native unit
with explicitly separate fictional host resources and feedback. Use the lighter
native factory when those host services are unnecessary. Raw released-storage
fixtures serve historical conversion and preservation, never ordinary runtime.
Prepare companion paths explicitly before editing or reviewing.
The native child-creation check uses three explicit `prepareEdit` calls for two
targets: the current parent before drafting, then the parent and child before
review. These inspect six old/proposed path entries even with no companion text.
Ordinary reading supplies no edit credit; estimate this work before migrating
larger fixtures.

For the one-time v0.3 import contract, use
`node tools/run-tests.ts test/legacy-unit-conversion.test.ts test/legacy-protected-memory.test.ts test/account-current-input.test.ts`.
These check exact retained memory, both audiences, reviewed history loss, fresh
authority, safe retries and adversarial omissions. The protected-memory cases
use one released source-backed ordinary/private corpus. Other historical producer
fixtures remain available for targeted investigation; they are not a promise that
every old workflow or source version imports. Refusal tests must reach the
intended validation, not merely share an error code with invalid setup.

For ordinary report delivery and continuation, use
`node tools/run-tests.ts test/session-report.test.ts`. This native owner joins
bounded batch/source reading, retained drafts, concurrent reconciliation, one
publication/reply, confirmations, issues, test feedback, audience checks and reopen.
These scripted checks do not establish model curation quality.

For native snapshot/publication work, add
`node tools/run-tests.ts test/native-review-snapshots.test.ts test/structural-companions.test.ts`.
It checks descriptor-bound reopen, exact frozen content, shared review/publication
references, host evidence expansion, corruption and companion policy review.
`test/stage-snapshot-scope.test.ts` separately owns the existing 3-versus-300-page
decode/rename comparison; use it when those algorithms change. Its large fixture
is not part of the cheap ordinary lane. `test/review-snapshots.test.ts` owns
historical inline storage, runtime refusal and byte-preserving offline compaction.
A provider-free run on November 4, 2026 passed these seven checks in 3.95 seconds
wall time. This is a focused coverage cost, not a speedup or full-runtime claim.
These focused choices do not replace the impact table or full integration gate.

For local history, structural metadata/retirement and new page names, use
`node tools/run-tests.ts test/native-history.test.ts test/native-stage-structure.test.ts test/native-page-names.test.ts`.
These native owners retain exact source/history investigation, descriptor reopen,
private editor-task refusal, metadata without reading credit, retirement and
name-syntax refusals. A provider-free run on November 4, 2026 passed 13 checks in
4.31 seconds wall time. This is focused coverage cost, not a comparative speedup.
`native-history.test.ts` also owns historical access, preparation and audience
checks through the same native fixture. `native-stage-structure.test.ts` owns local structural metadata;
`foreign-doors.test.ts` owns authenticated foreign authoring and current-source
revocation. `page-names.test.ts` retains raw old-schema conversion. Add the
actual owning files when changing those contracts.

For provider-resource changes, add `test/provider-retry.test.ts`,
`test/unit-foundation.test.ts`, `test/account-monitor.test.ts` and
`test/batch-progress.test.ts`. This group passed 45 scripted checks in 11.62
seconds wall time (11.47 seconds in the runner) on that host, without a real
provider. It covers native retry/reopen, host receipt durability, availability
and private-care observation; use the owning recovery/process files for changes
there. `provider-retry` composes the native unit with an explicit separate host
store on creation and reopen. The shared native `setup()` also selects resources and feedback
explicitly, as separate host attachments. Do not teach
ordinary tests to read or write portable resource rows.

Choose verification by impact, using the broadest applicable row, and state
both what ran and why it covers the change in the PR. A common test helper is
shared infrastructure, even when all changed files live under `test/`.

| Change | Required checks before its PR |
|---|---|
| Inert prose, links or comments only | Check links, factual/decision coverage and diff; no unrelated runtime suite. |
| Test-only change | Run the changed test files; typecheck TypeScript changes. Preserve the same assertions and failure cases unless their contract deliberately changes. |
| Bounded implementation with a clear owning surface | Typecheck, focused unit tests and the relevant integration/crash/recovery files. Name the affected contract and selected coverage. |
| Shared engine/Store, authorization, publication, teaching/command surface, dependencies, runner, common test helpers, deployment or uncertain impact | Typecheck and full fast + slow suites, with affected focused checks during development. |

`instructions/` is executable teaching, not inert documentation. Documentation
examples used by tests are executable too: a change to `docs/release-install.md`
needs `test/release-install-guide.slow.test.ts`. If the impact cannot be bounded
confidently, use the full suites. This is not permission to ignore a failure or
label a shared change local to avoid testing.

Run full fast and slow coverage once on the integrated runtime candidate before
merge to the release branch or deployment, and on every release candidate. Use
`npm run test:all` for both suites, or `npm test` then `npm run test:slow`. Require
zero failures and cancellations and evidence that every required check ran.
A failure already present on the base still blocks promotion. Leave the
candidate in draft, keep the first failure evidence, and fix the cause or verify
a repaired base before adding more release changes. Record optional skips with
their reasons. The quick PR check and focused runs remain useful during repair.

Use a Mac with BSD tools, zstd, plist support and filesystem cloning for the
complete suite. For native service or packaged release changes, also run the
[disposable Linux job](systemd-service.md#exercise-a-disposable-linux-installation).
For archive/install guide changes, run
`test/release-install-guide.slow.test.ts` and `test/release-streams.slow.test.ts`
with GNU tar on Linux. For dependency installer changes, keep the shared-store
check on a clone-capable volume and verify the actual locked npm fallback on
Linux with cloning unavailable. Reassess this split when maintainer access or
measured wait times change.

Record the commit, lockfile digest, runtime, host capabilities, commands and
results outside disposable worktrees. The coordinator may reuse passing
evidence where runtime, dependencies and relevant source and environment are
unchanged. Inert prose alone does not invalidate that evidence. A required
capability skipped or missing from a run still needs a passing receipt.

### Keep the suite useful

When a change touches a contract or test helper, check that its affected tests
still reach the behavior they name. During the pre-version Manual audit, use the
behavior table above and recent failure and timing evidence to find stale,
duplicate, flaky or costly cases. Review the owning tests first. For each
proposed retirement or consolidation, name the guarantee and show where it is
still exercised, including its important refusal or recovery case. If the
guarantee itself changes, record the product decision and update the Manual.
State the evidence in the pull request and preserve prior failure receipts.
A smaller test earns its place when it still exercises the relevant boundary.

Slow tests are named `*.slow.test.ts`: whole processes, kill/restart drills,
released commands and release scripts. A new test goes there only when it needs
such processes and takes seconds. Each suite gets a private temporary directory
removed afterward; direct `node --test` keeps its fixtures. Every test must remain
safe in parallel: isolated temporary data and port 0, never a fixed path/port.
Actual provider trials remain separate, with their configuration and authority.
Preserve failures and useful evidence. Evidence is what Git and the lockfile cannot
regenerate: logs, results, databases and executed drivers. Never retain a copy of
tracked source, a source archive or installed dependencies; record the commit and
lockfile digest instead. A thousand identical extractions once made a synced
evidence folder unusable.

For an archive-stream failure, set `MEMOIR_STREAM_EVIDENCE_DIR` to an existing
absolute directory outside the runner's temporary directory, then run
`node tools/run-tests.ts test/release-streams.slow.test.ts`. This file retains
its fictional fixtures there and prints their paths. Archive traces, extractor
start/exit records and timeout process snapshots distinguish observations from
later hypotheses. The option leaves deadlines and assertions unchanged; unset
it for ordinary fixture cleanup. Retain failed evidence before another run.
The controlled producer checks the extractor's actual completion marker during
its bounded wait. Filesystem notifications are not completion evidence. A
mock-clock regression creates the marker after the first absent observation
without delivering a notification, and checks the unchanged missing-marker deadline.

For a connected-reading diagnostic, set `MEMOIR_CONNECTION_EVIDENCE_DIR` to an
existing absolute directory outside the checkout and runner temporary directory,
then select `test/v04-unit-chains.test.ts`, `test/worker-chains.test.ts` and
`test/worker-door-identity.test.ts`. These three fictional fixtures create new
private roots there and retain their original database families after orderly
close. The unit fixture also captures current fault/failed/stopped durable
conversation files after harness-close handling and owner release, before native
cleanup removes them. Successful terminal conversations still receive normal native cleanup.
Copies under `captured-durable` include the present sidecars and a byte-checksum
manifest. Only current fixture paths and runs supply capture authority; stored
historical paths are never followed. Each fixture prints its retained path.
`connection-trace.jsonl` records HTTP and
body-read milestones, worker authority/operation errors with causes, tool results
and prior scripted actor results before teardown. It never consumes responses
ahead of the caller. Traces buffer until teardown; already pending spans may
append later. Instrumentation adds work and cannot establish why an earlier run
failed. These roots are diagnostic records, not consistent snapshots or restore
packages; never reuse them as fixtures. Unset the option for normal cleanup.
Deadlines, scenario assertions and privacy checks are unchanged.

For signed-reading administration diagnostics, set `MEMOIR_DELEGATED_EVIDENCE_DIR`
to an existing private absolute directory outside the checkout and runner
temporary directory, then select `test/delegated-admin.test.ts` and
`test/delegated-admin.slow.test.ts`. These tests retain fresh fictional native
and explicitly legacy fixture roots for admission, signed reading and authority
export/import. Unset the option for normal cleanup. Retained roots are evidence,
not serving units or reusable test inputs. After closure, inspect originals only
as bytes; further SQLite inspection needs a new complete verified disposable
family copy. This option changes no assertion, deadline or provider authority.

For native reviewed task-stop diagnostics, set `MEMOIR_TASK_STOP_EVIDENCE_DIR`
to an existing private absolute directory outside the checkout and runner
temporary directory, then select `test/unit-task-stop.test.ts` and
`test/unit-task-stop.slow.test.ts`. They retain fresh fictional unit families,
command traces and byte manifests after closure. These are diagnostic records,
not serving units or reusable fixtures. Inspect closed originals only as bytes;
any later SQLite inspection needs a new complete matching verified disposable
family copy. Assertions, eligibility, deadlines and provider authority stay unchanged.
Unset the option for ordinary runner cleanup.

For native package diagnostics, set `MEMOIR_PACKAGE_EVIDENCE_DIR` to an existing
absolute directory outside the checkout and runner temporary directory, then run
`node tools/run-tests.ts test/unit-package.slow.test.ts`. It retains the actual
candidate archive, extracted package, fictional unit/client/capture and command
trace. The test uses the committed candidate, not uncommitted source edits.
For the real older-schema backup/deploy fixture, use
`MEMOIR_BACKUP_RELEASE_EVIDENCE_DIR` with `test/backup-release.slow.test.ts`.
It retains both fictional code packages and the exact backup/checker artifacts.
These options preserve failures without changing assertions or deadlines; unset
them for ordinary fixture cleanup. Retained diagnostic roots are evidence, not
serving installations or reusable test inputs.

For ordinary closed-handoff restore work, start with
`node tools/run-tests.ts test/unit-restore-handoff.test.ts test/unit-restore.test.ts`.
The native durable dated-review story owns same-task assignment/draft recovery,
normal runner cleanup, fresh preparation and strict movement refusal. It replaces
the former complete-instance dated-review restore consumer; unrelated scheduling
and legacy backup-format checks retain their own owners. Shared validator changes
still require the full integration gate.

For the exact held-snapshot restore operating story, set
`MEMOIR_RESTORE_EVIDENCE_DIR` to an existing private absolute directory outside
the checkout and runner temporary directory, then run
`node tools/run-tests.ts test/unit-restore-operator.slow.test.ts`. It retains
fresh fictional unit families, requests, command results, process cessation
observations, constructor traces and byte manifests, including failed attempts.
After closure, inspect retained originals only as bytes; any further SQLite
inspection needs a new complete, verified disposable family copy. This exercises
controlled foreground processes and private commands, not installed services or
global cessation. Unset the option for normal fixture cleanup.

Tests must also tolerate other machine load, where one step can take many times
longer than usual. Wait for an observable condition
with a generous deadline (60 s for a fixture wait, 120 s for a subprocess hang
guard) instead of sleeping for a guessed time. When a test checks a product
deadline, expire it on a mocked clock (`t.mock.timers`) once the state under
test is reached.

A pull request that changes outside-AI teaching or the tool surface reports
`node tools/session-cost.ts --baseline CHECKOUT` beside `teaching-size`. It
drives one scripted typical session (startup, three page reads, two memory
items, a source, a report, send and wait) through an in-process Memoir MCP
client in front of a fictional server and counts the tokens Memoir puts into the AI's context, by
category, against the base revision checked out at `CHECKOUT`. Each checkout runs its own
committed diagnostic and tokenizer; historical drivers may construct a different
fixture topology. The current driver seeds ordinary pages through native
publication, verifies all three page bodies and the final reply, and makes no
provider calls. Compare delivered context costs, not fixture-construction speed.
Each increase is explained.

For a bridge or integration change, read and maintain the
[integration guide](bridge-building.md) and the affected host guide. Keep essential
instructions and fictional fixtures in Git so another developer can reproduce
the result. Keep credentials, real memory, exports and private execution records
outside the checkout.
