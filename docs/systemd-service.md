# Prepare Linux system services for one candidate unit

This source-development helper writes two inert system-service profiles for an
already admitted v0.4 unit. It reuses the native reader and processor; it has no
service manager, lifecycle journal or automatic hold release. Preparation is
filesystem-only and never opens SQLite, runs `systemctl`, installs files or
starts work. Native Linux parser, loaded-unit, boot and shutdown acceptance still
need an isolated Linux installation; passing source checks on another OS do not
establish them.

## Exercise a disposable Linux installation

The opt-in `Fictional native Linux unit acceptance` workflow uses a fresh
GitHub-hosted Ubuntu 24.04 VM. Push a reviewed candidate to a new branch under
`codex/v04-linux-acceptance/` to run it. Ordinary branches and pull requests do
not trigger it. Manual dispatch becomes available when the workflow is on the
default branch; merging solely to enable dispatch is unnecessary.

Its driver, `tools/linux-unit-acceptance.ts --disposable-github-vm`, refuses
outside that explicitly selected hosted Linux/systemd environment. It archives
the committed candidate and extracts it outside Git, installs pinned dependencies,
creates one fictional native unit and prepares the profiles below. Only that
VM's exact new service names are installed, enabled, started and removed.
No live installation, provider credential or inference is used.

The assertions inspect the real parser, loaded directives, process identity and
release logs, then exercise authenticated reading and intake across a reader
restart. A paused native processor must become ready, make zero calls and
release ownership after graceful stop. The reader restarts while processor
configuration and host-resource state are absent. Enabling services proves
registration only; the driver does not reboot or shut down the VM.

The job uploads a private `linux-unit-evidence` artifact even on failure. It
contains command results, exact profiles, journals and checksummed fictional
diagnostic file families. Download it before its fourteen-day artifact expiry
when retaining acceptance evidence. These raw diagnostic copies are not
consistent backups or restoration packages; preserve them unopened and inspect
only new disposable copies. Archive/dependency identities are recorded rather
than uploading `node_modules`. Failed stop or cleanup makes the run fail; no
forced kill manufactures a successful stop. The VM's eventual disposal is a
test-harness boundary, not a product cessation guarantee.

Report the exact run, commit, image and assertions that passed. This route does
not establish boot order, shutdown, real-provider behavior, semantic quality,
existing-server updates, restoration or catalog recovery. The normal integration
suite and separately approved live acceptance remain required.

## Prepare as the selected service identity

First follow [unit setup](unit-setup.md), using an existing non-root service
account with an existing non-root primary group. Prepare code and dependencies
at an immutable absolute path, not a moving `current` symlink. The service
account must own its private unit, host-state, processing/runtime configuration
and output parent. Code/runtime must remain executable by that identity. This
helper creates no OS account or provider login. Use a private subscription
profile or an API-key profile with a `file:NAME` reference. See the
[installation guide](install.md#3-select-openai-credentials-and-set-processing-limits).
API-key profiles that select shell environment variables are a foreground option.

Create a mode-0600 spec, replacing every path and the reader port:

```json
{
  "unit": "/srv/memoir-private/units/workshop",
  "hostState": "/srv/memoir-private/host/state.sqlite",
  "processing": "/srv/memoir-private/config/processing.json",
  "port": 4319,
  "files": {}
}
```

The host-state file must already exist outside every unit directory. Preparing
files neither creates it nor enables its resource. Omit `ordinaryMemoirs` from
processing configuration so the unit supplies its exact ordinary/editor scope.
Optional `files` selectors are the existing private `delegated`, `updates` and
`remoteWorkers` files. Their native validators run at startup. Optional
`"testMode": true` enrolls both roles in [local developer feedback](owner-and-feedback.md#opt-into-shared-dogfood-feedback),
using this same existing host-state file. Set it explicitly to false to stop
enrolling new contexts while retaining the reader's host attachment; finish
participating outside chats first. No arbitrary command, environment map,
credential value or GitHub feedback-forwarding configuration is accepted.

Run as the selected service account from the chosen package root (`next/` in a
release), with its selected Node 24 executable:

```sh
node src/systemd-service.ts prepare /srv/memoir-private/service-spec.json /srv/memoir-private/service
```

The output directory must be new, with an existing private parent, and separate
from the unit. Symlinks, public permissions, ambiguous/legacy targets and existing
destinations refuse. Paths written into Linux service directives use the existing literal subset:
absolute normalized paths containing only ASCII letters, digits, `_`, `-`, `.`,
and `/`. Spaces, control characters and systemd substitutions such as `%` or `$`
refuse before output publication. macOS keeps its separate existing path policy.

Preparation pins the actual Node executable, package directory and current numeric
UID/GID. It writes private `service.json` and two private files named
`memoir-PATH_HASH-reader.service` and `memoir-PATH_HASH-processor.service`.
The hash depends on the unit's absolute path. Record the returned exact names.
The manifest is a file inventory, never admission, health, running-state or
restoration authority. On failure retain the partial output; do not install it or
overwrite its evidence.

## Inspect, then activate separately

An administrator reviews the exact files and their service identity, paths,
environment selectors and port. The reader invokes `memory-service.ts --unit`;
the processor invokes `local-process.ts watch --unit ... --host-state ...`.
Optional file selectors reach only their corresponding role; unrelated Memoir
environment selectors are explicitly unset. Secrets remain in their private files,
outside argv and generated units. Normal output goes to the system journal under
the installation's existing administrative access rules.

If you add filesystem restrictions such as `ProtectSystem=strict`, give SQLite
a writable temporary directory. For example, set `SQLITE_TMPDIR` to an
existing owner-only directory covered by the role's `ReadWritePaths`.

On an authorized fictional Linux installation, replace `SERVICE`, `READER` and
`PROCESSOR` below with those exact paths/names. Run each command separately and
stop on failure. Existing registration files require review; never overwrite them:

```sh
SERVICE=/srv/memoir-private/service
READER=memoir-PATH_HASH-reader.service
PROCESSOR=memoir-PATH_HASH-processor.service
test ! -e "/etc/systemd/system/$READER"
test ! -e "/etc/systemd/system/$PROCESSOR"
sudo install -o root -g root -m 600 "$SERVICE/$READER" "/etc/systemd/system/$READER"
sudo install -o root -g root -m 600 "$SERVICE/$PROCESSOR" "/etc/systemd/system/$PROCESSOR"
sudo systemd-analyze verify "/etc/systemd/system/$READER" "/etc/systemd/system/$PROCESSOR"
sudo systemctl daemon-reload
sudo systemctl enable "$READER" "$PROCESSOR"
sudo systemctl start "$READER"
sudo systemctl start "$PROCESSOR"
sudo systemctl show "$READER" "$PROCESSOR" -p User -p Group -p WorkingDirectory -p ExecStart -p MainPID -p ActiveState -p Restart -p RestartPreventExitStatus
```

Verify the actual process executable/argv and startup release lines, then actual
account startup, reading and the authorized contribution/processing result. File
preparation and `active` alone prove none of those outcomes. A copied, fenced,
restoration-held or stale-teaching unit must still refuse native startup. Missing
processor host state or invalid processing configuration must not prevent the
independent reader from starting and serving authorized reads.

## Existing Linux supervision and recovery

The profile retains [Linux supervision](deploy.md#restart-after-a-crash-or-reboot):
restart after ten seconds, at most five starts in ten minutes, and processor
`RestartPreventExitStatus=20`. Held spending/attention or source-fence results do
not start a fresh invocation. Other process exits may restart within that bound;
restart never clears database/resource/integrity holds. This is the system-service
boot policy, separate from macOS login-session/manual-rearm behavior.

Before update, movement or repair, disable both roles and stop processor before
reader. A systemd stop is not undone by `Restart=always`:

```sh
sudo systemctl disable "$PROCESSOR" "$READER"
sudo systemctl stop "$PROCESSOR"
sudo systemctl stop "$READER"
```

The profiles forward SIGTERM and retain `TimeoutStopSec=infinity` and
`SendSIGKILL=no` for graceful shutdown. They make no bounded-stop guarantee.
Verify actual cessation and released processor ownership before touching data;
a hung stop requires investigation, not assumed success. Preserve journal output,
operation receipts and uncertain effects; use the existing reviewed recovery for
the cause. A start-limit reset is not a repair or hold release.

For an already installed service with routine backups, use the
[native Linux release job](deploy.md#release-installed-native-linux-units).
For a manually administered [offline same-schema unit update](local-update.md#offline-same-schema-v04-unit-update),
retain old code/evidence and prepare new files at the new immutable release only
after both roles have stopped. General unit restoration and the legacy Linux
updater, publisher deployment and scheduled backup remain outside this profile.
Do not adopt these services into those instance-only scripts. To remove
registration, first stop and verify cessation, then remove only the two exact
service files under separately reviewed cleanup. Retain private unit, service,
client, host and provider records according to their own preservation rules.
