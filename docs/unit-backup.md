# Capture and inspect native unit database data

These private administrative commands preserve one selected native v0.4 database
or inspect a disposable copy. They require filesystem authority, the matching
checkout, pinned dependencies and Node 24.4 or later in series 24. An ordinary
memoir credential grants none of that authority. No capture or checking mode restores or
activates a unit.

For repeated online copies, use the separate [native routine backup](unit-routine-backup.md)
command and its dedicated rotation. It does not make these snapshots eligible for
the separately bound exact restore procedure or install a schedule.

## Capture one selected database

Use this route to preserve database state without updating teaching, settling
tasks or rotating earlier backups. Select an authorized source database and a
new capture directory under an existing private parent, outside the source's
containing directory. Keep it outside Git, Drive and shared folders. Source and
destination paths may not traverse symlinks. The source parent must be 0700; the
database and existing `-wal`, `-shm` and `-journal` files must be private regular
files. Missing or dangling-linked inputs refuse before SQLite opens them.

```sh
node src/unit-database-capture.ts capture /private/units/workshop/unit.sqlite /private/captures/workshop-2026-11-03
```

SQLite opens the selected source read-only and makes a consistent `VACUUM INTO`
snapshot, including committed WAL state. Read-only SQLite can still change shared
memory sidecars. Never select a retained original or backup whose raw family must
stay unchanged; use a disposable complete-family copy for that investigation.
This is one database at its snapshot point, not an atomic capture of runtime,
catalog, client or provider state, later writes or external effects.
Physical page layout and implicit SQLite rowid values may differ; this is not a
raw byte copy or a promise to resume historical numeric cursors.

The new directory is 0700 and its files are 0600. The command validates its own
incomplete `database.sqlite` using the native data check below, then closes it.
Unexpected remaining files or sidecars refuse completion and remain as evidence.
It hashes the closed standalone database and publishes `manifest.json` last.
After publication it never SQLite-opens the retained artifact. The manifest binds
its filename, byte size, SHA-256, capture method and data-check result. Output
contains no source path or private record payload. The embedded generation and
hold/fence categories describe captured data, never current serving authority.

A successful directory contains exactly `database.sqlite` and `manifest.json`.
Preserve both unchanged. Check the manifest and calculate the retained file's
byte checksum without opening SQLite:

```sh
shasum -a 256 /private/captures/workshop-2026-11-03/database.sqlite
wc -c < /private/captures/workshop-2026-11-03/database.sqlite
```

Compare those values with `database.sha256` and `database.bytes` in the manifest.
The checksum binds output bytes; it is no signature or certificate of source provenance.
For later data inspection, make a separate disposable byte copy and use the
check below. The capture excludes `unit.json`, host placement authority, runtime
conversations, client/provider state and configuration. It neither loads an Engine
nor reads the catalog, siblings or stored historical paths. Existing holds and
uncertain work remain unchanged. A missing executable guard may still pass the
explicitly data-only check. This is no deployment, restoration, release-of-hold,
current-authority, global-freshness or activation certificate.

The destination must be new; an existing complete or partial capture is never
overwritten. Capture, validation and hash failures before manifest publication
leave incomplete private output without a completed manifest. A crash or error
after publication, including a lost response, can leave a completed or durability-
uncertain artifact. Failure does not establish rollback or absence of effects.
Preserve and inspect that exact directory before any new capture. The command
does not resume, repair, rotate or delete captures. Existing held-backup and
retention rules govern real artifacts; no new retention policy is supplied here.

For a broader stopped-root inventory, the experimental
[installation capture](installation-capture.md) already retains explicitly named
unit, catalog and outside roots. Its process-stop requirement and inert quarantine
boundary remain separate. General native restoration and catalog recovery are
still unfinished.

## Check a disposable native database copy

This private administrative check inspects the **data in a disposable copy** of
a consistent native v0.4 database snapshot, from the capture above or a database-only
backup made by an [offline unit update](local-update.md#offline-same-schema-v04-unit-update).
The check itself creates no backup.

Preserve the original snapshot and its checksum unchanged. Make a separate byte
copy in a new private scratch directory outside Git, Drive and shared folders.
Use an existing consistent snapshot, not a filesystem copy of a live WAL database.
If a supported consistent capture includes sidecars, copy its complete family.
Do not select an original database or retained backup: even a read-only SQLite
open can write shared-memory sidecars. The containing directory must be mode `0700`,
and the copy and any existing `-wal`, `-shm` or `-journal` files must be private
regular files. Symlinks in the selected paths or their ancestors refuse.

From the package root, select only that disposable copy:

```sh
node src/unit-backup.ts check /private/scratch/workshop-copy.sqlite
```

The checker opens that one database read-only and uses a read transaction. It
does not construct an engine, read `unit.json`, open a host catalog or sibling,
follow stored runtime paths, contact an endpoint or start a worker. Missing paths
refuse without creating a database. It validates required table/column shapes,
including nullability and primary-key metadata,
the embedded unit owner and placement, ordinary/editor roots and typed row
ownership, conversion-provenance commitments when present, content addresses,
model-input chains, review snapshots, retained archive content and seals, SQLite
integrity and foreign keys. Foreign identities inside legitimately retained
receiver-owned evidence remain provenance; the check does not scan arbitrary
text to infer ownership.

Success reports `validation: "unit-database-content"`, counts, the embedded opaque
memoir identity/generation/lifecycle, present database hold categories and an
active-incident count. It prints no page/source/private-editor text, account
secrets, task payloads or stored paths. Held or fenced data remains inspectable;
success does not clear those restrictions, resolve uncertain work or authorize
replay. The embedded `active` state is historical data, not current admission.

The default result reports `executableSchema: "not-checked"`. Table shape
checks do **not** certify trigger, index or constraint semantics, a released
schema fingerprint or safe executability. A copy with absent executable guards
can therefore pass these data checks. Use the explicit schema comparison below
when that separate observation is needed. The legacy [`backup.ts check`](backup.md)
keeps its separate exact-schema contract unchanged.

Capture completeness, snapshot provenance, current host authority/global
freshness, runtime/provider/configuration files, restoration and activation are
also outside this result. No checksum of the checked logical snapshot is claimed.
Check the retained artifact's byte checksum separately without SQLite-opening it.
A passing result cannot prove that a raw capture included every WAL commit or
later outside effect, or that no later move/deletion happened. Do not use this
data check as a deployment, restoration, release-of-hold or cutover gate.
General native-unit backup packages, catalog recovery, restoration, activation
and installed rollback still need their separate reviewed operating paths.

Failures preserve the copy and return a fixed validation category without
relaying malformed private JSON or arbitrary SQLite error text. Investigate
privately. The filesystem checks assume administrator-controlled paths and do
not defend against malicious same-user pathname races. Runtime/scale/provider
and installed acceptance remain separate from the fictional source tests.

## Compare the selected release's executable schema

On the same disposable-copy terms, select the matching reviewed checkout or
immutable extracted package and run:

```sh
node src/unit-backup.ts check-schema /private/scratch/workshop-copy.sqlite
```

This mode first validates the embedded ownership and placement data. It generates
this code's expected tables, indexes, constraints and triggers in memory, using
the same SQL producers as native unit creation. The validated unit identities
select the ordinary/editor guards and any archive/provenance guards. It compares
ordered SQLite schema entries before decoding the remaining content, within the
same read-only transaction. It never executes SQL obtained from the copy or opens
an Engine, catalog, source, sibling or runtime file. The ordinary data checks
must also pass. Default `check` and capture remain data-only.

Success reports `validation: "unit-database-schema-and-content"`,
`executableSchema: "matches-checkout"` and `schemaSha256`. That fingerprint binds
the release-specific schema text, including its embedded identities; it is not a
checksum of the database contents. Readable supported table shapes and valid embedded ownership are prerequisites;
their failures retain `unit_backup_data`. After those checks, missing, altered or
additional executable objects refuse with `unit_backup_schema`, even when an
operator considers their SQL equivalent. Invalid retained content still refuses
with the existing data-check category. No private SQL or payload is returned.
For example, a Workshop copy with an extra trigger may pass the data-only check
but fail this comparison before anyone tries to start it.

A match establishes equality to the selected code's schema, not general SQL
safety or a compatible release history. Existing holds and fences stay effective.
Capture completeness, current authority, global freshness, runtime files,
restoration, activation and installed acceptance retain the limits above. The
checker neither repairs schema nor changes ordinary startup admission. A matching
schema cannot establish that an old copy is the current writer.
