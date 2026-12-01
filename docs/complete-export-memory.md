# Complete readable export: source repair and fictional evidence

The complete export command must preserve authorized pages, history, whole
sources and scribe work without making the reader retain every body at once.
This source milestone repairs that command and a separately reproduced misleading
worker activity label. It performs no installation, live export or inference.
The coordinator owns the controlled installation and installed acceptance.

## Diagnosis and scope

At baseline `6ad1a9d`, `exportSnapshot` reads all memoir events with `.all()`,
reconstructs every chain-backed model request into its full logical input, and
retains all source bodies alongside page/history navigation. The remote service
serializes that complete object, its client parses it, and the readable writer
serializes it again and joins complete task-event sequences. Retained inputs
therefore create several simultaneously live copies of the aggregate evidence.
Small fixtures cannot establish that this path fits a growing memoir.

The earlier backup-streaming repairs concern administrator archives. Another change adds
a separate current-page menu method; neither repairs this complete command.
The project's records show reader heap exhaustion after owner export attempts, with
unchanged installed releases. Their timing and this mechanism support export
causality, but no original request-specific trace exists. The fictional failures
below reproduce the mechanism rather than prove the exact historical trigger.

## Implementation

The unchanged `readable-export.ts` command now uses source/event metadata for
navigation and writes complete records incrementally. Sources remain whole;
model-input references reconstruct their exact logical inputs and refuse broken
chains. `Snapshot.json` retains the previous logical schema and audience filters,
with compact JSON formatting. Its checksum covers the actual bytes written.
Task Markdown writes events one at a time; no summary replaces retained work.

Remote `readable-export` is a fixed ordinary-account method. A short-lived Worker
opens the existing SQLite database read-only, validates existing schema/history
initialization and captures one account-authorized read snapshot. It writes and
hashes an owner-only temporary package, exits, then the main reader sends bounded
file chunks. The client verifies file sizes/digests, response completion and the
snapshot checksum before writing `Complete.json`. Capture admits one worker at a
time; another capture receives `export_busy`. Disconnect cancels capture and
normal/error paths remove its temporary directory. A process crash can leave a
private disposable temporary copy. Existing `export` JSON callers remain
compatible through server-side incremental spooling, but old clients still
materialize the result. There is no silent fallback to that old client path.

The read-only Store/Engine option creates no tables, indexes, backfills or
migrations. Local command export uses it too. No system teaching, model tool
schema, retained runner identity, provider choice, task state or allocation rule
changes. A reader restart still loses process-local bridge bindings. Deploying
all current-main teaching is a separate operation; a compatible installation
must deliberately preserve the installed teaching and processor.

An explicit complete scan still costs CPU, disk and I/O proportional to retained
history. The event reader uses the existing memoir/type index to collect selected
sequence/subject/type metadata in sequence order, then reads each authorized
body by sequence. SQLite may sort this small metadata, but no full event body
enters that sort. This avoids native memory growth hidden from the JavaScript
heap limit and does not scan unrelated memoir history. Per-task Markdown uses
the task/sequence index.

## Preserved attempts and repairs

Raw fictional evidence is outside Git under
`/private/tmp/memoir-export-repair/`; the reusable driver is
[`tools/readable-export-cost.ts`](../tools/readable-export-cost.ts).
Its commands create fresh native-unit directories and preserve every child result.
The current local exporter selects a descriptor-owned unit with its scoped credential;
it no longer accepts a bare database path. Synthetic retained rows keep the
original measurement scopes. The historical numbers below describe their recorded
source versions, not a new native-unit benchmark.

- `growth-1`: the driver used macOS `/tmp` rather than its canonical `/private/tmp`
  path. Destination protection correctly refused it. Larger old accumulation
  cases separately aborted before destination reservation. This attempt remains.
- `growth-2`/`growth-3`: complete incremental packages succeeded with a small page
  graph, reaching a 1,307,926,894-byte snapshot and 2,627,607,063-byte package.
  Old accumulation aborted at the 128/256-request cases under a 128 MiB V8 cap.
  Peak resident memory still approached 1,062,192 KiB.
- Reusing model-input lookup statements did not remove that native-memory growth.
  Query-plan inspection then showed `USE TEMP B-TREE FOR ORDER BY` for the
  memoir/type event index. Removing that sort reduced the largest measured peak
  to approximately 646,064 KiB. Independent review later identified that the
  rowid scan visited unrelated memoir history. The final query instead orders
  selected metadata through the existing index and retrieves authorized bodies
  individually. Individual inputs also grow in this fixture, so
  it does not isolate aggregate evidence growth from largest-input growth.
- `record-growth-1`: holds individual inputs fixed, adds 101 current pages,
  197 revisions and 213 sources, and grows 600/3,000/6,000 mixed legacy and
  chain-backed model events. The 6,000-event snapshot is 990,046,389 bytes and
  the complete package 1,979,203,645 bytes. Old accumulation aborts at all sizes;
  incremental local/remote packages and checksums pass.
- `record-growth-2`: moves capture into the temporary read-only Worker and probes
  real authenticated monitor/current-page routes concurrently. No probe fails.
  At 6,000 events, the maximum measured response latency is 343.94 ms. Independent
  review then found full-file transfer hashing still on the main reader; that
  hashing was moved into the worker before final verification.
- The initial remote test returned refusal because the OS temporary path had a
  symlink ancestor. Canonicalizing the server scratch path repaired the fixture
  and production temporary-package path without weakening destination protection.

Final source verification uses the unchanged `record-growth-3` largest fixture,
including six worst-sized 632 KiB inputs among its 6,000 events. After moving file
hashing into the Worker and replacing the full-instance scan with selected
metadata retrieval, the authenticated remote command succeeds:

| Measurement | Result |
|---|---:|
| Exact snapshot bytes | 992,946,183 |
| Complete package bytes | 1,985,003,077 |
| Local command (preceding equivalent capture) | 8.24 s / 358,192 KiB peak RSS |
| Final remote command | 11.43 s / 305,808 KiB client peak RSS |
| Final reader plus temporary Worker | 440,784 KiB peak RSS |
| Server user / system CPU time | 9.96 s / 2.01 s |
| Concurrent monitor/current-page observations | 230 |
| Failed observations | 0 |
| Maximum observation response time | 90.21 ms |

All package counts and the snapshot checksum match the earlier export of that
same fictional snapshot. Both client and reader use 128 MiB V8 old-space caps;
Worker and native overhead still contribute to process RSS. The original
accumulating API aborts under that cap in all matched record-growth cases.
Earlier attempts remain evidence; later results do not overwrite them.

TypeScript and 55 affected Node checks pass after the final query repair. The
12 export checks include local/remote exact snapshots and whole source bytes,
legacy JSON compatibility, chain reconstruction/integrity refusal, permissions,
private-record exclusion, failed transfer markers, traversal/duplicate/digest
refusal, read-only database/WAL equality, responsive observations, busy admission
and disconnected-capture cancellation. Forty hosted-menu/health Python checks
pass. Independent source review and sequential guide reading are recorded at
the worker close; the guide's initial acquisition/cancellation/continuity gaps
and the review's write-phase/main-thread-hashing/dormant-event findings were
repaired. The detailed review reports remain beside the raw fictional evidence.

## Worker activity finding

The monitor lists unfinished task states and completed original replies
separately. A reply may precede the worker's own final saving/completion. The
Python activity renderer labeled any `task_finish` tool result “Finished”, even
when the tool call was refused. It now says “Requested completion”; the engine's
committed `completed` event still says “Finished”. This is a verified standalone
defect, not a demonstrated explanation of the owner's earlier menu/AI mismatch.
A later ordinary-account observation can agree with the menu while an AI retains
an earlier observation; no live state is inferred from this source repair.

## Limits and installation handoff

Memory still includes the page/revision navigation graph, task/message/publication
metadata and the largest individual source or reconstructed model input. The
fixture does not establish whole-product 100× capacity, model editorial quality,
huge single-source capacity, or cross-host recovery. A 128 MiB V8 old-space cap
is not an OS memory cap; CPU/native allocations and worker overhead are measured
separately. Linux containment and concurrent retained processing need their own
check before a live large export.

Install only after preserving active native session continuity. Keep the
current processor, retained fingerprints and installed system teaching unless a
separate reviewed transition is chosen. Stage the compatible reader/client,
verify fictional exports under target-host resource containment, then use a
fresh private destination for the account-authorized installed check. Update the
menu's source to its already merged current-page route independently of the
complete export; avoid replaying the old menu package path as a demo shortcut.
