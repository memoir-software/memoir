<p align="center">
  <img src="docs/assets/readme/banner.png" alt="memoir: powering your AIs with lasting, connected knowledge you truly own" width="100%">
</p>

<p align="center">
  <a href="https://github.com/memoir-software/memoir/releases"><img src="https://img.shields.io/github/v/release/memoir-software/memoir?style=flat-square&label=release&color=d9a47b" alt="Latest release"></a>
  <a href="LICENSE.md"><img src="https://img.shields.io/badge/license-MIT-9fb6a3?style=flat-square" alt="License: MIT"></a>
  <a href="https://modelcontextprotocol.io"><img src="https://img.shields.io/badge/connects%20through-MCP-c9cbc2?style=flat-square" alt="Connects through MCP"></a>
  <img src="https://img.shields.io/badge/runs%20on-macOS%20%7C%20Linux-5a6069?style=flat-square" alt="Runs on macOS and Linux">
  <img src="https://img.shields.io/badge/status-early%20(0.4)-e8b98f?style=flat-square" alt="Status: early, 0.4 release series">
</p>

<p align="center">
  <a href="https://memoir.page"><b>Website</b></a> ·
  <a href="#get-started"><b>Get started</b></a> ·
  <a href="#see-one-in-a-minute">Try the demo</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="manual/README.md">Manual</a> ·
  <a href="docs/README.md">Guides</a>
</p>

<br>

**Memoir turns what AIs learn into lasting knowledge.** It is a long-term memory for AI assistants, which you run yourself on a computer or a server you choose. AI apps such as Claude Code and Codex connect to it through MCP. Each session reads the memory when it starts and reports what it learned from the work and from you. Separate AIs file that knowledge with its source and keep it in order, so the next session builds on it, in the same app or in another one.

A memory is called a **memoir**: connected pages of plain prose that people and AIs can both read, from a short index down to the detail. Keep one for yourself, one for a project and one for a team, and decide which people and which AIs use each.

Memoir is open source under the [MIT License](LICENSE.md) and still early (0.4 release series), so some things will not work well yet. Bug reports and questions are very welcome.

<p align="center">
  <img src="docs/assets/readme/memoir-orb.webp" alt="A real memoir of 768 pages drawn as a turning 3D tree of lights, growing out from one index" width="720">
  <br>
  <sub><b>A real memoir, not a mock-up.</b> The personal memoir of one of Memoir's creators, 768 pages as of December 2026, grown from a single index<br>and drawn in 3D by <a href="clients/orb/README.md">Orb</a>, which ships in this repository. Page text is hidden and the rotation is sped up.</sub>
</p>

> **For example:** on Monday, in Claude Code, you say *"remember that we never release on Fridays, since the March outage."* On Thursday, a Codex session planning a release can find that in the memoir, with its reason and who said it.

## Why Memoir

<table>
<tr>
<td width="50%" valign="top">

### 🧠 One memory in place of many

Built-in AI memory, `CLAUDE.md` files, notes pasted into chats, skills: each is kept up separately. With Memoir, you tell your AI to remember something, and every connected app can find it. Switch gradually: keep what you have until Memoir has learned what matters.

</td>
<td width="50%" valign="top">

### 🔑 You own it, and it lasts

A memoir lives on a machine you choose, as Markdown pages you can read. It is meant to let you move from one AI product to another, or to an open-source model, without teaching it all again. Copy it into Obsidian or [export it with its history and evidence](docs/readable-export.md).

</td>
</tr>
<tr>
<td width="50%" valign="top">

### ✍️ It learns from your corrections

A skill is a memory of how to do something, written by hand. With Memoir you explain, you correct the result, and the correction is remembered with its reason for every AI that reads the memoir. It can replace skills, and do it more efficiently. Skills can still live beside it.

</td>
<td width="50%" valign="top">

### 🌳 It stays in order as it grows

The AI doing your work never edits the memory. It reports what it learned, and separate AIs file each fact, split pages that grow too large and repair what other AIs found hard to use. Designed for one person or for a whole company *(a design aim, not yet a measured result)*.

</td>
</tr>
</table>

> [!NOTE]
> **Memoir bets on curation, and curation costs.** Keeping a memoir in order runs on a model provider you pay, within a budget you set, and reading takes more than one lookup. The bet is that this is repaid later, when what your AI needs is already there, in order.

<details>
<summary><b>Read the longer case for Memoir</b></summary>

<br>

**One memory in place of many.** An AI knows at the start of a session only what its memory gives it, and that memory is usually scattered: the memory built into each AI product, instruction files such as `CLAUDE.md`, notes you paste into a chat, skills. Each is kept up separately. Memoir is meant to take the place of all of them. To teach your AI something, tell it to remember it. To change what it knows, tell it what should be different. You do not have to switch at once: keep the memory you have, let your AI move over what proves useful, and turn the old one off when you no longer need it.

**It can replace skills, and do it more efficiently.** A skill is a memory of how to do something, written and kept up by hand. With Memoir you write nothing: you explain how you want a task approached, you correct the result, and the correction is remembered with its reason for every AI that reads the memoir. In a team memoir, one person's useful correction can improve how everyone's AIs work. You can still use skills beside Memoir: a skill that packages a tool or a script stays with your AI app, and a team that does not want a shared memoir can go on sharing skills.

**You own it, and what you build lasts.** The memory built into an AI product stays with that product. A memoir lives on a computer or a server you choose, and the AI apps you connect to it share it. The intent is that you can move from one AI product to another, or to an open-source model, without losing what was learned and without teaching it again. So you are not only keeping a memory. You are building a curated body of knowledge about you, your project or your team: what was decided and why, what was tried and failed, how you like things done. It is written for your AIs and meant to be a good read for people too. If you stop using Memoir, you and your AIs can still read it.

**Memoir bets on curation, and curation costs.** The goal is a memory good enough that your AI can do more by itself, because it already knows what you would otherwise explain again. Memoir bets that this takes careful upkeep. The AI doing your work never edits the memory. It reports what it learned, and separate AIs place each fact where it belongs, reorganize pages as they grow and repair what other AIs found hard to use. An AI also reads the pages above a detail before the detail itself, so it arrives with the context and meets things it did not know to look for. All this costs more than a memory that only stores and retrieves. The bet is that it is repaid later, when what your AI needs is already there, in order.

**It is designed to stay useful at any size.** A notes file, or a wiki that the working AI edits as it goes, makes a good start and can become unmanageable as it grows. Memoir is designed to stay in order and up to date however large it gets, for one person or for a company where many people and AIs contribute at once: working AIs send reports and never edit pages, so many sessions can contribute without writing over each other; pages that grow too large are split; and the pages AIs report trouble with are the ones that get repaired. This is a design aim, not yet a measured result. The [Manual](manual/README.md) states the current limits.

</details>

## Get started

Setup is designed to be done **by your coding AI, with you**, on your own machine. Start in three steps:

**1.** Clone this repository.

```sh
git clone https://github.com/memoir-software/memoir.git && cd memoir
```

**2.** Open your coding AI in it (for example Claude Code or Codex).

**3.** Paste this:

```text
Read instructions/setup.md and set up Memoir with me. Keep my credentials on my machine and out of this chat. Ask me to approve the provider and budget before enabling processing.
```

Onboarding lives in Memoir's own system pages, so your AI can always find it. [Setup](instructions/setup.md) itself covers five steps: what the memoir is for, install, connect one AI app and have every session call Memoir's startup first, approve provider and budget, and a first fact read back from a fresh chat. After that, Memoir guides the rest itself: your AI suggests [one next step at a time](instructions/onboarding.md), such as moving over from an older memory system, letting memory take over from skills, or setting up a daily harvest of your email and meeting notes.

> [!TIP]
> Someone already runs a Memoir server for you? Start with [Start using hosted Memoir](docs/start-here.md) instead.

<details>
<summary><b>Install or update by hand</b></summary>

<br>

You need macOS, or Linux with systemd, plus Git, Bash, Python 3 and Node 24.4 or later in the 24.x series. Processing currently uses OpenAI, through an eligible ChatGPT subscription or an API key.

- **Install:** [Install or update your own Memoir](docs/install.md) covers preparing a release, creating a memoir in private directories, connecting your AI app, starting the reader and enabling [processing](PROCESSING.md). The exact commands for the memoir and its client are in [create and connect](docs/unit-setup.md#create-and-connect).
- **Run it in the background:** set the reader and processor up as services on [macOS](docs/macos-service.md) or [Linux](docs/systemd-service.md). On a Mac with an existing memoir, the [complete Mac installation](docs/release-install.md#install-or-update-a-complete-mac-installation) installs and later updates the services, the MCP launcher, the Atlas and Orb apps and, where the Swift toolchain is present, the Memoir Menu app, with one command.
- **Update:** watch this repository's releases, then follow [Update a native v0.4 installation](docs/install.md#update-a-native-v04-installation). It keeps the previous release, backs up the memoir with `node src/unit-routine-backup.ts` and updates it with `node src/local-update.ts`. If an update reports a fault, a hold or an incompatible schema, keep both versions and the receipt, and please open an issue before continuing.

</details>

<details>
<summary><b>What your AI will suggest after setup</b></summary>

<br>

The owner's startup points their AI to [Get more from Memoir](instructions/onboarding.md), and the AI suggests one next step at a time, at most once in a conversation, until you tell it you no longer need the suggestions:

- **Move from an older memory system:** keep it read-only while Memoir learns, record this in `CLAUDE.md` or `AGENTS.md`, then turn it off once it is redundant.
- **Let memory take over from skills:** turn a skill off and let Memoir learn how the work is done, or onboard it into memory in one session.
- **Set up a daily harvest:** a scheduled task in your AI app reads email, meeting notes and other sources each day and saves what matters.
- **More:** other AI apps, Atlas, Orb and Obsidian, a team memoir, budget, updates and backups, and telling the editor what to improve.

</details>

### See one in a minute

Orb and Atlas run on fictional data, with no server, account or provider. In the checkout:

```sh
npm ci
node clients/orb/orb.mjs --demo --out demo-orb.html
```

Open `demo-orb.html` in a browser: it holds two fictional memoirs. (`npm ci` installs about 630 MB of pinned dependencies.) For Atlas:

```sh
cd clients/atlas && npm ci && npm run build && npm run demo
```

It prints a loopback address to open, and serves a fictional company's memoir until you stop it with Ctrl-C.

## How it works

| | |
| --- | --- |
| 📖 **Reading** | A session starts with `startup`, which returns the instructions the AI must follow and the memoir's index. The AI then chooses pages one at a time. Memoir delivers a page only after the AI has read the pages above it, so it reaches a detail with its context and finds things it did not know to look for. |
| 📝 **Writing** | Working AIs cannot edit pages. They send a report: what to remember, why, and the exact source excerpts. A **scribe**, a separate AI task, places each fact on the page where it belongs and replies with what it saved. Every change keeps the previous version, and the rule every writer follows is that accurate knowledge is never deleted. |
| 🧹 **Maintenance** | The **editor** reorganizes the tree, splits pages that have grown too large and records editorial rules, each with its reason. Its changes are staged and **independently reviewed** before publishing, to check that no knowledge was lost. |
| 🔎 **Evidence** | Pages may paraphrase, but a claim keeps who said it or which record shows it, and how certain it is. The original excerpt is retained as its source. |
| 🔁 **Feedback** | When an AI finds a page wrong, stale, hard to find or padded, it says so in its report, so the memoir improves where it is actually used. |
| 🔒 **Boundaries** | One server can host several memoirs, each with its own accounts. Access to two memoirs never copies anything between them, and processing is metered in dollars against a budget per memoir: when it runs out, filing pauses and reading continues. |

<details>
<summary><b>Architecture in detail</b></summary>

<br>

```mermaid
flowchart TB
  H["AI apps<br/>(Claude Code, Codex, other MCP hosts)"] -->|"MCP"| C["MCP client"]
  C -->|"read pages"| R["Reader<br/>(command API)"]
  C -->|"send a report:<br/>what to remember + source excerpts"| R
  R --> Q["Queued reports"]
  Q --> S["Scribe<br/>(one task per report)"]
  S -->|"edit pages,<br/>keep history"| P[("Memoir:<br/>pages, sources, history")]
  S -.->|"issues recorded from<br/>reports"| E["Editor"]
  R -.->|"owner direction"| E
  E -->|"staged draft"| V["Independent review"]
  V -->|"editor publishes<br/>after review"| P
  P --> R
```

A Memoir server has two processes. The **reader** answers every command from clients. The **processor** runs Memoir's own AIs, the scribes, the editor and the reviewers that check their publications, with the model provider and budget you configure. Your AI apps reach the server through Memoir's **MCP client** (MCP, the Model Context Protocol, is the usual way an AI app calls an outside tool). Claude Code and Codex run that client on your computer. ChatGPT and Claude.ai need a memoir published over HTTPS and [connect with a login](docs/connect-chatgpt-claude.md); that route is less tested.

**Reading.** Every page has exactly one parent, so its path from the index is part of its meaning. Memoir delivers a page only after the AI has read the pages above it on that path; otherwise it names the pages to read first. Memoir is not a quick lookup. It spends some reading to arrive prepared.

**Writing.** When an AI learns something worth keeping, it adds items (what to remember and why), says what each one rests on, attaches the exact source excerpts, and sends them as one report. Each report goes to a scribe that reads the affected pages, places each fact on the page where it belongs, reconciles it with what the page already says and replies to the sender with what it saved. What is superseded moves to a deeper page, as history that can still be read.

**Maintenance.** The editor works when there is a reason to, not on a schedule: issues that scribes record from reports, once three gather on a page; direction from the owner; pages or rules that have grown past their size targets. The review checks that no knowledge was lost and that claims still match their sources.

**Evidence.** An AI's own account counts as evidence only for what it did or observed; anything it merely read must be backed by the original.

**Feedback.** The scribe repairs what it can and records what the AI met for the editor. The owner can also send direction to the editor directly.

**Boundaries.** Each memoir has its own accounts and credentials, and an AI chooses deliberately which memoir a report goes to. Holding access to two memoirs never copies anything between them, and a link from one memoir to another only lets readers read it.

The [Manual](manual/README.md) specifies the design in full, including its current limits.

</details>

## How it compares

Each of these is simpler than Memoir and good at something. Memoir asks more of you: a server to run and upkeep to pay for. This is what it gives in return.

| Approach | What it is good at | What Memoir does differently |
| --- | --- | --- |
| Memory built into an AI product | No setup. It is there as soon as you use the product. | The memory is on a machine you choose, as pages you can read, and the AI apps you connect share it. |
| Instruction files (`CLAUDE.md`, `AGENTS.md`, custom instructions) | Simple and exact. A file in a repository is reviewed like the code beside it. | You do not write or reorganize the guidance by hand, statements keep where they came from, and one memory serves every connected app. An instruction file still holds the one line that tells an AI to start Memoir. |
| Skills | Packaging a procedure with its scripts and tools, loaded when the task calls for it. | Guidance is learned from your corrections instead of written, and shared through a memoir. Tools and scripts stay in skills. |
| Vector or retrieval memory | Fast, cheap lookup when the AI knows what to ask for. | The AI reads down from a short index, so it reaches a detail having read the context above it, including things it did not know to look for. It reads more to get there. |
| A wiki the working AI edits as it goes | Simple and readable, with no extra cost, and a change takes effect at once. | Working AIs never edit pages. They send reports, and separate AIs file them and review any reorganization, so using the memory and keeping it up stay separate jobs. |

## What ships

The repository contains the server and five [clients](clients/README.md). Each runs on its own and reaches the server through the same command API with an account credential. No client needs administrator access or the server's database. Once a server is published over HTTPS, a client can run on another computer.

<table>
<tr>
<td width="50%" align="center"><img src="docs/assets/readme/clients-orb.jpg" alt="Orb showing a fictional memoir as a 3D tree of lights, with its regions listed on the left"><br><sub><b><a href="clients/orb/README.md">Orb</a></b>: the shape of a memoir, in 2D or 3D,<br>and in private copies, its reading sessions played back.</sub></td>
<td width="50%" align="center"><img src="docs/assets/readme/clients-atlas.jpg" alt="Atlas showing a fictional company memoir as a page map around its index"><br><sub><b><a href="clients/atlas/README.md">Atlas</a></b>: a read-only explorer, with page map, outline,<br>reading sessions and, for owners, editorial work.</sub></td>
</tr>
</table>

| Client | What it does |
| --- | --- |
| [MCP client](clients/mcp/README.md) | How AI apps use Memoir. It can connect to several independently run servers at once. |
| [Orb](clients/orb/README.md) | A drawing of a memoir's shape (2D or rotating 3D), saved as one HTML file that opens offline. |
| [Atlas](clients/atlas/README.md) | A read-only explorer in the browser: page map and outline, reading sessions and, for owners, the editorial work of scribes and the editor. |
| [Obsidian export](docs/independent-clients.md#choose-an-obsidian-vault) | Copies current pages into an Obsidian vault as notes. Editing the copy does not change the memoir. |
| [Memoir Menu](clients/menu/README.md) | A macOS menu bar app that shows whether your memoirs are working, and opens Orb and Atlas. |

To write your own client or integrate Memoir into a product, see [Build your own Memoir UI](docs/custom-ui.md) and [Integrate an app or agent system](docs/bridge-building.md).

## Privacy

- **Your memoir stays on your machine.** When you run your own server, pages, sources, history and credentials live in the private directories you choose. The reader listens on loopback by default.
- **Processing sends material to your provider.** The scribes, the editor and their reviewers send the material they need to the provider you chose. You approve the models, prices and spending limits, and you can pause processing at any time.
- **Sharing is deliberate.** Your AI chooses which memoir each report goes to. Sources sent to a shared memoir become readable by its readers.
- **Clients keep credentials local.** Atlas keeps the account token in its local Node process, not in the browser. Orb's default snapshot contains numbered pages and their links without page text; text is included only when you ask for a private copy.
- **Hosted memoirs.** If someone else runs the server for you, they operate it, and Memoir does not promise privacy from that server administrator.

## Learn more and get help

- 📘 [The Manual](manual/README.md): the design and its current limits.
- 🧭 [The guides](docs/README.md): setup, operation, recovery and integration, indexed by reader.
- 🐛 Questions and bug reports: please [open an issue](https://github.com/memoir-software/memoir/issues), with a fictional example rather than real memory content.
- 🛡️ Security: please report a vulnerability privately, as [Security](SECURITY.md) describes, not in an issue.

## Contributing

Contributions are very welcome. Please start with [Contributing](CONTRIBUTING.md), which explains how to run the checks and when to open an issue before a larger change. Coding AIs working on Memoir should also read [AGENTS.md](AGENTS.md). Please keep real memoirs, credentials and private logs out of issues and patches; a fictional example works best.

If Memoir is useful to you, a ⭐ on this repository helps other people find it.

## Creators and license

- **Seb Martin** is the inventor and co-creator of Memoir. [LinkedIn](https://www.linkedin.com/in/sebmart/)
- **Seb Boyer** is a co-creator of Memoir. [LinkedIn](https://www.linkedin.com/in/boyerseb/)

Together they are Memoir's main contributors and work to make it as useful and widely available as they can.

Memoir is available under the [MIT License](LICENSE.md). Refer to the license included in the revision you install. Third-party dependencies keep their own licenses.
