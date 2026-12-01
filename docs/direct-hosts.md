# Configure a native MCP connection to Memoir

Use the [Memoir MCP client](client.md), even for one server: a
memoir server offers no MCP of its own. Here, native configuration means
configuring the AI host itself rather than inheriting a connector. Check
effective inherited and local entries first, and use one Memoir connection for
the same access. Users of an old direct entry follow the
[transition boundary](client.md#existing-direct-connections).

The Memoir MCP client supplies one HTTP MCP tool. Configure your host's native
remote MCP support with the endpoint and your own connection token. This
repository supplies contracts and building guidance; it does not distribute
host installers, header helpers, hooks, plugin packages or app implementations.
See [repository scope](repository-scope.md) before updating an existing setup.

## Configure the connection

Use the administrator's MCP client HTTPS URL ending in `/v1/mcp` and its matching
individual login token. Authenticate with
`Authorization: Bearer TOKEN`, keeping the token in the host's private credential
store or an owner-only file outside source control. Never put it in chat or logs.
Memoir needs no other header. OAuth hosts instead follow the [connector guide](connect-chatgpt-claude.md).

For example, a host supporting environment-backed bearer credentials can use
this illustrative connection shape, adapting names to its current native schema:

```json
{"url":"https://memoir.example/v1/mcp","bearer_token_env_var":"MEMOIR_TOKEN"}
```

A desktop app need not inherit terminal environment variables. Use its supported
private credential mechanism and verify the actual app, not just its CLI.
A custom header helper must bind credentials to the intended HTTPS origin and
endpoint, reject unsafe redirects and avoid logging its output. Review the host's
current documentation before implementing one. Historical helper behavior and
native probe results are preserved in the previous guide;
they do not establish compatibility for a new implementation.

Allow at least 120 seconds for a tool call, to accommodate the bounded
request wait. Configure enough tool-output headroom for whole page reads and
verify delivery of representative large pages. Preserve unrelated host settings,
review workspace trust through the host's normal dialogs, and test a
fresh chat after configuration changes.

Primary host references: [Claude MCP](https://code.claude.com/docs/en/mcp),
[Codex MCP](https://learn.chatgpt.com/docs/extend/mcp) and
[Claude environment controls](https://code.claude.com/docs/en/env-vars).
These are upstream configuration references, not bundled Memoir installers.

## Startup and helpers

The effective host instructions must tell each context to call Memoir startup
before dependent work. A useful instruction is:

> Call the connected Memoir tool with `{"command":"startup"}`. Use only the
> context ID it returns in every later call. Each fresh helper starts
> independently; after compaction, never reuse the ID: call startup again and
> read needed memory afresh.

Use the actual connected tool name. After a connector cutover, check the startup
instruction loaded by the host or project for a retired tool name and verify
startup in a fresh context. A helper or subagent calls startup itself
and never receives the parent's context ID.

Host instructions, skills and host memory carry only this startup instruction.
Never copy Memoir's commands, workflows or teaching into them: startup delivers
the current teaching, so a release's change reaches every host without editing it.
Reconcile any existing rule there that sets a competing memory policy, as the
[setup brief](onboarding-assistant.md#establish-the-smallest-setup) describes.

Disable native compaction where supported. A prompt is not a compaction control.
If the host cannot prevent it, call startup again afterward for a new context ID.

## First check and ordinary use

In a fresh chat, ask the AI to use Memoir, name the expected memoirs and read a
relevant page in full. Check the audience before saving. On a fictional account,
check a sourced send and its batch receipt; accepted does not mean published.
Inspect `unsent` and `sent` after a lost response before repeating it.
Check that the second turn reuses its context ID while the original preparation
remains available. Backend restarts preserve server-side contexts and protected
response recovery. A configured MCP client also retains its mappings and pending
delivery across restart; the intact AI keeps its context ID. Follow [client recovery](client.md) after an interrupted call.

Check that a helper receives its own startup ID. A scripted CLI success does not
verify model judgment or desktop use.
For observation and Obsidian copies, follow [Build your own UI](custom-ui.md).

To remove a connection, remove only its native host configuration and associated
instructions after reviewing the effective configuration. Do not remove private
credential files still used by other integrations. Existing sessions keep what
they loaded. Retired clients have a separate cutover guide.

## Restrict access for an integration

Use a [server-issued scoped connection](connection-scope.md) for a restricted
integration. On a hosted MCP client, configure its bundle with appropriately scoped backend
credentials; startup selections do not enforce an access limit. Broader credentials must stay outside the integration's bundle
and configuration; MCP client setup does not create or narrow backend permissions.

## Native host configuration details

These are instructions and illustrative configuration, not an integration package.
Recheck the installed host's schema before applying them. Upstream MCP and hook
references were checked October 18, 2026; the native observations below remain
versioned evidence, not a new execution test.

### Claude Code

For a terminal session that already has `MEMOIR_TOKEN` set privately, a native
MCP configuration can contain:

```json
{"mcpServers":{"memoir":{"type":"http","url":"https://memoir.example/v1/mcp",
 "headers":{"Authorization":"Bearer ${MEMOIR_TOKEN}"}}}}
```

Claude requires an explicit HTTP type. Use `.mcp.json` for project scope or the
host's user-scope MCP configuration for all sessions. A project/local
`headersHelper` runs only after that exact folder is trusted; parent-folder
trust and headless execution do not replace this check. Until then only static
headers are sent. Check for a same-name local-scope entry shadowing project/user
configuration. Respect
`CLAUDE_CONFIG_DIR` when locating user settings. Credential scrubbing can alter helper environment values;
use a private credential file/store. See [Claude MCP configuration](https://code.claude.com/docs/en/mcp).

Earlier Memoir native checks used `--mcp-config` and `--strict-mcp-config` to
isolate a single configuration from inherited servers. Strict mode also excludes
unrelated MCP servers for that invocation; omit it for ordinary multi-server use
after resolving collisions. They used `DISABLE_COMPACT=1`,
`DISABLE_AUTO_COMPACT=1` and `MCP_TOOL_TIMEOUT=120000` for compaction prevention
and the 120-second wait. Confirm these controls against the installed version
and [environment reference](https://code.claude.com/docs/en/env-vars).

A custom agent in `.claude/agents/` that uses Memoir needs the startup
instruction; never give it the parent's context ID. The
[native custom-agent reference](https://code.claude.com/docs/en/sub-agents)
owns the current file schema.

Where personal/project skills should be replaced by learned Memoir guidance,
limit that choice to Memoir-connected sessions. Preserve the skill files and
leave official/plugin skills enabled. Earlier Claude 2.1.302 scripted probes
used scoped `skillOverrides` settings to suppress personal/project skills while
retaining plugin skills. Every-session configuration cannot enumerate unknown
future project skills. Synced claude.ai skills were not exercised. This is
versioned implementation evidence, not a universal host control or permission
to disable skills outside the requested setup.

### Codex

An illustrative project `.codex/config.toml`, with the token already supplied
privately to the launching host, is:

```toml
tool_output_token_limit = 20000
[features]
multi_agent = true
[mcp_servers.memoir]
url = "https://memoir.example/v1/mcp"
bearer_token_env_var = "MEMOIR_TOKEN"
required = true
tool_timeout_sec = 120
```

Local Codex app, CLI and IDE use the user `~/.codex/config.toml` or a trusted
project `.codex/config.toml`. Merge existing tables rather than duplicating them. Remove an inherited local
`command` entry with the same server name: earlier native checks found disabling
it insufficient because settings were merged. Review project trust. The output
limit is tool-delivery headroom, not a context ceiling or compaction control.
CLI 0.144.3 rejected a newer per-tool output field; use the installed schema.

For a host supporting `http_headers_helper`, a separately built local command
may return header JSON from a private credential store. Explicit bearer/OAuth
credentials take precedence; remove competing authentication settings deliberately.
This helper mechanism supports local HTTP connections, not remote execution.
Headers are cached per connection. A same-origin POST authentication failure
can refresh once and retry only if the headers changed; do not build blind
contribution retries around this.
See the [current configuration reference](https://learn.chatgpt.com/docs/config-file/config-reference).
Never inspect a real helper's stdout in AI logs. Use an owned regular private
file, mode 0600 on Unix, refuse symlinks and endpoint mismatch, quote paths
including spaces/apostrophes, and bind the token to the intended endpoint.
Native CLI 0.162.0-alpha.17.2 accepted the historical helper and sent fictional
headers under strict validation; this did not verify resident desktop chats.

Place the startup instruction in the effective project `AGENTS.md`; check
whether `AGENTS.override.md` shadows it. Preserve unrelated instructions. For hosts exposing a trusted PreCompact hook, the earlier native checks
used a `continue:false` veto to stop before summarization. Configure/review it
through the host's hook interface, using the [upstream hook reference](https://learn.chatgpt.com/docs/hooks#precompact).
Raising an auto-compaction threshold alone does not disable compaction. A blocked
turn needs a fresh chat. A file written
on disk is not evidence that the hook was trusted or executed.

## Header-helper redaction finding

An earlier issue and pull request report a Claude Code 2.1.302
Desktop Code-tab integration failure. The desktop environment supplied
`CLAUDE_CODE_SDK_HAS_HOST_AUTH_REFRESH=1`; credential scrubbing replaced the
`1` inside the helper's server URL, producing `/vREDACTED/mcp`. Strict endpoint
comparison rejected the helper, and Claude cached the server as needing auth,
affecting later folders. This is a host-helper finding, not a Memoir Mac app bug.

For a separately built helper, prefer exact endpoint matching. If accommodating
this observed redaction, first require an intact, identical origin. Match the
entire remaining URL to the configured endpoint, with each literal `REDACTED`
standing only for nonempty text; escape every other literal character. Reject a
redacted host, changed origin, changed fixed path, extra segments or unmatched
suffix. Never treat redaction as permission to send credentials to another host.
Keep credentials out of URLs; a redacted query must not become a generic origin-only
allow rule. Check both exact matches and adversarial mismatches with fictional
secrets before enabling the exception.

The contributor reported nine focused tests and a successful headless session
inheriting the desktop variable, after the same setup failed before the change.
A fresh resident desktop session after the change was still unverified. Host
redaction may change again, so this narrow compatibility rule may safely refuse
future forms. Inspect the host's auth cache only under the person's local-change
authority; clearing a stale entry does not repair an unfixed helper.

## Native acceptance evidence and reproduction design

October 16–17 scripted native checks used fictional accounts, clean temporary
homes, a local responder, temporary TLS roots and OS network containment. They
observed full delivery of an 8,025-character page and direct save receipts in
Claude Code 2.1.301, Codex CLI 0.144.3 and desktop-bundled CLI 0.162.0-alpha.17.2.
Claude 2.1.302 later exercised folder and every-session setup,
including paths containing spaces, existing project instructions, permissions,
hooks and uninstall preservation. None established real-model judgment or
resident desktop acceptance.

Recreate those properties in your own implementation's tests. Keep transport,
whole-output delivery, lifecycle and semantic acceptance separate. An
authenticated connection alone cannot prove a usable workflow. Preserve failures and verify the
intended GUI independently before claiming its support.
