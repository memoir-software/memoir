# Update notices for an independently operated installation

Memoir can check published Git tags and tell a memoir owner's AI during ordinary
use when a newer version series is available, or seven patch increments have
accumulated. It never installs, restarts, changes host configuration, launches
inference or sends a separate message. Old versions remain usable. An owner
notice supplies no server-administration or spending authority.

This is separate from the notice that an existing context receives after its
**installed teaching** changes. That notice and its reading rules remain intact.

## Configure private access

Before enabling this feature, the administrator verifies the operator's own
existing GitHub CLI authentication under the **actual reader service identity**,
including its HOME, PATH and credential-store access. A successful developer-shell
login does not prove a background service can authenticate. While the repository is private, the service identity needs read access to its release tags. Use established `gh` authentication;
keep login state, tokens and credentials outside Git, memoir pages and AI output.
No shared credential or new identity service is supplied.

Install the maintained GitHub CLI in that execution environment. Under that same
identity, a bounded first check below must report a successful timestamp and the
expected repository. Do not enable a service using unverified credentials.
This source change does not configure or activate any live installation.

Create an owner-only JSON file (mode 0600), with no symbolic links in its path,
outside the release checkout, such as `PRIVATE_DIR/update-availability.json`:

```json
{"repository":"memoir-software/memoir","patchThreshold":7,"checkHours":24}
```

`patchThreshold` may be an integer from 5 through 10. `checkHours` may be an
integer from 24 through 168. Defaults are 7 and 24. No token belongs in this file.
Only github.com is supported. The repository setting is an explicit metadata
destination; it does not publish anything there.

Start the reader with `MEMOIR_UPDATE_CONFIGURATION` naming that absolute file.
The setting is optional; without it there is no checker, sidecar or extra work.
A missing or invalid selected private file refuses service startup with a generic
configuration error. The processor needs no setting. With existing operator
service-management authority, preserve the setting in that reader's environment
across releases; routine deployment does not create authentication or enable it.

Use the **loaded release's** source directory for these private operator commands:

```sh
node src/update-availability.ts check PRIVATE_DATABASE PRIVATE_CONFIGURATION
node src/update-availability.ts status PRIVATE_DATABASE PRIVATE_CONFIGURATION
```

`check` observes the same due time as the reader; it does not force repeated
network requests. `status` inspects local metadata only. Neither command is on the
AI's ordinary Memoir tool or an installer. Check status explicitly: a process exit
alone is not evidence of successful upstream access. `installed_unavailable`
means the code has no valid installed `RELEASE` version and full commit, as in a
development checkout; it makes no request and invents no package-based version.
The private package version is not the installed release. Use the
[published-release procedure](release-install.md) to obtain stamped code;
do not invent a `RELEASE` identity for a development checkout.

## Cadence, bounds and delivery

The first successful owner AI interaction after a check becomes due starts one
background metadata request. That ordinary operation returns without waiting for
GitHub; the next owner interaction after successful completion can carry the
notice. There is no idle timer, polling process, startup network check or Codex
scheduler. An installation with no owner interaction does no background work.
Concurrent calls and reader restarts share the durable attempt time, including
failures. Sleep simply defers the next due attempt until activity resumes.

One check runs `gh api --hostname github.com --method GET` for the repository's
`git/matching-refs/tags/v` endpoint. It requests no release objects, commits,
archives or source contents, and uploads no memory, sources, pages, transcript,
account identity or installed version. GitHub sees its authenticated operator,
repository request and normal network metadata. The request is limited to five
seconds, 1 MiB captured output and 10,000 tag references, with no pagination or
application retries. Oversized, empty or malformed results are unavailable.
No stdout, stderr or raw remote error is included in notices or logs.

Only strict stable `vMAJOR.MINOR.PATCH` tags participate: numeric ordering,
no leading zeroes, prereleases or build metadata. Sparse patch numbers count by
numeric distance, not by tag count. A newer major/minor series is immediately
eligible. A patch notice needs the configured distance both from the installed
version and, for that owner, the last notified version. For example, from
v0.2.10, v0.2.17 prompts once; v0.2.18 stays quiet, v0.2.24 can prompt, and
v0.3.0 prompts independently of patch distance. Older versions never prompt a
downgrade. Git tags indicate published version availability, not compatibility
or permission to install.

A private `DATABASE.updates.sqlite` sidecar retains attempt/success times, latest
stable tag and the last notified version per owner account. It binds to that
installation's real database path and repository. It contains no memoir contents
or credentials, is not exported in a memoir transfer and must not be copied to a
new installation. Preserve it across routine updates/restarts. Losing it can
repeat a notice. A repository/path change requires deliberate new configuration
and fresh checker state, never silently reusing another installation's state.

Metadata failure never blocks ordinary reads or intake and never claims the
installation is up to date. Operator status distinguishes unavailable checks,
stale last-known metadata and unknown installed identity. Stale results are not
announced as current availability. Successful unchanged checks stay quiet; only
owners receive notices, never ordinary participants or inherited readers.
Suppression records inclusion in a server result, not proof a human saw it. The
command API replays retained complete results for protected commands after
interrupted delivery. Ordinary reads keep no source response; the requester may
retain received output for local delivery.

## Updating when the owner chooses

Use the notice's installed and available versions to review the candidate tag,
its commit, current requirements and applicable Manual/release notes. Private
GitHub access is still required. Follow [local update](local-update.md) for an
independent local instance or [deployment](deploy.md) for the maintained hosted
procedure, including their stop, backup, storage and rollback gates. Install
matching reader/processor code and pinned dependencies, then verify the loaded
release. A notice does not choose a release, certify compatibility, authorize
provider use or perform any of these steps.

The adapter follows the official [GitHub matching-reference API](https://docs.github.com/en/rest/git/refs#list-matching-references)
and [GitHub CLI API command](https://cli.github.com/manual/gh_api). Actual private
access, reader service identity and installed operation remain pilot acceptance
checks; fictional source tests establish only the mechanisms described here.
