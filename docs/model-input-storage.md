# Inspect exact model inputs

New internal worker requests written by the updated runner retain each message
once along an immutable chain inside the same SQLite records store. The request keeps its call, model,
provider and thinking level; its physical `messagesRef` identifies the ordered
input. For example, two successive requests share their unchanged prefix while
both occurrences of a genuinely repeated message keep their own positions.
This changes future writes only. Older full-array requests remain readable.
Since storage version 3 a node holds its message as a JSON value; its long
strings are kept once in the [content store](local-update.md#storage-version-3-the-content-store),
shared with the `tool_result` and `model_message` events that carried the same
text. A node's address is still the digest of the message's exact JSON text.

Use the authorized [task history and inspection tools](history.md#follow-the-records),
[account monitor](hosted-menu.md#development-checks-and-observation-contract) or
[readable export](readable-export.md) routes to inspect the complete logical
`messages` array. [Private recovery event inspection](recovery-inspection.md)
uses the same reconstruction while preserving private diagnostics. Existing
permission checks run first. A reference grants no access to another task,
session or private editor memory. Missing, altered or foreign chain records
cause an integrity refusal; a reference alone is never complete evidence.
The task-history overview's `storedCharacters` counts physical event JSON,
which is now smaller than the reconstructed input.

A [complete instance backup](backup.md) preserves the physical nodes and request
references without duplicating every prefix. Backup creation and held restore
check message hashes, task/session ownership, ordering and request references
without expanding all logical inputs. Archive inspection alone validates the container; it does
not establish a usable restored instance. Normal authorized export still
expands full work and can be large. This storage change neither
migrates old evidence nor establishes whole-product scaling capacity.

Deploy compatible readers, writers and recovery tools together before enabling
new writes. Older binaries do not reconstruct these references even though the
SQLite schema is unchanged. After a compact request is written, blindly rolling
back to an older reader or processor is unsupported. Preserve the complete
backup and use a reviewed compatible release for recovery. Source tests cover
mixed records, backup and held restore; they do not establish an installed
upgrade, an older binary's compatibility or a live downgrade procedure.

Hashes detect altered nodes and broken chains. Scope checks refuse another
task's or session's nodes. These checks do not authenticate an administrator's
arbitrary rewrite of event JSON to another internally valid input, just as
legacy full-array events have no protection against arbitrary database edits.
