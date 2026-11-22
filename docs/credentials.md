# Grant, replace or revoke access

An authorized server administrator uses `local-admin unit-access` for one participant in one admitted native unit. A grant creates an ordinary participant and one secret. Replacement preserves that participant's identity, contributions, tasks and messages while invalidating earlier secrets and their sessions. Revocation retains identity and history for a later deliberate replacement. Neither operation transfers ownership; the sole owner comes from [creation](memoir-creation.md).

Stop the selected unit's processor before applying a request. The command takes its cooperative ownership lock and checks its descriptor, current host placement and operational holds. A missing catalog, held placement or retired source cannot be reopened by retrying access. An unrelated unit's unfinished delivery neither blocks this operation nor causes its database to open. Run matching code under the private files' operator identity. Ordinary Memoir tools expose none of this power.

The old shared-instance `access` adapter and `credential-admin` adoption command are retired. Their receipts, hashes and delivery artifacts remain provenance for raw custody and conversion checks. They cannot issue a current secret or establish writer authority.

## Prepare and preview one request

Choose a new operation key for a new intended change. Keep the key and exact
request when retrying that change. Keys and connection names begin with a lowercase
letter, followed by lowercase letters, digits, underscores or hyphens, up to 64
characters; `system` and `all` are reserved.

Write an owner-only JSON file outside source, using the stable memoir ID from
[unit inspection](v04-foundation.md#one-engine-and-one-unit). A grant must select that unit's ordinary memoir; replacement and revocation name one of its participants. For example, this grants a fictional researcher's
ordinary access to Workshop:

```json
{
  "operation": "grant",
  "memoir": "m_workshop",
  "name": "Researcher",
  "scope": null,
  "endpoint": "https://memoir.example.org/v1/commands",
  "connection": "workshop"
}
```

`scope: null` retains normal information-flow rights. A list restricts those
rights and must include the credential's own memoir. It grants no additional
access. Scope is explicit for grants and replacements because legacy secrets can
have different restrictions. `connection` is the name in the delivered MCP client
entry, independent of the participant's display name and operation key.

Preview reads metadata only: it creates no operation record, credential or file,
performs no migration and prints no secret. It does not reserve the previewed
state; apply validates the actual state again.

```sh
node src/local-admin.ts unit-access /private/units/workshop researcher-1 /private/request.json --dry-run
node src/local-admin.ts unit-access /private/units/workshop researcher-1 /private/request.json
```

For replacement, the request names the stable participant ID returned as
`credential`; do not select an existing participant by display name:

```json
{
  "operation": "replace",
  "credential": "a_researcher",
  "scope": null,
  "endpoint": "https://memoir.example.org/v1/commands",
  "connection": "workshop"
}
```

A revoke request is `{"operation":"revoke","credential":"a_researcher"}`.
It emits no connection file. Each new change, including restoring access after
revocation, uses its own operation key. Replaying a completed revoke key never
revokes a later replacement secret.

## Delivery, retry and activation

Success names the participant, memoir, private operation directory and, for grant
or replacement, `access/KEY/connection.json`. That file is one standard
[MCP client connection entry](client.md), not a runnable configuration. Install
it into the intended external configuration's `connections` array. Keep installed
configuration and its retained context state outside the operation directory.
The endpoint must serve the intended unit. Storing it does not verify network
reachability or server identity; check the resulting client before handing it on.

The result's `access` is `active`, `revoked`, or `superseded`. Completion records
what the chosen operation did. `superseded` means later authorized changes have
replaced that result; retry does not undo them or issue another secret. Old
immutable delivery files remain historical artifacts and must not be edited to
match newer credentials. That includes the original creation connection after
replacing its owner's secret.

Preflight errors leave the key unbound, so correct the request and try again.
Once `request.json` exists, the request and its initial credential-state snapshot
are bound. Before database commit, `prepared.json` stages private delivery bytes.
The database mutation and non-secret receipt commit together. A retry then
publishes those same bytes and completion record rather than repeating the grant,
rotation or revocation. Cleanup removes the staged copy after completion.

Preserve all operation files after a failure and retry the same key/request.
Changed input, committed staged bytes, completed files or a changed precommit
credential snapshot refuse. A stale snapshot needs administrator investigation;
there is no automatic rebase or cancellation of a bound operation. Temporary
writes owned by an uncommitted operation can be rebuilt. Their existence alone
never proves a committed effect. Older staged output without a receipt lacks
the evidence needed to distinguish rollback from a lost commit; preserve it for
explicit reconciliation. The command creates private files and refuses
unsafe existing modes, symlinks and unknown operation files.

Backend secret replacement/revocation takes effect in the backend immediately;
old direct credentials, sessions and OAuth access then fail authentication.
MCP client login tokens and unrelated bundled credentials are separate. Updating
installed configurations, reconnecting affected hosts and restarting an MCP client
remain explicit operations. This command performs no service restart, provider
call, funding change, MCP client login change or automatic configuration edit.

Native handover validates completed access delivery, then leaves the source's private operation files and delivered secrets there. Current and revoked credentials, participant history and spent operation receipts travel in the unit database. An old key cannot issue another secret at the successor; a new intended change uses a new key. Held source copies keep their separate preservation and disposal duties.

## Access on a v0.4 candidate unit

Use the admitted directory returned by [unit creation](v04-foundation.md#recoverable-clean-unit-creation). The request, prior credential state and original placement bind the operation. Its unit receipt commits with the access change; private staging bridges that commit and exact connection delivery. Missing required evidence or committed output requires investigation, never another grant guessed from filenames.

Finish pending delivery before movement. This command does not convert an installed instance or replace service setup. A delivered endpoint is an address, not proof of reachability or placement. Install and verify the intended client configuration separately. No provider enrollment, funding, configuration edit or service restart follows.

## Deliberately adopt a legacy secret

The old `credential-admin` adoption command is retired. Preserve existing legacy credential restrictions and revocations through the separate [reviewed conversion](v04-conversion.md#install-separately-from-historical-authority), without reviving the old mutator or selecting a surviving secret by guesswork. Historical attribution cannot be split between former users of one identity. Current native access changes use the admitted unit route above.
