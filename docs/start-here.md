# Start using hosted Memoir

Memoir keeps useful knowledge as connected pages that your AI can read and
contribute to. You can use the same memory from different supported AI hosts,
and browse a local copy in Obsidian. Your own AI can do the local setup; the
Memoir administrator supplies your access separately.

## Give this pack to your AI

Give your AI this page and [the setup brief](onboarding-assistant.md), with the
linked guides and examples from the same source revision. If it has repository
access, it can read them there. Otherwise ask the administrator for the pack
described below. Then send:

> Set up my access to hosted Memoir using this pack. First read start-here.md
> and onboarding-assistant.md. Use my existing AI host if supported, preserve
> unrelated settings, and guide me through token entry without putting the
> token in this chat. Complete the connection and read/save checks. I would
> also like an Obsidian copy of my current pages. Tell me which steps actually
> worked and which need my interaction or the administrator. A custom menu is
> optional; discuss its useful controls after basic access works.

Your AI should ask only for choices it cannot learn from your setup. You will
still enter the token, approve the host's connection/trust dialogs, and choose
what information to save. Nobody needs a screen-sharing session just to follow
these files.

## What you need

- A supported AI host and your normal sign-in to that host.
- The HTTPS MCP URL and your own Memoir connection token, supplied privately
  by the administrator. New hosted connections use the **Memoir MCP client**, including
  when their memoirs are all on one server. An example MCP client URL is
  `https://memoir.example/v1/mcp`; use the matching individual login token.
- The names of the memoirs you should see, and your permission in each. Your administrator can confirm the expected account and which shared memoirs you can read.

Keep the token out of chat, screenshots, source control and shared files.
For ChatGPT or Claude.ai, enter it only on the Memoir login page opened by the
connector. Local host setup has its own private token-entry route below.
If access is missing, ask the administrator to supply it; a source checkout
does not create an account or authorize changing the server.

A memoir server offers no MCP entry of its own (#1212). The legacy
`https://legacy.example/v1/mcp` connection belongs to the old v0.3 release; do
not give it to new users or add it alongside the MCP client. See the
[transition boundary](client.md#existing-direct-connections).

## Choose where to start

| Your host | Setup route | What has and has not been observed |
|---|---|---|
| ChatGPT ordinary Chat, then Work or phone | [ChatGPT connector](connect-chatgpt-claude.md#chatgpt-chats-first-then-work) | A real Chat connected, read and saved. Work and phone acceptance remain to be checked on your account. A later Chat test did not invoke Memoir automatically; explicitly ask it to use Memoir or select it with `@`. |
| Claude.ai or its Desktop/phone app | [Claude connector](connect-chatgpt-claude.md#claudeai-claude-desktop-and-the-claude-phone-app) | OAuth is implemented and tested with scripted clients; native Claude.ai use remains unverified. |
| Claude Code CLI or Desktop Code tab | Existing inherited connector, or [native MCP client connection](direct-hosts.md) | Check effective configuration first; avoid a second connection for the same access. Prior CLI checks used scripted responses; desktop acceptance remains separate. |
| Codex CLI or desktop | [Native MCP client setup](direct-hosts.md) | Native CLI transport and task checks passed with fictional data and scripted responses. Resident desktop settings, hooks and chat behavior need separate acceptance. |

These are bounded recorded checks, not promises about every host version.
Use the linked guides for current instructions and limitations. No local Memoir
server, SSH account or source build is needed for basic hosted memory access.
Separately built hooks and export tools have their own requirements.

## Check your connection

In a **fresh chat in the host you intend to use**, ask:

> Use the connected Memoir tool. Tell me which memoirs are ready and read one
> relevant page in full. Explain which is private and which is shared.

Compare the names with those supplied by the administrator. Then choose a
small, true fact you actually want retained and its audience:

> Save this in my [chosen memoir]: [fact]. The source is this statement from
> me today. Find a suitable reference page. Give me the request receipt, then
> check its result and read the resulting page when integration finishes.

The contributor chooses the memoir; the scribe chooses page placement.
`accepted_not_integrated` means queued, not yet written into a page. If processing
is waiting or needs attention, keep the request ID and report that state.
After an interrupted send, inspect `unsent` and `sent` before sending
again. Ask a second question in the same chat and check that it reuses its
context ID while its starting pages remain available.

Private and shared are separate audiences. Access to both does not authorize
copying personal information into shared memory. The complete sources supplied
to shared requests become available to shared readers. Server administration
is separate from memoir ownership; this trusted trial does not promise privacy
from the server administrator.

ChatGPT/Claude.ai connectors have no saving or context hooks and no Memoir task
legs. Their teaching asks for direct saving, but automatic invocation, reliable
spontaneous saving and detection of compaction are not guaranteed. Ask explicitly
when a memory matters; after context loss, use fresh startup or a new chat.
Host approval prompts remain under the host's control. ChatGPT's warning under
**Ask** still needs a native recheck; changing tool text did not establish its
absence. These limits need not prevent a deliberate read/save trial.

## Read in Obsidian; add a menu if useful

Ask your AI to follow [the Obsidian steps](onboarding-assistant.md#make-an-obsidian-copy)
to make a private local folder of current pages. Open it as an Obsidian vault;
no Obsidian plugin is required. It is an inspection copy: editing it does not
change Memoir. A complete history/evidence export is a separate, larger option.

If you want a menu or dashboard, your AI can build one around the existing
[custom UI interface](custom-ui.md). Useful first
controls are current requests/tasks, processing health, and **Update Obsidian
copy**. The old personal macOS menu is maintained separately; installing or
copying it is not part of basic onboarding. These human-observation/export tools
need separately supplied backend account access; the MCP client login token alone
does not authenticate the backend's export route. They need no model call.

## Pack for the person supplying access

Send this source-only pack, preserving relative paths, from one revision:

A clean source archive of the whole tracked repository is the easiest way to
keep every reference available. For a smaller pack, include:

- Root `README.md`, `AGENTS.md`, `DECISIONS.md` and `manual/` (the Manual),
  so the guides' governing references remain available.
- `docs/` (the setup brief, implementation guide and linked setup/reference guides).
- For the streaming exporter, a clean `src/` and `instructions/`, plus
  `package.json` and `package-lock.json`, or an authorized clean
  checkout at that revision. The exporter follows its own guide.

Apps, bridges, installers and hooks are separate projects; this pack supplies
contracts and building guidance rather than their implementations.

Supply credentials separately, never inside the pack. Include the source
revision, endpoint, expected connection names/roles and a way to contact the
administrator about refusals. Do not copy a working installation directory:
it can contain private configuration, credentials, exports or logs. Supplying
these files is not proof of recipient access; record the recipient's actual
acceptance checks separately.
