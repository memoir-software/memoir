# Update an independent Linux server

The shared-database deployment profile below applies to older installed releases.
The current native package declares `memoirRuntime: "unit"`; the legacy server
updater refuses it before stopping services, updating their database or changing
service configuration. Callers may stage code and dependencies first. Use [native unit setup](unit-setup.md) and offline unit update for candidate
source work. A live cutover needs its own reviewed plan and authorization; this
profile cannot deploy the candidate’s native reader/processor.


`deploy/memoir-update.sh` applies one published patch to one existing Linux/systemd
installation. It never publishes a version, connects over SSH, installs credentials
or changes provider settings. Use it on the server as its administrator, from a
release or reviewed checkout containing this command.

This first command supports the legacy-instance reader and processor profile
described below. It does not accept native v0.4 unit services prepared by the
[candidate systemd helper](systemd-service.md); use the explicit stopped-unit
[offline update](local-update.md#offline-same-schema-v04-unit-update) within its
stated limits, rather than changing these arguments to imply unit support.
For macOS LaunchAgents, keep using [the macOS update procedure](macos-service.md#stop-recover-update-and-remove).
Cross-series upgrades and downgrades need their reviewed migration or rollback
procedure. A notice that a version exists is not permission to install it.

## Prepare the installation once

Use Linux with systemd, Node 24.4+ in series 24, Bash, Python 3, Git, npm, tar,
GNU coreutils and util-linux (`runuser`, `flock`, `ss`). The source clone must be
accessible through its configured user's existing private GitHub authentication.
The updater fetches only the named stable tag and compares it to the reviewed
full commit. It does not create a GitHub login or use the publisher's deploy.

The two existing services must run the configured Node executable, as the named
service user, from the same immutable release directory. Their entry points are
relative to that directory:

```text
src/memory-service.ts /srv/memoir-instance/instance.sqlite 4339
src/local-process.ts watch /srv/memoir-instance /srv/memoir-config/processing.json
```

Existing flags and private configuration remain with those services. Both must
be active and use the supported `Restart=always` supervision. The processor's
supervision must prevent restarting exit 20, as in
[the adopted instance profile](deploy.md#adopt-an-existing-instance).
Release selection belongs to `release.conf`; `supervise.conf` may hold the
existing restart policy. Other drop-ins and custom start pre/post commands need
manual review before adoption. The updater preserves supervision and boot enablement.
It verifies actual process executable, working directory and command arguments;
configured unit names alone do not establish the installation's identity.

Adopt the existing backup timer by its exact name and UTC time. There must not
be another scheduled backup for the instance. The updater rewrites that timer
to use the new release, using the same lock as routine backup and deployment.
Keep data, private configuration, code, dependencies and backup copies in separate
directories. Paths in this initial profile must be absolute and normalized, with
no symlinks, spaces or systemd substitutions.

Create a root-owned, mode-0600 JSON file outside the checkout. All listed directories
must already exist. The account files must be private connection files for the
configured reader at `http://127.0.0.1:4339/v1/commands`, with `endpoint` and
`credential`; include at least one. The updater checks each through the
reader's `contract` and the context-free `monitor` account command, for the
previous release before stopping and the new one after starting.

```json
{
  "repository": "/srv/memoir-source",
  "sourceUser": "operator",
  "releases": "/opt/memoir-releases",
  "dependencies": "/opt/memoir-dependencies",
  "instance": "/srv/memoir-instance",
  "user": "memoir",
  "reader": "memoir-memory.service",
  "processor": "memoir-process.service",
  "backupUnit": "memoir-backup",
  "backupAt": "09:00",
  "backupCopies": "/mnt/memoir-backups",
  "port": 4339,
  "accounts": ["/srv/memoir-config/owner-connection.json"],
  "mcpClient": null
}
```

`backupCopies` is the installation's
existing backup-copy destination, ideally its off-server mounted storage. The
command verifies the copied file; it cannot establish that a mount is off-server.
Keep the established off-server rotation and restore policy. This command does
not delete earlier copies or releases; its database update retains the existing
short local backup rotation.

If this installation also owns a Memoir MCP client's update lifecycle, replace `null` with
`{"unit":"memoir-mcp-client.service","port":4341}`. First adopt it as
[the MCP client guide describes](deploy.md#adopt-the-mcp-client).
An MCP client managed elsewhere stays on its own supported patch and is omitted.
Do not put a shared MCP client here unless its operator authorized this installation
to manage it. The updater checks its service profile before stopping the instance.
After the instance verifies, unchanged MCP client code stays running; changed code
restarts and must answer from the selected release. MCP client configuration and
OAuth state stay outside code directories and remain unchanged.

## Apply a reviewed patch

Run as the server administrator, replacing the paths, tag and full commit:

```sh
MEMOIR_NODE=/opt/node/bin/node bash /absolute/memoir/deploy/memoir-update.sh \
  /srv/memoir-config/update.json v0.3.PATCH FULL_40_CHARACTER_REVIEWED_COMMIT
```

Preparation validates the current installation, verifies its account access,
fetches the tag, prepares an immutable release and installs its pinned packages
before stopping services. It refuses a current hold, pause, stopped service or
configured/loaded release mismatch. It never treats an update as permission to
repair or rearm that state. An existing target directory is accepted only when
it has this updater's completed preparation marker and the exact release stamp.
Partial staging directories remain for inspection and are never executed.

The command stops processing and reading, runs the ordinary backed-up update,
then checks the backup with the previous release. It checks a separate copy and
its checksum before allowing new services to accept writes. A producer record
beside the copy identifies the old release needed for recovery.
It preserves the database update's existing history, task and hold semantics.
Newly reported serious incidents keep both services stopped for review.

Success requires the reader and processor to report the selected full commit,
the reader to listen on the configured port, and every configured account to
observe that release. A configured MCP client must also complete its check.
The command prints a receipt path in `backupCopies`. Its files distinguish the
database update, server result, diagnostic stderr and optional MCP client result. A repeated request
for the identical published release runs the same backed-up verification path.

## Failure and recovery

Stop on failure and inspect the receipt, systemd state and the named previous
release. After an ordinary refused database update, the shared update step can
restart the previous release. An interrupted storage conversion stays stopped;
use [the conversion recovery procedure](local-update.md#storage-version-3-the-content-store).

Once the database update commits, a backup-copy or service-verification failure
does not make old code safe to run. The command retains its evidence and never
silently restores a database or clears a hold. Use the
[reviewed backup and rollback procedure](deploy.md#backups-and-rollback), with
the backup's matching producer release. Restoring discards later writes and has
its own approval and recovery requirements. MCP client verification alone may put
that MCP client back on its previous release because it does not restore memoir data.

Source tests use fictional data and stand-in service controls. They establish
the checked command paths, not installation acceptance on another person's server.
