# Make routine native-unit database backups

This private command supplies database copies for an administrator's authorized
routine backup job. It creates no timer, service, provider or worker. It does not
stop a process, release a hold, restore files or activate a unit. Native installed
scheduling, off-server copying and older-backup restoration remain separate work.

Select one authorized native unit and a new private routine directory outside
that unit. Keep both outside Git, Drive and shared folders. Use the matching
immutable release and pinned dependencies under Node 24.4 or later in series 24:

```sh
node src/unit-routine-backup.ts run /private/units/workshop /private/routine/workshop
```

The unit, routine parent and existing routine directory must be private directories,
normally mode 0700. The descriptor, database and present WAL/SHM/journal files must
be private regular files, normally 0600. Symlinks and overlapping source/output
paths refuse. Preparation repairs no permissions. Paths must remain under the
administrator's control; this is not protection against malicious same-user races.

The first invocation binds that routine directory to the canonical selected
`unit.sqlite` path, exact `unit.json` checksum and retention count. A later
changed selection refuses. Default retention is the newest three complete copies;
`--keep N` selects 1–99 on the first invocation and becomes part of the binding.
Only this routine's completed copies belong there. Keep safety copies and held
backups under their separately approved retention, outside this rotation.

Each invocation runs once and exits. An external authorized daily job can call
it on the existing daily-on-writes schedule. This command installs no schedule
and supplies no installed-operation evidence.

## What the copy contains

SQLite's online backup API copies a consistent read snapshot while cooperative
WAL services can keep running. It does not checkpoint and hold a write lock for
a filesystem copy, or run the capture command's `VACUUM INTO`. Opening the source
read-only can still change SHM. Never select a held original or retained backup
whose raw family must remain unchanged; inspect those only through a new complete
verified disposable family copy.

The copy includes the unit database's ordinary and private editor pages,
companions, exact sources, edit history, credentials and retained records under
their existing private boundary. The entire routine directory is private.
`unit.json`, host placement authority, runtime conversations, client/provider state
and configuration are excluded. It opens no Engine, host catalog, sibling database,
historical path or network endpoint.

The new incomplete copy is switched to SQLite's DELETE journal mode, letting
SQLite checkpoint that output into a standalone file. The source journal mode
stays unchanged. No sidecars are manually removed. The incomplete output is checked for native data and the matching code's executable
schema. Its complete embedded ownership and generation must match the selected
descriptor. Held and fenced data stays preservable, with restrictions intact.
Captured `active` describes those bytes; it proves no present serving authority.

A new `backup-NNNNNNNNNNNN` directory receives `database.sqlite`. After validation
and closure, the command hashes and syncs that standalone file, then publishes
`manifest.json` last. The manifest records the snapshot's beginning, checksum,
size, embedded observations and available release metadata. A development checkout
has null release/version. The checksum is no signature or provenance certificate.
After publication, retained artifacts are inspected as bytes, never SQLite-opened
by this command. For later SQL checks, make a new private disposable copy first.

## Quiet days, rotation and failures

If main/WAL timestamps precede the last snapshot beginning, the source inode still
matches and the descriptor is unchanged, the command returns `unchanged` without
opening the source database or scanning contents. It checks bounded routine
metadata and artifact identity/size; it does not rehash retained databases or
claim a fresh health check. Returned time and checksum still describe the old
copy. Normal filesystem timestamps are assumed; clock rollback refuses. A write
during a snapshot can cause a conservative extra copy on the next invocation.
A replaced inode or later modification also prevents the shortcut.

After a new copy completes, the command rechecks the complete routine inventory
and retained checksums before rotating exact completed copies beyond the bound.
All copies stay uncompressed. Unknown files, hold markers, modified artifacts,
partial output or changed binding refuse before rotation. They are never deleted
or adopted as routine copies. A failed rotation may leave an incomplete old
entry; it requires investigation too.

One exclusive lock serializes the selected routine directory. A crashed process
leaves that lock. Later invocations refuse it, even if its PID appears absent;
there is no automatic lock stealing or evidence cleanup. An administrator must
first establish cessation and inspect all effects under the applicable recovery
and retention authority.

Failure returns fixed private-error categories and warns that output may remain.
Preserve and inspect the exact directory before another invocation. A completed
manifest may survive an error or lost response; failure does not prove rollback.
A valid completed entry remains eligible for later metadata observation and normal
routine rotation. A failed publication return or rotation can temporarily leave
more copies than the retention count. An incomplete entry prevents a fresh attempt from overwriting or rotating it.
Failure before rotation preserves earlier copies. A failed rotation may already
have removed eligible old copies. Normal caught calls remove only their
own lock; abrupt process loss retains it. No service is restarted automatically.

These routine copies are not inputs for the separate
[exact held-snapshot restore](unit-restore.md), which binds a different capture
taken after its durable hold. General older-backup restoration, catalog loss,
postbackup writes/revocations/effects and runtime recovery need their own reviewed
trust and loss choices. This command proves none of those choices or complete
installation recoverability.
