# Human account clients

For a maintained explorer, use [Atlas](../clients/atlas/README.md). An independently developed menu can use the same account operations described in [Custom UIs](custom-ui.md).

## The menu on the command surface

The menu signs in to each server separately with that account's existing
credential and calls `POST /v1/commands` directly, over the server's public
HTTPS address, such as `https://memoir.example/m/personal/v1/commands`. It
needs no SSH tunnel and no Node subprocess. User tasks and their Close action
are retired.

- Sign-in: `{"operation":"contract"}` checks the credential and returns the
  memoir's identity and contract.
- Observation: the `command` operation with the account command
  `{"command":"monitor","arguments":{view, id?, before?, event?, offset?, ids:true}}`, no
  context ID. With `ids: true` the result's text is the `memoir-monitor-1`
  JSON; without it, the menu would receive names and
  short handles as an AI does. `inbox`, `held`, `message_read` and `message_done` take
  `ids: true` too.
- Inbox: `{"command":"inbox"}` lists the account's editor topics and unsent
  batches. `message_read` with `{message: id}` opens a preview's complete
  addressed `content`, leaving it unprocessed until `message_done`. The
  sending task ID is not a message-reading route. The open `monitor` view carries the same `inbox` in place of the
  former owner-only `editorAttention`. The menu shows a held batch's items
  and offers **Send** (`held` with `send`) and **Discard** (`held` with `discard`), the
  person's own decision. An owner can set the default idle time for automatic sending with `idle_time({minutes})`;
  any account can choose its own with `scope: "account"`.
- Obsidian **Update memory** uses the `current_pages` operation, and a
  complete export the `readable_export` operation, under the same credential.

The server's former `/v1/memory` route, with its deprecated `monitor` method,
and the `monitor-command.ts` and `current-pages-command.ts` wrappers were
removed; one follow-up remains until
the installed menu runs against a server with this change.

## Read the memory in Obsidian

The separate personal app owns its folder selection and rendering instructions.
Core supplies the `current_pages` operation below; full evidence exports remain separate.

## Development checks and observation contract

Set `MEMOIR_MENU_HOME` to an isolated preferences directory and use a fictional
remote account for tests. No default personal instance or credential is assumed.

The stateless authenticated `monitor` account command supplies `open`, `done`,
`request`, `task`, `events` and chunked `event` observations. It creates no AI
session or reading credit and performs no processing operation. The memoir owner can read each submitted report in that memoir, including reports from internal workers. Other accounts see their own submitted reports. The report detail includes its wording, item outcomes, published destinations and reply. The work timeline shows recorded actions and timestamps. Source submissions, worker drafts, raw model inputs, provider diagnostics and private editor work keep their separate audiences. Held or unsent items are available through their own account operations.
A summary's `sentAt` gives the recorded submission time, or `null` if absent.
The task's `created` time marks assignment. A `session_started` event shows
when a worker session began. Several sessions may handle the same request.
The submitted report timeline exposes only action names, times and sequence numbers.
Every request summary carries `submitter: {name, you}`: the submitting account
record's name, `A Memoir scribe` or `Memoir's editor` for internal workers'
reports, or `Unknown member` when that record is missing, and whether it is the
observing account. Request lists use the existing account/state index and bounded
pages. Finished requests sort by `answeredAt` (the retained reply time), then by
record order for ties; undated cancelled drafts follow dated replies. The numeric
`next` cursor identifies the last request in that ordering: pass it as `before`
to continue, without interpreting it as a timestamp or comparing it yourself.
A request answered after the first page appears on a fresh first-page read.
The worker's activity list distinguishes **Requested completion**, a recorded
`task_finish` tool attempt, from **Finished**, the engine's committed completion
event. A refused attempt leaves the task unfinished; a reply can precede the
scribe's own final saving and completion. The task card follows recorded task
state, rather than inferring completion from a tool name.

Ordinary request and worker summaries do not load retained event bodies; exports
are explicitly separate operations. Finished sorting visits the memoir's answered
requests and the account's own withdrawn drafts through the memoir/state index,
so its cost grows with the memoir's contribution history. It adds
no timer, migration or hidden-window polling; only one Finished read per selected
connection can be in flight. Changing connections discards late responses from
the previous selection. There is no automatic provider call.

For an owner account, `open` and `done` also carry `storage`, the total-storage
alert that stands in for retention ([evidence](../manual/evidence.md)):

```json
{
  "storage": {
    "state": "ok",
    "reasons": [],
    "thresholds": {"databaseBytes": 10000000000, "diskUsedFraction": 0.7},
    "database": {"bytes": 1400000000},
    "backups": {"bytes": 4200000000, "files": 3},
    "disk": {"totalBytes": 77000000000, "freeBytes": 45000000000, "usedFraction": 0.416},
    "content": {"raw": {"texts": 63866, "bytes": 472000000, "storedBytes": 472000000}}
  }
}
```

`state` is `warning` when `reasons` names `database_large` (the database and its
WAL above `databaseBytes`) or `disk_full` (the instance volume's used fraction
above `diskUsedFraction`, reckoned as `df` does); otherwise `ok`. `backups` counts
the `.sqlite` copies in the instance's `backups` directory, and is `null` when
that directory is absent; `database` or `disk` is `null` when it cannot be read.
`content` sizes the [content store](local-update.md#storage-version-3-the-content-store)
per codec (`raw`, `zstd`, `packed`): texts, their bytes and the bytes stored,
from its small codec index. `zstd` and `packed` hold the history of tasks ended
more than 14 days ago ([compression](local-update.md#compress-rarely-read-history)).
`contentMaintenance` is the last daily pass: when it ran (`at`), its `cutoff`,
and `sweep`, `done` or `deferred`; a deferred sweep, held off by the services'
writes, also names `deferredSince` until a later pass completes one. A reader without its instance directory reports `{"state": "unobserved"}`. The
reader measures only when asked, with a stat of each known file and one
filesystem query: no directory walk, timer or stored figure. Members receive no
`storage`. The separate menu owns any visible warning.

The `current_pages` operation returns `memoir-current-pages-1` through
one SQLite read snapshot, without creating a reading session. The menu sends
`{"operation":"current_pages","memoir":ID}`; **Update memory** omits `memoir`
to receive each account's own memoir.
The response contains exact active pages of the selected memoir and their
revisions, the captured `contentRevision`, authorized connected-memoir labels,
and cited source-description previews. It excludes retired bodies and all evidence
bodies. Clients must use a verified compatible runtime;
the menu does not fall back to a complete export when this method is unavailable.

The menu follows the engine's bounded literal-code scanner and preserves previously
recorded link positions. Indented code and code fences nested in lists or quotes
fall outside that scanner, so wiki-looking text there can be treated as links.

Work follows current pages, their links and cited source metadata. Unrelated
retained history, sources and events are not materialized. Current pages are still
collected and serialized together; very large current graphs can exceed memory
or the 30-second response deadline. SQLite may parse a cited source or linked-page
record to
extract its display metadata, so a very large referenced record retains a
storage processing cost. Source descriptions are previews of at most 221
characters; the menu renders them in one short line. Authorized retired
destinations retain their labels, without copying their retired text. The separate
full export still visits all authorized evidence.

If a size-related update fails while the connection otherwise works, preserve the
local copy and ask the administrator to inspect the reading service and current
graph size before another attempt. A complete evidence export is larger and may
also exceed those resources.

The account-monitor, current-pages and readable-export tests exercise the command
boundary and audience, including concurrent publication/revocation, unchanged
reading credit and retained complete evidence. `test_hosted.py` covers escaped views, command failures,
unchanged good exports and protection of edited files. A passing fixture does not
prove a running service has been updated or an owner’s connection configured.
