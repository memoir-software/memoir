# Set up Memoir with your coding agent

This page is for the coding agent (Claude Code, Codex or similar) of someone
who downloaded this repository and wants Memoir set up. It is a short route,
not a full guide: go through the stages with the person, one at a time. Each
lists a few questions and what "done" looks like; the linked guides hold the
exact commands.

The person can start with:

> Read docs/agent-onboarding.md in this repository and set up Memoir with me,
> one stage at a time. Ask me before changing anything outside the new Memoir
> folders, and before spending money.

## How to work with the person

- **Use what you already know** about their tools and habits. Skip questions
  you can answer and say what you assumed. Ask before reading a private source
  (mail, drives, chats) for Memoir's sake.
- **Keep it light:** short messages, one decision at a time, plain words.
- **Do not break anything.** Preserve existing host settings, other MCP servers
  and any memory rules already in place. If you find an earlier Memoir
  installation, stop and ask; v0.3 installations have their own
  [transition guide](v03-operator-transition.md).
- **Credentials stay on this machine.** Never ask for a token, key or password
  in chat, never print or commit one. The person signs in through their browser
  or writes a key into a private file themselves.
- **Private folders stay private.** The memoir, credentials, client state and
  backups never go in synced or shared storage: no iCloud Drive, Dropbox,
  Google Drive or Git, and on macOS not Desktop, Documents or Downloads.
- **Ask before spending.** Provider, models and budget need the person's
  explicit yes.
- **When something fails,** read its receipt or status before retrying, and
  retry an interrupted creation with the identical request and operation key.
  Never delete a folder to start over; explain what happened instead.

## 1. Understand the person and the use

Memoir serves three uses. Find the one that fits before installing anything.

| Use | What it means | Route |
| --- | --- | --- |
| Personal memory | One person's memoir on their own computer, used from their AI hosts | Stages 2 to 8 below |
| Team or company memory | A memoir several people read and contribute to, on a server someone administers | Joining with access already supplied: [Start using hosted Memoir](start-here.md). Running it: stages 2 to 6 on the server, then [HTTPS](public-https.md), [access](credentials.md) and [more memoirs](memoir-creation.md) |
| Per-user memory in a product | An app or agent system that gives its users their own memory | [Integrate an app or agent system](bridge-building.md) and the [client](client.md), starting with fictional data |

Ask:

- What would you most like your AI to stop asking you again and again?
- Which AI apps do you use every day?
- Is this for you alone, for a team, or for something you are building?
- Is there anything Memoir must never keep?
- Which computer will hold it: a laptop that sleeps, or a machine that stays on?

**Done when** you can say in one sentence what the memoir is for, who reads it,
where it runs and what it must never keep. Keep that sentence for stage 6.

## 2. Check the prerequisites

Look, and report what is missing before installing anything:

- macOS, or Linux with systemd.
- Node 24.4 or newer in the 24.x series, Git, Bash, tar and Python 3.
- The GitHub CLI, signed in, for the release helper.
- An eligible ChatGPT subscription or an OpenAI API key, for saving.
- A free local port (4319 by default).
- Any existing Memoir entries in the person's AI hosts or home folder.

Ask: May I install what is missing, and how do you usually install tools?

**Done when** every item is present or the person has chosen how to get it, and
existing Memoir entries are noted without being changed.

## 3. Install the latest release with safe defaults

Prepare the stable channel with the
[release guide](release-install.md#choose-stable-or-development), then follow
[Install or update your own Memoir](install.md) steps 1 and 2 to create the
memoir and its client. Use the safe defaults those guides describe:

- the latest stable release, with its full commit recorded;
- one new private root, mode 0700, created under `umask 077`, at a real absolute
  path outside synced folders (a hidden folder in the home directory works well);
- the reader on loopback only, started in its own terminal for now.

Ask: What should the memoir be called, and what name should you have as its owner?

**Done when** the reader reports the chosen release and commit, and a private
installation note records the paths, port, Node path and release, with no secrets.

## 4. Connect the AI host

Before adding anything, read the host's effective configuration, including
inherited and same-name entries, so you do not create a second `memoir`
connection. Then register a stdio MCP server named `memoir`: the command is the
absolute Node path, and its two arguments are this release's absolute
`src/client-main.ts` and the private `client/client.json`. For Claude Code, for
example:

```sh
claude mcp add --scope user --transport stdio memoir -- /absolute/node /absolute/release/src/client-main.ts /absolute/private/client/client.json
```

Codex uses `codex mcp add memoir -- ...` with the same three paths. ChatGPT and
Claude.ai need a hosted HTTPS client instead ([connector guide](connect-chatgpt-claude.md));
leave that for later.

Memoir teaches the AI to save useful learning without asking. If `CLAUDE.md`,
`AGENTS.md`, custom instructions or host memory point elsewhere, agree with the
person which one governs rather than leaving two memory policies active.

Ask: Should every session on this computer see Memoir, or only one project? Do
you have other memory rules we should reconcile?

**Done when** a **new** chat (existing chats keep their old configuration) runs
Memoir startup, the response says startup completed, and the new index reads in full.

## 5. Choose the provider and budget, with explicit approval

Saving needs Memoir's internal workers: scribes file what is saved into pages,
and an editor looks after the memoir over time. Explain plainly that enabling
them sends the material they need to the chosen provider, that cost is counted
in reference dollars against one budget per memoir, and that when the budget
runs out filing pauses while reading continues. Adding funds is a deliberate step.

Follow [Processing](../PROCESSING.md) and install step 3: a ChatGPT sign-in in
the person's browser, or an API key the person writes into a mode-0600 file
themselves. Set prices with [dollar accounting](dollar-accounting.md), keep one
parallel turn and finite call limits, and create the provider resource
**paused**. Then stop the foreground reader and register the background
services for [macOS](macos-service.md) or [Linux](systemd-service.md), still paused.

Ask:

- A ChatGPT subscription or an OpenAI API key?
- Are the example models fine, once you have checked they are available?
- What starting balance in dollars are you comfortable with?
- May I switch processing on now?

**Done when** the person has approved provider, models and a dollar amount in
their own words, the cutover receipt is applied, both services report the
release and ready, and only then the resource is `available`.

## 6. First save and readback from a fresh chat

Save the sentence from stage 1, or another true fact the person chooses, with
its source: their own statement today. If they prefer to try a fictional note
first, use [First use](first-use.md). Keep the request ID. `accepted_not_integrated`
means queued, not yet written. Wait for the scribe's reply and read the page.

Ask: What is one true thing every future chat should know?

**Done when** a fresh chat reads the fact back from its page and can show where
it came from. A receipt alone is not done.

## 7. Optional: clients, sleep and updates

Offer these one at a time, only when they help.

**Clients.** Four clients ship with the server and run independently; see
[Run a Memoir client](independent-clients.md).

| Client | What it is for |
| --- | --- |
| MCP client | Connects AI hosts (stage 4) |
| Orb | A visual map of the memoir, saved as an HTML snapshot |
| Atlas | A local explorer of pages, reading sessions, scribe work and editorial activity |
| Obsidian export | A local folder of current pages to browse in Obsidian; editing it changes nothing in Memoir |

On a Mac, the [Mac installer](release-install.md#install-or-update-a-complete-mac-installation)
can install the clients and later updates together. Snapshots with private
details and Obsidian copies share the memoir's audience; keep them out of synced folders.

**A laptop that sleeps.** On macOS the services run while the person is logged
in and the Mac is awake. Asleep, Memoir neither answers nor files; on wake it
resumes interrupted work ([details](provider-recovery.md#a-suspended-host)).
There is no keep-awake helper. If the person wants filing to continue overnight,
they choose their own energy settings.

**Updates and backups.** Suggest watching releases on GitHub, and optionally
[update notices](update-availability.md). Update only when the person chooses,
following [the update steps](install.md#update-a-native-v04-installation),
which keep the previous release. A [routine backup](unit-routine-backup.md) is
worth setting up early.

## 8. A first instruction to the editor

A good first win: the owner can tell the memoir's editor directly what to
correct or improve. Ask what they would change about what they have seen so
far, then send it as an owner message: `message({memoir, text})`, then
`send({memoir})` ([owner direction](owner-and-feedback.md)). Describe the
outcome, reasons and limits, and let the editor choose how to change the pages.

> Keep my current projects easy to find from the index, and keep personal
> admin out of the opening.

**Done when** the message is sent and the person knows how to see what the
editor did: by asking their AI, or in Atlas's editorial activity.

## Before you finish

Complete the private installation note: what was installed, which host
configuration changed, how to stop and remove it, which checks passed, and no
secrets. Then tell the person what works and what is still pending.
