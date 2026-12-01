# Deploy Memoir with one command

Installed Linux units using `memoirRuntime: "unit"` use the
[native release job](#release-installed-native-linux-units). Older shared-instance
installations use the [legacy instance command](#deploy-a-legacy-shared-instance).

## Release installed native Linux units

Use [native service setup](systemd-service.md) for first registration. The
release job operates on existing native readers, processors, routine backup
services and timers, and optionally their hosted MCP client. Select a same-schema
release with exact typecheck and full-suite receipts. A deployment that accepts
known inherited test failures must record that exact authorization and comparison.

Install the reviewed `deploy/memoir-native-release.py` and its adjacent
`native_release_*.py` and `native_release.py` modules together in a canonical
root-owned directory whose ancestors are root-owned and writable only by root.
Use Python 3.11 or later. Retain this exact tool alongside the private plan until
the deployment or its recovery ends. The application commit is selected
independently from the release-tool version.

For each selected predecessor and the candidate, create a Git archive of the
commit using the `next/` prefix. The `inventory` subcommand runs on either the
build machine or Linux host. It prints the runtime file checksums for the archive.

```sh
git archive --format=tar --prefix=next/ "$COMMIT" > "$ARCHIVE"
python3 -B deploy/memoir-native-release.py inventory "$ARCHIVE"
```

Use a new root-owned 0700 stage on the host. Place the exact candidate archive
there as `candidate.tar` and the private operator selection as `selection.json`,
both mode 0600. Keep the plan, receipts and archives outside Git and shared
storage. The selection has these fields.

| Field | Reviewed value |
| --- | --- |
| `candidate`, `sources` | Full candidate commit and a map of full commit IDs to their `inventory` output. Include exactly the candidate and each selected predecessor. |
| `testGate` | `commit`, `lockSha256`, `typecheckExitCode` (0), `fullCoverageComplete` (true), `fullLogSha256`, `comparisonSha256`, `failed`, (0) and `addedFailureOccurrences` (0). The native release tool rejects a failing required suite, including inherited failures. |
| `releaseDirectory`, `dependencyDirectory` | Existing release-parent and dependency-pool directories. The pool entry uses the first 16 hex characters of the pinned lockfile SHA-256. |
| `node`, `nodeSha256`, `serviceUser` | Existing absolute runtime selector, SHA-256 of its executable and the dedicated service account used by the selected units. |
| `protectedFiles`, optional `configDirectory` | Absolute paths of protected configuration files. The optional directory adds all its `*.json` files. Include each processor's selected configuration. Unit descriptors and selected client configuration are always included. |
| Optional `groupWritablePredecessor` | One reviewed predecessor commit with existing service-group write bits. The installed files still have to match its full manifest. |
| `units` | Ordered array. Each entry has `name`, `directory`, `rotation`, `port`, `timer`, and three objects named `reader`, `processor`, and `backup`. Each object has a literal `service` name and its full `release` commit. Put personal before shared when both are selected. |
| Optional `client` | Its literal `service`, full `release`, loopback `port`, absolute `config` path, extra `stateFiles` (including the configured OAuth database when present), and `contexts`, a map from each selected unit name to a currently working outside context ID. One witnessed context can cover more than one memoir. |

Run the host commands below as the release administrator. `TOOL` is the
absolute Python script path and `STAGE` is the private directory. Run each
line after the preceding command succeeds.

```sh
/usr/bin/python3 -sEB "$TOOL" stage "$STAGE"
/usr/bin/python3 -sEB "$TOOL" preflight "$STAGE"
/usr/bin/python3 -sEB "$TOOL" launch "$STAGE" "$PLAN_SHA256"
```

`stage` installs the exact code into a new immutable release path or validates
an existing exact copy. `preflight` probes both deploy locks and inspects the
host without changing services or installed teaching. It checks runtime
and dependency identities, free space, complete profile fingerprints and
parser results for original and proposed files, timer targets and windows,
current unit placement, teaching, incidents, holds and processor ownership.
It records the private `plan.json` and prints its digest. Review that plan,
including the client decision and test gate, before passing its exact digest
to `launch`.

The transient systemd service survives loss of SSH and holds both server
deploy locks through its last verification. It rechecks the reviewed plan,
makes and byte-verifies each unit's routine backup, and stops its processor
then reader. After both have ceased and processing ownership is released, it
applies a needed teaching update through the offline native updater. It
replaces only the reviewed exact source path in WorkingDirectory and
ExecStart, preserves ownership and modes, and checks new process identity and
readiness. The client follows only after the unit checks and only when the
existing import-closure comparison finds a change or cannot establish equality.
Its configuration and existing state files stay in place.

Use `status "$STAGE"` to find the current account challenge or inspect a refusal.
Perform a signed-in read through each requested memoir and observe the serving
release. For the client step, repeat the reads in the recorded existing outside
context. Then pass the values reported by `status` to `answer`, one `--context`
per requested memoir.

```sh
/usr/bin/python3 -sEB "$TOOL" status "$STAGE"
/usr/bin/python3 -sEB "$TOOL" answer "$STAGE" "$REQUEST" "$RELEASE" "$INVOCATION" --context "$MEMOIR=$CONTEXT"
```

The job challenges only while the candidate is serving. It refuses invalid
answers without ending the wait. Expiry or an explicit `answer ... --reject`
leaves the serving unit available and pauses progression. After inspecting
the private progress, `launch "$STAGE" "$PLAN_SHA256" --resume` issues a fresh
challenge on the current serving invocation. Wait for `job.state` to reach
`complete` and verify agreement with the host observations.

If a stop or an uncommitted update was interrupted, the tool can restart
the predecessor after verifying its exact profiles, teaching and process
ownership. A committed update moves forward through the exact candidate.
When its successful command receipt was lost, use
`recovery-evidence "$STAGE" "$PLAN_SHA256" "$MEMOIR"` to inspect the exact
durable update record and its closed backup bytes. After reviewing those
private results, bind the printed digest with
`approve-forward "$STAGE" "$PLAN_SHA256" "$MEMOIR" "$EVIDENCE_SHA256"`
and resume. Preserve the private plan, journal and receipts when a hold,
unmatched receipt, failed service or uncertain process requires investigation.
Recover using the recorded phase. A database restore or replay of an uncertain
teaching update would violate the release procedure.

## Deploy a legacy shared instance

One command installs the server reader and server processor from one commit,
on every server instance the [configuration](#configuration) lists, and moves
the server's [Memoir MCP client](#the-memoir-mcp-client) to it when the MCP client's code changed. The personal macOS menu is installed and updated separately;
complete its [source migration](hosted-menu.md) and the
[external integration migration](repository-scope.md)
before using this deployment script. From any checkout of the repository on the administrator's Mac:

```sh
deploy/memoir-deploy.sh                          # current origin/main, every instance
deploy/memoir-deploy.sh 1a2b3c4                  # any commit or branch
deploy/memoir-deploy.sh --instance garden 1a2b3c4   # one instance: a retry or a rollback
deploy/memoir-deploy.sh --instance garden --mcp-client 1a2b3c4   # one instance, then the MCP client
```

A routine deploy takes about a minute per instance. Each instance's services are down for a short part of
it: stopping them, about 10 seconds for the server backup of the 1.3 GB
database, and starting them again. Copying the backup to the Mac and checking it
there add about 20 seconds, after the services are back. The first
deploy after a dependency change also installs dependencies. Run it after every
merge you want running. It is safe to repeat with the same commit.

The clientless route uses a separate, one-time [public HTTPS setup](public-https.md).
Its Caddy proxy holds only requests that have not reached the reader; it never
replays a sent POST after a lost response. There is no local-client retry layer. The routine deploy does not install Caddy,
change its configuration or open firewall ports.

## Context-readership indexes

The first writable open adds indexes for page credits and local external context
identity. It removes only the retired `page-read-decay` derived records and
`read-decay-v1` marker. Original credits, session-start events, pages, evidence and
daily counters are preserved. The new metric reads those originals; it needs no
history backfill or periodic work. Read-only opens make no schema changes.

Use the normal verified pre-update backup. Index creation costs grow with retained
credits and sessions. A code rollback rebuilds the old delivery summary from daily
counters on its next writable open; upgrading again removes that derived summary.
No administrator SQL cleanup is needed. Backup schema fingerprints include indexes:
restore a pre-update backup using the matching pre-update release, then upgrade.

## Versions

Every deployed commit gets a readable version such as `v0.1.4`, kept as a git
tag on `origin`. The first two numbers are the series in
[`VERSION_SERIES`](../VERSION_SERIES). Series `0.4` identifies releases of the
native unit runtime. Operators moving an existing `0.3` installation follow the
[one-time transition](v03-operator-transition.md). The earlier `0.2` series began with its
migration (#553). Change the series by editing that file
in an ordinary pull request. The deploy reuses a commit's existing `v*` tag; otherwise it
tags the commit with the next number in the series (`v0.1.0`, `v0.1.1`, …) and
pushes the tag once the release has passed its checks. Redeploying a commit
therefore keeps its version. MCP hosts see the version as `serverInfo.version`
(`development` from an undeployed checkout). Releases are still compared by
commit, never by version.

Changing the series prepares source; it publishes no tag and installs nothing.
For an independently operated installation, use the
[published-release procedure](release-install.md), then local setup or update.
The hosted command above depends on the administrator's Mac/SSH/systemd setup.

This is dogfood mode: deployment can restart the reader and internal processor.
Reading sessions and held drafts remain in SQLite. Direct HTTPS hosts continue
with the same startup context ID; an in-flight response
can be lost, so inspect effects before repeating a contribution. The proxy never
replays a POST it already sent. See [public HTTPS](public-https.md).

Before the first release without legacy clients, complete the
client retirement cutover. Open legacy sessions
cannot use the removed AI protocol. Native host configuration thereafter stays
independent of routine service deployments.

## Optional upstream availability notices

The [availability guide](update-availability.md) explains private GitHub access,
bounded daily metadata checks and owner AI notices. Enabling checks does not
install updates or replace this guide's update and verification steps.

## What it does

The release is built, checked and tagged once. Then each selected instance, in
configuration order, gets steps 2 to 4; the first failure stops the deploy
before the next instance, including a refused update (the server half's exit
status 2). Whether it stops or finishes, the deploy prints the release each
instance's reader runs, so a stop part way says which instances have the new
release. Mixed releases require verified command compatibility; a shared
version series alone is not sufficient. For compatible updates, repeat the deploy, or
deploy one instance with `--instance NAME`, once the cause is fixed. Pruning
(below) waits until every selected instance is done, and so does the
[MCP client](#the-memoir-mcp-client) step, which follows a deploy of every
instance or, with `--mcp-client`, of one.

1. **Builds and checks the release** under
   `~/Library/Application Support/Memoir/releases/COMMIT`: the commit's package
   in the release's `next/` directory, plus a `next/RELEASE` file holding
   `VERSION COMMIT`. Every release keeps this internal `next/` path, which the
   services and server scripts use ([`release-archive.sh`](../deploy/release-archive.sh), D-561).
   A commit with the root package is archived without `manual/`, `.github/`
   and the top-level guides (the script's exclusion list also names `workspace/`
   and a decision log, which are not in this repository); a commit from before D-561 (a
   rollback) already has `next/` and is archived as it was. Deploy from a
   current checkout: an older checkout's script cannot archive a later commit
   and fails at this step, before tagging or touching the server.
   Commits from before versions (no `VERSION_SERIES`) get the bare commit, which
   their code reads, and report its short hash.
   Node dependencies are installed once per lockfile and shared.
   A new commit is typechecked and runs the update and monitor tests.
2. **Ships it to the server** as `/opt/memoir/d459-releases/COMMIT` (root-owned),
   once, and runs the [server half](../deploy/server-deploy.sh) for the
   instance, which:
   - stops the processor and then the reader. The processor gives in-flight
     model requests ten seconds, cuts off the rest, settles each as a failed
     request (zero on a subscription route) and exits; the next start sends
     them again ([processing guide](local-processing.md)). A processor still
     running after two minutes is killed. The reader answers held waits at
     once and finishes calls already received; it is killed after 30 seconds;
   - runs the [routine update](local-update.md) as the service account: a
     SQLite backup with checksum, ending stranded work and installing
     compatible teaching;
   - points both systemd units at the release through one drop-in,
     `release.conf`, keeps them [supervised](#restart-after-a-crash-or-reboot)
     through another, `supervise.conf`, and restarts them;
   - refuses, before stopping anything, when another systemd unit already runs
     a scheduled backup of the same instance (adopt it with `backupUnit`),
     when the backup service or timer has drop-ins in
     `/etc/systemd/system/BACKUP_UNIT.service.d` or `.timer.d`, or when the
     reader's or processor's `ExecStart` or `Environment` names a path under
     the releases directory: the deploy rewrites none of these, so they would
     keep running older code beside the release it selects. It then points the
     instance's [scheduled backup](#scheduled-backups) at the release and
     enables its daily timer;
   - waits until the reader's startup line and the processor's ready line both
     report the deployed version and commit, then fails unless systemd runs
     the backup service's one `ExecStart` from the release and fires its timer
     at `backupAt` alone, and reports the ports the reader's main process
     listens on.
   - on the one instance whose configuration sets `feedback`, installs the
     developer feedback command,
     `/usr/local/bin/memoir-feedback`, bound to the release's inspector and
     that instance's database, and fails unless that command reports the
     deployed commit. Other instances leave it alone.
   Then it copies the instance's new backup to its own Mac folder and runs the
   restore drill with the instance's own pre-update release ([off-server copies](#off-server-copies)).
3. **Updates the instance's Mac backup schedule**, its own launchd agent. External host integration source and
   configuration are maintained separately. An old `local.codexSource` setting
   refuses deployment before fetch or staging; migrate its consumers separately
   and remove the setting before deploying.
4. **Verifies** each account file in the instance's `verify.accounts` against
   the deployed version, over a temporary forward on the administrator's SSH
   route to the instance's reader port (`verify.port`)
   ([`verify-accounts.ts`](../deploy/verify-accounts.ts)). It first stops
   unless `verify.port` is a port the instance's reader listens on, so a port
   naming another instance's reader, whose accounts may accept the same
   tokens, cannot pass; a release from before instance settings does not
   report its ports, and the deploy says `verify.port` is unchecked. The step fails when
   an account does not report the release, and the deploy refuses to start
   while any instance lists no accounts. Each account asks the reader's
   `/v1/commands` for its contract, then runs the context-free `monitor`
   account command, whose answer names the release; this creates no reading
   session. The Memoir MCP client has its own health check (below).

Once every selected instance is done, the deploy prunes old releases on the Mac
and, once, on the server ([backups and rollback](#backups-and-rollback)).
Each instance that passes verification appends a line with its name, version,
commit and duration to `~/Library/Application Support/Memoir/deploy-log.jsonl`.
The menu says **Version mismatch** when the menu and server run different commits.

## The Memoir MCP client

The hosted [Memoir MCP client](client.md#configure-and-run) is a service of its own on
the server, not a memoir instance: it has no memoir database or processor.
Its OAuth database and private client state are separate from instance backups.
Preserve the configuration’s adjacent `.state` directory across updates; see
[client state and recovery](client.md#private-context-state). With a
`mcpClient` entry in the [configuration](#configuration), each deploy of every
instance (or `--instance NAME --mcp-client`) compares, once every selected
instance runs the release, the MCP client's code in the release it runs with the
new release's ([`mcp-client-deploy.sh`](../deploy/mcp-client-deploy.sh), run from the
new release on the server under the server lock):

- **Unchanged:** the deploy prints `MCP client unchanged, left on RELEASE` and
  leaves the MCP client alone to avoid unnecessary interruption. It keeps running,
  and reporting, its earlier release. A changed MCP client retains intact AI contexts
  when their private state and configuration remain in place.
- **Changed:** the deploy writes the unit's `release.conf` drop-in
  (`WorkingDirectory=` the new release, as for instances), restarts it and
  waits up to a minute until the unit is active, its process runs in the new
  release and `127.0.0.1:PORT/v1/mcp` answers an unauthenticated request with
  its 401 challenge. Otherwise it prints the unit's recent journal, puts the
  drop-in back as it was, restarts the MCP client on the release it ran and
  checks it answers there, and the deploy fails, after every instance was
  deployed, without pruning. A later deploy finding the MCP client down on the
  new release restarts and checks it there.

The MCP client's code ([`mcp-client-code.ts`](../deploy/mcp-client-code.ts)) is
`src/client-main.ts`, every module it imports, directly or not, the files and
directories those modules read beside themselves (the icons in `public/`, the
teaching in `instructions/`), and `package.json` with `package-lock.json`.
`RELEASE` is left out: it differs in every release. A module importing by a
computed name, or reading beside itself in a way it cannot follow, counts as
changed, and so does one importing JavaScript or starting or reading a file by
a path relative to the working directory; a test fails if the list misses an
import TypeScript sees. Most releases that change server code change the
MCP client's too: it loads the engine and store modules through the shared
command code, and reads the teaching in `instructions/`.
`node deploy/mcp-client-code.ts DIR --list` prints the list for a checkout or
release. A release from before MCP client deploys leaves the MCP client alone, and
says so. An `--instance` run without `--mcp-client` leaves it alone too.

When even the release it ran does not answer, the failure message names that
release, which pruning keeps; to select it by hand, on the server:

```sh
printf '[Service]\nWorkingDirectory=%s\n' PREVIOUS | sudo tee /etc/systemd/system/UNIT.d/release.conf
sudo systemctl daemon-reload && sudo systemctl restart UNIT
```

### Adopt the MCP client

An MCP client set up by hand joins the deploy once; its configuration, OAuth state
and port stay. The deploy refuses, before restarting it, a unit whose own file
sets `WorkingDirectory`, any drop-in besides `release.conf` (distribution-wide
`service.d` drop-ins included), and an `ExecStart` or `Environment` naming a
path under the releases directory. Its `port` cannot be an instance's
`verify.port`. With the MCP client running:

1. `systemctl cat UNIT` on the server. Its `ExecStart` must run
   `src/client-main.ts` relative to the release (`WorkingDirectory`), with its
   configuration outside the releases; note its `--listen` port. Fold any
   drop-in into the unit file.
2. Move the release selection into the drop-in, without restarting: put the
   unit file's `WorkingDirectory=` line, unchanged, into
   `/etc/systemd/system/UNIT.d/release.conf` under `[Service]`, delete it from
   the unit file, then `sudo systemctl daemon-reload`. `systemctl show -p
   WorkingDirectory UNIT` still names the same release, and the running
   process is untouched.
3. Add `"mcpClient": {"unit": "UNIT", "port": PORT}` to the configuration.
4. The next deploy of every instance (or `deploy/memoir-deploy.sh --instance
   NAME --mcp-client` for an instance already on the release) compares and
   restarts the MCP client only if its code changed.

## Restart after a crash or reboot

The deploy installs `supervise.conf` beside `release.conf` for both units and
adds both to `multi-user.target`, so systemd starts them at boot and restarts
one that exits on its own, ten seconds later:

```ini
[Unit]
StartLimitIntervalSec=600
StartLimitBurst=5
[Service]
Restart=always
RestartSec=10
RestartPreventExitStatus=20   # processor only
```

A crash (such as the reader's heap exhaustion), an error, a reboot or, when its
configuration sets one, the end of the processor's admission window
(`duration_limit`) therefore brings the service back with no one watching;
nothing polls. `systemctl stop`, including the deploy's own stop, is never
undone. The processor exits with status 20 only when an instance-wide condition
holds it for the administrator: a startup refusal (such as `restore_held` or an
ownership file of a live process), an unsettled allocation charge
(`needs_attention`), or a spending bound (`call_limit`, `run_limit`,
`per_run_call_limit`). That status is not restarted: the same hold would
follow, and a restart would reset the bound. Error handling uses the shared [availability policy](../manual/runtime.md#pauses-stops-and-serious-alarms).
A known lasting failure pauses all AI work for its memoir; unknown or integrity
failures also stop ordinary serving. Unisolated failures stop the instance.
Healthy independent memoirs may continue while the process remains alive.
Restarting a service never clears these durable holds. Stop the affected services,
inspect evidence, repair the cause and use [reviewed recovery](local-recovery.md)
before starting again. No development-only error option or automatic backup
restore applies. A unit that
fails five starts within ten minutes stays failed until the next deploy or
`systemctl reset-failed` and `start`.

A crashed or rebooted processor leaves `processing-owner.json` behind. The next
processor start removes it when it names this host and a process that is gone
(its PID is not running, or it started before the current boot), and reports
`staleOwnerCleared` in its ready line. In dogfood mode a restart may lose
in-flight work, never saved memory. Pi Durable sessions resume, even one cut off
mid-turn. A reader restart preserves the startup context ID and retained reading
state. An in-flight response can fail; inspect contribution effects before retry
([restart](bridge-building.md#survive-a-server-restart)).

To check the supervision on the server:

```sh
sudo systemctl show memoir-d459-real-memory.service memoir-d459-real-process.service \
  -p Restart -p RestartUSec -p RestartPreventExitStatus -p StartLimitBurst -p UnitFileState -p WantedBy
ls -l /etc/systemd/system/multi-user.target.wants/ | grep memoir-d459
```

## When it refuses

The command stops at the first failure and says which step failed. If the
server update refuses, the previous release is restarted unchanged. It refuses:

- a storage change (`storage_change`), which needs a reviewed migration (such
  as the 0.2 migration), or an
  instruction release that violates the identity, history or retirement
  safeguards (`teaching_structure_change`). Valid system dependency changes
  are supported; follow the [update refusals](local-update.md#refusals);
- a held restored copy (`restore_held`);
- a storage conversion that cannot run (`storage_busy`, `storage_disk`); a
  refused conversion leaves the version 2 file, which the previous release
  starts on. Only an update killed during its conversion leaves
  `instance.sqlite.version-2`; the deploy then starts nothing and says to rerun
  it ([content store](local-update.md#storage-version-3-the-content-store));
- a processor that is still running on the same instance (`processing_running`).

## Remove retired task-budget fields

For a separately authorized candidate update, stop the processor and remove
`sessionEstimate` and `allowances` from its private processing configuration.
Keep the resource, accounting basis, provider settings and execution limits.
The current parser refuses the obsolete fields rather than silently applying
an allocation model it no longer uses. This is not authority to update a live
installation or increase its funds. Retained task usage and unfinished work
survive; historical task allowances no longer constrain execution.

## Update to page names without link syntax

The release whose page names drop `:`, `|`, `[` and `]` needs no
configuration change. When the engine first opens the database, it gives each
current page whose name kept one of them its derived name as a new revision
(reason `system-update:page-names`) and respells links to it by that name;
held drafts follow. Page IDs, titles and history stay; a derived name another
page of the memoir already has gives the renamed title a number, such as
“Kiln: firing (2)”. The `page-names` row of the `config` table records the
counts per memoir.

## One deploy at a time

A second deploy started while one runs refuses before it changes anything
there, and names the running one (#167). There are two locks:

- **This Mac:** `~/Library/Application Support/Memoir/deploy.lock`, a symbolic
  link naming the holder's process ID, version and start time
  ([`deploy-lock.sh`](../deploy/deploy-lock.sh); macOS has no `flock`). It is
  taken once the version is chosen, before the release is built or tagged, and
  removed when the deploy exits, fails or is interrupted. A lock whose process
  is gone or is no longer a deploy, after a crash, is taken over.
- **The server:** `/run/lock/memoir-deploy.lock`, held with `flock` by one SSH
  session from before the release is staged until the last instance is
  verified, so neither a deploy from another machine nor a scheduled backup
  starts between two instances. Its holder is a `cat` waiting for the deploy to
  end. Each later session (staging, an instance's server half, pruning) first
  checks that the lock is still held under this run's name, and stops
  otherwise, then holds the step lock `/run/lock/memoir-deploy.lock.step`,
  which the server half's commands inherit. When the deploy ends, however it
  ends, the holder waits for the step lock before releasing the server lock:
  a server half left running by an interrupted deploy (a closed laptop, a
  Ctrl-C, a lost connection) keeps the lock until it ends, and the file then
  says so. The file names the holder's process ID, version, admin user, start
  time and run. The [scheduled backups](#scheduled-backups) of every instance
  hold the server lock while they run.

A deploy that hung is ended with `kill PID` (Mac) or `sudo kill PID` on the
server: `sudo fuser -v /run/lock/memoir-deploy.lock.step` lists its running
server step, which is the one to end (its holder then releases the lock), and
`sudo fuser -v /run/lock/memoir-deploy.lock` the holders. A scheduled backup
is skipped while the step lock is held, even if the holder was killed first.
After staging, each instance or MCP client operation ignores SSH hangup and writes
to regular files before it can stop a service. Losing the connection therefore
does not abort the operation at its next progress message. Its existing update,
refusal and recovery rules still apply; there is no unconditional restart or
automatic database restore. A server crash, explicit termination of the server
operation or an actual update failure can still leave services stopped.

Before running, the operation prints `server step records: PATH`. This private
directory is under the staged release, named `deploy-step.XXXXXX`. It retains
`stderr.log`, `result.json` and, once the operation ends, its numeric `status`.
Progress is replayed to SSH after the operation ends. These records remain until
that release is pruned. Inspect them and the units after a lost connection;
an absent status means completion is unknown. Once the lock is free, deploy
again to complete verification and the remaining Mac steps. An interrupted
storage conversion still requires the documented conversion recovery.

The deploy keeps this Mac awake until it ends (`caffeinate`), and its ssh
sessions, like those of `memoir-backup.sh` and `memoir-server.sh`, send
keepalives (`ServerAliveInterval` 15 s, 4 missed): a connection that dies
silently, because the Mac slept anyway or a VPN reconnected, ends ssh within
about a minute of the Mac running again instead of leaving the deploy waiting
forever (2026-10-28: idle sleep during a server half did). The deploy then
stops at that instance with `the connection to the server failed or was lost
(ssh status 255)` and lists the release each instance runs. Its server half may
have finished: deploy again once the server lock is free (`--instance NAME`
repeats only that instance), which also completes the steps on this Mac
after it (copy and restore check, backup agent, verification, deploy log,
pruning).

## Inspect the server

`deploy/memoir-server.sh` answers routine administrator questions over the same
SSH settings, without opening the database by hand. With several instances
configured, name one: `deploy/memoir-server.sh --instance garden status`. These commands are read-only
and print JSON; none contains page text, record contents or credentials. Its
`notice` command, below, is the one that writes.

```sh
deploy/memoir-server.sh status    # services, running release, holds, pause, unfinished tasks, newest backup, disk
deploy/memoir-server.sh memoirs   # each hosted memoir: created, accounts, pages, sessions, sends, last activity, balance
deploy/memoir-server.sh load      # processing slots in use, waiting work and sessions of the last 24 hours, by memoir
```

They run the running release's `src/local-admin.ts status|memoirs|load` as the
service account; on the server itself use that directly. A memoir whose only
session is the one from its own setup check has not been used yet. On an
instance with legacy accounting the balance `unit` is
`legacy-configured-units`: a synthetic allowance, not dollars.

`status` also reports `disk`: the free space of the instance's and the
releases' parent directories (`/var/lib/memoir`, `/opt/memoir`), and under
`unmanaged` every entry of at least 100 MB there, in the instance or in its
`backups/` that nothing rotates or prunes, largest first. The live database
files, `durable/`, routine backups, releases, shared dependencies and the
runtime are managed. It measures only those entries, when asked; nothing
watches disk in between. Each unmanaged entry is a question for the owner: a
safety copy belongs off the server, held ([backups and rollback](#backups-and-rollback)).
Unmanaged does not mean unused: each entry's `namedBy` lists the units,
processes and configuration files that still name it.
`deploy/references.sh PATH...` gives the same answer for any path on this Mac
(deploy.json and the files it names, app settings, launch agents, commands,
AI host settings, processes and open files), and with `--server` on the server.

`load` combines the processor's `processing-load.json` snapshot (global
`capacity`, `perMemoirLimit`, tasks `inUse`, ready work `waiting`) with AI
sessions started in the last 24 hours, overall and for each ordinary memoir by
name, its editor memory and report guidance included; `byMemoir` lists the
busiest first. `stale` is true when the processor is stopped or its snapshot is
missing, older than two minutes or from an earlier run; the slot counts are then
not current (or null).

## Notify every editor of a Memoir change

When a release changes Memoir's rules or instructions in a way editors should
act on, such as reorganizing editor memory for a changed job, send one notice
to every ordinary memoir's editor instead of repairing memories by hand
([Editor](../manual/editor.md#incoming-information-and-useful-results)).
Write the text to a file and choose a key, such as the release plus a short
name. Run the dry run first, after the release that changes the teaching is
deployed:

```sh
deploy/memoir-server.sh notice v0.3.9-report-first notice.txt --dry-run
deploy/memoir-server.sh notice v0.3.9-report-first notice.txt
```

The text is at most 4,000 characters. Memoir opens it with "From Memoir's
developers, about a change to Memoir (notice KEY). It is information for your
judgment, not direction from this memoir's owner." Each editor receives a key
once: a repeat delivers only to memoirs added since, and a different text under
a used key is refused before anything is written. The JSON lists each memoir
(ID and name) as `would_deliver`, `delivered` or `already_delivered`, with the
`delivered` and `alreadyDelivered` counts; it never repeats the text. The
notice waits for each editor's next run: it starts none and does not count
toward the message volume in the editor's activity check. Auxiliary
memories and the system memoir receive nothing. On the server itself, run the
release's `src/local-admin.ts notice INSTANCE KEY --text TEXT [--dry-run]` as the
service account. Only the non-dry run writes; it needs the release's teaching
to match the instance, as `fund` does.

## Configuration

The private `~/Library/Application Support/Memoir/deploy.json` (mode 600, never
in Git) names the server, its shared settings and each instance on it. This
fictional server holds two instances, Workshop and Garden:

```json
{
  "ssh": ["ssh", "-F", "/dev/null", "-i", "ADMIN_KEY", "-o", "BatchMode=yes",
          "-o", "StrictHostKeyChecking=yes", "-o", "UserKnownHostsFile=KNOWN_HOSTS", "ADMIN@SERVER"],
  "server": {"releases": "/opt/memoir/d459-releases", "runtime": "/opt/memoir/d459-runtime/node", "user": "memoir"},
  "instances": [
    {"name": "garden", "instance": "/var/lib/memoir/garden",
     "reader": "memoir-garden-memory.service", "processor": "memoir-garden-process.service",
     "backupUnit": "memoir-garden-backup", "backupAt": "09:20",
     "backups": "~/Library/Application Support/Memoir/garden-backups", "agent": "memoir.garden.backup",
     "verify": {"port": 4344, "accounts": ["~/Library/Application Support/Memoir/verify/garden-owner.json"]}},
    {"name": "workshop", "instance": "/var/lib/memoir/workshop",
     "reader": "memoir-workshop-memory.service", "processor": "memoir-workshop-process.service",
     "feedback": true,
     "verify": {"port": 4339, "accounts": ["~/Library/Application Support/Memoir/verify/workshop-owner.json",
                                           "~/Library/Application Support/Memoir/verify/workshop-guest.json"]}}
  ],
  "mcpClient": {"unit": "memoir-mcp-client.service", "port": 4341},
  "local": {"releases": "~/Library/Application Support/Memoir/releases", "node": "/opt/homebrew/bin/node"}
}
```

`server` holds what every instance shares: the release folder, the Node
runtime and the default service account (`user`). Each entry of `instances`,
deployed in this order (here Garden first, as a canary), has:

| Field | Meaning | Default |
| --- | --- | --- |
| `name` | Letters, digits, `.`, `_`, `-`; used by `--instance`, messages and the deploy log | required |
| `instance`, `reader`, `processor` | The instance directory and its two systemd units | required |
| `user` | Service account running the instance | `server.user` |
| `backupUnit` | Name of its [scheduled backup](#scheduled-backups) service and timer, without `.service`/`.timer` | the reader's name without `.service`, plus `-backup` |
| `backupAt` | Daily backup time, `HH:MM` UTC | `09:00` |
| `feedback` | `true` binds the developer feedback command to this instance | `false` |
| `backups` | This Mac's folder for its [off-server copies](#off-server-copies) | `local.backups`, else `~/Library/Application Support/Memoir/backups` |
| `agent` | Label of its launchd agent copying backups to this Mac | `memoir.backup` |
| `verify.port` | Port its reader listens on, on the server; the deploy stops unless the reader listens there | required |
| `verify.accounts` | Account connection files, `{"endpoint":".../v1/commands","credential":…}` with mode 600, the deploy checks it through | required, at least one |

The optional `mcpClient` names the [Memoir MCP client](#the-memoir-mcp-client)'s systemd service
(`unit`) and the loopback port it listens on (`port`); it cannot name an
instance's unit. Without it, no deploy touches an MCP client.

The deploy checks the whole list before it changes anything: two instances
cannot share a name, instance directory, unit, backup unit, Mac folder or
agent, at most one may set `feedback` (the command reads one database), and
an instance without `verify.port` and at least one account cannot be deployed.
A top-level key other than `ssh`, `server`, `instances`, `mcpClient` and
`local` also refuses the deploy, so a stale or misspelled setting is not
silently ignored.
Keep the instances' `backupAt` times apart: their backups share the server
lock. A configuration without `instances`, with `instance`, `reader` and
`processor` in `server` as before, is one instance with these defaults, named
after its directory, with `feedback` true; it, too, needs `verify` in `server`.
Rolling back past this configuration (a commit whose server half predates
these settings) is refused with `instances`, and allowed only for such a
single instance on the default timer with `feedback`; otherwise
[roll each instance back by hand](#roll-back-to-a-release-from-before-instance-settings).

The accounts in `verify` are the deploy's own: copies of, or the files behind,
connections that read the instance, each with its endpoint and token. Only
their tokens and endpoint paths are used: the deploy points each at its
temporary forward. The menu app's settings are not part of deploying, and
`local.menuSettings` is no longer read.

`local.codexSource` is no longer supported. Preserve and migrate its hook consumers
outside core release directories before removing that private configuration field.
`local.backupKeep` and `local.backupDays` choose which routine copies a pull
keeps, in every instance's folder: the newest `backupKeep` (default 3) and the newest one of each of the
`backupDays` (default 7) UTC days before the newest copy's.
The retired launcher and Codex client-refresh fields are no longer used.
A retained `local.menuApp` refuses deployment before any changes: migrate the
personal menu first, then remove that obsolete field deliberately.

Credentials live only in `~/Library/Application Support/Memoir/credentials/`;
nothing under `hosting/` or a dated task folder is live.

### Adopt an existing instance

An instance set up by hand on the same server (its own units, a hand-made backup
timer, a second Mac agent and a separate configuration file) joins the list
once; nothing in it is moved or renamed. With its services running as they are:

1. Look up its names on the server: `systemctl cat` of its reader and
   processor, and of its backup timer and service (`systemctl list-timers
   'memoir-*'`), noting the timer's name and time, the reader's port, the
   instance directory the backup service names, the units' `User=` (the
   entry's `user`, when it differs from `server.user`) and the Node their
   `ExecStart` runs. The deploy runs the update, the scheduled backup and
   their checks under `server.runtime`; units naming another Node keep it.
   `systemctl cat` also shows each unit's drop-ins. The deploy refuses, before
   stopping anything, a backup service or timer with drop-ins (it rewrites
   both from `backupUnit` and `backupAt`; remove them) and a reader or
   processor whose `ExecStart` or `Environment` names a path under the
   releases directory (that code would run whatever release the deploy
   selects; name such files relative to the release's directory, which
   `WorkingDirectory` selects, or outside the releases).
2. On the Mac, note its launchd agent's label and plist file and the folder
   its copies go to. The deploy writes `~/Library/LaunchAgents/LABEL.plist`.
   If the existing agent's file has another name, unload it (`launchctl
   bootout gui/$(id -u)/LABEL`) and move that file to the Trash before
   deploying: launchd could otherwise load it, with its older release and
   separate configuration file, under the same label at the next login.
3. Add an entry to `instances` with those names: `backupUnit` and `backupAt`
   set to the existing timer's name (without `.timer`) and time, `agent` and
   `backups` to the existing agent and folder, `verify` with the reader's port
   and the instance's own account files. Leave `feedback` on the instance the
   command reads today. Move the original instance's `instance`, `reader` and
   `processor` from `server` into its own entry, with `verify` and
   `"feedback": true`.
4. Deploy, or deploy that instance alone with `--instance NAME`. Its server
   half rewrites the adopted timer and service for the release (a backup unit
   of another name backing up the same instance makes it refuse before
   stopping anything), its Mac agent is rewritten to run the release's
   `memoir-backup.sh --instance NAME scheduled`, and verification reaches the
   instance through its own reader port.
5. Retire the separate configuration file once `memoir-server.sh --instance
   NAME` and `memoir-backup.sh --instance NAME` serve that instance.

## Backups and rollback

Backups are in `INSTANCE/backups/`, owned by the service account (directory
0700, files 0600), with a `.sha256` file beside each. Each deploy makes one,
and so does the [scheduled backup](#scheduled-backups) when the database has
changed; the newest three of either kind are kept. The newest stays a raw
`NAME` for a fast rollback; the older ones are zstd-compressed to `NAME.zst`
(level 3, about eightfold), whose `NAME.sha256` is still the raw file's. A deploy
compresses them after the services are back (`node src/local-update.ts compress
INSTANCE`, at low priority); a failure there warns and keeps them raw. The
scheduled backup compresses them at once. A compressed copy replaces the raw
one only after it decompresses to that checksum.
A deploy's backup is a byte copy of `instance.sqlite` taken while both services are stopped,
after its write-ahead log has been folded into the file ([routine update](local-update.md)),
so it is the database exactly as the services left it.
To roll back the code, deploy the earlier commit; the teaching it installs must
still be compatible with what is stored, and so must its storage version: after
a deploy converted the database ([content store](local-update.md#storage-version-3-the-content-store)),
an earlier release needs that deploy's backup restored. To return to a backup, stop both services;
for an older one, first decompress it beside itself (`zstd -d NAME.zst`). Check
it with `sha256sum -c NAME.sha256`, and copy it over `instance.sqlite` (removing the
`-wal` and `-shm` files) as the service account, and delete `INSTANCE/durable/`.
This discards everything written since that backup. Backups hold the database
only, not the Pi Durable conversation files in `INSTANCE/durable/` (#200): a
restore loses the internal sessions that were in flight or paused. The next
processor start (or deploy) fails their tasks, settling a request a crash left
with unknown usage at the configured per-call amount; an editor or account
recommissions the work. Deleting the directory keeps a session from resuming a conversation newer
than the restored database.

Before restarting either service, use the restored release's private feedback
reconciliation command as the service account, with both services still stopped:

```sh
node src/feedback-recovery.ts restore-reconcile INSTANCE --processes-stopped --effects-reviewed
```

This required raw-restore step marks retained undelivered feedback uncertain before
forwarding can resume. A snapshot showing zero attempts may predate a successful
GitHub create. Confirmed receipts and oversized blocks remain. Subsequent processing
checks exact existing issues; missing matches never authorize another create.
The command records the host review and starts no worker. A raw copy that omits
this step cannot be detected from its own reverted database. Do not enable feedback
forwarding on a restored release lacking this recovery command; complete recovery
with a compatible release first. The [structured backup activation](backup.md#review-before-continuing-work)
performs the same reclassification automatically before releasing its restore hold.


Every safety copy of stored memory is a held backup: before an operation that
risks stored memory (a migration, a compaction, a restore, a hand repair), the
owner approves it together with the date until which its backup is kept, and
the administrator [holds](#off-server-copies) that backup on the Mac
(`memoir-backup.sh hold`, or `fetch-hold` for a file that is not a routine
backup). No other copy of stored memory is kept: no directory moved aside, no
copy beside the instance and no bundle on the server, which keeps only its
three routine backups. A held copy is removed by the first pull after its date.

The server keeps the five newest releases, the running one, the one each
deployed instance and a restarted MCP client ran before the deploy, and any release a
systemd unit (its `WorkingDirectory`, `ExecStart` or unit file), a running
process (its command line or working directory) or
`/usr/local/bin/memoir-feedback` names, and removes every other directory in
`/opt/memoir/d459-releases`, including ones staged by hand. The Mac keeps its five
newest local releases plus any release a running process still names, such as
a running server, optional hook or deliberately retained pre-cutover process ([`prune-releases.sh`](../deploy/prune-releases.sh), #213),
and any release a plist in `~/Library/LaunchAgents` names, such as an
independent server's reader or processor that launchd starts from it even
while it is stopped (#1020). A local release is about
source-sized; its dependencies are shared, one directory per lockfile (about 620 MB of
Node packages on the Mac). After pruning releases, each side removes the
dependency directories no remaining release links to and no running process
names ([`prune-deps.sh`](../deploy/prune-deps.sh), #214): `deps/node-HASH` and
`deps/menu-HASH` on the Mac, `/opt/memoir/d459-deps/HASH` on the server. A
release kept for an open session or a LaunchAgent keeps its dependencies.

### Roll back to a release from before instance settings

The deploy refuses a commit whose server half predates per-instance settings
once `instances` is configured: that server half would bind the feedback
command to whichever instance it updates, add a backup timer named after the
reader at 09:00 beside an adopted `backupUnit`, and prune. On the first deploy
after moving to `instances`, every instance's previous release is such a
commit, so it is rolled back by hand, one instance at a time, on the server.
Later releases roll back as usual: `deploy/memoir-deploy.sh [--instance NAME]
COMMIT`. The steps repeat what the server half does. Take INSTANCE, READER,
PROCESSOR, USER and BACKUP_UNIT from the instance's entry (`backupUnit`,
by default the reader's name without `.service` plus `-backup`; for an adopted
instance, the name it kept), RUNTIME and RELEASES from `server`.

1. PREV is the directory the instance's reader ran before the deploy. Note it
   for every instance before the first deploy with `instances`: `systemctl
   show -p WorkingDirectory READER`. The server half also prints it (`READER
   runs PREV before this update`) and records it as
   `preUpdateRelease.workingDirectory` in the Mac's
   `releases/COMMIT/server-update-NAME.json`, but that file is rewritten when
   the instance is deployed again with the same commit and is missing when
   the server half failed. The deploy's pruning keeps PREV.
2. Hold the server lock throughout, so neither a deploy nor a scheduled
   backup runs beside the rollback: `sudo flock -n /run/lock/memoir-deploy.lock
   bash`, then `echo "manual rollback of NAME by ADMIN" >
   /run/lock/memoir-deploy.lock`. Run the next steps in that root shell;
   leaving it releases the lock.
3. `systemctl stop PROCESSOR`, then `systemctl stop READER`.
4. Run the previous release's routine update as the service account, which
   backs up the database and installs that release's teaching, or refuses
   without changing it: `cd PREV && runuser -u USER -- RUNTIME --no-warnings
   src/local-update.ts update INSTANCE`. If it refuses because the newer
   deploy converted storage or installed teaching the older release cannot
   take back, restore the newer deploy's backup (the `backup.file` in the same
   `server-update-NAME.json`) as described above, including its feedback
   reconciliation, before continuing.
5. Select PREV for both units: replace the `WorkingDirectory=` line in
   `/etc/systemd/system/READER.d/release.conf` and
   `/etc/systemd/system/PROCESSOR.d/release.conf` with
   `WorkingDirectory=PREV`. Leave `supervise.conf`.
6. Point the scheduled backup at PREV: in
   `/etc/systemd/system/BACKUP_UNIT.service`, change the script path in
   `ExecStart` to `PREV/deploy/scheduled-backup.sh`, keeping its arguments.
   Create no other backup unit and leave the timer as it is. That older
   script skips its run while any other backup holds the lock, rather than
   waiting for it, so the instances' `backupAt` times must stay apart.
7. `systemctl daemon-reload`, `systemctl start READER`, `systemctl start
   PROCESSOR`. `journalctl -u READER -n 5` and `journalctl -u PROCESSOR -n 5`
   show the startup and ready lines with the previous version and commit;
   `systemctl show -p WorkingDirectory READER PROCESSOR` names PREV.
8. Only for the instance with `feedback`: bind the feedback command to PREV,
   as the server half does: `PREV/deploy/render-feedback.sh RUNTIME
   PREV/src/developer-feedback.ts INSTANCE/instance.sqlite >
   /usr/local/bin/memoir-feedback.new`, then `chown root:root` and `chmod 755`
   that file and `mv -f` it over `/usr/local/bin/memoir-feedback`.
   `sudo -u USER memoir-feedback 0 1` then reports the previous commit.
9. Leave the root shell. On the Mac, the instance's backup agent keeps
   running the newer release's `memoir-backup.sh`, which only copies backups,
   and `deploy/memoir-server.sh --instance NAME status` reports the release
   now running. The next deploy, with the fix, moves the instance forward as
   usual.

## Scheduled backups

Between deploys, a systemd timer on the server for each instance, by default
named after its reader (`memoir-d459-real-memory-backup.timer`), or its
`backupUnit`, runs [`scheduled-backup.sh`](../deploy/scheduled-backup.sh)
every day at its `backupAt` time, by default 09:00 UTC, night in America. Both services keep running. It
copies the database only if the database file or its write-ahead log has been
written since the newest backup began; otherwise it stops after a few `stat`
calls, so a day without writes costs no backup.

The copy uses SQLite's online backup (`node src/local-update.ts backup INSTANCE`),
not the deploy's byte copy. The byte copy holds the database's write lock for
the whole copy, about 10 seconds on the server, while the services wait at most
5 seconds for a lock, so a write during it would fail. The online backup copies
the snapshot of one read transaction, so the copy holds everything committed
when it started, and in WAL mode the services read and write as usual
meanwhile. It runs at low CPU and I/O priority. In a fictional test of a
1.2 GB database on a Mac, a writer committing every 20 ms waited at most 35 ms
during the online backup (about 1.3 s, four runs); during a byte copy it waited
until the copy released the lock (1.8 s in that test). The deploy runs the
scheduled-backup, backup compression and history compression (`test/content-packs.test.ts`)
tests under the server's own Node, on its own cores, before stopping anything, since both can differ from the Mac's: Node 24.21
refused an option that 24.4 accepted, and zstd's worker threads failed on a large
backup on the server's fewer cores (#840), so compression uses one thread. The result is an ordinary SQLite file with the same
name pattern, permissions, `.sha256`, retention and compression of older copies as a deploy's backup, so
the off-server copy, the restore drill and the rollback steps above treat both
alike.

After the backup, the same run removes text no record holds any longer and
compresses the history of tasks that ended more than 14 days ago into zstd packs ([content store](local-update.md#compress-rarely-read-history)),
also at low priority and beside the running services. A day without writes on
which no task crossed 14 days costs one query; otherwise the pass takes seconds.

The backup holds the server deploy lock, which all instances share. A backup due
while another instance's backup runs waits for it (up to 30 minutes). A backup
due while a deploy runs, or while a server step of an interrupted deploy still
runs, is skipped, saying so: that deploy backs up each
instance it updates, and the next scheduled run covers the rest. A deploy
started during a backup is refused, naming it, and can be repeated a minute
later. Keep the instances' times apart anyway. The deploy rewrites the
timer and its service at every run, so they always use the deployed release.
`Persistent=true` runs a backup missed while the server was off at its next
boot. To see the schedule and the last result:

```sh
sudo systemctl list-timers 'memoir-*-backup.timer'
sudo journalctl -u memoir-d459-real-memory-backup.service -n 20
```

The journal shows `"state": "backed_up"` with the file and checksum, or
`"state": "unchanged"`. To take one at once: `sudo systemctl start memoir-d459-real-memory-backup.service`.

## Off-server copies

The server's backups would be lost with the server, so each deploy also copies
each instance's new backup to that instance's Mac folder, after its services are back, and runs the restore
drill (`check`, below) on that exact named copy, using the instance's pre-update reader's
release. Under the server deploy lock, `server-deploy.sh` captures the reader's
`WorkingDirectory` and its `RELEASE` full commit before updating, and returns
`preUpdateRelease` in `server-update-NAME.json`, beside the local release. The Mac selects
`local.releases/COMMIT/next` and verifies that package's `RELEASE` matches.
The local deployment log and `local-update`'s `oldRelease` teaching fingerprint
are not backup-producing release identities. A missing or malformed prior
identity, missing package/dependencies, mismatched stamp or failed drill warns:
the services are already back, but that copy remains unverified and must not be
relied on until the cause is found. To copy or check
by hand:

With several instances configured, every command names one first, as in
`deploy/memoir-backup.sh --instance garden pull`:

```sh
deploy/memoir-backup.sh pull           # newest server backup, if not already here
deploy/memoir-backup.sh pull NAME      # a named one, e.g. 2026-10-15T01-10-48-666Z.sqlite
deploy/memoir-backup.sh check          # newest copy, using the default checker selection below
deploy/memoir-backup.sh check /absolute/copies/NAME.sqlite.zst --release FULL_COMMIT
deploy/memoir-backup.sh list           # copies, then holds
deploy/memoir-backup.sh hold NAME UNTIL PURPOSE              # keep a copy until UNTIL (YYYY-MM-DD, UTC)
deploy/memoir-backup.sh fetch-hold REMOTE_PATH NAME UNTIL PURPOSE   # copy any server file here and hold it
```

The server compresses the backup with zstd as it sends it: the 1.3 GB database
arrives as about 120 MB, in about 12 seconds. An older server backup, already
compressed there, is sent as it is. The Mac decompresses it to compare
with the server's checksum before keeping it. Copies stay compressed
(`NAME.zst` beside `NAME.sha256`) in `~/Library/Application Support/Memoir/backups`,
owner-only (directory 0700, files 0600), outside Google Drive and Git. Each
pull keeps the newest three and the newest copy of each of the seven UTC days
before the newest copy's (at most ten copies, about 3 GB at the October 2026 size), and removes the
rest unless held ([configuration](#configuration)). They hold all private memory:
never open them or move them into a synced folder.

A hold is a one-line file, `NAME.hold` (`UNTIL PURPOSE`), beside the copy.
`hold` copies a named server backup first if it is not here yet, and holding
again replaces the date. Pulls keep a held copy through its `UNTIL` day; the
first pull after it removes the hold and, unless the rotation keeps it anyway,
the copy. To hold a deploy's backup, run `hold` with the name the deploy
printed, once the deploy has finished. `fetch-hold` streams any file the
server's administrator can read, compressed, through the same SSH route,
checks it against the server's `sha256sum` and keeps it as `NAME.zst` with
`NAME.sha256` and the hold; it refuses a database whose `-wal` file is not
empty, since the copy would lack its last commits. `check` drills routine
backups only; a held copy of another file is restored by hand
(`zstd -d NAME.zst`, then `shasum -a 256 -c NAME.sha256`). For example, the 0.1
database that 0.2 moved aside:

```sh
deploy/memoir-backup.sh fetch-hold /var/lib/memoir/d459-real/pre-0.2/instance.sqlite \
  pre-0.2-instance.sqlite 2026-12-31 "0.1 history that 0.2 dropped"
``` If a deploy cannot copy its backup, it warns and still finishes;
run `pull` once the server can be reached.

`check` is the restore drill. It decompresses a copy into a new scratch
directory, compares it with its checksum and has Memoir's own check
(`node src/backup.ts check DB`) confirm, read-only, the current storage schema,
SQLite integrity, foreign keys and model inputs. It prints row counts only,
then deletes the scratch copy. With `--release FULL_COMMIT`, it requires the
exact cached package and its dependencies; failure never falls back to another
release. It takes about 5 seconds.

If the matching package is missing, use the [release preparation guide](release-install.md)
to verify and extract that exact published commit, using
`RELEASE_DIR="LOCAL_RELEASES/FULL_COMMIT"` for this hosted deploy cache instead
of the guide's default directory name, then install its pinned dependencies.
Keep the existing package fixed; investigate a mismatched `RELEASE` rather than
rewriting its stamp. Retry the explicit command above with the backup filename
and `preUpdateRelease.commit` from that deploy's `server-update-NAME.json`. If the
prior identity is unavailable, establish it from the prior reader package and
operational evidence first; do not substitute the candidate or latest commit.

Without `--release`, manual and scheduled checks still use the invoking checkout
when its dependencies are installed, otherwise the instance's last locally recorded deploy.
That availability heuristic does not identify the producer of an arbitrary older
copy. Scheduled historical copies have no per-copy release provenance: a delayed
copy across an upgrade may need the matching old package selected explicitly.
The deploy handoff above binds only its own pre-update copy; it does not resolve
that separate historical-selection limit.

Between deploys a launchd agent per instance, labelled by its `agent` setting
(by default `memoir.backup`, in `~/Library/LaunchAgents/memoir.backup.plist`;
rewritten by each deploy of that instance), runs
`memoir-backup.sh --instance NAME scheduled` every day at noon, local time, or at the next wake
if the Mac was asleep. It pulls the newest server backup if it is not already
here and runs the restore drill on it; with nothing new it only lists the
server's backups. Its output goes to `~/Library/Application Support/Memoir/backup-copies.log`
(`backup-copies-NAME.log` for an agent with another label).
A Mac that is shut down at noon skips that day. Memory written since the last
scheduled or deploy backup, at most about a day, is in no backup yet.

To restore the server from a copy, decompress it (`zstd -d NAME.zst`), check it
with `shasum -a 256 -c NAME.sha256`, copy it to the server and follow the steps
above as the service account.
