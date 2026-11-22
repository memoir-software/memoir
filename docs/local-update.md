# Update local fixed teaching

Use the explicit native unit command below for fixed-teaching updates. The old
shared-instance positional update is retired. Raw legacy backup, compression and
storage-conversion components retain their separate preservation purposes; they
do not start services or grant native writer/restoration authority.

When updating from a release with approval-based sending, stop the previous reader
and processor before opening the unit with the new release. The first writable
open preserves earlier unsent material under the account's effective approval
setting as private held batches, including sources still waiting for a report.
Already held batches stay in the inbox. The account and memoir keep their idle
times, and new eligible items send automatically.

## Offline same-schema v0.4 unit update

Prepare the reviewed new release and keep its predecessor available. Stop and
disable the selected reader and processor, then verify their cessation. For
macOS use the [service stop procedure](macos-service.md#stop-recover-update-and-remove).
Stop other writers too. Cooperative ownership excludes another supported processor
or update; it cannot prove that every external process has stopped.

From the new release, with its pinned dependencies and Node 24.4 or later in
the Node 24 series, select the existing private unit:

```sh
node src/local-update.ts update --unit /private/units/workshop --keep 3
```

The unit must already have a valid descriptor, current host placement and the
current storage schema. Its previous fixed teaching may differ from the new
release. Copying a directory, losing its catalog, restoring an old generation
or leaving a restrictive hold does not make it eligible. Restore, integrity,
development and active incident holds refuse; malformed, foreign or live process
ownership remains restrictive. A well-formed stale local owner can be cleared.
The command neither adopts a unit nor repairs its placement catalog.

The command takes a consistent private database snapshot before writable
construction or teaching mutation. It checkpoints committed WAL state under a
write lock and copies the database into `UNIT/backups/TIMESTAMP.sqlite`, with
a SHA-256 file. The default rotation keeps three complete pairs; `--keep` accepts
1 through 99. Directories are 0700 and files are 0600. These copies contain all
private database records and credentials. They exclude the host placement catalog,
runtime conversations, service files, provider state and configuration.

The shared routine-update planner then validates and installs the released
teaching. Task settlement, current teaching, append-only prior teaching history
and one minimal update record commit together. A late failure rolls back that
transaction and keeps its completed backup. Current system pages and retirement
pointers can change only within this private update; prior revisions, events and
update records remain immutable. Ordinary reads and writes gain no such ability.
The unit record retains release fingerprints, changed page identities and the
backup hash. Host paths, process-owner testimony and private task identities
stay in the private operator result.

Existing ordinary and private editor memory, companions, sources, edit history,
credentials, outside contexts and unsent items remain. Supported durable work
keeps its existing recovery path. Incompatible internal work ends under the
existing update rule; unexpectedly missing compatible conversations create a
serious fault. The result names affected tasks privately. A nonempty `faultedTasks`
or `heldForReview` needs investigation before processing restarts. The command
never follows an old runner path or replays an uncertain effect. Repeating the
same teaching creates no duplicate teaching revisions or repeated terminal effects.

Restart through the selected release only after review. Verify its loaded release
and actual account operation. An intact outside context receives the existing
changed-teaching notice and keeps its reading and unsent items. No service is
started by the updater itself.

These database-only copies are not complete unit restoration packages. The legacy
`backup.ts check` compares a different schema and is not their verifier. A separate
administrative route can [check native unit data](unit-backup.md) on a disposable copy,
leaving retained backups unopened. Its distinct `unit-database-content` result
does not certify executable guard schema, current host authority or activation.
An independent [selected-database capture](unit-backup.md#capture-one-selected-database)
can preserve a native database without this update or its backup rotation.
General unit restoration/schema certification, release of a
restoration hold and installed rollback remain separate work. Preserve host
placement authority independently; never copy a snapshot over a current writer.
After new writes, preserve both states for a reviewed recovery plan.

Later handover recognizes only private, strictly named complete backup/checksum
pairs as source-only artifacts. It checks names and checksum-file syntax without
opening SQLite or rehashing those backup bodies. The backups remain at the source,
outside the transferred inventory, until separately authorized cleanup. Unknown,
incomplete or linked backup artifacts still refuse handover. Unit `backup`,
`compress` and `pack` selectors are not supplied by this bounded command.

## Legacy shared-instance update

The positional shared-instance teaching-update command and `updateInstance`
wrapper are retired. They cannot install current teaching or revive the old
reader/processor by selecting an `instance.sqlite` path. Existing legacy
installations remain preservation inputs for [inspection](local-setup.md),
[complete backups](local-backup.md) and [one-time conversion](v04-conversion.md).
An old deployment recipe is not a native update procedure.

Raw legacy maintenance keeps its actual separate selectors:

```sh
node src/local-update.ts backup /private/legacy-instance --keep 3
node src/local-update.ts compress /private/legacy-instance
node src/local-update.ts pack /private/legacy-instance
```

Backup uses SQLite's online backup into the private instance's existing rotation,
when its database changed. Compression retains the newest complete raw backup;
packing follows the content-store rules below. These commands do not rewrite a
unit descriptor, release a hold or authorize an installed service. Their raw
layout is distinct from [native routine backup](unit-routine-backup.md).

Keep original and held backups under their existing retention decisions. Validate
an older backup with its matching schema/release on a new complete verified
disposable copy; a newer schema refusal does not alone prove corruption. After
new writes, retain both states for reviewed recovery rather than silently
restoring an older file over them.

## Optional upstream availability notices

The [availability guide](update-availability.md) explains private GitHub access,
bounded daily metadata checks and owner AI notices. Enabling checks does not
install updates or replace this guide's update and verification steps.

## Storage version 3: the content store

Storage version 3 keeps text of 1,024 characters or more once in a `content` table,
addressed by the SHA-256 of its exact UTF-8 bytes. Records, events and receipts
hold content references while logical reads reconstruct their original values
([evidence](../manual/evidence.md)). Physical packs and addresses grant no source
or page access of their own.

The retained [raw storage conversion library](../src/content-migration.ts)
converts version 2 into this generic storage schema. It writes a new file, checks
row counts and exact logical values, foreign keys and content, then replaces the
selected working path. Its caller can preserve the previous file with `keep` and
supply additional validation. Once-per-database version 2 conversions retain their
report-name, page-name and writing-guidance interpretation. Missing disk space,
unknown schema or an occupied database refuses. This is a storage component, not
a legacy teaching-update command or native admission.

Use it only within a separately reviewed offline conversion on disposable
working input, retaining the original and backups. Native fixed-teaching update
requires the current storage schema and never runs a cross-schema conversion
implicitly. The [v0.4 converter](v04-conversion.md) separately validates protected
knowledge, privacy and authority before native installation. A raw version 3
file or old rollback copy cannot admit a current writer.

### Compress rarely read history

`node src/local-update.ts pack PRIVATE_DIR` first removes text no record holds
any longer, such as the earlier wording of a rewritten draft or scratchpad,
overwriting its bytes, when the database changed since the last pass. It scans
without blocking the services and commits the removal only if no other process
wrote since that scan; otherwise it tries again for about half a minute, then
leaves it to the next day, which sweeps even without new changes. A deferred
sweep shows in the pass's output and in the owner monitor's
`contentMaintenance`. Every row and the texts it holds are written in one
transaction, so a write that stores a text again while the sweep removes it
either commits first, which the sweep sees, or waits and stores it anew. It then compresses the text that only
records of tasks ended more than 14 days ago hold: the task, its sessions and
runs, their events and receipts. It runs beside the services, after the
[scheduled backup](deploy.md#scheduled-backups). Text of up to 512 KB goes into
zstd packs of about 1 MB (level 12, one thread); a larger text gets its own
zstd frame. Addresses never change, and a read decompresses the pack and checks
the text against its address. Text any other record holds, such as current
pages, revisions, sources and teaching, stays raw. Each pack commits in its
own short transaction, so the services wait milliseconds at most. The pass
overwrites the raw text it replaces (`secure_delete`) and returns the freed
pages to the file system (`auto_vacuum=INCREMENTAL`, set when the file is
created, as the conversion above does). It records its cutoff; when no task
crossed 14 days since and the database did not change, the next pass is one
indexed query and changes nothing.
Erasing text no record holds any longer rewrites each pack that held it, so no
erased byte stays in a pack.

On a held copy of the hosted database (Oct 24), packing the text of all 1,639
ended tasks took 11 seconds: 382 MB of text became 78 MB of packs (4.9×), and
the converted 1.42 GB file became 1.07 GB. Locating rarely read text scans the
records that hold text, about 3 seconds there, and is skipped on a day when no
task crossed 14 days.

## Update a 0.1 instance to 0.2

0.2 reads storage version 2. A database from 0.1 (version 1) needs the 0.2
migration once, before the routine update; the update refuses it with
`storage_change` (#553). The migration keeps page history (pages, revisions,
publications, retirements), the sources that history cites, accounts,
credentials, memoirs, grants, budgets, system pages and dated reminders. It
drops everything else, including tasks, messages, scribe transcripts, outside
contexts, events, usage and reading credit, and gives every ordinary memoir
automatic sending, with a fresh alignment baseline. The hosted steps
were in deploy.

The historical storage utility still accepts explicit old input and a new output:

```sh
node tools/migrate-0.2.ts --check /private/old-input.sqlite
node tools/migrate-0.2.ts /private/old-input.sqlite /private/new-version2.sqlite
node tools/migrate-0.2.ts --verify /private/old-input.sqlite /private/new-version2.sqlite
```

`--idle-minutes` selects the idle interval; `--drop-pending` remains that old
version's explicit exception for unfinished work. The utility reads its input
read-only and writes only a new file. It refuses held/halted or unsupported input.
Verification compares raw history, cited sources, grants, resources and dated
reminders. It starts no old Engine, server, worker or owner session. This does not
establish conversion into the current native model.

Do not move these files over the original, discard durable evidence or invoke the
retired positional update afterward. Preserve both artifacts with their exact
release/provenance and retention decisions. Wanted current knowledge and writer
authority still need the separately reviewed v0.4 conversion path.

## Refusals

- `storage_change`: the database's storage markers differ from the ones this
  native updater reads. A storage change needs a reviewed
  migration written with it.
- `teaching_structure_change`: the release would reuse an identity, change the
  index, overwrite unrecorded teaching, or retire a page still referenced by
  ordinary memory or resumable work. Preserve the identities and history, and
  resolve the retained references before retrying. Changing system requirements
  and optional links is supported after validation.
- Invalid instruction releases refuse before touching the instance: missing
  or duplicate index, invalid targets, required cycles and oversized pages each
  report their validation error.
- `restore_held`: the database is a held restored copy; see [backup](backup.md).
- `processing_running` or `processing_owner_elsewhere`: stop the processor first.
- `backup_busy`: another process kept writing to the database during the
  backup. Stop it first.

A refused native update preserves tasks, teaching and history. A failure after
backup may leave that backup or a cleared well-formed stale local owner; inspect
its actual result before restarting. Never use a backup to bypass a placement or
restore hold. Native update tests belong to `test/unit-update.test.ts`; raw
historical conversion and packing keep their own source checks. Installed
rollback, service changes and live cutover require their separate operating plan.
