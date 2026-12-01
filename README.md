# Memoir

Memoir gives your AI a memory that lasts beyond one conversation. As you work, your AI sends what it learns along with its sources. Memoir's own AI workers, the scribes and an editor, then fold that material into a memoir: a set of connected pages that a later conversation, in any connected AI host, can read. Pages cite their sources and keep their history, so you can check where a statement came from. You run the server yourself and can inspect the memory with the clients that ship with it.

Memoir is early software, currently in the 0.4 release series. Bug reports, questions and patient feedback are very welcome.

## Who it is for

- **Personal memory.** For people who already keep a wiki, notes or agent pipelines and want their AIs to build on what earlier sessions learned: decisions, preferences, procedures and their reasons. The same memoir can be read from Claude Code, Codex and other hosts that support MCP (the Model Context Protocol).
- **Team and company memory.** A team can keep a shared memoir alongside each person's private one. Each memoir is separate. Having access to both copies nothing between them, and a connection between two memoirs grants reading only.
- **Builders.** If you build an AI product, you can give each of your users their own memoir. One server can host several memoirs with separate credentials, and every client uses the same command API. Start with the [integration guide](docs/bridge-building.md) and [Build your own Memoir UI](docs/custom-ui.md).

## How memory is kept

1. During a conversation, your AI reads the pages it needs and adds what it learned, with the sources it rests on.
2. When it sends that report, a scribe integrates it into the right pages. A receipt means the report was accepted; the scribe's reply says what was saved.
3. The editor looks after the memoir as a whole: its structure, its coherence and the guidance later scribes follow.
4. As the owner, you can ask your AI to send direction to the editor, for example "new volunteers cannot find the equipment checks". The editor then plans and makes the changes.

The [Manual](manual/README.md) describes the intended design in full.

## What ships

The repository contains the server, which stores memoirs and runs the scribes and editor, and four clients. Each client runs on its own, talks to the server through its command API, and can run on a different computer.

| Client | What it does |
| --- | --- |
| [MCP client](docs/client.md) | The main way AIs use Memoir. AI hosts connect to it, and it can connect to several independently run servers at once. |
| [Orb](clients/orb/README.md) | A visual map of a memoir: pages grow out from the index as lights, in 2D or as a rotating 3D sphere. It can also replay recent reading sessions on a timeline. |
| [Atlas](clients/atlas/README.md) | A read-only explorer for a closer look: the page map and outline, reading sessions and, for owners, the editorial work of scribes and the editor. |
| [Obsidian export](docs/independent-clients.md#choose-an-obsidian-vault) | Writes a copy of your current pages into an Obsidian vault. Editing the copy does not change the memoir. |

The client packages are being reorganized for this release. [Run a Memoir client on its own computer](docs/independent-clients.md) explains how to build and launch each one. Orb and Atlas each include a fictional demo you can open without any account.

## Quickest start: give this repository to your coding agent

Setup is designed to be done by your coding agent (for example Claude Code or Codex) on your own machine, with you. Clone this repository, open your agent in it, and ask:

> Read docs/agent-onboarding.md and set up Memoir for me. Keep my credentials on my machine and out of this chat. Ask me to approve the provider and budget before enabling processing. When you are done, confirm that a fresh chat can read back a fact and its source.

[docs/agent-onboarding.md](docs/agent-onboarding.md) is where a coding agent starts. If someone already runs a Memoir server for you and you only need access, start with [Start using hosted Memoir](docs/start-here.md) instead.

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

## Install by hand

You need macOS, or Linux with systemd, plus Git, Bash, Python 3 and Node 24.4 or later in the 24.x series. Processing needs an eligible ChatGPT subscription or an OpenAI API key. The complete steps are in [Install or update your own Memoir](docs/install.md). In short:

1. **Prepare the code.** Follow the [release preparation guide](docs/release-install.md) to prepare the latest stable release or a verified development checkout, with pinned dependencies, in its own directory (this uses the GitHub CLI). Run the commands below from that directory.
2. **Choose private directories.** Run `umask 077`. Under a new private, non-synced directory outside the code, create a client directory, a provider directory and a host-state directory. Use real absolute paths without symlinks. On macOS, keep them outside Desktop, Documents and Downloads.
3. **Create the memoir.** Write a private JSON file with your chosen names and a free local port, for example `{"name":"My memoir","account":"Owner","endpoint":"http://127.0.0.1:4319/v1/commands"}`. Run `node src/local-admin.ts unit-create /absolute/private/unit my-memoir /absolute/private/create.json` and keep its receipt, unit ID and connection file path. If it is interrupted, retry with the identical request, path and operation key.
4. **Connect your AI host.** Install the returned connection file into a dedicated client configuration with `node src/local-admin.ts client-config` (the [create and connect steps](docs/unit-setup.md#create-and-connect) give the exact commands). In your AI host, add a stdio MCP server named `memoir`. Its command is the absolute path to Node, and its two arguments are the absolute paths to this release's `src/client-main.ts` and to your private `client.json`. Keep that configuration and the state beside it across updates.
5. **Start the reader.** Run `node src/memory-service.ts --unit /absolute/private/unit 4319` in its own terminal, or set it up as a service on [macOS](docs/macos-service.md) or [Linux](docs/systemd-service.md). In a fresh chat, ask your AI to use Memoir startup and read your new index.
6. **Enable processing.** Follow [Processing](PROCESSING.md) to choose your provider, models and budget. Then send a harmless fact with its source, wait for processing to finish, and read the resulting page and source from a fresh chat.

## Update an existing memoir

Watch this repository's releases on GitHub to hear about new versions. You can ask your coding agent to do the update and report the loaded version and a successful readback. The full procedure is in [Update a native v0.4 installation](docs/install.md#update-a-native-v04-installation).

1. **Prepare.** Read the release notes for any required migration. Prepare the new release in its own directory and verify its `RELEASE` stamp. Keep the current version, private unit, host state, credentials, client configuration and endpoint.
2. **Stop and back up.** Let outstanding work finish. Stop the processor gracefully, then the reader and any other writers, including any service manager that would restart them. From the current release, `node src/unit-routine-backup.ts run /absolute/private/unit /absolute/private/backups` makes a database backup; check its receipt. Configuration and credentials need to be preserved separately.
3. **Update.** For a compatible same-schema update, run `node src/local-update.ts update --unit /absolute/private/unit --keep 3` from the new release and review the result. If it reports a fault, a hold or an incompatible schema, keep both versions and the receipt, and please open an issue before continuing.
4. **Restart and check.** Start the reader and processor from the new directory. Point your AI host's MCP arguments at the new code directory, keeping the same private configuration path, and restart its connection. Confirm the release each service reports, then open an earlier page and its source from a fresh conversation. If something fails after new writes, keep both states and open an issue for recovery guidance rather than rolling back.

On a Mac with an existing memoir, service settings and client configuration, the [complete Mac installation](docs/release-install.md#install-or-update-a-complete-mac-installation) installs and later updates the services, the MCP launcher and the Atlas and Orb apps with one command.

## Privacy

- **Your memoir stays on your machine.** When you run your own server, pages, sources, history and credentials live in the private directories you choose. The reader listens on loopback by default.
- **Processing sends material to your provider.** When you enable processing, the scribes and editor send the material they need to the provider you chose (currently OpenAI, through a ChatGPT subscription or an API key). You approve the models, prices and spending limits, and you can pause processing at any time.
- **Sharing is deliberate.** Your AI chooses which memoir each report goes to. Sources sent to a shared memoir become readable by its readers.
- **Clients keep your credentials local.** Atlas keeps the account token in its local Node process, not in the browser. Orb's default snapshot contains numbered pages and their links without page text; text is included only when you ask for a private copy.
- **Hosted memoirs.** If someone else runs the server for you, they operate it, and Memoir does not promise privacy from that server administrator.

## Learn more

- [The Manual](manual/README.md): the intended design and its current limits.
- [docs/](docs/): setup, operation, recovery and integration guides.

## Contributing

Contributions are very welcome. Please start with [Contributing](CONTRIBUTING.md), which explains how to run the checks and when to open an issue before a larger change. Coding agents working on Memoir should also read [AGENTS.md](AGENTS.md). Please keep real memoirs, credentials and private logs out of issues and patches; a fictional example works best.

## License

Memoir is available under the [MIT License](LICENSE.md). Refer to the license included in the revision you install. Third-party dependencies keep their own licenses.
