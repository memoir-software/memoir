# Inspect an existing legacy local instance

New candidate memoirs use [native unit setup](unit-setup.md). The old `init`
and `create` commands are retired. They cannot initialize or expand a shared
legacy database, and the old database-selected reader and processor launches
remain retired. No installed transition follows from this source change.

Keep an existing instance and its private files together. `instance.sqlite`
holds memory, sources and history; `admin.json` binds the historical identities
and teaching; `connection.json` contains a private credential. Keep mode 0700
on its directory and 0600 on files. Never paste the credential into a prompt.

Private historical inspection remains available through the matching checkout:

```sh
node src/local-admin.ts inspect /private/legacy-instance
node src/local-admin.ts status /private/legacy-instance
```

Inspection reports metadata and holds, never page text or credentials. It neither
migrates the instance nor authorizes a current writer. Read-only SQLite may create
or change coordination sidecars. Do not run it on retained backups or protected
originals; follow the applicable disposable-copy inspection procedure instead.

For wanted legacy knowledge, use the separately reviewed
[one-time conversion](v04-conversion.md), preserving original files and held
backups. Conversion must account for main and private-editor knowledge, sources,
edit history, audiences and current writer authority. It is not a live-cutover
approval. [Historical complete backups](local-backup.md) and
[recovery inspection](recovery-inspection.md) have their own limits; a clean unit
is not a replacement for preserving an existing instance.

Historical preservation tests restore immutable released rows through raw storage
fixtures. They do not start a legacy Engine or reproduce retired initialization,
creation, access or recovery APIs. Retained receipt interpretation remains where
conversion, inspection and raw removal need the evidence; it grants no permission
to execute a spent operation again.
