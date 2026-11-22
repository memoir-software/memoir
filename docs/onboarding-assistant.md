# Set up Memoir for this person

This brief is for the recipient's own AI. Read [Start here](start-here.md) first.
It defines the desired experience and the known limits. Use existing Memoir
interfaces and host guides; a local server or a custom menu is not a prerequisite.

## Establish the smallest setup

Identify the person's host, OS and existing Memoir configuration. Ask for the
intended host or installation scope only when unclear. Obtain the public endpoint,
expected connection names/roles and source revision; **never ask for the token
in chat**. If the administrator has not supplied access, finish the source-only
preparation and state exactly what is missing. Do not create or rotate accounts,
change grants, deploy, inspect server files or use someone else's credentials.

Use the Memoir MCP client for new AI connections, including single-server use. Follow only
the selected [connector](connect-chatgpt-claude.md) or
[native-host](direct-hosts.md) route. Review effective existing configuration
including inherited connectors before adding anything; do not add a second
Memoir connection for the same access. A memoir server has no MCP entry of its
own; an old direct URL needs an [explicit transition](client.md#existing-direct-connections).
Preserve unrelated settings and retire only conflicting Memoir
entries identified by the cutover guide.
Also look outside Memoir's entries: skills, `AGENTS.md` or `CLAUDE.md`, custom
instructions and host memory may name another store for what to remember, or
require approval before saving. Memoir teaches saving without asking, so
reconcile such rules with the person for Memoir-connected sessions rather than
leaving two memory policies active.
Use the host's normal trust and permission dialogs. Existing chats retain their
loaded configuration; test a new chat rather than assuming a written config is
active. Global changes and restarting other active sessions need the person's
agreement.

Use the host's native remote MCP configuration and private credential route.
This pack includes contracts and instructions, not a Claude installer or header
helper. Build any needed custom integration in a separate project only when
requested. Verify its actual native surface, including credential loading.

Compaction controls are optional direct-host features with their own acceptance
checks, not requirements for a first read/save.

## Verify the experience

Run the [recipient read/save checks](start-here.md#check-your-connection) in
the intended native host. The token stays in its secure entry/file route.
Record host/surface and version if available, source revision, expected and
observed memoir names, whole-page delivery, request ID/state, publication result,
and second-turn conversation reuse. Do not reproduce private contents in a
shared setup report. A normal memory save should contain something the person
intends to keep; use fictional accounts for disposable test data.

If ChatGPT is the chosen host, distinguish explicit invocation from an ordinary
prompt that never mentions Memoir. An explicit success does not prove automatic
use. Record actual approval prompts and any block, including whether the app
permission was **Ask** or **Allow all**. Check Work/phone separately if requested;
ordinary Chat success alone is not their acceptance. Do not weaken permission
settings to make a test look successful.

If a save is only accepted, inspect its request before retrying or claiming
publication. Report unavailable processing to the administrator with a safe
request ID and error, without collecting private server diagnostics. Keep a
short local setup note with what was installed, how to use/remove it and the
actual results; never include the token.

## Make an Obsidian copy

Build a small client outside the repository using the [current-page contract](custom-ui.md).
This requires a separately supplied backend account endpoint and credential:
the MCP client's login token does not authenticate a server's `/v1/commands`. If
that separate access was not supplied, leave this optional step pending rather
than reusing the MCP client login token or inspecting server configuration. Fetch the
`current_pages` operation from that endpoint, validate the
response and write page Markdown into a new private directory. Reject unsafe
filenames and verify the expected memoir and page count before offering it.

Keep private and shared copies in different folders. Preserve local edits and
the previous good copy; use a new staging folder for each refresh. In Obsidian,
choose **Open folder as vault**, then open `index.md`. Editing this inspection
copy does not change Memoir. Current-page copies omit history and evidence, and
local reading supplies no live AI preparation credit. Consider the destination's
audience before placing a copy in synced storage.

For complete history/evidence, use [readable-export.md](readable-export.md).
Prefer its streaming `readable-export.ts` command for large memories. The full command requires the
documented private individual connection file, compatible source/dependencies,
Node 24 and a new canonical destination with an existing parent. Reuse a
privately supplied connection file, not the combined token as a filename.
Require successful completion and `Complete.json`, then open `Start.md`.
Preserve partial output on failure and use a new destination after repair.

## Optional: build the person's menu

Only build this after the person requests it. Start from
[custom-ui.md](custom-ui.md); choose the interface that
fits their computer. The separately maintained personal macOS app is not a
core dependency or a portable installer supplied by this pack. These contextless
account observations and current-page exports require separately supplied backend
account access, as above; the MCP client login token alone does not provide that setup.

Keep a first version small:

- Explicit connection selection, with private/shared labels from actual startup.
- On-demand requests and processing health through `monitor`, without a
  `context` argument; human observation creates no AI reading session.
- A manual **Update Obsidian copy** action using `current_pages`. Stage a fresh
  copy, verify success, preserve local edits and the previous good copy before
  offering replacement. Do not silently delete, merge or overwrite a vault.
- No automatic retries of contribution calls.

Keep the token in a private OS credential store or owner-only file outside Git,
load it without logging it, and show safe errors. Stay idle when unused;
do not add collection, background inference or a polling service by default.
Use fictional data to verify UI/error handling before connecting it to the
person's account. This is a customization assignment, not authority to change
Memoir's API or the running server.
