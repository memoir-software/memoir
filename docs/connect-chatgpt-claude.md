# Connect Memoir to ChatGPT or Claude.ai

ChatGPT and Claude.ai cannot send a fixed Memoir token the way Claude Code and
Codex do. They connect through an OAuth login instead: you add Memoir as a
connector once, a Memoir page opens, you paste your Memoir connection token
there, and the host keeps its own renewable access from then on. That access
reaches exactly what your token reaches: the same memoirs and the same startup
selection. Nobody needs a new password or account.

Use the administrator's individual token and URL for the
[Memoir MCP client](client.md#configure-and-run), whether the memoirs are on one
server or several. Its login does not require an account on its host.
Its OAuth flow has fictional protocol checks; the earlier native-host observations
below concern a direct server endpoint that no longer exists.

You need the connection token from the Memoir administrator and the server URL,
for example `https://memoir.example/v1/mcp`. The legacy v0.3
`https://legacy.example/v1/mcp` endpoint's account token and OAuth login are
not MCP client credentials; arrange an explicit connection change using the new
URL and that person's MCP client login token. Keep the token out
of chats. You paste it only on the Memoir page, never into the host's own fields
or a conversation.

Paste it only on a page that your own **Connect** in the host opened a moment
before. Anyone can register a connector name with a Memoir MCP client and make
a link to its genuine page; a token pasted there gives that person's host
session the token's access. The page says so each time. A link to it that
reaches you in a message or from another site is to be closed, not used.

**Partly verified with the real hosts.** The flow is tested against a local
server with scripted clients. On October 17, 2026, a first ChatGPT chat
connected over OAuth to the development server: startup, reading and an approved
save worked. Work and Claude.ai are not yet checked; report what differs from
this page.

OAuth connectors receive the same teaching as every host: save useful learning
directly. They reuse the startup context ID while its starting pages remain
available. After context replacement or compaction they never reuse it: a new
startup supplies a new ID and fresh preparation. Nothing automatically detects
context loss.

One configured Sol/medium trial used the actual endpoint over two turns: one
startup ID and two accepted direct saves, with exact supplied sources and a
private aside excluded. It did not run scribes or establish native ChatGPT or
Claude.ai behavior.

## ChatGPT: chats first, then Work

Memoir is added to ChatGPT once, as a plugin, and is then available in ordinary
chats and in Work, the agent tab, on the web, desktop and phone apps. Get it
working in a chat first. Chats are the more protected surface, confirming
every call that may write, so a chat that works shows the setup is right; Work
should then need nothing more.

### Add Memoir once

1. On the **web**, open [chatgpt.com/plugins](https://chatgpt.com/plugins),
   select the plus button, then **Add custom MCP server**. Workspace policies
   may hide this option; in Enterprise and Edu workspaces, plugins and their
   apps are off unless an administrator turns them on.
2. Name it `Memoir`. Under **Connection**, enter the MCP client URL. Choose
   **OAuth** authentication and leave client ID and secret empty: ChatGPT
   registers itself with Memoir.
3. Review the risk warning, select **I understand and want to continue**, then
   **Create as a plugin**. Open it in your personal plugins and install it.
4. When ChatGPT asks you to connect, it opens a Memoir page that names the host
   returning you to `chatgpt.com`. Paste your connection token and select
   **Connect**. You return to ChatGPT.

If Memoir's tool definition changes on the server, refresh the app from its
details page in ChatGPT's app settings so ChatGPT picks up the new definition.

### Add a personal instruction

Memoir's connector instructions ask the AI to call startup before doing
anything else, but on their own they did not make ChatGPT do so reliably (observed
October 20, 2026, v0.2.2). Add the instruction yourself in **Settings →
Personalization → Custom instructions**, for example:

> At the start of every new conversation, before answering my first message,
> call the Memoir tool with the startup command, whatever the topic. Don't wait
> for me to mention Memoir. Reuse the context ID it returns for the rest of the
> conversation.

With both in place, ChatGPT started Memoir in new chats. On Claude.ai, the same
text can go in your profile preferences. That check is still to be done.

If your existing instructions or the host's own memory tell the AI to keep what
it learns somewhere else, or to ask before saving it, update them so they do not
compete with Memoir, which saves without asking.

### Use it in a chat

In a new chat, ask as you normally would; you do not need to name Memoir. Once
it is connected, ChatGPT should use Memoir on its own when an answer may depend
on what you have shared before, because Memoir's tool description says what it
holds and when to use it. Typing `@` and selecting Memoir forces it for that
request. ChatGPT treats a
tool that does not declare itself read-only as a write action, and asks you to
confirm each such call. Memoir's one tool reads and saves, so it does not declare
itself read-only: expect a confirmation for every Memoir call, including reads.
You can choose to remember the approval for that tool for the rest of the
conversation; a new conversation, or reloading the same one, asks again.

Observed on October 17, 2026, in a chat: the approval card for a save summarized
the data being shared, such as a person's name, and offered **Always allow**,
**Deny** and **Allow once**. It also carried a **Suspicious Instruction**
warning, saying the tool documentation prescribed a required startup call
sequence and conversation handling; after approval the save was accepted.
Separately, a `note` call was blocked outright with "This tool call was blocked
by OpenAI's safety checks. Please double check what you are sending.", with no
approval card and nothing reaching Memoir. Memoir now gives connector hosts a
descriptive tool text without call-order instructions; whether the
warning and the block are gone is only partly rechecked. After the server's
tool definition changes, refresh the app as described above.

Rechecked on October 17, 2026, with v0.1.51, in a new chat with no `@`-mention,
asking "we're testing memoir. read one page, then save: …": ChatGPT called
startup, read a shared page and saved, and the save landed on that page rather
than the index. A later `note` call succeeded, in a turn that took 21 seconds.
The server recorded two external startups 56 seconds apart, the second for that
note turn, so ChatGPT probably started a new session instead of reusing the
ID; this is inferred from timing, and the records cannot prove which host made
the calls. The context field now says the ID is reused for later calls in the
same chat. Whether the approval card still showed the
Suspicious Instruction warning was not recorded. That request named Memoir.
A later October 17 native Chat check asked about an existing collaborative
project without mentioning Memoir. ChatGPT answered without visible Memoir
activity, including after refreshing tools and trying a fresh chat. Explicitly
asking it to use the connected tool then worked. This does not establish why
selection differed; automatic invocation remains unvalidated. That
check kept **Allow all**, so it did not recheck the warning under **Ask**.

### Use it in Work

At the top of the ChatGPT home page, switch from **Chat** to **Work**, start a
new Work chat and ask as usual; as in a chat, Memoir should be used on its own,
and an `@`-mention forces it. OpenAI's cloud coordinates Work
tasks and runs no plugin or command hooks there; Memoir is designed to work
without hooks (see [What to expect](#what-to-expect-in-use)).

Work's approvals follow the Codex rules: a tool that declares itself
destructive always needs approval. Memoir's tool declares itself neither
destructive nor open-world, so that rule should not apply to it. It is still not
declared read-only, so depending on your permission settings Work may still ask
before a Memoir call.

### Fewer approval prompts (mostly unverified)

OpenAI's help article [Managing app permissions in
ChatGPT](https://help.openai.com/en/articles/20001495) describes a permission
level for each app: **Ask**, **Allow read actions**, **Allow low-risk** and
**Allow all actions**. **Allow all actions** is not offered in the account-wide
or workspace-wide setting, but may be offered for an individual app or
connected account. The approval prompt may also offer **Always allow**, for
eligible personal accounts you connected yourself; it is not offered to members
of managed workspaces, for connections that are available automatically, or for
actions that need extra safety review.

To stop the prompts, open the Memoir app's permissions in ChatGPT and choose
**Allow all actions** if it is offered, or select **Always allow** in the
approval prompt if it appears. **Allow read actions** does not cover Memoir,
whose tool is not declared read-only. Whether **Allow low-risk** covers a tool
that is neither destructive nor open-world is not known.

Only the **Always allow** button is observed so far, in a personal chat on
October 17, 2026 (see [Use it in a chat](#use-it-in-a-chat)); what it covers and
how long it lasts is not checked. The permission levels are not checked: the
help article could not be fetched directly and these details come from search
excerpts, and it is not confirmed that custom MCP plugins such as Memoir are
offered them. Report what ChatGPT actually
shows. The project decided on October 17, 2026 to keep Memoir's one tool rather than
split reading from saving, so under **Ask** reads also need approval.

## Claude.ai, Claude Desktop and the Claude phone app

1. In Claude.ai, open the connector settings and add a **custom connector**
   named `Memoir` with the MCP client URL. Leave the advanced OAuth client fields empty.
2. Select **Connect**. The Memoir page names `claude.ai` as the return address.
   Paste your connection token and select **Connect**.
3. The connector then appears in Claude Desktop and the phone app for the same
   Claude account. Enable it in a conversation's tools menu.

If Claude Code inherits the connector from Claude.ai, verify that connection
before adding a separate native entry. Use one Memoir connection for the same
access. Hosts needing native configuration use the MCP client URL and token through
[native MCP setup](direct-hosts.md). After a deliberate transition, remove only
the superseded host connector and verify a fresh session; do not revoke a
credential or stop a service still used elsewhere.

## What to expect in use

The server supplies the existing Memoir brand as public favicon/PNG/SVG files
and advertises icons to hosts negotiating MCP `2025-11-25`. The operator must
also expose the [icon paths through the HTTPS proxy](public-https.md#public-brand-icons).
Which image ChatGPT or Claude.ai fetches and displays is not yet verified;
refreshing the connector does not itself prove that the host replaced a cached
broken icon. If the host offers a manual icon upload, use the server's
`/icon.png` as a workaround. This changes no account access.

- The assistant should use Memoir without being asked, beginning with startup,
  as the connector's instructions, its tool description and the reply to a call
  without a context ID explain. If it does not, `@`-mention Memoir or ask it to.
- Nothing reminds the assistant to save at the end of a reply. Ask it to save
  what it learned when that matters.
- When a long conversation is summarized or compacted, the assistant must call
  startup again; reading done before does not carry over. Starting a new
  conversation is the reliable repair.
- Large pages arrive as tool output; the hosts may truncate very long results.
  How much each host keeps is not yet measured.
- After an interrupted send, ask the assistant to check Memoir `unsent` and
  `sent` before sending again, so it does not create a second batch.

## Disconnect or revoke

Removing the connector in the host ends its use there. The
administrator can [replace or remove its bundle token](client.md#configure-and-run)
and restart the MCP client to end access through that token. Revoking one backend
credential instead blocks that backend; the MCP client login and other authorized
backends can remain usable. The host's OAuth access lasts an hour and renews for
up to thirty days of disuse; after that, the host asks you to connect again.

## For administrators

For the MCP client's OAuth configuration, follow [client setup](client.md#configure-and-run)
and [public HTTPS](public-https.md#oauth-for-connector-hosts). A memoir server
has no OAuth login of its own. The implementation is [`oauth.ts`](../src/oauth.ts),
tested in [`oauth.test.ts`](../test/oauth.test.ts).
