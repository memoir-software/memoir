# Import memory from v0.3

For a running independent installation, follow the
[operator and coding-agent transition guide](v03-operator-transition.md) for
source capture, service cutover and verification. This page specifies the input and importer.

The private one-way importers carry current ordinary memory, private editor
memory and exact sources into a native unit: one ordinary tree and its private
editor tree in one database. The SQLite profile can retain compatible history;
the account-capture profile retains only current pages and their cited sources.
Both follow the
[one-time transition policy](../manual/cutover.md#one-time-v03-to-v04-transition).
Old work records are omitted. Historical attribution supplies no current login,
funding or replay authority.

This is temporary transition machinery, separate from normal runtime. Retire it
when the authorized conversions and retention period are complete. A successful
fictional import does not authorize live migration or disposal of originals.

## Review a SQLite input

Use an isolated, consistently captured SQLite snapshot under the applicable
private-data authority. Never copy only the main file of an open WAL database.
The snapshot must be a regular private file with canonical paths, rollback
journaling and no journal sidecars. The importer checks the supported schema
and storage integrity; it cannot establish capture provenance or fence writers.

Record its SHA-256 after reviewing it. The importer checks that checksum before
and after preparation, holds one read transaction through installation, and binds
the snapshot checksum, mapping and destination teaching to the installation.
The older preflight classifier is a separate historical diagnostic, not an
import prerequisite. It may report obsolete workflow requirements that this
import deliberately does not adopt.

Prepare a private JSON mapping:

```json
{
  "format": "memoir-memory-import-1",
  "memoir": "m_0123456789abcdef0123456789abcdef",
  "reviewedBy": "Authorized operator",
  "reviewedAt": "2026-11-13T00:00:00.000Z",
  "rationale": "Preserve Workshop's ordinary and private editorial memory.",
  "history": {
    "mode": "current-state-only",
    "rationale": "Old canonical ancestry is incompatible. Omit prior revisions, retirements and retired-only knowledge; keep the unchanged original for those records."
  },
  "guidanceDisposition": "Useful current policy is mapped below; obsolete role instructions remain only in the original snapshot.",
  "companions": [
    {
      "page": "p_0123456789abcdef0123456789abcdef",
      "rules": {
        "thisPage": "Keep the index useful to both occasional and regular readers.",
        "everythingBelow": ""
      }
    }
  ],
  "owner": {
    "name": "Workshop owner",
    "endpoint": "https://memoir.example/v1/commands"
  }
}
```

Use actual selected identities. `guidanceDisposition` explains where useful old
policy was carried, or why it is obsolete. An empty companion list is acceptable
only with that review; it is no mechanical proof that old guidance had no value.
Companions may target retained active pages in either tree. Each uses the current
two-part rules, with normalized text and at most 4,000 rendered characters.
This mapping does not synthesize owner-message evidence for admission exclusions.

`history` is required. Choose `preserve` when old page history maps reliably;
every revision, retirement and historical canonical path must then validate.
Choose `current-state-only` for incompatible history and explain that decision
in `rationale`, including the loss of retired-only knowledge from the new unit.
An import never changes mode after a validation error. Both choices retain exact
current memory and sources; neither permits damaged current trees or audiences.

## What survives

Current ordinary and private editor pages retain their identities and exact
representations. Current parentage and canonical child links must agree, with
one active root and no cycles. Every cited source must exist in the
same audience. Missing source support or contradictory retained admission
records refuse import.

In `preserve` mode, retired pages, revisions and retirements keep their original text, sequence
and atomic edit grouping. Historical canonical ancestry and current-page agreement
with the final revision are checked. In `current-state-only` mode, prior revisions,
retirements and retired pages are omitted. Each active page gets a deterministic
imported baseline revision. All pages in its audience share that atomic boundary,
so child-first insertion still supplies complete historical preparation. This is
an observation of imported state, without a native publication or worker claim.

In the SQLite profile, all sources in the selected ordinary and private editor memories keep their
exact IDs, descriptions, content, timestamps and recorded
origins. Added `importedAttribution` preserves the historical submitter ID, its
recorded name when available, and a digest of the original source record.
An absent name is explicitly unknown. The submitter is not necessarily the
original author: authorship remains in the exact description and excerpt.
Source reads, passages and exports expose this distinction.

Old publication packets, snapshots, tasks, sessions, drafts, messages, receipts,
usage, credentials, budgets, grants, fixed teaching and retired guidance are
omitted. Page-history tools and readable exports identify omitted publication
and work details, and separately disclose prior page-history and retired-page
loss under a baseline. New native work keeps its normal history.
The private result records omission counts and a digest over omitted logical
records. Counts cover the whole supplied snapshot, including unrelated units;
they do not declare that other units' content is disposable.

The original snapshot and held backups remain protected. Pending input is not
sent, old tasks are not finished, and old administrative effects are not replayed.
Known operational holds and active restrictions on the selected memories refuse
import. External hold files are outside this snapshot's visibility.

## Import an account current-state capture

Use `convertAccountCurrentUnit(path, sha256, directory, operation, mapping, options)`
from `src/account-current-input.ts` when an authorized account supplies current
pages rather than a privileged SQLite snapshot. Keep this private JSON input
separate from the SQLite profile. Never manufacture an original database from it.
The mapping above must select `current-state-only` and explain the guidance
disposition. The same native installer, baseline, fresh teaching and retry rules apply.

`AccountCurrentInput` contains the complete account scope catalog, ordinary and
private editor `current-pages` payloads before and after source retrieval, the
exact public `source_read` fields for every current citation, capture interval
times, and reviewed foreign target metadata. Each scope's monotonic
`contentRevision` and canonical whole-payload digest must match across the
interval. Object-key order is ignored; array order and all fields count.
Page revisions, canonical parentage, exact source hashes and UTF-8 byte counts
are checked independently. Missing support and cross-audience citations refuse.

This captures a coherent current-page interval under source immutability. It
does not attest operational holds, grants or the full instance. Prior page
history, retired-only knowledge, old work and uncited sources are unavailable
and omitted; their counts are unknown. Hidden source actor, submitter and origin
fields remain explicitly unknown. The retained source digest identifies the
public capture, not a complete original record. Source content remains exact.
The full description keeps its public API presentation, which may replace old
internal IDs with handles. The raw description prefix supplied by current pages
is retained separately; the full raw description is unavailable. Never reverse
those handles to reconstruct hidden records. History and exports disclose
these limits without exposing the private mapping.

For example, Workshop retains an unchanged supplier excerpt cited by its current
room-planning page. An uncited earlier excerpt stays only in the original system.
If the account API hides who submitted the retained excerpt, import does not
invent that identity or recover it from another command's serialization.

Every external target must be an optional door matched by exact page ID to
reviewed authenticated target metadata. Existing foreign-door aliases preserve
the original binding and page bytes. No grants, reading bindings or credentials
are copied. Opening an unavailable target still refuses; an independent local
edit can retain the existing door. External canonical or required references
need another reviewed transition. No live access setup is implied.

Keep originals private and unchanged. Review the input checksum before calling
the API; it checks the regular private file and checksum again before installation.
The offline validators cannot prove who acquired a file. The authorized operator
must establish its account provenance and the actual capture order.

## Install separately from historical authority

The mapping explicitly selects a new owner. The native installer creates a new
credential and writes its private `connection.json`. Every old secret fails in
the new unit, including formerly active ones. The new memoir starts with zero
funds and only its native editor-to-ordinary internal grant. Additional readers,
connections and funding require current administrative setup.

The selected checkout's fixed teaching is installed fresh. Old teaching is not
restored or made a compatibility requirement. To inspect the target fingerprint:

```sh
node tools/legacy-unit-conversion.ts --teaching
```

Invoke the private command with the reviewed checksum:

```sh
node tools/legacy-unit-conversion.ts /private/snapshot.sqlite REVIEWED_SNAPSHOT_SHA256 /private/units/workshop import-operation /private/reviewed-mapping.json
```

The destination's private parent must exist. The command prints the connection
file path and safe status, never its secret. The API is
`convertLegacyUnit(snapshot, snapshotSha256, directory, operation, mapping, options)`;
close its returned engine when finished. A retry resumes the same installation
and preserves later edits, funding and revocation. Changed inputs refuse.

Choose one stable operation identifier, such as `import-operation`, for this
installation. After an interruption, repeat the same command with the same
snapshot, checksum, mapping, destination and fresh-teaching fingerprint. Those
inputs bind the request; retry never restores the initial corpus over later
native work. A validation refusal requires investigation of the stated problem,
not a new operation identifier or an automatic switch to a lossy mode. Preserve
any incomplete output until its state is understood.

`installed` means local placement completed. It does not fence the old source,
configure clients, start services, enroll providers or establish rollback.
The result therefore retains `conversionReady: false`.

## Limits and verification

Use exact released fictional rows and deliberate corruption cases. Check source
text and attribution, both audiences, the selected history mode, citation reads, exports,
backup and reopen, fresh credentials, zero funds and interrupted-install retry.
Verify native publication after import separately from preservation alone.

The SQLite profile currently requires local graph links to resolve in the retained
ordinary/editor trees or selected system teaching. Connected references and
links into omitted guidance need a separate reviewed transition; the account
profile supports the reviewed optional aliases described above. No old grant
is inferred or reference silently erased. Broad source-version coverage,
large-instance performance, behavioral quality and installed cutover acceptance
remain unproven.

An actual transition requires a separately authorized plan for useful guidance,
current access, pending input, source fencing and rollback. After new writes,
preserve both states; restoring an old snapshot alone would lose new knowledge.
