# Restore an exact held unit snapshot

This private candidate command supports one deliberately narrow recovery: capture
a healthy unit with closed work after holding it, then reinstall that exact state at the
same host, canonical directory and generation. The independently surviving current
host catalog must remain intact. It supports a controlled recovery rehearsal or
planned file repair while the unit stays stopped. It cannot admit an arbitrary
older backup or reconstruct lost placement authority.

Use the matching reviewed checkout, pinned dependencies and Node 24.4 or later in
series 24. Filesystem administration authority is required. An ordinary memoir
credential grants none. Stop every reader, processor and other writer first;
`processesStopped` is an administrator attestation, not measured cessation.
Existing cooperative ownership supplies another exclusion. It does not stop
services or prove that an unsupported process has stopped.

## Capture after the hold

Prepare a private regular JSON request outside the unit and source repository:

```json
{
  "memoir": "m_00000000000000000000000000000000",
  "generation": 1,
  "operation": "workshop-exact-repair",
  "processesStopped": true,
  "destination": "/private/recovery/workshop-exact-repair"
}
```

Replace the identity and generation with the selected unit's actual values. The
destination must be new, beneath an existing private parent, and outside the unit.
Keep the request, output and credentials outside Git, Drive and shared folders.
Paths may not traverse symlinks.

```sh
node src/unit-restore.ts prepare /private/units/workshop /private/requests/workshop-prepare.json
```

Preparation verifies the complete committed descriptor and current host placement,
then commits an exact restore hold before taking the SQLite snapshot. Supported
already-open unit handles refuse further writes while that hold remains.
The command checks a disposable copy against this code's executable schema and
content rules. Embedded placement must be active and match the selected unit.
Database holds, active incidents or freezes, active work and unknown usage
refuse. Tasks must be terminal, with one narrow exception: an ordinary memory or
report task may be pending after a deliberate handoff. Every session of that task
must be handed off, with its matching native durable runner pending and owner
released, known identity-bound usage, no active session or reservation, and exact
retained account, handoff and same-task draft ownership. Unstarted tasks and
API-only handoffs without that runner evidence remain unsupported. Movement
still requires terminal tasks.

This preserves the assignment, handoff, unpublished drafts and permanent work
evidence. When processing is separately authorized to continue, the same task
starts a fresh session, acquires current reading and edit preparation, and checks
retained drafts and sources. Old context, reading credit and ordinary publication
review tokens do not transfer. No task is finished to make capture succeed.

The unit's current `durable/` directory must be absent or empty;
recovering its retained conversation families is unsupported. Inert files in
historical snapshot directories remain byte-bound with the other artifacts.
The command never follows a historical runtime path or discards a conversation.

The host commitment binds the request, full descriptor, exact hold and placement,
snapshot digest, and the other unit files' names, types, modes and bytes. The
retained `snapshot.sqlite` is never SQLite-opened by later validation. Other unit
files stay in place and must remain unchanged. The catalog contains the binding,
not page content or credentials. No sibling content database is needed.

Success returns `state: "held"` and an opaque `commitment`. It starts no service
or AI work. Preserve the entire destination, including incomplete output. A
failure after the hold may leave the unit held; failure does not establish that
capture had no effects. An uncommitted interrupted capture cannot be recaptured
automatically. Inspect its exact request, catalog and output before any recovery.
An exact retry after capture commitment observes that same snapshot.

## Install only the committed state

After the authorized repair or rehearsal, make a second private request containing
the same five fields plus the exact returned `commitment`. Keep all writers
stopped and preserve the original host catalog throughout:

```sh
node src/unit-restore.ts restore /private/units/workshop /private/requests/workshop-restore.json
```

The command refuses changed inputs, metadata or other files. It retains checked
private copies of the current database and every present WAL, SHM and journal
before replacement. Displaced originals remain separately retained. It installs
a verified working copy of the bound snapshot, rechecks the current placement and
installed bytes, then releases only the exact restore hold in a final catalog
transaction. Released-hold evidence remains with its completion receipt.

An interrupted installation resumes only mechanically recognized file states or
refuses while held. Never delete partial output or manufacture a receipt to make
a retry proceed. After completion, an exact retry observes the receipt and current
disposition without reinstalling the snapshot over later writes or releasing a
later hold. Changed requests still refuse. This first implementation permits one
bound restore operation per placement generation.

The command changes no service, provider, client or account configuration and
starts no work. Confirm normal admission and the intended account journey through
the separately approved operating procedure before serving. Keep both the
snapshot and damaged/current evidence under their existing retention rules.

## Remaining boundaries

An authentic old catalog and unit cannot prove that no later move occurred.
Independent current catalog survival is a precondition, not automatic detection
of whole-host rollback. Missing metadata, catalog loss, arbitrary older backups,
postbackup writes or revoked access, outside effects and runtime-file recovery
need their own reviewed recovery scope. The legacy-transition preservation
exception grants no ordinary v0.4 data-loss waiver.

Fictional source checks establish only the cases they exercise. Installed service
recovery, abrupt OS/power loss, general backup scheduling, catalog disaster
recovery and rollback after new writes remain separate acceptance gates.
