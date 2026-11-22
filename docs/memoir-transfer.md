# Move a unit and preserve legacy evidence

Current native relocation uses [unit movement](unit-move.md): explicit reservation,
source fencing, exact staging, activation and old-copy retirement under current
placement authority. [Exact snapshot restore](unit-restore.md) has a separate,
narrow same-host/path/generation contract. A readable account export remains an
[inspection copy](readable-export.md), with its audience boundary intact.

## Prepare and export

The old shared-instance per-memoir export/import command is retired. It cannot
produce a new legacy instance or replace native handover. Existing private
transfer packages remain historical evidence; their checksums, source identities,
credentials and old effect receipts do not confer current writer or replay
authority. Keep their original private audiences and preserve their originals.

## Import into a new instance

There is no current import command for an old transfer package. Wanted legacy
knowledge follows the separately reviewed [SQLite conversion boundary](v04-conversion.md),
which preserves main and private-editor knowledge, sources and edit history
under their audiences. That converter is not a transfer-package importer, live
cutover approval or permission to discard the original installation.

## What the package preserves

A retained package's exact format and release determine its contents. Old
four-memory packages may include ordinary, editor, report-guidance and writing
history, sources, participant attribution and selected grant/authority evidence.
Do not treat archived guidance as current editorial policy, old reading ledgers
as fresh preparation or retained foreign snapshots as live source access.
Historical allowlists and revocations retain their meaning. Provider/login state,
current placement and outside configuration have separate authority and must not
be inferred from a package.

## Remove the old local copy deliberately

Removal may retire old combined-startup outcomes whose routing provenance was not
recorded, including unrelated cached outcomes. It preserves admitted contributions,
source evidence and worker history. Exact old-call replay refuses; startup status
says `retired` until a new startup establishes another outcome. Only contexts with
retained target sessions or actual target-delivery evidence retire; this is not a
global context reset. Surviving unsent items and source-only boxes block that
retirement and need their author's normal handling. Existing names for a removed
memoir remain unavailable reservations, so those spellings cannot silently name a
different memoir after restart.

`local-remove.ts` remains the private owner-authenticated raw legacy removal command.
It is separate from native movement and logical deletion. A real removal needs the memoir owner's authorization and
server administration authority; source tests do not supply either. Removal
includes the ordinary memoir and its three auxiliary memories. It preserves
other memoirs' deliberate sources, completed local-worker evidence, shared frozen
snapshot support and separately submitted developer feedback.

The retained input must already satisfy settled-work and unsent-input
eligibility. This candidate supplies no legacy settlement/recovery mutation to
make an ineligible input pass. A usable authenticated outside context in the
selected memoir blocks removal, even when its person is offline. Current owner authentication and the absence of usable outside contexts remain
required. The candidate no longer exposes legacy credential mutation; do not
recreate that interface or invent native authority to satisfy a refusal. Use an
already eligible, separately authorized legacy input and the current owner secret
only for this private operation, without opening a new reading context. Put that secret in a mode-0600 file outside the instance;
never place it in command arguments, Git or a prompt.

Stop the reader, processor, scheduled writers and their launchers using the
installation's [operating procedure](deploy.md). The processor ownership file
alone does **not** stop or fence the reader. `--processes-stopped` records the
operator's assertion. A maintenance marker prevents cooperating Engine/processor
starts during an incomplete removal; it is not a service supervisor.

Name the actual processing and reading configuration files, or explicitly declare
each absent. `--no-authority` declares no additional external signing file; the
manifest's named `authority.json` and authority files referenced by the supplied
reading configuration are still inspected. Every configured copy must be named;
there is no disk search. Materialize the processing file's effective
`ordinaryMemoirs` list before preview. This preserves the surviving selection.

```sh
node src/local-remove.ts preview /private/source MEMOIR_ID \
  --owner-file /private/current-owner-secret \
  --processing /private/processing.json --reading /private/reading.json \
  --no-authority
```

Use `--no-processing` or `--no-reading` when that configuration is absent; do not
combine a path with its absence flag. Preview writes no memoir data. It returns
an expiring confirmation token, exact current name, counts, selected file actions,
and the number of affected surviving outside contexts that must start fresh.
Those contexts' unresolved unsent items block removal; their owner credentials
and admitted effects remain. Unknown old names/transport shapes refuse. Preview may report no verified current export. Preserve available authorized
readable copies and historical packages as appropriate; the retired exporter
cannot satisfy that recommendation. It inventories completed copies in the instance's
known `backups/` directory without claiming their retention or searching external
locations, and names the newest uncompressed one that holds exactly the previewed
state (`matchingCurrentState`), or `null`. Existing backups and exports are never purged.

Nothing is erased without that backup. With both services stopped, run
`node src/local-update.ts backup INSTANCE` as the service account; when it reports
`unchanged`, the newest existing raw backup already holds this state. Hold that
backup off the server ([held backup](deploy.md#backups-and-rollback):
`deploy/memoir-backup.sh hold NAME UNTIL PURPOSE`), since the server rotates its
routine backups, then preview so that `matchingCurrentState` names it and confirm
within the token's fifteen minutes.

The backup holds the whole instance database, not this memoir alone, and excludes
its `durable/` files and the configuration removal rewrites. Recovering wanted
knowledge requires separately reviewed restoration/conversion from retained
inputs. A raw backup neither authorizes a native writer nor permits rolling back
surviving memoirs over later writes.

With both services still stopped, use that token, the exact name and that backup
within fifteen minutes. A changed owner, database, selected files or plan requires
a new preview. Before erasing, confirmation checks the backup against its `.sha256`
and refuses unless it holds exactly the previewed state (`removal_backup_checksum`,
`removal_backup_stale`); a compressed or other file is refused
(`removal_backup_required`). It cannot see the held copy. Resuming a committed
removal repeats the same confirmation; its backup is no longer checked.

```sh
node src/local-remove.ts confirm /private/source \
  --owner-file /private/current-owner-secret --token PREVIEW_TOKEN \
  --name 'Exact current memoir name' --backup BACKUP_NAME --processes-stopped
```

A complete result follows transactional record/content erasure, pack rewriting,
selected file cleanup and a checked WAL truncation. Inline names and incidental
outside/source-proxy reads are included. Retired effect results cannot execute
again. Runtime files are unlinked; this is logical instance erasure, not a claim
about filesystem snapshots, storage-device recovery or external copies.

Database and file changes are not one atomic operation. On failure, keep services
stopped and preserve the marker and preview. Retry the **same confirmation** after
repairing the cause. A committed operation can finish cleanup after token expiry;
an uncommitted expired operation cannot start deletion. Validated resumption can
clear its crashed recovery process's ownership only when the existing same-host
liveness check proves that process gone. A live, foreign-host or malformed owner
still refuses. If erasure never committed, `cancel` with the same `--owner-file`,
`--token` and `--name` removes only the preview/maintenance marker; it refuses after
commit. Never remove a committed operation's guard to make startup pass.

Removing the founding memoir retains its IDs/time/teaching as provenance and sets
`admin.json.selection` to `null`; the local connection becomes explicitly
unconfigured. It does not choose another memoir's owner. Inspection, listing and
backup remain valid. Explicit processing selections lose only the removed ID.
An empty selection remains inspectable; it does not authorize the retired
database-selected reader or processor. Native serving requires its separate
admitted-unit setup. Do not infer installed service readiness from raw removal.

Supported runtime inventory is bounded: selected owned `durable/` files,
private `worker-read-holders/` files under the named processing state container, named signing files,
recognized local client files, reading/processing/search configuration, and the
disposable search cache. Unknown orphan files or sidecar shapes refuse. The
current OAuth sidecar must be absent or have empty codes/grants tables with its
recognized schema; nonempty OAuth state remains unsupported. No automatic
reconnection, arbitrary log cleanup, migration coordinator or backup purge is
provided. Filesystem paths assume a trusted private administrator-controlled
filesystem, as the backup tools do. The processing container may be 0755 when
owned by the operator and not group/world writable; its holder directory and
files must remain 0700/0600, without symlinks. Provider credential children are
not removal targets.

Raw component and subprocess checks cover selected/surviving source preservation,
shared snapshot support, checked backups, stale confirmation, disposable cache
cleanup and interrupted erasure. Obsolete transfer/three-memoir setup producers
are retired; native movement and creation keep their own current owners. These
checks establish neither installed acceptance nor authorization to remove data.

### Retire verified obsolete legacy setup copies

The old two-person provisioning command is retired. For new installations use
[native unit setup](unit-setup.md), [memoir creation](memoir-creation.md),
[access changes](credentials.md) and [canonical client configuration](client.md).
Removing a setup file does not change a server's `/v1/commands` or the clients
configured against it.

Before removing an old copy, check actual endpoint and credential bindings in
the active configurations. A file can be obsolete while its shared credential
remains in use. A moved memoir keeps its ID at another endpoint; identify the
source instance as well as the ID. This command cannot establish unused status
or inspect independently operated installations for you.

Use `--retire-legacy-clients /private/obsolete-packages.json` on **preview** to
include verified obsolete copies. The mode-0600 declaration stays outside the
source instance and contains metadata only:

```json
{
  "format": "memoir-legacy-retirement-1",
  "root": "/private/source",
  "obsoleteCopies": true,
  "packages": [{
    "label": "former-owner",
    "files": {
      "memoirs.json": "SHA256_OF_EXACT_FILE_BYTES",
      "personal-connection.json": "SHA256_OF_EXACT_FILE_BYTES"
    }
  }]
}
```

Replace each hash placeholder with the file's lowercase 64-digit SHA-256.
Labels name direct children of `root/clients/`, with the old producer's letters,
digits, underscores and hyphens, up to 64 characters. The inventory must name
every file. Known two-file personal packages have exactly the files above.
Mixed packages additionally name `shared-connection.json`. Their combined file
must contain the released personal/shared mapping and startup selection; the
historical `goalOwner: "personal"` field is accepted only for retirement.
Unknown fields, filenames, endpoints, credentials, symlinks or changed hashes
refuse. The command uses retained local credential metadata, including revoked
secrets, to verify provenance. It does not infer unused status from revocation.

When the root contains trial markers and a plan retires `first` or `second`,
include both packages and a `trial` object naming the exact hashes of
`trial-started.json` and `trial-complete.json`. Both markers must describe the
same completed trial and its associated packages. Historical setup names and
grant choices need not still describe today's state. An incomplete start, a
changed pair or a partial package declaration refuses; never clear a marker
to bypass that refusal.

Preview embeds the normalized declaration in its authenticated plan. Changing
or removing the external declaration later cannot alter confirmation. Files and
their inventory are checked again before database commit. After commit, the
same confirmation resumes the frozen actions even if earlier steps have already
removed credentials or files. A changed remaining file or a new directory entry
still refuses. Keep the services stopped until recovery completes.

Explicitly retired copies can be unrelated to the selected memoir, including
mixed packages containing surviving shared credentials. Deleting them never
revokes those credentials, changes installed MCP client files or removes
copies at another root. Undeclared mixed packages still block removal. Retire
all verified obsolete trial packages in the first removal, then take a new
backup and preview for each subsequent memoir. Do not reuse a declaration for
packages already gone. Hold the selected configuration copies as authorized
safety backups before confirmation; the database backup does not contain them.

### Removal scale checks

Removal streams record/event/receipt bodies, hashes files in chunks and rewrites
one content pack at a time. Memory still includes selected IDs, planned changes,
reference metadata and the largest individual record; it does not retain all
decoded histories. The constrained-heap regression covers both preview and
confirmation. Rehearse larger sizes on fictional data before live downtime:

```sh
node tools/removal-scale.ts create /private/new-fictional-instance 250000 8192 unique
node --max-old-space-size=192 tools/removal-scale.ts run /private/new-fictional-instance
```

The drill restores raw released rows in a new synthetic fixture, removes half its fictional source history,
checks the surviving half byte-for-byte, and reports durations and peak RSS. Its
backup, fixture, and records are fictional. It makes no provider calls.

Retained incident/recovery evidence keeps its original scope. Exact one-unit
repair testimony may be unit-private, while mixed-memoir, instance or emergency
administrator evidence remains host-private. Retiring the old exporter and
recovery producer does not permit discarding or publicly projecting that evidence.
