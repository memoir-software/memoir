# Recover a complete private local instance

Use this route to back up an instance created by `local-admin init` and restore
it into a new directory that the memory service and processor can use. It
preserves the memory, history, messages and local account connection. It also
supports instances created by private memoir import, including the imported
`authority.json` when `admin.json` explicitly names that artifact. Restoring
creates a held copy; a separate administrator action permits ordinary use.

This is private host administration, beyond ordinary memory-account access. Run
from the repository root with Node 24.4 or later in the Node 24 series and the matching
checkout. Backup, inspection, restore and activation perform no inference.
They neither replace the source instance nor start a worker.

## Make the private backup

For a planned replacement, stop the source's Claude connections
and foreground processors first. Wait for their exit and inspect any interrupted
work. Keep them stopped until the recovered instance is ready. A backup of a
running database captures committed records at its snapshot time; it cannot
capture later work or outside effects not yet recorded.

Choose a new bundle directory under an existing private parent outside Git,
Drive and shared folders. Use real paths: symlinks in checked paths or their
ancestors are refused. The command creates the final directory; even an existing
empty directory is refused. For example, with an existing fictional instance:

```sh
node src/local-backup.ts export "$HOME/Library/Cedar memoir" \
  "$HOME/Library/Cedar backup October 10"
node src/local-backup.ts inspect "$HOME/Library/Cedar backup October 10"
```

A successful result reports `state: "complete"`, `validation: "container"`,
`databaseChecksum` and `bundleChecksum`. Retain the **databaseChecksum** for
activation. The bundle checksum separately binds the local files to that database
archive. Container validation checks format, checksums and the account/manifest
relationship; restoring also checks SQLite constraints and integrity.

The bundle is a directory with owner-only mode `0700`; its files have mode `0600`.
Treat the entire bundle as secret. It includes the raw ordinary Memoir account
credential and all private memory, not just pages shared with that account.
Checksums detect accidental changes; they provide neither encryption nor a
signature. Do not send the bundle as a memoir inspection export.

For imported signing authority, the bundle preserves the exact private file and
checks its memoir identity, key and route shape. Restore recreates it with mode
`0600`. A missing, undeclared or mismatched authority file refuses; the manifest
cannot select an arbitrary path. A source created through another setup may
reference external authority files in its runtime configuration. Those files and
endpoint configuration remain outside this bundle and need separate private
preservation. The command does not scan or copy runtime configuration, other
issuer keys, requester holders or provider credentials.

## Restore and inspect the held copy

Choose another new private directory. Keep both source and bundle intact:

```sh
node src/local-backup.ts restore "$HOME/Library/Cedar backup October 10" \
  "$HOME/Library/Cedar recovered"
node src/local-admin.ts inspect "$HOME/Library/Cedar recovered"
```

Restore reports `state: "held_for_host_review"`, `validation: "restored-database"`
and the new connection path. Local inspection reports `initialization:
"complete"` and `restoreHeld: true`. This combination means the local files are
complete and the database is intentionally held. It is not a safety verdict.
Ordinary reading and processing refuse to open the held instance.

The copy preserves original memoir/account/page identities, source text, history,
replies, task state and operation receipts. Restoring does not rerun a completed
save, reply to a pending request or decide what to do with interrupted work.
The fresh instance also preserves any `processing-owner.json` exclusion file;
copying it must not silently make uncertain ownership safe.

Inspect retained incidents, protections and tasks while held:

```sh
node src/recovery-inspection.ts list "$HOME/Library/Cedar recovered/instance.sqlite" incidents
node src/recovery-inspection.ts list "$HOME/Library/Cedar recovered/instance.sqlite" protections
node src/recovery-inspection.ts list "$HOME/Library/Cedar recovered/instance.sqlite" tasks
```

Use [recovery inspection](recovery-inspection.md) to follow a task's actual effects
and evidence. An empty incident list does not prove that interrupted work is safe.
In-flight internal sessions cannot resume from a restored copy, since their Pi
Durable files are not in the backup ([backup guide](backup.md)). [Local recovery](local-recovery.md)
explains reviewed ownership and failure operations; their mutation steps still
refuse a restore hold.
Leave unresolved work held while investigating. Do not remove ownership files,
clear faults or invent zero usage to make a copy runnable.

## Activate deliberately, then reconnect

Activation is appropriate only after the administrator has confirmed cessation
of all source writers and reviewed the retained state and any effects after the
backup's cutoff. The original and copy have the same identities and credentials;
running both as independent writers would create divergent histories. The two
flags below record local operator assertions, not distributed fencing or proof
that another machine stopped.

Replace `DATABASE_CHECKSUM` with the exact `databaseChecksum` reported above:

```sh
node src/local-backup.ts activate "$HOME/Library/Cedar recovered" DATABASE_CHECKSUM \
  --source-stopped --recovery-reviewed
node src/local-admin.ts inspect "$HOME/Library/Cedar recovered"
```

The result reports `state: "authorized"` and `workersStarted: false`; subsequent
inspection shows `restoreHeld: false`. Activation clears only the restore hold.
Integrity holds, local ownership, runner ownership and uncertain effects retain
their existing restrictions. Reviewed local ownership cleanup may still be needed
under the recovery guide. A foreign-host or malformed owner record is not made
recoverable by this command.

Before launching, inspect `teachingMatchesCheckout` and `integrityHeld`. Use the
same compatible checkout and separately retained runtime/processing configuration;
backup restoration performs no teaching update or schema migration. If those
checks and the recovery review permit ordinary use, reconnect through the new path:

Start `memory-service.ts` against the restored `instance.sqlite`, then point a
[Memoir MCP client](client.md#configure-and-run) at that service's
`/v1/commands` with the restored account credential, and connect the host to
the client as in [native host setup](direct-hosts.md). Each fresh AI context starts and prepares again.
It can discover completed requests and inspect their full replies through the
ordinary Memoir tool. This is distinct from resuming internal processing.

To process safely pending workTo process safely pending work, use [foreground processing](local-processing.md)
with the separately retained, compatible processing file. This next command can
use the configured internal provider:

```sh
node src/local-process.ts drain "$HOME/Library/Cedar recovered" /PRIVATE/PATH/processing.json
```

It follows normal eligibility and recovery rules. Activation does not authorize
a failed-task replacement, uncertain-effect replay or a new provider connection.
Keep the original source and backup until the intended recovery is verified.

## What is included

`database.json` is the existing complete database archive: all memoirs including
private editor memory, sources, revisions, messages, held drafts, tasks,
sessions, receipts, budgets and retained runner records. `admin.json` and
`connection.json` preserve the initialized local setup. The connection must use
`instance.sqlite` in that directory and authenticate the manifest's account;
optional boolean `testMode` is retained. Arbitrary connection or manifest fields
are refused. The manifest's original teaching fingerprint remains initialization
provenance; current teaching is checked against the database. After supported founding-memoir removal, `selection: null` retains founding IDs as provenance without requiring those records to remain. The connection then has `credential: null`, and no founding signing artifact remains. Such an explicitly unconfigured or empty instance still backs up and restores; no surviving owner is selected implicitly.

Existing `initialization.json` and `processing-owner.json` files are included when
present. The fixed `authority.json` is included exactly when declared by the
manifest; its private memoir authority is validated as described above. `bundle.json` is the completion record with exact file checksums. The
restore writes a new `restoration.json` record and writes `admin.json` last.

The bundle excludes provider credentials/login state, runtime and processing
configuration, worker-read holders and Pi Durable session files, the checkout,
dependencies, outside documents and arbitrary files
beside the database. It also excludes running processes and unrecorded effects.
Keep compatible configuration and code separately under their existing protection.
The fixed package is not a copy of every file in the instance directory.

An old `backup.ts` JSON archive contains the database but not these local files.
The local restore command refuses it with an explicit diagnostic. It cannot
recover a lost raw account token from the stored hash or invent a new account.
The [database-only guide](backup.md) retains that lower-level interface and its
limits. An audience-limited memoir export is a third artifact, for inspection,
with no restore interface.

## Failures and tested limits

A failed operation preserves its files and refuses reuse of the destination.
Without `bundle.json`, a package is incomplete; without `admin.json`, local
inspection reports an incomplete instance. Correct the cause and use a new
name rather than deleting retained evidence or resuming a partial directory.
A failure after completion publication may leave a complete output: inspect it
before retrying. Inputs and existing destinations are never overwritten.

This is same-schema recovery with a compatible build and runtime. Each complete local backup
or package inspection still loads the whole database archive through the
full-packet API to check its local manifest and account connection. Its memory
and scan cost grow with retained data. The lower-level database-only export and
inspection commands now stream rows; that improvement does not bound complete
bundle or restore memory. No polling or background job is added.
Local private-path checks assume a trusted administrator-controlled filesystem;
they are not a defense against malicious same-user pathname races or a guarantee
of every hardware crash boundary.

`node --test test/local-backup.slow.test.ts` exercises the released package commands,
held refusal, preserved ownership and private files, changed/mismatched packages,
symlinks and retained failures. Its composition reads the restored memory,
then uses the public
processing function with a scripted worker. The fresh reader finds current and
historical content, sources and a completed reply; only one safely pending request
is processed, and a second drain does no work. This is provider-free mechanics,
not actual native-Claude recall, semantic acceptance or personal deployment.

The later daily-use journey
records actual stopped export, held restore, pending-only Pi processing and fresh
native reply/history discovery, with exact preservation checks, answer errors and one uncompleted historical-page read.
