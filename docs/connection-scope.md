# Restrict an integration's Memoir connection

A connection can use a distinct ordinary participant credential limited to named memoir identities.
The server intersects that list with its ordinary rights. The list cannot
grant access, and system teaching is always available. Existing credentials and
memoir grants stay unchanged. This supports any host or integration.

An allowlist is not a startup selection. A startup selection decides which indexes
arrive first; it normally leaves authorized linked memoirs reachable. An allowlist
blocks those destinations through page reads, preparation, search, source and
history handles, and account exports. An unavailable requirement blocks its
page, while an unavailable optional door does not block the containing page.

## Issue the credential privately

This is server administration, outside the ordinary tool interface. Obtain the
stable memoir IDs through the installation's authorized administrative
records. Work against the intended database as its service account, following the
normal deployment and live-data authorization. No deployment or issuance is
performed by installing this source change.

Issue the credential with a `local-admin unit-access` grant whose request
carries a `scope` list, following
[Grant, replace or revoke access](credentials.md#prepare-and-preview-one-request).
The list holds at most 32 stable memoir IDs and must include the credential's
own memoir. System teaching needs no entry; it is already available.
The new credential has a distinct internal identity and ordinary permission; it never
inherits the owner's identity, questions or management powers. Use the explicit
[credential plan](credentials.md) to replace a secret or change its list while
preserving its history. No client field can edit the list.

The credential goes into a Memoir MCP client connection, or an
`{endpoint, credential}` account file for `/v1/commands`, under a readable
name. Changing that name or the client's startup selection cannot widen the
retained credential's scope. Giving
the host an additional broader credential does grant that credential's rights;
keep such credentials out of the integration's configuration.
A scoped task connection also refuses joining or closing a task with held drafts
outside its scope, without returning their handles or previews. Resolve those
drafts through an appropriately authorized connection first. Past reading-group
membership does not widen the current credential's scope.


## Check before reading

Before any startup, an integration can check its credential on the server's
`/v1/commands` without creating a conversation or reading credit
([custom UI guide](custom-ui.md#sign-in-and-call-commands)). The `contract`
operation returns the credential's memoir `identity` and its `view`: `external`
for ordinary permission, `owner` for an owner. The context-free account command
`memoirs` with `ids: true` then lists the stable IDs of every memoir it may read,
after the allowlist.

For a collector, also require `view: "external"`; a scope does not prove role.
For a one-memoir integration, require `identity` to be the intended memoir and
the readable ordinary memoirs to be exactly that one. A label or a failed
guessed-name probe is insufficient. Authentication and revocation are checked
before the answer. If the check cannot be made, the integration keeps its
restricted workflow disabled rather than infer a boundary from its local
configuration.

Scope is not an origin filter. Information already incorporated into an allowed
memoir, including its sources and scribe work, remains readable. Internal writers
retain their own permissions. This is also not a sandbox for shell, source tools
or other credentials the host could access.

## Evidence and limits

`test/connection-scope.test.ts` uses fictional memory and real loopback HTTP. It
checks ordinary behavior, intersecting rights, blocked doors and requirements,
source/history handles, account snapshots, restart, revocation, altered token
wrappers, and private issuance. These are server mechanics, not real-model or
live-deployment evidence. Native host setup remains in the host's guide.
