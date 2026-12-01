# Memoir

Memoir is a self-hosted memory system for AI agents. Your agents read and contribute to a **memoir**: a tree of sourced pages that dedicated AI roles (scribes, an editor and a reviewer) keep accurate, organized and consistent over time. Any MCP host can use it, so Claude Code, Codex and your other agents share one memory that you own.

It is built for individuals and teams who need their AI memory to stay trustworthy as it grows, who want to own and control their knowledge over time, and who want a simple, trustworthy way to combine shared memories (across a team, for instance) with private ones (for each individual).

Memoir is open source under the [MIT License](LICENSE.md) and still early (0.4 release series). Bug reports, questions and patient feedback are very welcome.

## What it solves

Most agent memory today takes one of three forms. Each works at first and degrades as it grows.

| Common approach | What tends to go wrong | What Memoir does instead |
| --- | --- | --- |
| Instruction files (`CLAUDE.md`, `AGENTS.md`, custom instructions) | Maintained by hand, tied to one tool, grow without structure, rarely say where a statement came from. | One memory shared by every MCP host, written and reorganized by dedicated AI roles, with a source for each claim. |
| Vector or retrieval memory | Returns similar fragments without their context; contradictions sit side by side; hard to inspect or correct. | Readers navigate a tree from a short index and receive the context a page depends on; contradictions are corrected on the page that owns the fact. |
| Wikis the working agent edits as it goes | The same agent reads and writes mid-task, so mistakes and drift accumulate unreviewed, and concurrent sessions collide. | Working agents never edit pages. They send reports; a scribe integrates each one, and editor changes pass an independent review before publication. |

## How it works

```mermaid
flowchart TB
  H["AI hosts<br/>(Claude Code, Codex, any MCP host)"] -->|"MCP"| C["MCP client"]
  C -->|"read pages"| R["Reader<br/>(command API)"]
  C -->|"send a report:<br/>claims + source excerpts"| R
  R --> Q["Queued reports"]
  Q --> S["Scribe<br/>(one per report)"]
  S -->|"edit pages,<br/>keep history"| P[("Memoir:<br/>pages, sources, history")]
  R -.->|"reader feedback,<br/>owner direction"| E["Editor"]
  E -->|"staged draft"| V["Reviewer"]
  V -->|"publish"| P
  P --> R
```

A Memoir server has two processes. The **reader** answers every command from clients. The **processor** runs the internal AI roles (scribes, editor, reviewer) with the model provider and budget you configure. Your AI hosts reach the server through the **MCP client**.

**Reading.** A session starts with `startup`, which returns the instructions the agent must follow and the memoir's index. The agent then opens only the pages its task needs. Every page has exactly one parent, so its path from the index is part of its meaning, and a higher page governs conflicting detail below it within its stated scope. Memoir delivers a page only after the reader has read the pages above it on that path; otherwise it returns the missing pages to read first, so an agent does not act on a detail without its context.

**Writing.** Working agents cannot edit pages. When an agent learns something worth keeping, it adds items (what to remember and why) and attaches the exact source excerpts they rest on, then sends them as one report. Each report is processed by one scribe, a separate AI task that reads the affected pages, places each fact on the page where it belongs, corrects what the report contradicts and replies to the sender with what it saved. Every change keeps the previous version in history.

**Maintenance.** The editor works on the memoir as a whole: it reorganizes the tree, splits pages that have grown too large, and attaches editorial rules to a page (for that page only, or for everything below it), each stating the decision, the reason and what would reopen it. It works when there is a reason to, not on a schedule: problems reported by readers, direction from the owner, or pages that exceed their size targets. Editor changes are staged as drafts and published only after an independent reviewer checks that no knowledge was lost and that claims still match their sources.

**Evidence.** Pages may paraphrase, but each claim keeps its attribution (who said it, or which record shows it) and how certain it is, and the original excerpt stays attached as a source. An agent's own account counts as evidence only for what it did or observed; anything it merely read must be backed by the original.

**Feedback.** When a reader finds a page wrong, stale, hard to find or padded, it says so in its report. These reports are the editor's main input, so the memoir improves where it is actually used. The owner can also send direction to the editor directly.

**Boundaries.** One server can host several memoirs. Each memoir has its own accounts and credentials, and an agent chooses deliberately which memoir a report goes to. Holding access to two memoirs never copies anything between them, and a link from one memoir to another only lets readers read it. Processing is metered in dollars against a budget per memoir: when the budget runs out, filing pauses and reading continues.

The [Manual](manual/README.md) specifies the design in full, including its current limits.

## What ships

The repository contains the server and four [clients](clients/README.md). Each client runs on its own, reaches the server through the same command API with an account credential, and can run on a different computer. No client needs administrator access or the server's database.

| Client | What it does |
| --- | --- |
| [MCP client](clients/mcp/README.md) | How AI hosts use Memoir. It can connect to several independently run servers at once. |
| [Orb](clients/orb/README.md) | A drawing of a memoir's shape (2D or rotating 3D), saved as one HTML file that opens offline. |
| [Atlas](clients/atlas/README.md) | A read-only explorer in the browser: page map and outline, reading sessions and, for owners, the editorial work of scribes and the editor. |
| [Obsidian export](docs/independent-clients.md#choose-an-obsidian-vault) | Copies current pages into an Obsidian vault as notes. Editing the copy does not change the memoir. |

To write your own client or integrate Memoir into a product, see [Build your own Memoir UI](docs/custom-ui.md) and [Integrate an app or agent system](docs/bridge-building.md).

### See one in a minute

Orb and Atlas run on fictional data, with no server, account or provider. After cloning, in the checkout:

```sh
npm ci
node clients/orb/orb.mjs --demo --out demo-orb.html
```

`npm ci` installs about 630 MB of pinned dependencies. Open `demo-orb.html` in a browser: it holds two fictional memoirs. For Atlas:

```sh
cd clients/atlas
npm ci
npm run build
npm run demo
```

It prints a loopback address to open, and serves a fictional company's memoir until you stop it with Ctrl-C.

## Get started

Setup is designed to be done by your coding agent (for example Claude Code or Codex) on your own machine, with you. Clone this repository, open your agent in it, and ask:

> Read instructions/setup.md and set up Memoir with me. Keep my credentials on my machine and out of this chat. Ask me to approve the provider and budget before enabling processing.

If someone already runs a Memoir server for you and you only need access, start with [Start using hosted Memoir](docs/start-here.md) instead.

Onboarding lives in Memoir's own system pages, so your AI can always find it. [Setup](instructions/setup.md) is the minimum, five steps: what the memoir is for, install, connect one AI host and have every session call Memoir's startup first, approve provider and budget, and a first fact read back from a fresh chat.

After that, Memoir guides the rest itself. The owner's startup points their AI to [Get more from Memoir](instructions/onboarding.md), and the AI suggests one next step at a time when it fits the work, until you tell it you no longer need the suggestions:

- **Move from an older memory system:** keep it read-only while Memoir learns, record this in `CLAUDE.md` or `AGENTS.md`, then turn it off once it is redundant.
- **Let memory take over from skills:** Memoir can replace skills and do it more efficiently. Turn a skill off and let Memoir learn how the work is done, or onboard it into memory in one session.
- **Feed Memoir from other sources:** a scheduled task in your AI host reads email, meeting notes and other sources each day and saves what matters.
- **More:** other AI apps, Atlas, Orb and Obsidian, a team memoir, budget, updates and backups, and telling the editor what to improve.

### Install or update by hand

You need macOS, or Linux with systemd, plus Git, Bash, Python 3 and Node 24.4 or later in the 24.x series. Processing currently uses OpenAI, through an eligible ChatGPT subscription or an API key.

- **Install:** [Install or update your own Memoir](docs/install.md) covers preparing a release, creating a memoir in private directories, connecting your AI host, starting the reader and enabling [processing](PROCESSING.md). The exact commands for the memoir and its client are in [create and connect](docs/unit-setup.md#create-and-connect).
- **Run it in the background:** set the reader and processor up as services on [macOS](docs/macos-service.md) or [Linux](docs/systemd-service.md). On a Mac with an existing memoir, the [complete Mac installation](docs/release-install.md#install-or-update-a-complete-mac-installation) installs and later updates the services, the MCP launcher and the Atlas and Orb apps with one command.
- **Update:** watch this repository's releases, then follow [Update a native v0.4 installation](docs/install.md#update-a-native-v04-installation). It keeps the previous release, backs up the memoir with `node src/unit-routine-backup.ts` and updates it with `node src/local-update.ts`. If an update reports a fault, a hold or an incompatible schema, keep both versions and the receipt, and please open an issue before continuing.

## Privacy

- **Your memoir stays on your machine.** When you run your own server, pages, sources, history and credentials live in the private directories you choose. The reader listens on loopback by default.
- **Processing sends material to your provider.** The scribes, editor and reviewer send the material they need to the provider you chose. You approve the models, prices and spending limits, and you can pause processing at any time.
- **Sharing is deliberate.** Your agent chooses which memoir each report goes to. Sources sent to a shared memoir become readable by its readers.
- **Clients keep credentials local.** Atlas keeps the account token in its local Node process, not in the browser. Orb's default snapshot contains numbered pages and their links without page text; text is included only when you ask for a private copy.
- **Hosted memoirs.** If someone else runs the server for you, they operate it, and Memoir does not promise privacy from that server administrator.

## Learn more and get help

- [The Manual](manual/README.md): the design and its current limits.
- [The guides](docs/README.md): setup, operation, recovery and integration, indexed by reader.
- Questions and bug reports: please open an issue on this repository, with a fictional example rather than real memory content.
- Security: please report a vulnerability privately, as [Security](SECURITY.md) describes, not in an issue.

## Contributing

Contributions are very welcome. Please start with [Contributing](CONTRIBUTING.md), which explains how to run the checks and when to open an issue before a larger change. Coding agents working on Memoir should also read [AGENTS.md](AGENTS.md). Please keep real memoirs, credentials and private logs out of issues and patches; a fictional example works best.

## Creators and license

- **Seb Martin** is the inventor and co-creator of Memoir. [LinkedIn](https://www.linkedin.com/in/sebmart/)
- **Seb Boyer** is a co-creator of Memoir. [LinkedIn](https://www.linkedin.com/in/boyerseb/)

Together they are Memoir's main contributors and work to make it as useful and widely available as they can.

Memoir is available under the [MIT License](LICENSE.md). Refer to the license included in the revision you install. Third-party dependencies keep their own licenses.
