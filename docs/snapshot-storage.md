# Stage snapshots and historical compaction

A structural stage review freezes every page its writer may read twice, as
`old` (published) and `proposed` (with the stage applied), and its publication
record copies the review's data. Rows written before #172 hold those pages
inline, so each review and each publication stored the whole authorized memory
twice; measured live, that was most of the database.

New stage reviews keep each distinct page once, as a content-addressed
`review-snapshot-page` record, and each version as a content-addressed
`review-snapshot` list of those pages. The review and its publication hold
only `{format:'review-snapshot-1',snapshot,count}` for each version. Pages a
stage leaves unchanged are shared with every other review that froze the same
text. The SQLite schema is unchanged; the new records live in `records`.

Active stage review, page delivery and dependency rechecks use referenced
snapshots. They refuse old stored arrays with `review_snapshot_integrity`.
Historical rows remain inspectable: [private recovery evidence](recovery-inspection.md)
and host repair review expand references to whole arrays, and retain older
inline evidence without executing it. Publication history and
[readable export](readable-export.md) never included snapshots. A missing or
altered page or list is a `review_snapshot_integrity` refusal, never a partial
stage. [Backup](backup.md) creation and held restore check every kept page and
list against its address and that every referencing row resolves.

This candidate is uninstalled. Preserve historical inline rows through the
offline compactor before using their stages with this runtime. Protected unit
conversion already requires referenced frozen evidence and does not resume old
worker tasks. Older binaries cannot read referenced snapshots; preserve a
complete backup and use a reviewed compatible release for recovery.

## Compact historical rows

`tools/compact-review-snapshots.ts` converts existing inline rows in place to
the same references new writes use:

```sh
node tools/compact-review-snapshots.ts COPY.sqlite --dry-run
node tools/compact-review-snapshots.ts COPY.sqlite [--batch 50]
```

- It first takes an exclusive SQLite lock and refuses with
  `compaction_database_in_use` while another connection, such as the running
  service, has the database open. Run it on a stopped instance or on a copy;
  while it runs, the service cannot open the database.
- `--dry-run` writes nothing and reports only counts and byte totals: rows to
  convert, their inline snapshot bytes, and the new distinct pages and bytes
  compaction would keep. It reads no content into its output.
- Each converted row must reconstruct to its original JSON with the same
  SHA-256 before its batch commits. A mismatch, or a row not in Memoir's own
  encoding, rolls that batch back and stops. Converted rows are skipped, so an
  interrupted run resumes by running the same command again.
- Freed space stays inside the file. Shrinking it takes a `VACUUM` of the
  stopped database, which needs free disk about the size of the result.

These are historical storage operations, separate from ordinary native setup.
Rehearse on a backup copy first: restore or copy it, run the dry run, compact,
then run the [backup check](backup.md) and compare exact recovery evidence
with the uncompacted copy. Exercise `review_stage` only after compaction;
trying to execute an inline stage records a durable integrity incident, which
compaction does not clear. A live run is
the project owner's decision, on a stopped instance, with the deploy's backup
held until a date the owner chooses
([`memoir-backup.sh hold`](deploy.md#backups-and-rollback)).
