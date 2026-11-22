# Set up one private v0.4 candidate unit

This is the source-development route for a clean ordinary memoir and its private
editor memory. It joins recoverable creation, the native reader, the standard
client and the native processor. It does not upgrade an installed v0.3 instance.
[Legacy inspection](local-setup.md) remains for existing transition inputs; old
`init`/`create` commands and database-selected reader/processor launches are retired.
General unit restoration, installed Linux acceptance and the full transition are
still release gates.

Use a reviewed checkout with Node 24.4+ in series 24 and pinned dependencies, or
a matching [published release](release-install.md) when one exists. Do not label
an unpublished candidate as a release. Run from the package root (`next/` in a
release). Administration requires filesystem/server authority beyond a memoir
credential. Keep private directories outside Git, Drive and shared folders, with
mode 0700 and files 0600; no path may traverse a symlink.

## Create and connect

Choose a new unit directory under an existing private parent. Prepare a private
request file with exactly these fields, selecting the intended loopback port:

```json
{"name":"Fictional workshop","account":"Workshop owner","endpoint":"http://127.0.0.1:4319/v1/commands"}
```

```sh
node src/local-admin.ts unit-create /private/units/workshop workshop /private/create-workshop.json
node src/memory-service.ts --unit /private/units/workshop 4319
```

Run the reader in a separate terminal. Creation prints identities and the path
of a private standard connection entry; it does not print its credential. Keep
the original destination, operation key and request on retry. An interrupted
operation resumes its committed creation and delivery, preserving later work and
credential changes. Do not hand-edit its descriptor, enroll an existing directory
or create a second unit to hide an uncertain result. The [creation contract](v04-foundation.md#recoverable-clean-unit-creation)
defines its exact recovery limits. The endpoint in the request is an address,
not a certificate that a service has started there.

Install the returned connection through [client configuration administration](client-configuration.md).
For a new local stdio client, prepare this request privately, using the actual
returned entry path. This script writes secrets only to the new private request:

```sh
node --input-type=module - /private/RETURNED_CONNECTION.json /private/client/install.json <<'JS'
import {readFileSync,writeFileSync} from 'node:fs';
const [entry,request]=process.argv.slice(2);
writeFileSync(request,JSON.stringify({mode:'stdio',expectedHash:null,
  configuration:{connections:[JSON.parse(readFileSync(entry,'utf8'))]}}
),{flag:'wx',mode:0o600});
JS
node src/local-admin.ts client-config /private/client/client.json workshop /private/client/install.json --dry-run
node src/local-admin.ts client-config /private/client/client.json workshop /private/client/install.json
```

The dedicated client directory must already be private and separate from the
unit and its credential deliveries. For an existing client, preserve every
unrelated connection and use its exact current hash as the configuration guide
requires. File completion does not restart a client. Configure the host to launch
`node /absolute/package/src/client-main.ts /private/client/client.json`, or use
the [hosted MCP client](client.md#configure-and-run). The client is the standard
MCP path even for one unit; the reader itself serves only `/v1/commands`.
Local stdio reaches the reader over loopback and needs no inbound hosting on the
Mac. A hosted MCP client can use only backends reachable from its own host; this
setup cannot make an offline or local-only Mac reachable. Use a local client for
a local-only memoir; that memoir remains unavailable from remote clients.

Verify the reader reports the selected release, then use a fresh AI startup and
read the index through that client. A wrong credential must refuse. Reading and
durable intake work without internal funding; a sent contribution is not yet a
page edit. A successful creation, prepared service file or startup line is not
general health or provider-readiness evidence.

## Inspect selected native metadata

```sh
node src/local-admin.ts unit-inspect /private/units/workshop
```

This private command observes the selected native descriptor, fixed database
metadata and existing local placement catalog without constructing an Engine,
starting work, checking all content or releasing holds. It reports identity and
generation, embedded lifecycle, storage marker, teaching match, three database
hold booleans and a small local placement projection. It prints no credentials,
names, page/source bodies, operation records or private diagnostic reasons.
The one fixed system metadata record uses the normal logical codec, including
its referenced system-view passages or content packs; those texts are not returned.
The ordinary `inspect` and `status` commands retain their legacy-instance scope.

Valid held or fenced placements remain inspectable. Missing, mismatched,
malformed, linked or nonprivate required files refuse without repairing or
enrolling anything. A copied descriptor does not reconstruct host authority.
The unit and catalog observations are separate read snapshots and may race with
normal operation. A matching head is a local observation, never global freshness
or permission to serve. Teaching match is only a metadata comparison. Availability,
whole-data integrity, executable schema, service/provider readiness, restoration
and activation remain unchecked or unauthorized; each native operation still
checks its own admission. No incident/task scan is performed.

Readonly SQLite may change SHM; it does not promise family-byte immutability.
Do not use this command on retained backups or protected originals. Use the
[disposable-copy data check](unit-backup.md) for that separate inspection scope.
An inspection failure preserves existing state for private administrator
investigation; it does not authorize a new unit, replay or hold release.

## Optional read-only connections

Use [private signed-reading administration](delegated-administration.md) to grant
an authenticated issuer access to this unit's ordinary memoir. Grant and revoke
select the admitted unit directory, while the standard client discovers and uses
configured routes. They create no participant, contribution right or editor
access. Authenticate descriptors through the operators before granting; choosing
a unit or copying a public key supplies no trust.

## Prepare processing separately

Follow [unit processing](local-processing.md#process-an-admitted-v04-unit) for
the private runtime, provider authorization, finite call ceilings and explicit
funding/accounting decision. Omit `ordinaryMemoirs`: native admission selects
exactly this unit's ordinary and editor scopes. Do not maintain a second
membership list. Search or another provider is not implicitly enrolled.

Create or select the separate host-resource state explicitly, first paused:

```sh
node src/local-admin.ts host-resource /private/host/state.sqlite local-subscription paused
```

The resource name must match the reviewed processing configuration. The host
state must be outside every unit and distinct from the placement catalog. Only
this explicit administration creates it; a processor start requires it to exist.
A pause survives restart. No resource command establishes provider entitlement.

Clean units begin with a legacy synthetic budget basis. Standard USD processing
requires the explicit drained-pool [dollar cutover](dollar-accounting.md#review-and-apply-an-explicit-cutover),
including approved new funding and installation of the returned processing
configuration. `unit-fund` later adds amounts in the existing basis with a retained
receipt key; it does not convert that basis. Enabling the reviewed resource and
starting processing are separate authorized actions:

```sh
node src/local-admin.ts host-resource /private/host/state.sqlite local-subscription available
node src/local-process.ts watch --unit /private/units/workshop /private/processing.json --host-state /private/host/state.sqlite
```

The native processor rechecks placement, teaching, resource, accounting, holds
and exclusive unit ownership. It never activates a copied/staged/fenced unit or
clears an incident. Runtime conversations stay with the unit; provider credentials
stay in the separately configured private state root. Reading remains independent
of missing or broken processor configuration. To verify integration, inspect an
actual contribution's result and let a fresh ordinary reader recover its supported
fact without access to private editor material. Scripted checks establish only
the trajectory they exercise, not model quality or installed behavior.

## Bind initial placement signing authority

A new unit has no placement signing key. Before its first move or logical deletion,
the private administrator deliberately binds an already provisioned P-256 private
JWK to its actual generation-1 identity. This key is separate from participant
credentials and portable reading keys. Keep the key and request private. The
command never generates a key or reconstructs missing host authority.

Prepare a mode-0600 request with exactly `memoir`, `generation` and `privateKey`.
Use the actual returned identity and an independently selected private key file:

```sh
node --input-type=module - m_REPLACE_WITH_SELECTED_ID /private/placement-key.json /private/bind-workshop.json <<'JS'
import {readFileSync,writeFileSync} from 'node:fs';
const [memoir,key,request]=process.argv.slice(2);
writeFileSync(request,JSON.stringify({memoir,generation:1,
  privateKey:JSON.parse(readFileSync(key,'utf8'))}),{flag:'wx',mode:0o600});
JS
node src/local-admin.ts unit-bind /private/units/workshop /private/bind-workshop.json
```

The result contains only the selected identity, generation and public key. Existing
host authority must admit this exact directory; missing, held, fenced or stale
placements refuse. The command reads one selected placement value and publishes
an immutable private key file. It does not inspect content health, settle work,
stop services, release a hold or prove endpoint possession or global freshness.
Database-level holds are not checked by this pinning operation; they remain
binding on serving and later lifecycle operations. Readonly SQLite may change SHM.
Never use this command on protected originals or retained backups.

An error may follow key publication. Preserve the exact request/key, unit and host
evidence, investigate, then retry the same inputs. A different key refuses rather
than rotating the first pin. Exact retry still requires current host admission
and can refuse after a later move or deletion. Binding cannot reconstruct lost
host authority or establish that an old restored copy is current. See the
[binding contract](v04-foundation.md#private-handover-preparation).

## End an already bound identity

Private `unit-delete` commits logical deletion of one current placement. It leaves
the unit, credentials and key files held; it does not erase them or retire an old
copy of a memoir that continues elsewhere. This command requires existing,
independently bound placement signing authority. Use the explicit
initial binding above; deletion refuses missing or mismatched authority instead
of generating it. The [private move and notice commands](unit-move.md) join
movement and recipient administration. Owner-authorized physical removal remains unfinished;
see the [deletion contract](v04-foundation.md#logical-deletion-and-recipient-care).

Under a separately authorized exact-state plan, stop both roles, verify actual
cessation and settle retained work before preparing a mode-0600 request. Use the
selected identity, placement generation and one operation key:

```json
{"memoir":"m_REPLACE_WITH_SELECTED_ID","generation":1,"operation":"delete-workshop","processesStopped":true}
```

```sh
node src/local-admin.ts unit-delete /private/units/workshop /private/delete-workshop.json
```

The request accepts exactly these four fields; the signed terminal statement
names the placement identity, never an address. `processesStopped:true` is the
administrator's attestation, not a service stop or measured cessation. The
operation checks the selected retained records and artifacts under cooperative
ownership; it is not metadata-only inspection. Conflicting holds, unsettled work
and stale placement still refuse. It prints the existing signed terminal notice
without sending it, changing clients or starting editor work.

Preserve the exact request, selected directory and host catalog after any error
or lost response. A terminal decision may already be committed. Investigate,
then retry the same request at the same path; a changed operation or
selection refuses. Completed replay uses retained host authority without opening
unit content and never reactivates the identity. Keep all held files under their
existing retention rules. Physical disposal, owner-facing confirmation, backup,
restoration and installed acceptance remain separate gates.

## Keep services and recovery explicit

For persistent roles, use [macOS login services](macos-service.md) or the candidate
[Linux system-service preparation](systemd-service.md). Both select the same
native unit entry points. Preparation starts nothing and grants no placement or
resource authority. Stop both roles before an [offline same-schema update](local-update.md#offline-same-schema-v04-unit-update),
[move or retirement](unit-move.md), or recovery. Preserve failed output, private
operation receipts and uncertain effects before retrying.

For one healthy paused ordinary memory or report root, the private
[reviewed task-stop procedure](task-stop.md) supports native inspection, preview
and deliberate stop through `local-recovery --unit`. It retains effects and
concludes the unanswered batch with a system stop reply. It neither terminates
processes nor repairs incidents. Other recovery actions remain unavailable through this selector;
a new context, restart or legacy manifest is not a substitute.

Keep the unit's private files, placement authority, host-resource state, client
state and provider configuration under their distinct documented ownership and
retention rules. A database-only unit update backup excludes host authority,
runtime and provider/configuration state. It is not a general restoration package
and is not accepted by the legacy backup/check or Linux updater/deploy path.
The separate [database capture and data check](unit-backup.md) preserve one selected
database without an update and inspect disposable copies. They exclude runtime
and host authority and cannot certify current placement or authorize restoration
or activation. A separate explicit disposable-copy mode compares executable
schema with the selected code; capture itself remains data-only.
Follow a reviewed exact-state recovery plan; do not copy a live WAL database or
assume old files authorize a current writer. The private
[exact held-snapshot restore](unit-restore.md) supports a same-placement rehearsal
with an independently surviving current catalog; general recovery remains open.
Complete installed backup, restore,
cutover and rollback acceptance remain separate work.
