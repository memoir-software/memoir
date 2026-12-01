# Memoir

Memoir gives your AI a memory that lasts beyond one conversation. As you work, your AI sends what it learns along with its sources. Memoir's own AI workers, the scribes and an editor, fold that material into a memoir: a tree of connected pages that a later conversation, in any connected AI host, can read. Pages cite their sources and keep their history, so you can always check where a statement came from. You run the server yourself, and the memoir stays on your machine.

Memoir is open source under the [MIT License](LICENSE.md) and still early: it is in the 0.4 release series. Bug reports, questions and patient feedback are very welcome.

## Quickest start: give this repository to your coding agent

Setup is designed to be done by your coding agent (for example Claude Code or Codex) on your own machine, with you. Clone this repository, open your agent in it, and ask:

> Read docs/agent-onboarding.md and set up Memoir for me. Keep my credentials on my machine and out of this chat. Ask me to approve the provider and budget before enabling processing. When you are done, confirm that a fresh chat can read back a fact and its source.

If someone already runs a Memoir server for you and you only need access, start with [Start using hosted Memoir](docs/start-here.md) instead.

### Onboarding at a glance

The [onboarding route](docs/agent-onboarding.md) has nine short stages, each with a question for you and a clear "done":

1. **Understand the use:** what the memoir is for, who reads it and what it must never keep.
2. **Check prerequisites:** Node, Git, Python, the GitHub CLI and a ChatGPT subscription or OpenAI API key.
3. **Install Memoir:** the stable release in a private folder (on a Mac, finished by the Mac installer).
4. **Connect the AI host:** add Memoir to Claude Code, Codex or another MCP host and read the new memoir.
5. **Choose provider and budget:** you approve the provider, models and a dollar amount before processing starts.
6. **First save and readback:** a fresh chat reads back one true fact and its source.
7. **Set up a daily feed:** a scheduled AI session in your host saves what matters from your sources each day.
8. **Optional extras:** Atlas, Orb and Obsidian, sleep behavior, updates and backups.
9. **First note to the editor:** tell the memoir's editor what to improve.

## Who it is for

- **Personal memory.** For people who already keep a wiki, notes or agent pipelines and want their AIs to build on what earlier sessions learned: decisions, preferences, procedures and their reasons. The same memoir can be read from Claude Code, Codex and other hosts that support MCP (the Model Context Protocol).
- **Team and company memory.** A team keeps a shared memoir next to each person's private one. Memoirs stay separate: holding access to two of them never copies anything from one into the other, and a link from one memoir to another only lets readers read it.
- **Builders.** If you build an AI product, you can give each of your users their own memoir. One server can host several memoirs with separate credentials, and every client uses the same command API. Start with the [integration guide](docs/bridge-building.md) and [Build your own Memoir UI](docs/custom-ui.md).

## How it works

Most AI memory is a file or a wiki that the same agent reads and rewrites as it goes, so mistakes pile up quietly. Memoir separates those jobs:

- **Readers never write.** Your AI reads pages and, when it learns something, sends a report: what it learned, with the original evidence attached. It never edits a page itself.
- **A scribe files each report.** A separate AI reads the pages involved, puts each fact on the one page where it belongs and corrects what the report contradicts. Earlier versions stay in history.
- **An editor looks after the whole, and a reviewer checks the editor.** The editor reorganizes the tree, splits pages that grow too large and keeps paths short. Before an editor change is published, an independent reviewer checks that no knowledge was lost and that claims still match their sources.
- **Evidence travels with every claim.** Each claim says where it comes from and how sure it is, and the original passage stays attached as a source.
- **A tree you read from the top.** Every page has one parent, back to a short index, and a higher page governs the details below it. Memoir hands a reader a page only after it has read the pages that page depends on.
- **Rules live in the tree.** Editorial rules attach to a page, for that page alone or for everything below it. As the owner, you can send direction to the editor, for example "new volunteers cannot find the equipment checks", and it plans and makes the changes.
- **Every reading improves the memory.** When a reader meets a page that is wrong, stale or hard to find, it says so in its report, and the editor works from those reports.

The [Manual](manual/README.md) describes the design in full, including its current limits.

## What ships

The repository contains the server, which stores memoirs and runs the scribes, editor and reviewer, and four [clients](clients/README.md). Each client runs on its own, reaches the server through the same command API with an account credential, and can run on a different computer.

| Client | What it does |
| --- | --- |
| [MCP client](clients/mcp/README.md) | The main way AIs use Memoir. AI hosts connect to it, and it can connect to several independently run servers at once. |
| [Orb](clients/orb/README.md) | A drawing of a memoir's shape: pages grow out from the index as lights, in 2D or as a rotating 3D sphere, saved as one HTML file that opens offline. |
| [Atlas](clients/atlas/README.md) | A read-only explorer in the browser: the page map and outline, reading sessions and, for owners, the editorial work of scribes and the editor. |
| [Obsidian export](docs/independent-clients.md#choose-an-obsidian-vault) | Copies your current pages into an Obsidian vault as notes. Editing the copy does not change the memoir. |

Orb and Atlas each include a fictional demo you can open without any account or provider. [Run a Memoir client on its own computer](docs/independent-clients.md) explains how to build and launch each one.

## Install or update by hand

You need macOS, or Linux with systemd, plus Git, Bash, Python 3 and Node 24.4 or later in the 24.x series. Processing needs an eligible ChatGPT subscription or an OpenAI API key.

- **Install:** [Install or update your own Memoir](docs/install.md) walks through preparing a release, creating a memoir in private directories, connecting your AI host, starting the reader and enabling [processing](PROCESSING.md). The exact commands for the memoir and its client are in [create and connect](docs/unit-setup.md#create-and-connect).
- **Run it in the background:** set the reader and processor up as services on [macOS](docs/macos-service.md) or [Linux](docs/systemd-service.md). On a Mac with an existing memoir, the [complete Mac installation](docs/release-install.md#install-or-update-a-complete-mac-installation) installs and later updates the services, the MCP launcher and the Atlas and Orb apps with one command.
- **Update:** watch this repository's releases on GitHub, then follow [Update a native v0.4 installation](docs/install.md#update-a-native-v04-installation). It keeps the previous release, backs up the memoir with `node src/unit-routine-backup.ts` and updates it with `node src/local-update.ts`. You can ask your coding agent to do it and to report the loaded version and a successful readback. If an update reports a fault, a hold or an incompatible schema, keep both versions and the receipt, and please open an issue before continuing.

## Privacy

- **Your memoir stays on your machine.** When you run your own server, pages, sources, history and credentials live in the private directories you choose. The reader listens on loopback by default.
- **Processing sends material to your provider.** When you enable processing, the scribes, editor and reviewer send the material they need to the provider you chose (currently OpenAI, through a ChatGPT subscription or an API key). You approve the models, prices and spending limits, and you can pause processing at any time.
- **Sharing is deliberate.** Your AI chooses which memoir each report goes to. Sources sent to a shared memoir become readable by its readers.
- **Clients keep your credentials local.** Atlas keeps the account token in its local Node process, not in the browser. Orb's default snapshot contains numbered pages and their links without page text; text is included only when you ask for a private copy.
- **Hosted memoirs.** If someone else runs the server for you, they operate it, and Memoir does not promise privacy from that server administrator.

## Learn more and get help

- [The Manual](manual/README.md): the intended design and its current limits.
- [docs/](docs/): setup, operation, recovery and integration guides.
- Questions and bug reports: please open an issue on this repository, with a fictional example rather than real memory content.

## Contributing

Contributions are very welcome. Please start with [Contributing](CONTRIBUTING.md), which explains how to run the checks and when to open an issue before a larger change. Coding agents working on Memoir should also read [AGENTS.md](AGENTS.md). Please keep real memoirs, credentials and private logs out of issues and patches; a fictional example works best.

## License

Memoir is available under the [MIT License](LICENSE.md). Refer to the license included in the revision you install. Third-party dependencies keep their own licenses.
