# Prepare a published release for an independent installation

## Choose stable or development

From a maintained Memoir checkout, run one command using Git, curl, Python 3, Bash, tar and Node 24.4 or later in series 24. It needs no GitHub account: the helper asks GitHub without credentials, which a public repository answers. Where that is refused, as for a private copy of the repository or an address that has used up GitHub's hourly allowance for anonymous requests, it asks again through the GitHub CLI when one is installed and signed in. Choose a new directory under an existing private parent. The stable channel prepares the latest published stable GitHub release. The development channel prepares a checkout of current canonical main after verifying a successful scripted workflow on the same Git tree.

```sh
python3 tools/prepare-channel.py stable "$HOME/memoir-stable"
python3 tools/prepare-channel.py development "$HOME/memoir-development"
```

Use the printed `code` path for installation. The result records the full commit and the development workflow link. To require an independently reviewed revision, append `--expect FULL_40_CHARACTER_COMMIT`. Both channels install pinned dependencies. The development checkout stays at the selected revision. For a later upgrade or a channel switch, prepare a new directory, follow the normal unit update procedure and verify your services and clients before retiring the previous code. Existing services, sign-ins and units retain their current selections until you switch them. A development unit with newer teaching or storage may require a compatible future stable release.

## Install or update a complete Mac installation

Use an existing admitted local unit, its private [service spec](macos-service.md),
an existing signed-in stdio account configuration, and a dedicated native routine
backup destination. From the maintained checkout, run:

```sh
python3 tools/install-mac.py development \
  --connection "$HOME/.memoir-local/client.json" \
  --service-spec "$HOME/.memoir-local/service-spec.json" \
  --backup-directory "$HOME/.memoir-local/routine"
```

Choose `stable` for the latest published release. Append `--expect FULL_COMMIT`
to pin an independently reviewed selection. Before moving a unit, use the same
command with `--prepare-only` to stage and build the release before taking the
source offline. Activation requires the destination's admitted unit. Select
a private `--root DIRECTORY` to use a location other than `~/.memoir-mac`.

Register `~/.memoir-mac/current/client` as the local stdio command in each AI
host. This launcher supplies the existing connection file and keeps its state
beside that file. Use **Memoir Atlas** and **Memoir Orb** in your Applications
folder. Where the Swift toolchain is present (`xcode-select --install`), the
installer also builds **Memoir Menu**, the menu bar app that shows whether each
selected memoir is working, and links it there; without the toolchain it says so
and installs the rest. `~/.memoir-mac/current/menu` prints the same status
report as JSON. Memoir Menu shows the accounts named in
`~/.memoir-mac/client-settings/menu.json`, which the installer creates once with
every signed-in account and then leaves to you. For a fresh host registration, use
`codex mcp add memoir -- "$HOME/.memoir-mac/current/client"` or
`claude mcp add --scope user --transport stdio memoir -- "$HOME/.memoir-mac/current/client"`.
For an existing registration, change its command to the same launcher and clear
its former arguments while preserving its scope and other host settings.
Atlas starts on demand on loopback. Supply `--atlas-port NUMBER` for a
different port. Orb stores private snapshots in the installation's orb-cache.

An existing companion menu with Atlas settings can adopt the installation with
`--menu-settings /absolute/private/hosted-settings.json`; Memoir Menu is then
not built. Its named sign-in files
must match the client accounts. The installer preserves the previous settings
and recognized Orb bundle. Reopen the companion menu once after first adoption
so it loads its new paths. For a moved account, configure its explicit current
signed placement in the original stdio file. A release whose viewers cannot
verify that placement refuses activation.

Repeat the install command with the same unit, client and backup destination to
update. The installer serializes changes, stops its registered predecessor,
checks the service lifecycle, runs the offline native update, takes a routine
backup and activates the new reader, processor and daily 03:15 backup job.
Each job uses the absolute release and Node paths. The client and apps switch
together after the new roles report ready. Previous releases and service
records stay available. A held or unclean predecessor needs operator review.
If activation stops, inspect the private `pending.json`, the named generation
and its job registrations before continuing. A database with later writes
requires forward recovery. Never copy an older backup over it.

## Prepare a particular stable tag

For native v0.4 units on macOS or Linux, use the
[installation and update guide](install.md) with the release preparation below.
The [legacy Linux updater](server-update.md) is for the older shared-instance
layout.

For a persistent macOS login-session reader and processor, see the
[macOS service guide](macos-service.md), including its manual crash-recovery and
sleep/login limits.

Use an existing published stable tag and its reviewed full commit. This prepares
code and pinned dependencies in a new directory. Candidate creation uses
[native unit setup](unit-setup.md); [legacy inspection](local-setup.md) and
[local update](local-update.md) retain their existing-instance scope.
The explicit [candidate unit route](unit-setup.md) uses the same prepared code
with native unit selectors; it does not make the instance-only Linux updater or
backup/restore tooling unit-aware.
Changing `VERSION_SERIES` alone does not publish a tag. Until the selected tag
exists, use an available release or a clearly identified development checkout;
do not stamp an unpublished candidate as a published release.

Use Node 24.4 or later in the 24.x series, Git, Bash and tar. Clone this repository with your usual GitHub access. Use the archive procedure below for releases prepared from the contributor repository. Keep credentials outside the checkout.

Run the following in Bash, replacing the four example values. `EXPECTED_COMMIT`
must be the complete 40-character commit selected during that review. The release
parent must already exist; the final directory must be new. A failed command
leaves any partial directory for inspection and must not be followed by startup.

```bash
set -euo pipefail
REPO=/absolute/source/memoir
TAG=vMAJOR.MINOR.PATCH
EXPECTED_COMMIT=FULL_40_CHARACTER_REVIEWED_COMMIT
RELEASE_PARENT=/absolute/memoir-releases

[[ "$TAG" =~ ^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]] || { echo "TAG must be a stable vMAJOR.MINOR.PATCH tag" >&2; exit 1; }
[[ "$EXPECTED_COMMIT" =~ ^[0-9a-f]{40}$ ]] || { echo "EXPECTED_COMMIT must be a full 40-character commit" >&2; exit 1; }
git -C "$REPO" fetch --no-tags origin "refs/tags/$TAG:refs/tags/$TAG"
COMMIT=$(git -C "$REPO" rev-parse --verify "refs/tags/$TAG^{commit}")
test "$COMMIT" = "$EXPECTED_COMMIT"
RELEASE_DIR="$RELEASE_PARENT/$TAG-$COMMIT"
mkdir "$RELEASE_DIR"
bash "$REPO/deploy/release-archive.sh" "$REPO" "$COMMIT" "$TAG $COMMIT" | (
  # tar may finish before the producer finishes writing archive padding.
  # Drain the finite tail without extracting it; keep both failure statuses.
  extract_status=0 drain_status=0
  tar -xf - -C "$RELEASE_DIR" || extract_status=$?
  cat >/dev/null || drain_status=$?
  [ "$extract_status" -eq 0 ] || exit "$extract_status"
  exit "$drain_status"
)
test "$(cat "$RELEASE_DIR/next/RELEASE")" = "$TAG $COMMIT"
cd "$RELEASE_DIR/next"
npm ci
node --input-type=module -e 'import {version,release} from "./src/release.ts"; console.log(JSON.stringify({version,release}))'
```

The final output must contain the selected tag and exact full commit. The archive
uses the commit's files and writes `next/RELEASE`; package metadata and the source
clone's current branch do not determine installed identity. No tagging, pushing,
hosted deployment or automatic update is part of this procedure. Keep operator
configuration and private instance data outside the release; keep its code fixed.

The source checkout includes the contributor Manual and full test suite. The operator archive includes MIT attribution and both local viewers under `next/clients/` (`next/visualizations/` in releases through v0.4.7). On the computer where you want to view a memoir, use the [Atlas](../clients/atlas/README.md) or [Orb](../clients/orb/README.md) instructions. A minimal native server installation needs only its service files.

## Use the release

Use the [native v0.4 setup and update steps](install.md) from this `next/`
directory. The guide covers starting a new unit and updating an existing
same-schema unit.

For a running v0.3 installation, follow the [one-time operator transition](v03-operator-transition.md).
Use the matching old release to verify its backup and keep its original files
under the operator's retention plan. The new reader and processor require the
imported native unit. Use the platform-specific launch commands in the
[installation guide](install.md#4-start-and-verify).

For a hosted Memoir MCP client, use `src/client-main.ts /absolute/private/mcp-client.json --listen PORT`
from that same release. The [client guide](client.md#configure-and-run) supplies
its private bundles, OAuth state directory and HTTPS setup. A host running only the MCP client
needs this release and its dependencies, but no memoir instance or processor.
Keep its configuration and OAuth state outside releases. An MCP client beside a
server uses exactly the same setup and treats the cohost as a normal endpoint.

Run each in its own service or host as described in its guide. Internal processing
requires the separate [provider, funding and processing setup](local-processing.md);
preparing code grants none of those permissions. A coordinating client requires
servers that speak its supported command API. Use a separate compatible client
for any remaining v0.3 endpoints. Restart the intended host's MCP process after
changing its executable or configuration. Across a compatible native patch
update, keep the private configuration and its adjacent `.state` directory
in place and verify the original context can read again. A one-way v0.3 import
uses fresh credentials and contexts.

Verify the reader's startup line and processor's `processing: "ready"` line both
report the chosen version and full commit. Verify the client's configured and
running executable path selects this release; its MCP version label alone does
not establish its loaded commit. Check local inspection, connection startup and
the intended host's actual operation. Then, if selected, configure
[availability notices](update-availability.md) under the actual reader identity.
An extracted archive or passing source tests alone do not establish installation.
