# Experimental private installation capture

The source-only `installation-capture-cli.ts` command exposes the existing
`memoir-fictional-installation-capture-1` acceptance format. It captures explicitly
named directories, verifies a retained capture, or reconstructs an inert quarantine.
It is not a supported complete installation recovery or rollback command. No
services, Engine, credentials, enrollment or placement authority are activated.

Choose every root deliberately, under the applicable data-access authority. For
example, a fictional stopped setup might use this private `roots.json`:

```json
{
  "workshop": "/absolute/private/units/workshop",
  "host-catalog": "/absolute/private/units/.memoir-placements",
  "runtime": "/absolute/private/runtime",
  "client": "/absolute/private/client"
}
```

Roots must be absolute, normalized, disjoint private directories. Names use
lowercase letters, digits and hyphens, beginning with a letter (maximum 64
characters). Include the selected unit's host catalog explicitly when preserving
its local placement evidence; the command discovers no roots and follows no
paths named inside files. Include configuration, MCP client, OAuth, provider or
runtime directories only when needed and authorized. Sibling unit content outside
the named roots is not read. A catalog can contain content-free placement records
for other units; that does not include those units' content. Completeness means
all files in the declared roots, never proof that the roots cover an installation.

The roots file must be private (for example mode `0600`), valid unambiguous JSON,
at most 256 KiB. Directories must have no group/other permissions (normally `0700`)
and files likewise (normally `0600`). Symlinks and special files refuse. The
destination must be new, under an existing private parent and outside the roots.
Do not change permissions or relocate real data without the applicable authority.

Stop all processes that can change the selected files before capture, using the
installation's separately authorized operating procedure. `--processes-stopped`
records that assertion; it neither stops processes nor establishes a global fence.
Run from a source checkout with its pinned dependencies and supported Node version:

```sh
node src/installation-capture-cli.ts capture /absolute/private/roots.json /absolute/private/new-capture --processes-stopped
node src/installation-capture-cli.ts inspect /absolute/private/new-capture
node src/installation-capture-cli.ts quarantine /absolute/private/new-capture /absolute/private/new-quarantine
```

Capture retains exact regular-file bytes, unknown files, empty directories and
SQLite sidecars. Files with the SQLite magic header are recognized as databases.
It opens only disposable copies of those captured SQLite families,
checks their integrity and typed logical contents, and retains consistent
snapshots separately. It checks the source inventory before and after copying.
These checks do not prove the stopped-process assertion. A recognized SQLite
file that fails validation refuses: raw partial files may remain, but no complete
manifest is written. Headerless or empty files, even with a `.sqlite` suffix, may
remain opaque bytes; capture does not establish that they are valid databases.
This is not forensic database recovery. Preserve failed
output for review and choose a new destination; the command never overwrites or
cleans it up.

Inspection verifies the manifest and retained file/snapshot mapping without
SQLite-opening original paths or retained artifacts. Both raw database families
and standalone snapshots are copied into new private disposable directories
before SQLite validation; retained files are read only as bytes. Quarantine uses only the verified capture, writes numbered
blobs and snapshots into a new private container, and checks it again. Neither
operation recreates the original layout, opens a serving unit, releases a hold,
reconstructs authority or starts a service. Original paths may be unavailable.

Successful JSON output contains the format, checksum, counts and scope flags;
it omits root names, paths, filenames, credentials and bodies. `captureComplete`
is local evidence for the named roots. `artifactMappingComplete`,
`conversionReady` and `placementAuthorityVerified` remain false. Checksums are
not signatures or proof of provenance. In particular, authentic old catalog
bytes cannot prove that no later move, deletion, revocation or write occurred.
Original MCP client/configuration recovery, serving restoration and rollback after
new writes require separate reviewed work. The legacy [backup guide](local-backup.md)
and [unit handover](v04-foundation.md#private-handover-preparation) have different,
bounded inventories and are not substitutes for those missing guarantees.

## Preserve a used native unit and its selected outside state

For an authorized stopped native unit, name its unit directory and host catalog
alongside the client, runtime and configuration roots that you deliberately need.
Keep those roots disjoint; do not select a common parent containing unrelated
units merely to collect individual configuration files. The catalog records local
placement evidence and may describe siblings, without including sibling content.
The unit directory includes its descriptor, credentials, ordinary and private
editor data, sources and edit history. Treat the entire capture as private.

Stop each writer, reader, processor and client that can change those roots and
observe cessation before using the capture command above. Preserve the original
roots and complete or failed output. The stop flag records your assertion; it
does not discover or stop a process. Inspect the new capture, then use quarantine
to make an inert second copy if needed. Neither needs the original roots to remain
available. Do not extract numbered blobs into a runnable unit or restore the
catalog as current authority from this recipe.

`test/unit-package.slow.test.ts` exercises these commands from an actual immutable
release archive extracted outside Git. Its fictional unit has scripted ordinary
and private editor publications, exact sources and edit history, client state,
and selected runtime/configuration files. It compares the full typed database
snapshot and named-root inventory, makes original paths unavailable, and forbids
SQLite opens under the source, retained capture and quarantine paths. The separate
CLI checks also cover a stopped raw WAL family and corrupt artifact refusals.
This is preservation and inert reconstruction evidence, not model quality,
installed rollback, currentness, catalog recovery or serving restoration.
