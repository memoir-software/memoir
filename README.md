# Memoir

Memoir lets your AI save sourced knowledge and read it back in a later conversation, from the same AI host or another supported one.

A memoir is a memory kept as connected Markdown pages. An AI working with you sends what it learned, with the sources it rests on. Internal AI workers, called scribes and editors, write that into the pages, keep them organized and record the evidence and history behind each change. Any AI you authorize can then read the pages, and so can you.

What it is for, condensed from the [Manual](manual/README.md):

- **Memoir turns what AIs learn into lasting knowledge.** It preserves what they learn from their work and from you, and maintains that knowledge so they can build on it over time. People should be able to inspect and enjoy reading it as it grows. Evidence and history make it auditable. You control what stays private, what is shared, and which people and AIs can use it.
- **Memoir replaces AI skills.** The guidance you would write and maintain in a skill grows through working with the AI: explain how you want a task approached, then correct it as you work together. In a memoir shared by a team, one person's useful correction can improve how everyone's AIs work.
- **Projects build on connected knowledge.** An AI joining a project can find what has been tried, what failed, which decisions were made and why, and what remains unresolved, within the access limits you choose.

The Manual describes the intended product and says where the software does not reach it yet.

## Status

Beta. The current release series is 0.4; versions are the `v0.4.x` tags on the [Releases](https://github.com/memoir-software/memoir/releases) page. Memoir is installed from this repository and is not published to npm. It is available under the [MIT License](LICENSE.md).

Installation has been rehearsed on macOS and on Ubuntu 24.04 with fictional data. Expect to work with a coding agent and a terminal: there is no one-click installer for a new memoir.

## What it needs

- **Node 24.4 or newer in the 24.x series**, with Git and Bash, on macOS or Linux.
- **An AI host that speaks MCP.** The guides cover Claude Code, Codex, ChatGPT and Claude.ai; [what has been checked on each](docs/start-here.md#choose-where-to-start) differs.
- **A provider for saving.** Reading and sending need none. Turning what was sent into pages runs internal AI workers, which today use OpenAI models only, through a ChatGPT subscription or an OpenAI API key ([Processing](PROCESSING.md)).

Your machine stores the memoir. Enabling the internal AI workers sends the material they need to the provider you chose. You approve the provider, the models and a budget before enabling them.

## Try it

Two viewers run on fictional data, with no server, account or provider.

```sh
git clone https://github.com/memoir-software/memoir.git
cd memoir
npm ci
```

`npm ci` installs about 630 MB of pinned dependencies. Most of the checkout's own size is test fixtures.

**Orb** draws a memoir's shape into one HTML file that opens offline:

```sh
node clients/orb/orb.mjs --demo --out demo-orb.html
```

Open `demo-orb.html` in a browser. It holds two fictional memoirs.

**Atlas** is an explorer for pages, links, reading activity and editorial history:

```sh
cd clients/atlas
npm ci
npm run build
npm run demo
```

It prints a loopback address to open in a browser, and serves a fictional company's memoir until you stop it with Ctrl-C.

To run a memoir of your own, follow [Install or update your own Memoir](docs/install.md). A coding agent with shell access can do it with you.

## Where things live

| Path | What is there |
| --- | --- |
| [`src/`](src) | The server, the MCP client and the runtime of the internal AI workers, in TypeScript that Node runs directly. `src/engine/` is the memory engine. [The implementation guide](docs/implementation.md) is the map. |
| [`clients/`](clients/README.md) | The four clients that ship with Memoir: the MCP client, Atlas, Orb and the Obsidian export. |
| [`instructions/`](instructions) | The system pages the server delivers to AIs in each role: outside assistants, scribes, editors, reviewers. The server loads every `.md` file in the folder as a page, and `manifest.json` names each role's entry page. They are executable teaching, not documentation. |
| [`manual/`](manual/README.md) | The Manual: what Memoir is meant to do and why. It is the source of truth for intent; code and tests show what is built. |
| [`docs/`](docs/README.md) | Guides for using, installing, operating and extending Memoir, with an index by reader. |
| [`test/`](test/README.md) | Behavioral tests and their fictional fixtures. |
| [`tools/`](tools/README.md) | The test runner, installers, trial drivers, diagnostics and fixture generators. |
| [`deploy/`](deploy/README.md) | The maintainers' own deployment scripts. Not an install path. |
| [`public/`](public/README.md) | The icons a server serves. |
| `runtime.json`, `runtime.api-keys.example.json`, `processing.example.json` | Templates for the private model and processing configuration ([Processing](PROCESSING.md)). Copy them; do not put credentials in the checkout. |

## Read next

- [Install or update your own Memoir](docs/install.md), then [Processing](PROCESSING.md) to enable saving.
- [Start using hosted Memoir](docs/start-here.md), if someone else runs the server.
- [The Manual](manual/README.md), for the design and its reasons.
- [Contributing](CONTRIBUTING.md) and [Working on Memoir](AGENTS.md), to change the code.
- [Security](SECURITY.md), to report a vulnerability privately.
