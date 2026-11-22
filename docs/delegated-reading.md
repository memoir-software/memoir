# Signed reading authorization between independent servers

The source/issuer layer lets Finance's reader receive Company pages directly,
without creating a Company participant or sharing a worker bearer credential.
This implements the Manual's [temporary signed permission](../manual/reading.md#temporary-signed-reading-authorization).
The coordinating client discovers named routes and follows bounded authenticated
chains, handling acquisition and renewal automatically. Ordinary workers can author optional foreign doors after
reading the source through their assigned memoir’s sealed route. The source supplies authenticated continuation metadata, selected cohost reads
and onward issuance. Sealed workers follow optional doors across independent
servers through the [private processor path](remote-worker-reading.md#configure-signed-worker-reading).
Workers support local cohost issuers, remote cohost selection and new doors through
a chain. Complete independent-server installation remains unfinished. The AI-facing
operation remains opening a page; token handling belongs entirely to code.

## Configure the issuer and source

`createMemoryService` and `createCommandEndpoint` accept private `delegated`
configuration. It contains the server's own public command address as `endpoint`
and an `issuers` array. Each issuer identifies a local ordinary memoir, a signing key
ID, its private ES256 JWK and explicit outgoing routes. Each route has the
source's stable memoir ID as `target` and the source-local grant ID as `grant`:
identity only. The loaded route also carries the source's `endpoint`, the address
where clients reach it, which the private file gives once per target in its
`addresses` map. That address is not part of any permission; it only tells
clients where to call. A `name` makes that route discoverable
by the authenticated coordinating client; unnamed routes remain private API routes. These settings are operator-owned;
no AI command creates grants, changes keys or reads private configuration.
Use HTTPS except for isolated loopback fixtures. The configured `endpoint` is
the one address possession proofs may name; request Host headers never select it.
The retired route field `audience` and per-route addresses refuse by name.

On Company, the private `grantDelegatedReading(engine, source, issuer, kid,
publicJwk)` utility pins Finance's public P-256 key and returns a fresh grant
ID. `revokeDelegatedReading(engine, grant)` revokes it. Public descriptors must
be authenticated through the operators' authorized channel before installation.
Token-supplied key URLs are never fetched. A key change installs a new grant
identity; retiring the old grant invalidates its signatures at future admission.
An overlap allows both explicit grants until the old one is revoked. Issuance
selects the exact target and requested grant. Omitting the grant refuses when
several distinct routes match; duplicate identical routes add no choice.
Private signing keys remain outside the Store and model results, in one
`memoir-authority-1` file per issuer. The private runtime file references that
authority and supplies route addresses; it contains no duplicate private key.
The private [transfer package](memoir-transfer.md) includes only the explicitly
selected memoir authority and its exact source-owned grants, active or revoked.
It excludes issuer bindings, proof admission records and session credentials.
Retained session evidence grants no live access. Ordinary readable exports never
include the private authority file.
The released reader loads this configuration through `MEMOIR_DELEGATED_CONFIGURATION`.
Use the [private administration guide](delegated-administration.md) for key
creation, authenticated descriptor exchange, explicit grants and revocation.
The processor and reader share the existing `{connections, delegated}` file
representation; a reader-only file may omit `connections`. No running
installation is changed automatically.

## Machine exchanges

All exchanges use `POST /v1/commands` within the same supported command API
series. Different patch versions and teaching fingerprints do not block them.
They use an Authorization Bearer header and one DPoP header.
This is an application profile using RFC9449 proof fields, not a claim to
implement a complete OAuth DPoP authorization server. JOSE is the pinned
maintained implementation; ES256 is the only accepted algorithm.

An account client first establishes its existing backend context through normal
startup. It sends `operation: "delegated_authorize"` with `issuer`, `target`
and that `context` to the issuer. The coordinating client also pins the selected
`grant`; changing route configuration cannot silently substitute another grant. The issuer checks the current credential,
context ownership, public reading entitlement and credential restrictions.
The caller cannot choose a role. The response carries `token`, opaque source
`context`, `expiresAt`, `role` and `target` as private transport metadata.
Neither the token nor a renewal instruction belongs in a model result.

A delegated reader may request onward permission at its current source with the
same operation. Its issuer may be any active ordinary memoir in the parent
source’s current public cohost closure. This profile retains the same client key
along a chain.
The verified parent determines its role and context. Child expiry cannot exceed
parent expiry or thirty minutes from the root entitlement check. A sealed local
runner can use `createDelegatedIssuer(...).worker(sessionToken, request, jkt)`;
that private API derives the worker's role from its active local assignment.
It may select an ordinary cohost issuer reachable from that assignment. It never
uses an outside account or private-editor privilege as its authority. Current
entitlement, role and exact issuer configuration are checked again after signing.
The HTTP endpoint never accepts internal session tokens for issuance.

The permission JWT has type `memoir-read+jwt`, a pinned key ID and exact issuer,
audience and grant. The audience `aud` is the source memoir's stable ID: the
source accepts it only when it equals the grant's own memoir, so a pass stays
valid wherever that memoir answers and nowhere else. A pass naming a URL, or
carrying the retired `source` claim, refuses. It binds a client-key thumbprint and opaque context,
with integer issue/not-before/expiry/root times. Expiry has no grace period.
There are no human names, emails or participant IDs in these claims. This is
not an anonymity guarantee: endpoints, keys and network traffic can correlate.

Every request has a fresh `dpop+jwt` proof signed by the client key. It covers
POST, the exact address the client called (`htu`), the authorization-token hash
and a unique ID. The source refuses an `htu` other than its configured `endpoint`,
so a server relaying the request under another address cannot use it.
Its issue time must be between now minus sixty seconds and now. The Memoir
extension `request_hash` covers SHA-256 of `JSON.stringify` of the exact request
object, using base64url. `signDelegatedProof` is the host helper. The proof's
public JWK must contain no private fields. Proof IDs are retained durably as
hashes, preventing replay after service restart. Each accepted proof removes at most 64 expired proof records through the
existing indexed record range. Proofs on the accepted sixty-second boundary
remain replay-protected. No work runs while idle. There is no background
renewal, polling or network key lookup.

## Authenticated source continuation

`operation: "delegated_discover"` accepts `contract`, `context` and an explicit
ordinary `target`. An account uses its established backend context; a delegated
reader uses its signed context and holder proof. The sealed local equivalent is
`createDelegatedIssuer(...).discoverWorker(sessionToken, request)`. No HTTP
operation accepts an internal worker credential.

The result carries `api`, `teaching`, authorization `root`, selected `target`,
`context`, public cohost `memoirs` (`name`, `memoir`) and onward `routes`.
Routes use the same name/issuer/target/endpoint/grant descriptors as account
contracts. Each array is limited to 128 entries, the complete response to 64 KiB.
An excess refuses whole; it is not a partial absence claim. Discovery traverses
source-local grants on demand and makes no downstream network request. It loads
no pages and creates no reader session or reading credit.

`validateReadingDiscovery` validates the complete response before a consumer
admits metadata. Only active reachable ordinary memoirs appear. Public guidance,
private editor memories, account identities and key material are excluded.
Configured endpoints require HTTPS or loopback HTTP. Names retained by earlier
reading or transfer cannot bind another identity. Identical route candidates are
deduplicated; distinct candidates remain explicit for the consumer to refuse an
ambiguous selection. A descriptor supplies no grant and authorizes no fallback.

For example, Department reaches Finance on a second server. Finance lets it
select cohost Regional. Regional can then sign Company permission on a third
server, under the same holder and parent expiry. The coordinating client consumes
these primitives through bounded, demand-driven discovery. Sealed workers also
discover onward paths from admitted remote doors or observed retained local doors.
They keep their authority and pending reads across intact restarts. Chained door
publication validates the selected worker route and current source. Workers select reachable local ordinary issuers and remote cohosts without
changing the signed authority root.

## Direct reading and recovery

`operation: "delegated_read"` carries the existing `RemoteReadRequest` envelope:
contract, selected target, signed context and role, requestId,
command/arguments, received system deliveries, maxBytes and handleScope.
The response uses `RemoteReadPacket`, with complete result, optional preparation
and system-delivery metadata for the external client. Tokens stay out of it.
The selected target may be an ordinary memoir in the authorization root's
current public cohost closure. It never changes the token's root audience.
Page names, search and returned target identity use this selection. Arbitrary
ordinary page IDs from another memoir cannot override it. After a read or
preparation result discloses a selected page's preparation, its current
prerequisite IDs remain usable for individual `read` and `preparation` calls.
System and authorized public-guidance IDs remain readable.

The source grants source-owned public co-hosted preparation and public guidance,
never editor memory. A source grant does not turn the reader into an owner or
create any task, participant, contribution or reverse reading authority.

The bounded command set is `remoteReadCommands`: page reading/preparation,
search, page/history/publication inspection and source inspection. Task-history,
account, contribution, owner and management commands are refused. This is a
narrower inspection surface than the complete intended ordinary audience.
Outside readers receive outside page/system presentation and no source-origin
account field or internal history session field. Transport still carries stable
page/source identities. The source renders canonical outside page names and
system teaching. Each read returns only its chosen page or names missing
preparation without bodies. The client validates exact teaching receipts and
preserves refusal details.

Opaque context, client key, issuer, grant and selected target determine the source reader, rather
than token bytes or issue time. Renewal preserves preparation, namespaces and
sent-page credit for the same actual context. A changed client key or root
credential/context gets a different source context. A changed role or namespace
cannot reuse the old reader. A separately selected cohost target has separate
reading and handle state under the same authority root. It owes its own preparation.
The source retains no read packet or pending acknowledgment. A repeated input may
return newer authorized contents; correlation IDs do not impose replay conflicts.

Every read checks expiry and the local grant, including after asynchronous search.
The current target's preparation closure must remain authorized. Removing
the source grant applies immediately; removing a Finance reader is observed at
renewal, with at most thirty minutes of outstanding authority.

`delegated_expired` is a machine-readable refusal. An already expired token is
refused before command effects. Expiry discovered after asynchronous work still
requires recovery with the exact request ID and input; it never licenses a
changed request or repetition of a contribution. The coordinating client bounds
renewal/retry and preserves pending output. It uses an already-loaded source
account, with no inherited fallback after that account refuses.

`test/delegated-read.test.ts` uses two independent HTTP services and fictional
stores, signed keys, mock time and source preparation. The existing client,
endpoint and worker suites remain compatibility checks. These establish source
mechanics, not deployed operation or model judgment. The client guide records its own
chain integration checks and remaining limits. `source-continuation.test.ts`
adds real HTTP exchanges among three fictional stores, public cohost selection,
account and sealed-worker issuance, strict discovery bounds, exact grant choice
and revocation during signing/search. The separate client-chain suites exercise outside-client orchestration; sealed-worker
chains are covered by `worker-chains.test.ts`. The worker guide records the
private configuration and selected-target recovery contracts.

## Stored optional doors

A worker reads an ordinary source page, then writes the usual
`→ [[company:forecast]]` invitation in its own draft. Its admitted source read
binds that spelling to a distinct `foreign-reference` record containing the
origin memoir, source memoir and stable page identity. The record holds retained
readable labels, never source prose, local Page status, reading credit or access.
Foreign canonical children and requirements are refused. Public source guidance
remains readable but is not an ordinary foreign door target in this increment.

Review and commit make fresh source preparation checks through the assigned
worker's route, outside the local SQLite transaction. The source checks current
revision credits for the full authorized preparation closure, including validated
identical system teaching. Current presentation fingerprints remain part of the
observation so a presentation change between review and commit invalidates review. Commit must match the observations reviewed.
Local candidate, session and configured route are rechecked before the local
effect. An older pending result is delivered first; it is never fresh validation.
This checks source state at admission and local state at commit, without freezing
independent source changes between those two moments.

An unchanged published occurrence that this worker has not reopened stays locally
editable while the source is unavailable. New, retargeted and extra occurrences
need current authorization and actual reading. Source consultations relevant to
retained doors in edited pages also enter their validation. No remote polling runs
while idle or while merely reading the containing page.

Authenticated delivered-door metadata lets the coordinating client and workers
discover the stable memoir route. Named reads use current source page names,
including after rename or reuse. Stored doors retain their original page identity;
publication checks that exact target privately. A loaded source
account still takes precedence, and its refusal has no inherited fallback.
Per-memoir transfer and readable snapshots retain inert reference identities,
including historical links, without credentials. Import preserves optional doors and their memoir-name reservations without installing
connections. External mandatory dependencies still refuse; human browsing views
may show optional destinations as unavailable.
