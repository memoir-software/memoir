# Inspect a memoir in Obsidian

Use a readable export to browse your memoir's pages, earlier revisions and
supporting evidence outside Memoir. The command writes a new local folder of
Markdown files. It uses your ordinary private connection, including a remote
server connection; it needs no server administrator credential or model call.

The [hosted macOS menu](hosted-menu.md#read-the-memory-in-obsidian) has a separate
**Update memory** action for a folder containing only the selected memoir’s current pages. It
requests no historical or evidence bodies. Use the command below when you want
the complete authorized history and evidence package.

## Create the copy

Start with an admitted [native unit](unit-setup.md) or a working
[remote connection](remote-memory.md), a checkout with the exporter, and Node
24.4 or later in the Node 24 series. For remote use, the server must also run this
export-capable source, and any SSH tunnel must be running. Ask the administrator
for a compatible client checkout containing `src/readable-export.ts`, or
use the source checkout they identify for this installation. Your memory account
does not by itself grant access to the private source repository. Keep the connection
file private: a regular file with mode `600`, containing either the existing
local unit/credential pair or remote endpoint/credential pair. A local file contains
`{"unit":"/private/units/workshop","credential":"<private credential>"}`; a relative
unit path resolves beside that connection file. Obtain this private selection from
the administrator. The exporter verifies the descriptor, current host placement
and matching teaching before reading account-authorized evidence. Arbitrary
`database` paths and mixed local shapes are refused. Never put credentials in
the export command or its destination folder. Make it owner-only with:

```sh
chmod 600 "/absolute/path/to/connection.json"
```

If the server predates this feature, its administrator must deploy the same source
revision as your client and restart it. A working memory connection alone does not
prove that the server supports export.

Open a terminal in the checkout’s root directory, then run:

```sh
node src/readable-export.ts "/absolute/path/to/connection.json" "/absolute/path/to/new-export"
```

Replace both example paths with your own. The destination's parent directory
must already exist; the destination itself must not exist. Use a real absolute
path with no symlink ancestors or `..` components. On macOS, for example, use the
canonical `My Drive` path instead of a `gdrive` symlink. The exporter creates its
folder with mode `700` and its files with mode `600`: only your OS account can
read them. To find the accepted parent path, open a terminal in your desired
existing parent directory and run `pwd -P`; append a new folder name to that
printed path, keeping the command's quotes when a path contains spaces.

Without another argument, the command exports the memoir bound to your account.
To select another memoir your connection permits, append its stable memoir ID.
In your connected Claude session, ask it to call the Memoir `status` tool; its
`memoir` field identifies the default. Obtain another
intended memoir's ID from its administrator, rather than guessing from a name.
An unknown or inaccessible memoir receives the same refusal. Private editor
memory—the internal editor's private notes about caring for the memoir—is excluded
even when the account owner can inspect it through other interfaces.

Success prints counts and writes `Complete.json` last. That file records the
snapshot checksum and confirms all planned files were written. `Started.json`
alone, `Failed.txt`, or a failed command means the attempt is incomplete. Preserve
that folder for inspection. Read `Failed.txt` for the failed processing phase;
check the connection file/tunnel for setup failures, ask the administrator about
a refused or incompatible server, or check free disk space for writing failures.
Then choose a new destination. The exporter never merges into or overwrites an existing folder.
No failed export silently truncates a source accepted into the memoir or reports
success.

## Follow pages and their evidence

In Obsidian, choose **File → Open Vault → Open folder as vault**, select the
export folder, and open **Start**. Follow **Open the memoir index** to begin.
Use Obsidian's reading view to follow links normally. No plugins are required.
An ordinary Markdown editor can also read each file, though wiki-link navigation
requires editor support.

Current and historical copies have descriptive filenames with an identity suffix,
so repeated titles cannot redirect a link. Each page's **Included revision**
callout identifies the page across renames and the exact saved revision. Expand it
when comparing versions; the original machine records remain in `Snapshot.json`. Parent and required-context links at the foot
of the page provide its preparation. These copies grant no AI reading credit:
use Memoir's normal read/preparation tools when an AI works from live memory.

A footnote leads to its definition and then to the complete text supplied as a
source to Memoir.
**Sources** also lists every included capture. A source page displays the entire
text literally, including code and repeated passages; its linked `.txt` file
retains the exact UTF-8 text without display fences. External document URLs stay
external: their binaries are not downloaded into the package.

**Page history** lists that identity's revisions oldest first, with links to the
publication's explanation, selected sources and responsible scribe (Memoir's
internal writer), when a publication is retained for that revision. A retired
identity remains reachable; a newer page reusing its name stays separate.
Historical links select the page versions present when that version was saved, under
permissions in force when you export. An unavailable target has an explicit
unavailable route, without newly revealing its title or body.

Permitted connected pages and their preparation are included as navigation copies,
along with their cited sources. The originating memoir's directional connection
and the exporting account's access must both permit them. For example, exporting
a shared workshop memoir may include its authorized delivery-guidance memoir; it
cannot add your personal notes merely because your account can read them. Access belonging only
to the exporting account does not widen a shared memoir's links. A connected
page's complete work/history belongs in a separate export of its own memoir.

**Recorded scribe work** includes the selected memoir's ordinary report and
reviewer tasks, the requests assigned to them, and their recorded
events across sessions. Held scribe drafts remain inspectable without being sent
or published. Private editor tasks and memory, other accounts' unshared correspondence,
authentication records and host configuration are excluded. A request deliberately
assigned to a memoir's scribe and its supplied sources are part of that memoir's
evidence; the contributor's other conversations and held drafts are not. Once
accepted there, sources and recorded scribe work retain their whole content. Private
host failure diagnostics use the same safe view as normal task inspection;
recorded model output remains evidence, including failed outputs.

`Snapshot.json` preserves exact stored page bodies, complete source records,
revision order, retirement records, publication explanations/evidence and the included task
records/events. Markdown links are adapted for navigation; the snapshot preserves
the originals. Edits to this folder never update live Memoir. This is an inspection
copy, not an instance backup or a restore package; administrators use the separate
[backup and held-restore procedure](backup.md) for recovery.

Large exports need enough disk space on both the server and your computer.
The updated command writes sources and scribe events incrementally, including
all recorded scribe inputs and outputs. Remote use downloads the finished files
without loading the whole snapshot into client memory. The server first builds
an owner-only temporary package, then sends it; there can be a wait before the
first file arrives. Remote transfer uses gzip compression when supported by the
server; the saved files retain their full original bytes. Once transfer starts, 30 seconds without incoming data ends
the attempt. There is no total export-duration deadline or automatic retry. To cancel a
long wait or transfer, press Ctrl+C in its terminal; keep the incomplete folder.
The server cancels an unfinished capture when that connection closes.
Keep any incomplete destination and choose a new one after resolving the failure.
The administrator can also run the same account-authorized command locally and
arrange private delivery. Do not substitute an instance backup for this export.

## For administrators: deployment checks and limits

Account holders can stop here. This section supports installation and testing.

The command uses a fixed authenticated `readable-export` request on the ordinary
service. The connection-based `export` JSON method is retired. Use the streamed package
command for complete exports. It exposes no generic Engine dispatch. Inspection takes one SQLite
snapshot and creates no reading session, credit, message or model request.
Deploy matching client/server source and restart the service before testing it.
A local passing test does not update a hosted installation.

From the repository root, run the fictional checks without provider credentials:

```sh
npm run check
node --test test/current-pages.test.ts test/readable-export.test.ts test/native-history.test.ts test/backup.test.ts
```

The checks exercise local and authenticated loopback export, whole Unicode
sources, current/history/retired navigation, denied access, unchanged reading
credit, private record exclusion and refusal to overwrite/follow symlinks. The
historical-name-reuse fixture is scripted; it is not evidence of model editorial
quality. Actual hosted operation needs its own check after deployment.

Export explicitly visits all selected history, sources and scribe evidence.
One SQLite read snapshot covers authorization, navigation and incremental file
writing. Only after that snapshot closes does network transfer begin; a slow
client does not hold a database transaction open. Each file has a checked byte
count and SHA-256 digest. The client writes `Complete.json` only after receiving
the terminal receipt, end of response and matching `Snapshot.json` checksum.
A broken model-input reference, failed capture, interrupted transfer or bad
checksum leaves no completion marker. Temporary server packages are removed on
success, refusal and transfer failure; a process crash can leave an owner-only
`memoir-readable-*` or `memoir-snapshot-*` directory in its OS temporary directory.
Those are disposable inspection copies, not recovery evidence or live storage.

The response negotiates ordinary HTTP gzip, using the same file frames and
checksums as uncompressed transfer. The client accepts either form and checks
the gzip trailer as well as every file and the final receipt. Compression uses
bounded streams that slow file reads when the receiver falls behind. It adds
CPU work and can be slower on a fast local link. The
transfer measurements give the fictional
baseline, resource measurements, failure checks and reproduction commands.

This removes memory growth with the aggregate source/event bodies, rather than
shrinking their evidence. Memory still grows with the navigation graph, page
revisions, task/message/publication metadata and the largest individual source
or reconstructed model input. Historical navigation can repeat connected copies
at different revision boundaries. Remote capture runs in one short-lived worker with its own read-only SQLite
connection. It creates no schema, indexes or migrations. The main reader keeps
serving monitoring and page requests during capture. A second simultaneous
capture receives `export_busy`; it does not queue another package. The worker
exits before network transfer, and disconnecting during capture cancels it.
Local command capture runs synchronously in that command’s own process. Disk, CPU and I/O
follow the complete exported history. No periodic idle work, silent source-size
cap, new worker policy or teaching change is introduced. This change can be
installed in the reader and export client independently of an internal processor
update. Reader restarts preserve account sessions and reading state in SQLite.
AI hosts continue with the same
startup-issued context ID, although an in-flight call can fail. The
[restart contract](bridge-building.md#survive-a-server-restart) explains this
behavior. An interrupted export itself is not retried: keep its partial folder
and choose a new destination.
Internal sessions resume by themselves after a processor restart
([Pi Durable sessions](local-processing.md#pi-durable-sessions)).
Passing source checks do not establish a safe live restart or whole-product capacity.

The growing fictional [complete-export reproduction](../tools/readable-export-cost.ts)
contains cumulative legacy model requests, exact chain-backed requests and whole
sources. It compares the earlier accumulating API with the unchanged local
command and the authenticated remote command, with separate 128 MiB V8 heaps
for server and client. Its raw fictional databases/packages stay outside Git:

```sh
node tools/readable-export-cost.ts /absolute/private/new-complete-export-check
```

The runner records successful package checksums, counts, elapsed time, CPU and
peak resident memory, and preserves failed outputs. A V8 heap limit is not an OS
resident-memory limit. The fixture intentionally keeps its page graph small;
large revision graphs and single huge captures need separate measurements.
To hold individual inputs fixed while growing retained work, run the separate
`--records` variant. It keeps 101 pages, 197 revisions and 213 sources and grows
from 600 through 6,000 model events. Monitor/current-page probes run concurrently
with the remote export and retain their failures and maximum response latency:

```sh
node tools/readable-export-cost.ts --records /absolute/private/new-record-growth-check
```
Results from this reproduction establish the tested mechanism, not the precise
trigger of a past hosted crash or the state of an installed service.

The fictional [current-page cost comparison](../tools/current-pages-cost.ts)
reproduces the former menu path by building this complete package with fixed
current pages and growing retained sources, old page bodies and scribe events.
Run it from the repository root with a new absolute evidence directory:

```sh
node tools/current-pages-cost.ts /absolute/private/new-export-cost-check
```

To measure current graph growth separately, use another new directory:

```sh
node tools/current-pages-cost.ts --pages /absolute/private/new-current-graph-check
```

All three cost drivers create native units and reopen their descriptor-owned
databases. Their direct synthetic scale/history rows are measurement inputs,
not claimed scribe publications; configured providers and real connections are unused.
The local export branch uses the same unit/credential selection as the command.

Both commands retain fictional databases, package attempts where applicable,
child-process outputs and `Results.json`. The retained-evidence comparison uses
a 128 MiB V8 old-space limit. Current-graph
checks use 121, 1,210 and 12,100 pages of roughly 4 KiB each with mixed tree, door
and requirement links; the largest graph runs at both 128 and 512 MiB limits.
These are contained reproductions, not production heap settings or capacity
guarantees.
The new route avoids unrelated evidence materialization; current graph size and
cited-source metadata processing still matter. Source fixtures and local checks
do not establish the cause of a particular hosted crash or update a live service.

The [complete-export memory assessment](complete-export-memory.md) records the
retained failures, final measured 6,000-event package, responsive observation
checks and source-versus-installation limits.
