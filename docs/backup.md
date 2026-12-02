# Back up and restore a database

For an instance created by `local-admin init`, use the [complete local backup
and recovery route](local-backup.md). It packages this database archive with the
private manifest and ordinary account connection needed by `local-admin`, the
Claude launcher and foreground processing. The database-only commands below
remain useful for lower-level host integrations and existing JSON archives; they
do not recreate those outside local files or recover a lost raw account token.

An instance backup lets a server administrator recover the complete stored state of Memoir, including private memory and unfinished work. For example, a restore must preserve both an already-published correction and its still-unanswered request. It must not restart the assignment as if nothing had happened.

This guide is for a developer or server administrator using the TypeScript build at the repository root. The interfaces are local host commands; ordinary accounts and internal workers do not receive them. The checks use fictional instances. Handling real data or replacing a live service requires the administrator’s separate authorization; this guide supplies the procedure, not that authorization.

## Choose the right artifact

`Engine.exportMemoir(token, memoir)` creates a reader-authorized view of one memoir: current Markdown pages, revisions and retirement history, sources, publications, scribe tasks and memoir-audience events. It excludes private editor memory and private external correspondence. It is an inspection export and has no restore interface.

An **instance backup** contains every durable table in the database, across all its memoirs. It includes private editor memory, accounts, authentication records, held drafts, task and session records, reading credits, operation receipts and history ordering. Receipts preserve the answers to already performed operations, so retrying the same operation does not repeat its effect. Some receipts contain session tokens: treat the entire archive as a private credential-bearing file, even if most pages are shared.

The archive is UTF-8 JSON (format `memoir-instance-backup-2`). Its `archive.tables` field contains table rows with their original stored JSON strings, `refs` and meaningful order; its last table, `content`, holds each text those rows address once, as `[address, exact text]` ([content store](local-update.md#storage-version-3-the-content-store)). Inspection and restore check every text against its address and every address against the texts. Its `archive.pages` field supplies current Markdown copies with memoir ID, page ID and content revision. Retired pages remain in revision and retirement records. These copies are for reading, not live edits or inputs for merging changes back.

The backup excludes everything outside SQLite: provider credentials, `runtime.json`, dependencies, executable code, outside documents, binary files and Pi Durable conversation files (`durable/`; a restored instance's in-flight internal sessions end at its first processor start; see [Backups and rollback](deploy.md#backups-and-rollback)). Keep those under their existing separate protection. This implementation supports the same build and storage schema. Retain the original checkout, including `src/`, `instructions/` (the fixed instructions supplied to workers), `package-lock.json`, and the original `runtime.json`. Worker continuation also needs the same configured model, connection and runner limits. A matching database schema alone does not establish that runtime compatibility. No provider login or inference occurs during backup or restore.

## Create and inspect a backup

Run these commands from the repository root, using Node 24.4 or later in the Node 24 series as specified in the [build setup](implementation.md#run-the-checks). Replace `PRIVATE_DIR` with an existing directory under the administrator's control, and replace `instance.sqlite` with the intended source database. Use a new archive name. The source may keep running during export: one read-only SQLite transaction captures a consistent snapshot of committed records. Uncommitted changes and effects not yet recorded are outside that snapshot.

```sh
node src/backup.ts export PRIVATE_DIR/instance.sqlite PRIVATE_DIR/snapshot.json
node src/backup.ts inspect PRIVATE_DIR/snapshot.json
```

Export explicitly scans all retained rows and checks database integrity; it adds
no polling or background job. It writes one row or readable page at a time.
Inspection validates through the same incremental JSON reader without opening a
database. Memory follows the largest row, page or unknown archive-extension
value, plus small container bookmarks and one digest per page copy. Time and I/O
still grow with the complete archive. The [fictional memory checks](backup-memory.md)
explain measured sizes, costs and remaining limits.

Export writes compact UTF-8 JSON in the existing archive format. Inspection
preserves the full parser's accepted extra/reordered archive fields, duplicate
container keys with their final values, and normalized checksum semantics. It
hashes the parsed values in JavaScript property order; changing whitespace,
Unicode escaping or an equivalent numeric spelling does not change that checksum.
Page copies must still exactly reproduce the included active page records in
record order. Inspection permits reordered table rows where the container is
otherwise valid; update comparison separately requires exact reserved-state order.

The result includes a checksum, capture time, counts and the private information boundary. The same archive checksum appears in export, inspect and restore results. Save it for the optional later step that removes the restored database’s startup hold. Both commands report `validation: "container"`: the archive uses the expected structure and checksum, but this does not certify a restore. Inspection does not test database uniqueness or foreign-key constraints. The checksum detects accidental changes; it is neither a signature nor encryption.

Export creates the archive with owner-only permissions (`0600`) and refuses to overwrite any existing destination. A staging file is synced before the final filename is published. A failed operation can leave a private `.partial_...` staging file for investigation. Do not treat a staging file as a completed backup. An error after publishing the filename can also leave a complete destination: inspect it before retrying, rather than deleting it or assuming nothing happened. Existing archives are unchanged.

## Restore into a fresh database

Choose a database path that does not exist. For `recovered.sqlite`, the adjacent names `recovered.sqlite-wal`, `recovered.sqlite-shm` and `recovered.sqlite-journal` must also be absent. The command refuses any of these occupied names, including dangling symlinks:

```sh
node src/backup.ts restore PRIVATE_DIR/snapshot.json PRIVATE_DIR/recovered.sqlite
```

Restore and the full-packet `validatedInstanceBackup` API still load the entire
archive. The complete local bundle commands also use that API for their account
and manifest checks. Those routes keep their separate whole-archive memory costs;
streamed database inspection does not establish that a large restore or package
operation fits available memory.

Restore validates the archive format, exact storage schema, checksum and row shapes. It then inserts the records into a separate staging database and checks SQLite integrity and foreign keys. Only a successful restore publishes the requested path. It refuses to merge into or replace an existing database. The restored database has owner-only permissions.

A successful result reports `validation: "restored-database"` and `state: "held_for_host_review"`. The restored records preserve their original IDs, timestamps, states, history order and receipts. One new `restore-hold` configuration record prevents the normal `Engine` constructor from opening the instance. Nothing has been inferred, released, replied to, published or executed by restoring it.

This held result is a successful isolated restore drill. Leave it held if the goal is to test backup restoration; the original instance can continue operating. Activation is a separate step for continuing work from the restored copy.

## Review before continuing work

For a planned replacement, stop source writers before making the final export and restore that final snapshot. Earlier drill archives omit work committed after their snapshot. If recovery must use an older backup, identify its cutoff and any known later effects during host review; restoring the archive cannot recover those missing records.

Before removing that hold, stop all processes that can write to the original instance. A backup preserves identity and credentials; running the original and restored copies together would create two writers with the same identities. The hold is a local administrative safeguard, not distributed fencing or proof that another machine has stopped.

Inspect retained state privately while the hold is active with the [recovery inspection commands](recovery-inspection.md). They list incidents and protected pages, and follow one task's drafts, actual publications and evidence events without opening the engine or changing its state. Start with:

```sh
node src/recovery-inspection.ts list PRIVATE_DIR/recovered.sqlite incidents
node src/recovery-inspection.ts list PRIVATE_DIR/recovered.sqlite protections
node src/recovery-inspection.ts list PRIVATE_DIR/recovered.sqlite tasks
```

An empty incident list is not a recovery verdict: an interrupted process can leave no incident. The task list includes unfinished work still recorded as running; use its IDs to follow the guide's task inspection routes.

An internal session's conversation is kept in its own Pi Durable file, which this archive does not contain (see above): a session that was in flight or paused cannot resume from a restored database, and its task fails at the first processor start, with its effects and evidence kept in the archive. Explicit restore activation records authorization for each exact active run/session omitted by this database-only backup. Reconciliation consumes that authorization once; later sessions and unexpected missing contexts are not covered and raise a serious incident. A restored copy activated by an older release without these markers must be investigated through normal failure recovery rather than inferred safe from an old restore record. Keep faulted tasks and uncertain effects blocked. Do not clear ownership, faults or page protection to make a run eligible. If the retained evidence cannot establish a safe next action, leave the restored instance held and investigate. Cross-host runner relocation and repair of stranded work remain unfinished.

After that review and confirmation that the source is stopped, pass the archive checksum reported by restore:

```sh
node src/backup.ts activate PRIVATE_DIR/recovered.sqlite CHECKSUM --source-stopped --recovery-reviewed
```

Before removing the hold, activation marks every retained undelivered feedback
payload `uncertain`, including snapshot rows with zero attempts. A remote issue
may have been created after capture. Confirmed delivery receipts and oversized
non-dispatchable records stay unchanged. The processor can reconcile an exact
existing issue after activation; a zero-match search never creates another one.
The [private feedback recovery route](owner-and-feedback.md#forward-submitted-feedback-to-private-github-intake)
retains any deliberate named retry and its duplicate-risk acknowledgment. Feedback
absent from the archive remains absent. This safeguard covers the supported restore
route. The documented [raw SQL recovery](deploy.md#backups-and-rollback) must run
the same reclassification through `feedback-recovery.ts restore-reconcile` before
services restart. An arbitrary rollback omitting that step is undetectable.

This command records the administrator's acknowledgments and removes the hold. It requires both flags and the matching checksum. It starts no workers and replays no operations. A subsequent host can open `new Engine(recoveredPath)`. A new ordinary AI context still opens a new session and reads its preparation; retained reading credits do not give a new conversation the old one's knowledge.

## What the checks establish

`node --test test/backup.test.ts` exercises complete row and ordering preservation, privacy after restoration, held and accepted requests, a protected structural retirement, old-page investigation, operation receipts, and mock Pi continuation after publication. It also restores interrupted subprocess records and verifies that uncertain work makes no inference call. Malformed archives, unsupported schemas, constraint violations and existing destinations are refused.

This is same-schema, same-build recovery of the implemented SQLite store. It is not a single-memoir migration, a merge tool, a data-preserving software update procedure, a guarantee of every hardware crash boundary, or live-provider recovery acceptance. Backup inspection, successful restoration and safe operational resumption are separate checks. Preserve the original database and archive until the intended recovery has been verified.
