# Move a native candidate unit deliberately

This private operator route joins the existing native handover, activation,
retirement and signed-notice operations. Use a reviewed candidate checkout with
Node 24.4+ in series 24 and pinned dependencies. It does not migrate an installed
v0.3 instance or establish installed Linux, backup or restoration acceptance.
Start with [candidate creation and access](unit-setup.md). The
[foundation contract](v04-foundation.md#private-handover-preparation) defines the
supported settled artifacts and refusals.

Run commands from the package root. Every selected directory and request must
be private, outside Git/shared folders, without symlink path components. Directories
use mode 0700 and requests/files 0600. The commands are private server administration,
never ordinary Memoir tools. They start no provider work and stop no service.
Owner authorization, exact-state backups and the actual cutover plan remain
separate requirements for moving real memory.

## Reserve the selected destination

Choose one operation key, a new destination directory directly under the destination
host root, and the public address where the successor will answer, such as
`https://memoir.example/m/workshop/v1/commands`. Like every address a placement
answers at, it names `/v1/commands`, possibly under a proxy prefix; any other path
refuses. An unrelated unit may already
live under that host root. Preserve it and its configuration. The destination
administrator independently verifies the source's stable identity, generation and
public placement key; a name or URL cannot supply that trust. Bind the source's
initial key with [unit-bind](unit-setup.md#bind-initial-placement-signing-authority)
if it has not already been deliberately provisioned.

Prepare `/private/reserve.json` with exactly these fields. `predecessor` is the
verified public result of source binding; `privateKey` is a separately provisioned
successor P-256 JWK, and `successor.publicKey` is its public part. Do not reuse
the predecessor key. Use the actual identity and keys, rather than these placeholders:

```json
{"memoir":"m_REPLACE","operation":"move-workshop","predecessor":{"memoir":"m_REPLACE","generation":1,"publicKey":{"kty":"EC","crv":"P-256","x":"REPLACE","y":"REPLACE"}},"successor":{"generation":2,"publicKey":{"kty":"EC","crv":"P-256","x":"REPLACE","y":"REPLACE"},"endpoint":"https://memoir.example/m/workshop/v1/commands"},"privateKey":{"kty":"EC","crv":"P-256","x":"REPLACE","y":"REPLACE","d":"REPLACE"}}
```

```sh
umask 077
node src/local-admin.ts unit-reserve /private/host-b/workshop /private/reserve.json > /private/reservation.json
node src/unit-handover-service.ts /private/host-b/workshop http://127.0.0.1:4320/v1/commands
```

Keep the responder in a separate terminal. It listens only on the separately
selected literal loopback HTTP address, nonzero port and path given on its command
line. Route the reserved public address to it, for example a reverse-proxy rule
that rewrites `/m/workshop/v1/commands` to that loopback `/v1/commands`. Its proofs
name the reserved public address, never the listener. It proves the reserved key
and, after staging, the retained commitment. It accepts
no participant credential or ordinary Memoir call and activates nothing. A
non-loopback listener or missing reservation refuses before listening. It is a
temporary process, with graceful signal shutdown and no bounded-stop guarantee.

The source calls the reserved public address, so the destination needs no other
network arrangement than that route. This command supplies no proxy, tunnel or
network package transport. Do not change a signed address merely to make a
connection work: reserve the address the memoir will keep.

## Stop, prepare and carry the selected snapshot

Stop both source reader and processor through their actual process/service controls.
Remove restart demand where the service guide requires it. Wait for observed process
exit and verify the selected roles ceased. A requested stop, ownership-file absence
or a signed proof alone is not cessation. Preserve pending effects and settle
supported work before moving. Unsettled tasks, usage, holds or unknown artifacts
refuse. Do not clear them to make the move pass.

Prepare `/private/prepare.json` using the exact returned `reservation.successor`,
which includes the destination's opaque `placement` value:

```json
{"memoir":"m_REPLACE","generation":1,"operation":"move-workshop","successor":{"generation":2,"publicKey":{"kty":"EC","crv":"P-256","x":"REPLACE","y":"REPLACE"},"endpoint":"https://memoir.example/m/workshop/v1/commands","placement":"REPLACE_WITH_RETURNED_PLACEMENT"},"processesStopped":true}
```

```sh
node src/local-admin.ts unit-prepare /private/host-a/workshop /private/prepare.json > /private/package.json
```

`processesStopped:true` records the administrator's attestation; it does not measure
cessation. Preparation verifies fresh credential-free destination possession,
fences the source, then takes and signs a consistent selected snapshot. A refusal
after fencing leaves that source held. It never releases the fence on error.

The returned package has `directory` and `signed.document.files`. Carry exactly
that frozen directory's manifested files and the unchanged package JSON to a
new private snapshot directory at the destination. Use an independently selected,
authorized private filesystem transport. The package contains credentials and
private editor data; do not send it through an ordinary account or public store.
Keep relative file names and mode 0600, and private directories including any
`durable/` subdirectory. Do not copy live `unit.sqlite`, the whole source unit,
host catalog, placement key, source-only `processing-load.json` telemetry,
provider configuration, client state or old delivery directories. The signed manifest determines the portable inventory.

For a disposable same-machine exercise, an operator can make the selected copy
without changing the signed manifest:

```sh
node --input-type=module - /private/package.json /private/incoming-snapshot <<'JS'
import {readFileSync,mkdirSync,copyFileSync,chmodSync} from 'node:fs';
import {join,dirname} from 'node:path';
const [manifest,target]=process.argv.slice(2),pkg=JSON.parse(readFileSync(manifest,'utf8'));
mkdirSync(target,{mode:0o700});
for(const file of pkg.signed.document.files){
  const to=join(target,file.path);if(file.path.startsWith('durable/'))mkdirSync(dirname(to),{mode:0o700,recursive:true});
  copyFileSync(join(pkg.directory,file.path),to);chmodSync(to,0o600);
}
JS
node src/local-admin.ts unit-stage /private/host-b/workshop /private/package.json /private/incoming-snapshot
node src/local-admin.ts unit-verify /private/package.json
```

Only use the copy example with the exact package just produced by the selected
source; it is not an importer for untrusted arbitrary paths. `unit-stage` takes
the explicitly selected local snapshot path separately. It checks the existing
reservation, signatures, proof, complete file inventory and bytes before publishing
the received directory. It does not use the package's original source path for
copying. Staging remains nonserving. `unit-verify` obtains fresh proof of the
destination's staged commitment; its local `directory` field is not used by that proof.
The original permission proof records an earlier observation and grants no
indefinite authority to forward credentials.

## Activate and retire the old placement

Keep the destination's ordinary reader and processor stopped. Prepare an exact
activation request with the package's signed commitment:

```json
{"memoir":"m_REPLACE","operation":"move-workshop","commitment":"REPLACE_WITH_SIGNED_COMMITMENT","processesStopped":true}
```

```sh
node src/local-admin.ts unit-activate /private/host-b/workshop /private/activate.json > /private/activation.json
```

Activation rechecks fresh staged endpoint possession and installs the verified
working unit. The host commits its activation receipt and current head together.
The result contains `state`, `memoir`, `generation` and `receipt`. An exact completed
retry reports retained disposition without overwriting later writes or undoing
a later hold/move. The frozen incoming snapshot remains retained.

Stop the temporary responder and wait for its actual exit. Start the destination
reader with the reserved public address as its configured
[endpoint](remote-memory.md#serve-a-v04-candidate-unit), then route that address
to the reader instead of the responder. Verify a fresh ordinary client can read
the preserved memory through the public address and revoked access still refuses. Start separately approved processing only after its own admission.
Preserve both states after any destination writes.

Extract only the activation receipt for the source administrator:

```sh
node --input-type=module - /private/activation.json /private/activation-receipt.json <<'JS'
import {readFileSync,writeFileSync} from 'node:fs';
const [input,output]=process.argv.slice(2);
writeFileSync(output,JSON.stringify(JSON.parse(readFileSync(input,'utf8')).receipt),{flag:'wx',mode:0o600});
JS
node src/local-admin.ts unit-retire /private/host-a/workshop /private/activation-receipt.json
node src/local-admin.ts unit-movement-notice /private/host-b/workshop > /private/movement-notice.json
```

Retirement keeps the old copy fenced and held. It neither deletes the continuing
identity nor erases files, revokes current access or changes recipient prose.
The movement notice contains public lifecycle evidence, not snapshot data or
private keys. It carries the successor's first address, so recipients need no
separate address statement after a move. Preserve it for offline recipients and
future moves.

## Change an address within a generation

An address is where a placement answers, not part of its identity. Change it
without a move. The unit needs bound placement signing authority
([unit-bind](unit-setup.md#bind-initial-placement-signing-authority)). Prepare
`/private/address.json` with exactly `memoir`, `generation`, a `sequence` greater
than any earlier one for this placement, and the new `endpoint`, a command
address naming `/v1/commands`:

```json
{"memoir":"m_REPLACE","generation":1,"sequence":2,"endpoint":"https://memoir.example/m/workshop/v1/commands"}
```

```sh
node src/local-admin.ts unit-address /private/units/workshop /private/address.json > /private/address-notice.json
node src/local-admin.ts unit-address-notice /private/units/workshop
```

The placement key signs a statement binding the memoir, generation, opaque
placement, sequence and address. The host catalog retains only the newest
statement; `unit-address-notice` exports it again. A lower sequence refuses, and
the same sequence with a different address refuses as a reused operation; an
exact retry returns the retained statement. Held, fenced, retired or deleted
placements refuse. The command restarts nothing and changes no configuration.

Then restart the reader with the new address as its `delegated.endpoint` and move
the proxy route. Once the statement exists, the reader answers placement proofs
only while its configured endpoint equals the newest signed address, and possession
proofs only for its configured endpoint. The old address stops working for signed reading at
once, whether or not the proxy still routes it.
Give the statement to each recipient host, which accepts it with the key it pinned:

```sh
node src/local-admin.ts unit-reconcile /private/client/routes.sqlite /private/address-notices.json
```

`address-notices.json` is a JSON array holding the statement. Exact replay is
inert; an older sequence, a different address at the same sequence, another
placement, generation or key refuses. Configurations that name the route store
with `lifecycle` (an MCP client connection, or a reading configuration's `addresses`
entry) read the new address on their next load; the processor rereads
its file for each remote operation. Unexpired reading permission keeps working,
because it names the memoir, not the address.

`test/unit-address.test.ts` rehearses this with fictional units: a signed-reading
recipient keeps working after reconciling, while the old address, older or
conflicting statements, address-named passes and relays refuse.
`test/unit-movement-admin.slow.test.ts` moves a unit between two host roots to a
path-prefix address that an in-process proxy routes first to the responder, then
to the reader. Neither is installed or TLS evidence.

## Reconcile known recipients and deletion separately

On each configured recipient/client host, explicitly pin the independently
verified initial identity before accepting a chain. Its private route store stays
outside portable unit directories. The pin request contains exactly `memoir`,
`generation`, `publicKey` and opaque `placement`, never an address; select the actual
host-placement binding under administrator authority. A pin with an `endpoint`
refuses. It grants no reading rights.
Existing identities cannot be repinned to hide missing history. A pinned
generation-1 identity is usable once its signed address is reconciled
([address changes](#change-an-address-within-a-generation)); a moved one starts
at the address its movement notice carries.

```sh
node src/local-admin.ts unit-route-pin /private/client/routes.sqlite /private/initial-route.json
node src/local-admin.ts unit-recipient /private/client/routes.sqlite /private/recipient.json
node src/local-admin.ts unit-reconcile /private/client/routes.sqlite /private/notices.json
node src/local-admin.ts unit-route /private/client/routes.sqlite m_REPLACE
```

`recipient.json` contains exactly `source` and `recipient`, each a stable ordinary
memoir ID. `notices.json` is an ordered JSON array of unchanged movement, address
and deletion notices, up to 64 and 256 KiB. A client can retain the original route while offline, then reconcile
the complete chain. Exact replays add no transition. Wrong order, altered
signatures or conflicting history refuse. Route inspection returns the selected
active/terminal state, or JSON `null` for an unknown identity in an intact store.
Reload configured clients and use fresh contexts/tasks after route changes;
pending effects and unsent contributions do not migrate automatically.

Logical deletion is a separate owner-authorized decision, using
[unit-delete](unit-setup.md#end-an-already-bound-identity) at the current placement
after actual cessation and settlement. It keeps files held. Never delete the
identity merely to retire its old source copy. A retained terminal notice is
exportable from the source host catalog with a private selector containing exactly
`memoir` and its deleted placement's `generation`:

```sh
node src/local-admin.ts unit-deletion-notice /private/host-b /private/deleted-selector.json > /private/deletion-notice.json
node src/local-admin.ts unit-reconcile /private/client/routes.sqlite /private/notices-through-deletion.json
node src/local-admin.ts unit-deliver /private/recipient-unit /private/client/routes.sqlite
```

Reconciliation commits terminal routing and one concern per registered recipient
without waiting for its funding or reachability. `unit-deliver` opens only the
selected admitted recipient unit under cooperative maintenance ownership. It
delivers pending concerns through the existing durable editor-message receipts;
retry cannot create a second message after a lost acknowledgment. It starts no
editor or other inference and edits no pages or retained evidence. Stop the
recipient processor before this private delivery; ordinary reading remains separate.

After any failure or lost output, preserve exact requests, source/destination
directories, snapshots, host catalogs and route evidence. Effects may already
be committed. Investigate, then retry the same inputs. A changed key, endpoint,
unit directory or bound request is a new operation, not recovery. No command reconstructs
lost authority, releases holds, proves whole-host freshness or authorizes physical
disposal. Installed service, general restoration and approved migration/rollback
remain separate acceptance gates.
