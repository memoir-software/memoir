# Run a local server in a macOS login session

The processor gives Node two seconds per address attempt during network
family selection. This allows a slow connection to complete when another
address family is unreachable. Only the processor receives this option.
The reader and the rest of the Mac keep their defaults.

Two per-user LaunchAgents keep the reader and processor independent of a terminal
or AI app. This is a logged-in user's service in `gui/UID`, not a root daemon.
Logout stops it; enabled jobs return at login. While the Mac sleeps it cannot
serve calls. On wake intact processes resume, using the existing durable work,
deadlines and committed-change recovery. The processor notices that it was
suspended: a request the sleep interrupted is resent, the time asleep does not
count against its recovery window, and nothing new starts in a wake of a few
seconds ([a suspended host](provider-recovery.md#a-suspended-host)). There is
no wake watcher or keep-awake helper. Native sleep/wake, desktop closure and provider acceptance must be
observed on the actual installation; source tests do not establish them.

The first supported policy is conservative: only a clean processor
`duration_limit` renews automatically, after launchd's ten-second delay. An
unexpected exit, startup error, spending bound (including exit 20), or killed
adapter holds that role until explicit review and rearm. Login and bootstrap do
not clear the hold. Reader intake can remain available while processing is held.
Task, integrity, funding, uncertain-usage and restore holds keep their existing
meaning; rearming this adapter clears none of them. This is manual crash recovery,
not automatic crash healing. Unit processing may use `maxRuns: null` and
`durationMs: null` to keep a healthy invocation open. Keep `maxCalls` and
`maxCallsPerRun` finite. A configured clean duration window renews with new
invocation counters; a hold never begins a fresh spending window automatically.

## Prepare files

First prepare a fixed [release](release-install.md), an admitted
[unit](v04-foundation.md#recoverable-clean-unit-creation) and its
[processing configuration and host resource](local-processing.md#process-an-admitted-v04-unit).
Keep code at its exact
absolute release path while jobs refer to it; never use a moving `current` symlink.
Keep data, credentials, configuration and service files outside Git, Drive and
other shared/synchronized storage.

Use a dedicated private directory under your home folder, such as
`$HOME/.memoir-local`, for the release and files the LaunchAgents need. Keep
those paths outside Desktop, Documents, Downloads, iCloud Drive and network
volumes. macOS controls access to those locations separately from file modes,
and a successful foreground check does not establish access for a background
job. If a job exits before writing logs, check these paths first.
[Apple Developer Technical Support](https://developer.apple.com/forums/thread/678819)

Keep the service directory separate from the
unit directory; service preparation refuses either directory inside
the other. Stop and disable both roles before transfer, retirement or update.
Use owner-only directories (0700) and files
(0600). Preparation refuses symlinks, unknown fields and existing destinations.
It does not register, enable or start a job.

Use an existing private ChatGPT subscription profile or an API-key profile
with a `file:NAME` reference, as described in the
[installation guide](install.md#3-select-openai-credentials-and-set-processing-limits).
API-key profiles that select shell environment variables are a foreground option.
Do not put credentials in the spec, plist or argv. Optional `files` entries name
existing private configuration files: `delegated`, `updates`, `remoteWorkers`,
corresponding to the reader's delegated/update and processor's
remote-worker configuration. Services refuse `files.feedback`, which selects the
legacy GitHub forwarder. Optional `"testMode": true` enrolls both native roles in
[local developer feedback](owner-and-feedback.md#opt-into-shared-dogfood-feedback)
using the existing `hostState` file. Explicit false retains that attachment while
stopping new enrollment; finish participating outside chats before disabling it.
Normal runtime validators still apply. No public URL, arbitrary command or
environment map is accepted.
The service uses the user's HOME and a fixed PATH containing `/opt/homebrew/bin`,
`/usr/local/bin` and system bins; optional GitHub operations use that identity's
already configured `gh`. A terminal's exported credentials are not inherited.

Create this owner-only `service-spec.json`, replacing all paths and the port:

```json
{
  "unit": "/absolute/private/units/workshop",
  "hostState": "/absolute/private/host/state.sqlite",
  "processing": "/absolute/private/processing.json",
  "port": 4319,
  "files": {}
}
```

The host-state file must already exist outside every unit directory. It retains
the resource switch selected through `local-admin.ts host-resource`; preparing a
service neither creates the file nor enables its resource. Provider credentials
remain in the processing configuration's private `privateStateRoot`. Durable
conversations and remote-worker holder keys stay with the selected unit.
Omit `ordinaryMemoirs`, or select only that unit's ordinary memoir ID.

From the chosen release's `next/` directory, with the selected Node 24 executable:

```sh
node src/macos-service.ts prepare /absolute/private/service-spec.json /absolute/private/service
node src/macos-service.ts status /absolute/private/service
```

The parent of the new service directory must already be private. Preparation
pins the actual Node executable and release directory, and writes two plists,
separate private logs and private lifecycle records. Record both printed labels.
A label is deterministic for the selected unit’s absolute path and role. These names
do not touch unrelated jobs such as a backup LaunchAgent. If preparation fails,
inspect the partial directory; do not bootstrap it or overwrite its evidence.
Preparation and status inspect files without opening SQLite. They do not certify
current placement, valid database contents, teaching or provider readiness. Each
reader/processor start uses the native unit selector to check current admission;
a copied, fenced or restored unit cannot gain authority from prepared plists.

## Activate and inspect

Use the exact generated labels below, replacing `READER` and `PROCESSOR`. Use
absolute paths for `SERVICE` and the generated plists. These commands affect the
current user's login domain only; do not use sudo.

```sh
UID_NUMBER=$(id -u)
SERVICE=/absolute/private/service
READER=org.memoir.local.PATH_HASH.reader
PROCESSOR=org.memoir.local.PATH_HASH.processor
mkdir -p "$HOME/Library/LaunchAgents"
# Refuse to overwrite an existing registration file; inspect it first.
test ! -e "$HOME/Library/LaunchAgents/$READER.plist"
test ! -e "$HOME/Library/LaunchAgents/$PROCESSOR.plist"
cp -n "$SERVICE/$READER.plist" "$HOME/Library/LaunchAgents/$READER.plist"
cp -n "$SERVICE/$PROCESSOR.plist" "$HOME/Library/LaunchAgents/$PROCESSOR.plist"
launchctl enable "gui/$UID_NUMBER/$READER"
launchctl enable "gui/$UID_NUMBER/$PROCESSOR"
launchctl bootstrap "gui/$UID_NUMBER" "$HOME/Library/LaunchAgents/$READER.plist"
launchctl bootstrap "gui/$UID_NUMBER" "$HOME/Library/LaunchAgents/$PROCESSOR.plist"
launchctl print "gui/$UID_NUMBER/$READER"
launchctl print "gui/$UID_NUMBER/$PROCESSOR"
```

Run commands individually and stop on failure. A previously loaded job does not
need another bootstrap. Never use `kickstart -k` as an ordinary start or repair.
`launchctl print` establishes loaded/running state; `print-disabled gui/UID`
shows persistent disabled overrides. The file-only `status` command shows the
configured release and lifecycle evidence, not health. `running` with no live
job is an interrupted admission requiring review. A job's exit zero can mean a
safe hold; check its lifecycle and logs. Verify reader and processor startup logs
report the intended release, then verify actual account startup and permitted
reading/saving. Broken processor configuration or a missing host-state file does
not prevent the unit reader or file-only lifecycle status. Neither one verifies
processing readiness.

## Stop, recover, update and remove

Disable first, then bootout processor before reader. This removes launchd's
restart demand and persists the stop across later logins:

```sh
launchctl disable "gui/$UID_NUMBER/$PROCESSOR"
launchctl disable "gui/$UID_NUMBER/$READER"
launchctl bootout "gui/$UID_NUMBER/$PROCESSOR"
launchctl bootout "gui/$UID_NUMBER/$READER"
```

Verify both jobs are unloaded and their recorded PIDs have ceased before repair.
Bootout forwards TERM; the reader adapter waits for its child, and the processor
uses its existing graceful close/ownership release. launchd retains process-group
cleanup (`AbandonProcessGroup=false`) so a killed reader adapter cannot leave its
child serving indefinitely. Directly killing a PID is not the supported stop.
A forced kill or timed-out stop leaves unfinished admission evidence.

Inspect private logs and [recovery evidence](local-processing.md) and repair the
cause. For a held role, or stale `running` after a crash, explicitly rearm only
after jobs and children are stopped and effects have been reviewed:

```sh
node src/macos-service.ts rearm "$SERVICE" processor --jobs-stopped --cause-reviewed
```

Use `reader` for that role. The flags are operator assertions, with an additional
live-PID refusal; they cannot prove a job is unloaded. PID reuse after a reboot
can conservatively refuse rearm even when the old runner is gone. Do not kill the
unrelated process; retain the record and obtain operator repair of that stale
service evidence after verifying boot/process identity. Rearm touches only this
adapter's lifecycle/lock, never database tasks, sessions, funding or integrity.
Preserve the status and logs before rearm. Missing/corrupt lifecycle files fail
closed and need investigation; do not delete them to bypass an incident.
Enable and bootstrap explicitly when ready. A clean supported stop needs no rearm.

For an update, stop both jobs and follow [local update](local-update.md).
Select `update --unit PRIVATE_UNIT_DIR` for a same-schema unit. Retain the old release and
evidence, then prepare a new service directory from the new release. General
unit restoration remains unfinished; a new service directory cannot authorize it. Do not replace
service files or switch releases while jobs are loaded.
Carry any unresolved hold through review before activating the replacement.
Replace only these two unloaded plist files with reviewed generated versions,
then enable/bootstrap and verify their loaded release. A new directory is not a
repair for an unresolved incident.

To remove registration, stop as above and remove only the two exact plist files
from `~/Library/LaunchAgents`. Keep private service records/logs, data, credentials
and releases until separately reviewed cleanup. Source tests cover structured
exit policy, held/stale state, strict files, subprocess termination and plist
syntax. Actual launchd process-group cleanup, login, sleep/wake and host closure
remain installation acceptance checks.
