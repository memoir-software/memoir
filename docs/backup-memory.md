# Verify backup memory use with fictional evidence

The complete JSON backup (`backup.ts export` and `inspect`, see
[backup](backup.md)) must handle retained conversations and event bodies that
make an instance large even when it has few pages. This guide is for developers
verifying the source with fictional instances. Deploys use a separate SQLite copy
([deploy](deploy.md#backups-and-rollback)).

An earlier exporter and inspector held whole tables and the whole archive in
memory. On a shared Linux host with 3,915 MiB and no swap, ordinary export of a
fictional archive used 3,283,360 KiB and inspection reached 3,580,692 KiB before
the kernel killed it and the administrator's user-service manager in a global
OOM. A target-runtime check must contain total resident memory; a Node heap limit
alone does not do that.

## Streaming export and inspection

The database exporter now writes SQLite rows and readable page copies directly
to its private staging file. It hashes the same normalized archive JSON, fills
the fixed-width checksum, then syncs and publishes the completed file through
the existing no-overwrite hard link. One read transaction covers integrity
checking, all rows and page copies. Credentials and complete retained bodies
remain in the archive.

The inspector uses the same opened file throughout. It remembers a bounded
reader bookmark for each packet/archive/table field: one decoded chunk and the
exact raw read-ahead position, with UTF-8 decoder carry. It then visits normalized
container property order and parses individual rows/pages. This preserves
extra/reordered archive fields, integer-key ordering and duplicate-container-key
last-wins behavior accepted by the full parser. Page copies are checked against
ordered SHA-256 digests of the copies rendered from archived page records. This
uses one digest per page rather than retaining all Markdown. There is no database
comparison in inspection.

Create a new fictional fixture, then exercise the actual ordinary interfaces:

```sh
node tools/backup-stream-check.ts create /absolute/new/fictional-directory 432
node tools/backup-stream-check.ts export /absolute/new/fictional-directory
node tools/backup-stream-check.ts inspect /absolute/new/fictional-directory
node --test test/backup-stream.test.ts test/backup.test.ts
```

`create` writes a fictional instance of about the requested size in MiB (default
432); from 128 MiB up it holds 5,204 records, about 16,973 events and a 16 MiB
runner conversation.
`export` calls `backupInstance` to produce `normal-backup.json`; `inspect` calls
`inspectInstanceBackup` on that output and checks the export checksum and fixture
counts. Their `normal-export-result.json` and `normal-inspect-result.json` retain
runtime, heap limit, elapsed time, exact process peak RSS and ordinary summaries.
Use another new directory and `864` to check growth.

On macOS Node 24.4.1 with the test-only 2,254,438,400-byte heap limit, the
representative and doubled fixtures included 5,204 records, 16,973 events,
32 page copies and a 16 MiB Unicode runner conversation:

| Archive bytes | Ordinary export time / peak RSS | Ordinary inspection time / peak RSS |
|---|---|---|
| 452,669,357 | 1.99 s / 304,432 KiB | 15.68 s / 455,808 KiB |
| 905,652,037 | 3.91 s / 314,000 KiB | 31.26 s / 478,608 KiB |

Time roughly doubled while peak RSS grew modestly. Inspection reads the archive
several times to preserve normalized property order and broad container
compatibility; that extra scan cost is deliberate. These are source measurements,
not the Linux workload's exact costs. A local 100 ms RSS watchdog at 1 GiB
observed both children below its threshold and killed none; it is polling, not
kernel-enforced containment, and its sampled peaks missed brief higher peaks.
The table uses `process.resourceUsage().maxRSS`, not those lower samples. A
shared-host check needs actual total-memory containment.

Independent review found and repaired two issues before the final doubled check:
recursive skipping could overflow on previously accepted deep extensions, and
an unnecessary map retained every config value. Skipping now uses an explicit
nesting stack; only the two required config values are retained. Compatibility
tests compare the full parser with inspection, including deep nesting, invalid
UTF-8 replacement, chunk carry, duplicate keys, malformed tails and damaged
checksummed page copies. Existing held-restore and snapshot-consistency cases
remain in the ordinary backup tests.

## Contained Linux normal pipeline

A later fictional check ran the complete ordinary pipeline on Linux Node
24.21.0, using a 452,669,357-byte archive with the same mixed fixture shape.
The actual exporter produced the archive that was inspected; the checksums
match. Source is `02d97d886807ea63dbb6da87508e7607b544e38a`, with the
production repair unchanged from PR51. Its staged server release is unselected.

| Action | Internal elapsed time | Exact process peak RSS |
|---|---|---|
| Ordinary export | 11.84 s | 218,456 KiB |
| Ordinary inspection | 100.67 s | 265,648 KiB |

The test shell, measurement processes and Node descendants shared one transient
systemd service cgroup with `MemoryMax=1073741824`, `MemorySwapMax=0`,
`OOMPolicy=kill`, `KillMode=control-group` and `PrivateNetwork=yes`. Actual
cgroup2 readback verified `memory.max=1073741824`, `memory.swap.max=0` and
`memory.oom.group=1` before the workload and at phase boundaries. The parent
SSH/controller remained outside that cgroup. A prior 64 MiB fictional allocator
probe demonstrated a kernel `CONSTRAINT_MEMCG` OOM killing only its test group.
`MemoryOOMGroup` is not a supported systemd property here; `OOMPolicy=kill`
sets the required kernel flag.

Node detects the cgroup and derives a 587,202,560-byte default heap, smaller
than the earlier unconstrained host's 2,254,438,400 bytes. No heap flag, swap
or installed runtime policy changed. An initial test composition included
TypeScript compilation; that compiler exhausted the smaller heap before fixture
creation. The diagnosed failure remains evidence. Final local TypeScript passed,
and the revised representative pipeline omitted compilation under the same cap.
It did not retry or raise the limit.

Direct kernel `memory.peak` reached 1 GiB, including charged file cache and
descendants. Limit/reclaim hits occurred, with zero `oom`, `oom_kill` or
`oom_group_kill` events and zero measured swaps. This differs from Node RSS.
Post-exit systemd peak/default properties did not accurately represent the
executed cgroup; use the retained live readbacks and process counters. Same-SSH
before/after metadata found both readers, SSH and the administrator editor
unchanged; the real processor stayed failed with PID zero. No live database,
backup, goal, client or service selection changed.

This closes the fictional target-runtime export/inspection check at one tested
size. It does not verify private data or restore. The fixture has no populated
credits. Detailed sanitized evidence is in
`checks/2026-10-13-contained-backup/assessment.md`; raw fictional files and
operator logs stay outside Git.

## Limits

Memory still follows the largest individual JSON row or page. There is
no row-size limit or truncation. One enormous transcript can still exceed
available memory; this repair removes whole-instance accumulation, not every
possible memory failure. Inspection also retains one digest per archived page
copy and a bookmark per distinct container field. A hand-edited archive with many
extension keys grows that metadata; an unknown extension value is parsed whole.
Full-packet packaging and restoration retain their whole-archive costs. The
`validatedInstanceBackup` API still returns complete archive data.

These are fictional source and target-runtime measurements at the tested sizes,
not general capacity guarantees, installed-service evidence or private-data
verification. Another runtime or substantially different workload needs its own
bounded check before relying on a fresh JSON backup.
