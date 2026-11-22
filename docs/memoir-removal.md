# Per-memoir removal: read-only assessment

The private owner-authenticated removal command is documented in the
[transfer guide](memoir-transfer.md#remove-the-old-local-copy-deliberately).
This page describes its reusable read-only assessment component,
`src/memoir-removal.ts`. Neither the assessment nor the command belongs to
ordinary, editor or worker dispatch.
[Evidence](../manual/evidence.md#removing-one-memoir) states the removal contract.

The assessment opens the current schema read-only, authenticates the selected
memoir's sole active owner credential directly, and reads one consistent snapshot.
It never constructs an Engine, opens a context, writes a receipt or changes access.
Its result explicitly says `assessment_only` and `removalSupported: false`.
Those fields describe the assessment alone. Zero counts neither authorize deletion
nor replace the private command's preview and state-bound confirmation.

It inventories all four memories, unfinished and unsettled tasks, unknown usage,
retained runner execution, protection, incidents, unsent boxes, pending and held
batches, queued launches, maintenance and dated reviews. These are observations
for the private command's preview, not automatic settlement or discard policies.
The usable-context count follows the existing authenticated outside-context
predicate. Old active session/account rows whose secrets were revoked do not
count. It does not observe sockets, device presence or all inherited readers.

Surviving reviews, publications and snapshot-list records establish retained
snapshot support. Lists and page blobs may have been first stored under the memoir
being assessed. Their origin does not make them exclusive to it. The assessment
validates the addressed evidence and reports the owned support that must survive.
Current raw incoming parent, requirement, door and child references are reported,
regardless of current grants. An existing valid alias can support an optional
edge after removal; the assessment creates no aliases and changes no pages.

The component's explicit unassessed list covers reader/processor exclusivity,
the complete record selector, state-bound confirmation, transfer currentness,
backup inventory, transactional erasure/checkpoint and manifest/restart configuration. Export status
is always unknown here: no package was supplied or verified. It scans no disks.
These responsibilities belong to the private command and its documented operator
procedure, within that guide's current limits. The assessment alone is not a
deletion recipe.

This infrequent requested assessment scans the selected unit and surviving pages
and review evidence. Work grows with retained history; it has no watcher or idle
work. SQLite may maintain its normal read-coordination sidecars. Scripted tests
prove source behavior with fictional data only, not real removal or installed
service shutdown.
