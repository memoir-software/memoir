# Run the memory service and private account operations

The memory service's one command and authentication surface is
`/v1/commands` (#1212). Every caller is a client of it: AI hosts through the
[Memoir MCP client](client.md), the personal menu and custom UIs directly.
[Public HTTPS setup](public-https.md) publishes it under a path prefix without
exposing administration.

## Start the loopback service

Create a native unit through [unit setup](unit-setup.md), then select it explicitly.
The service binds `127.0.0.1` only. Configure the client with the matching backend
endpoint and account credential, for example `http://127.0.0.1:4319/v1/commands`.
Internal processing and server administration are separate operations.

### Serve a v0.4 candidate unit

For an already created or converted [candidate unit](v04-foundation.md), select
its directory explicitly:

```sh
node src/memory-service.ts --unit /absolute/private/units/workshop 4319
```

The port is optional (default `4319`). Positional legacy database launch is
retired. `--test-mode` refuses before storage opens: developer feedback needs an
explicit private host store, which this command does not configure. The reader
requires current host placement, an intact descriptor and matching released
teaching before listening. A copied directory, missing authority or held
placement is never adopted or activated.

Startup failures exit with status 1 and report a fixed category on administrative
stderr. For example, `[teaching_mismatch]` directs the administrator to matching
source or the private offline teaching update; `[port_in_use]` identifies an
occupied loopback port. Invalid arguments show usage. Storage, placement and
configuration failures identify the failing startup step. These messages omit
raw exceptions, private paths, credentials and configuration contents. Investigate
the reported startup step before restarting; the diagnostic releases no hold and
changes no teaching or access.

Lifecycle-guarded clients also need an exact configured endpoint for the existing
credential-free placement proof. Set `MEMOIR_DELEGATED_CONFIGURATION` to an
owner-only [private reading configuration](delegated-reading.md) with, for example:

```json
{"delegated":{"endpoint":"http://127.0.0.1:4319/v1/commands","issuers":[]}}
```

That validated endpoint is the memoir's one public address: possession and
placement proofs must name it, and once the unit has published a
[signed address](unit-move.md#change-an-address-within-a-generation) it must equal
that address. The unit must already possess its matching placement authority. An empty issuer list
creates no reading grants. Without this configuration, ordinary credential
requests work but placement proofs are unavailable. The service never guesses
the endpoint from a request header or old connection output.

This starts a foreground reader and durable intake only. It does not install a
native service, run workers, enroll search, restore an installation or release a
hold. Complete supported conversion, processing and operational cutover remain
separate work.

## Account operations and large outputs

Besides `contract` and `command`, `/v1/commands` has two account operations for
outputs too large for one command result: `current_pages` and
`readable_export`. They take an ordinary account credential, create no context
or AI reading session, and recheck revocation before dispatch and before an
asynchronous export returns. Rejected credentials get the 401/429 backoff of
[public HTTPS](public-https.md#failed-authentication). Only `POST /v1/commands`
exists; every other path, including the removed `/v1/mcp` and `/v1/memory`,
returns 404. [Build your own Memoir UI](custom-ui.md) documents the whole
interface.

`readable-export.ts` takes a private account file containing `endpoint` and
`credential`. The endpoint is HTTPS or a loopback HTTP URL ending in
`/v1/commands`. The file parser is [`account-connection.ts`](../src/account-connection.ts).
Never publish these account files or include them in source control.

An installation that has not published `/v1/commands` over HTTPS reaches it
through an authorized SSH forward. That administrative transport does not run
in, launch or reconnect an AI host. Server deployment and backup may also use
SSH. No generic Engine or administrator dispatch is exposed.

## Verification

Run the account-commands, account-monitor, current-pages and readable-export tests against
fictional data. They cover authentication, restricted observations, exports,
concurrent reads and retained state across restart. No source checkout proves
that a running service loaded it; verify the actual deployment separately.
