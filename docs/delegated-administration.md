# Configure signed reading through private administration

An authorized server operator can enable delegated reading in a native v0.4
candidate unit without changing source. These local commands configure the
existing read-only authority described in [signed reading](delegated-reading.md). Ordinary accounts,
internal workers and editors receive no administrative command or new power.
Use fictional units first; running these commands against real services needs
the operator's authority for the particular access changes.

## Create an issuer key and authenticate its descriptor

Use canonical paths outside the checkout and shared folders. Private authority
files may travel in administrative transfer packages, never ordinary readable
exports.
Existing directories must be private. The examples use fictional stable memoir
IDs. Create the units through [candidate setup](unit-setup.md), then obtain their
ordinary identities from creation or private `local-admin unit-inspect` output.
No provider login or participant credential is needed for these steps.

```sh
node src/delegated-admin.ts key-new /private/finance-authority.json \
  FINANCE_MEMOIR_ID finance-key-1
umask 077
node src/delegated-admin.ts descriptor /private/finance-authority.json \
  FINANCE_MEMOIR_ID > /private/finance-public.json
```

`key-new` exclusively creates a new 0600 `memoir-authority-1` file containing one ES256
issuer and empty routes. It never overwrites an existing file. Its output and
`descriptor` expose only the issuer identity, key ID, public P-256 JWK and SHA-256
descriptor fingerprint. The private `d` value stays in the authority file. Neither
command creates accounts, starts processes or contacts another server.

The source operator must authenticate the descriptor's issuer identity, key ID,
public key and fingerprint through the operators' authorized channel. Merely
copying a file and its fingerprint from the same untrusted sender does not
authenticate that sender. The fingerprint binds the complete normalized public
descriptor, including issuer and key ID; it is not a global identity certificate.
There is no remote key fetching or automatic trust-on-first-use.

After that authentication, retain the descriptor in a private local file and
explicitly pin it on the source:

```sh
node src/delegated-admin.ts grant /private/units/company \
  COMPANY_MEMOIR_ID /private/finance-public.json \
  --authenticated-fingerprint OPERATOR_VERIFIED_SHA256
```

The command selects the private source unit directory and requires its current
descriptor, host placement, teaching and ordinary identity. It refuses held or
fenced units. Raw database paths and legacy instance directories are unsupported.
`COMPANY_MEMOIR_ID` must be the selected ordinary memoir, never its private
editor scope or another unit. The command calls the existing source-local grant
operation and returns its new grant ID and public metadata. It accepts exactly
the public descriptor format;
private fields, malformed points and mismatched fingerprints refuse. The flag is
an operator assertion that authentication happened, not a replacement for it.
Every successful grant call creates a fresh identity. Preserve the result; after
an interrupted call inspect retained effects before repeating it. Grant creation
and revocation each use a local transaction. They neither edit an issuer's file
nor create a participant, reverse connection, worker task or contribution right.

## Load the reader and share configuration with the processor

Add the returned source grant's stable target, grant ID and optional name to
`routes` in the generated authority file. Keep its generated key unchanged:

```json
{
  "format": "memoir-authority-1",
  "memoir": "FINANCE_MEMOIR_ID",
  "kid": "finance-key-1",
  "privateJwk": {"kty":"EC","crv":"P-256","x":"...","y":"...","d":"..."},
  "routes": [{"target":"COMPANY_MEMOIR_ID","grant":"SOURCE_GRANT_ID","name":"company"}]
}
```

Create a separate private `/private/finance-reading.json` for server locations.
It says where things answer in exactly two places: `delegated.endpoint` is this
server's own public address, and `addresses` maps each other memoir's stable ID
to the public address where it answers:

```json
{
  "addresses": {"COMPANY_MEMOIR_ID": "https://company.example/v1/commands"},
  "delegated": {
    "endpoint": "https://finance.example/v1/commands",
    "issuers": [{"authority": "/private/finance-authority.json"}]
  }
}
```

Each authority reference resolves relative to the runtime configuration file, or
can be an absolute path. An issuer names only its authority file; that file's
routes give each target and grant. A route is enabled once its target has an
address; an imported target/grant pair alone supplies no network destination.
An address is a public command URL naming `/v1/commands`, possibly under a proxy
prefix such as `/m/company/v1/commands`, or `{"lifecycle":"routes.sqlite"}` naming a private route
store that supplies the target's newest accepted signed address
([address changes](unit-move.md#change-an-address-within-a-generation)).
The address is where clients call, never part of a pass: a pass names its target
memoir. Issuer `routes`, the route field `audience` and per-connection addresses
are retired and refuse with `delegated_configuration_retired`. The loader composes the existing in-memory issuer shape.
Inline private keys in runtime files are unsupported; there is no compatibility
fallback. The private authority file is the single stored key copy used by the
runtime. Preserve its exact path for export and eventual old-copy removal.

A receiving source with no outgoing issuer needs no `addresses` and uses
`{"delegated":{"endpoint":"https://company.example/v1/commands","issuers":[]}}`.
The endpoint is the memoir's one public command address. Possession proofs and
placement proofs must name it, so requests reaching the reader through any other
address refuse; reverse proxy Host headers cannot choose it. When the unit has
published a signed address, the two must be equal. HTTPS is
required except for loopback HTTP fixtures. Configure the proxy separately.

Check a hand-edited file before restarting with it:

```sh
node src/delegated-admin.ts config-check /private/finance-reading.json
```

It prints the server address, each enabled route's target, grant and address,
and each worker connection's address, never keys or tokens. A refusal names the
retired field and where its information now belongs.

```sh
MEMOIR_DELEGATED_CONFIGURATION=/private/finance-reading.json \
  node src/memory-service.ts --unit /private/units/finance 4319
```

The reader validates the complete selected file before listening and loads it
once. Changing it requires a deliberate reader restart; it does not hot-reload or
replace a running context. An unset variable keeps ordinary no-config behavior;
an empty or invalid configured path fails. Port `0` selects an OS-assigned
loopback port for isolated process tests; the ready line reports the actual port.

The optional `connections` array is the existing [worker connection
configuration](remote-worker-reading.md#configure-signed-worker-reading). A reader
may omit it; a processor file must include it. The same file can be selected with
`MEMOIR_REMOTE_WORKER_CONNECTIONS` for the processor and
`MEMOIR_DELEGATED_CONFIGURATION` for the reader. Worker loading revalidates the
same private shape and continues to support legacy token connections. A signed
worker connection must match its local issuer's target and grant, and takes the
target's address from `addresses`.
Worker holder state and provider configuration remain separate.

Files must be owner-only regular files with no symlink path components. JSON is
limited to 256 KiB; duplicate object keys, unknown fields, malformed keys,
duplicate issuers, repeated grant IDs or route names within an issuer, unsafe
addresses and more than 128 issuers, addresses, routes in total or worker
connections refuse. A connection whose target has no address refuses.
Local issuer IDs must identify active ordinary memoirs. Errors are bounded codes
and fixed guidance, never parser excerpts, key material or tokens. Named routes
support client discovery; unnamed routes remain available only through explicit
machine selection. Independent/cohost discovery may still return competing
candidates from different issuers; consumers retain their explicit ambiguity
refusal. Configuration does not authenticate remote endpoints' owners or prove
that a source grant is active.

## Deliberate replacement and revocation

Generate a new file with a new key ID, authenticate its new public descriptor and
create a new source grant. Keep the old source grant only for an explicitly
chosen overlap. Put the new grant in the new issuer configuration and deliberately
restart the reader with that file. Do not transplant contexts or private holder
state: the new key/grant identity creates a new source context and owes fresh
reading. Replacing an account secret is a different operation covered by
[credential administration](credentials.md); these commands do not change it.

```sh
node src/delegated-admin.ts revoke /private/units/company OLD_GRANT_ID
```

Revoke selects the same admitted unit and accepts only a delegated-reading grant
owned by its ordinary memoir. An unknown, foreign or wrong-kind record refuses.
The reader may remain open during grant and revoke; no command releases a hold.
Revocation is durable and stops the source's next admission, including a repeated
request, without a reader restart. Ordinary source reads retain no response or
acknowledgment. A requester may still redeliver output it already received from
its private pending state; revocation cannot recall that knowledge. Revocation
does not delete the old private key file, change routes, restart services or
switch clients automatically. Removing an individual reader
at the issuer still has the selected thirty-minute outstanding-authorization
limit.

## Legacy authority transfer and evidence limits

The separate legacy administrative export/import route requires `--authority`
with this file, or an explicit `--no-authority` declaration when none exists.
This does not make a legacy directory eligible for native grant/revoke.
Runtime credentials and endpoint configuration remain excluded. After import, the completion manifest
names `authority.json`; manually configure its endpoint bindings. A reader move
keeps its key and existing source grant. A source move keeps grant IDs and
revocations; issuers only update the route's address. Passes name the memoir,
so none is tied to the old address.
Export/import does not retire the original key or purge private transfer copies.
See [memoir transfer](memoir-transfer.md).

The fictional process suite creates native units through `local-admin unit-create`
and private credential delivery, invokes these administrative CLIs, starts
`memory-service --unit` processes, and checks route discovery, issuance, signed
reading, restart persistence, overlap and revocation.
It also checks no-config operation, unsafe/malformed configuration refusals and
secret-free results. A separately labelled legacy export/import story retains its
authority and revocation assertions through low-level legacy fixtures; it is not
native movement acceptance. The suite makes no provider calls. It proves neither
installed pilot behavior nor native-host sleep/wake acceptance.
