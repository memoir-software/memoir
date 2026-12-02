# Memoir clients

Everything that talks to a Memoir server is a client. A server exposes one authenticated command surface, `POST /v1/commands`. An AI host, a viewer for people and an export all reach it the same way, with an account credential, and the server checks permission for each operation. No client needs an administrator credential or access to the server's database.

Five clients ship with Memoir.

| Client | What it is for | Source |
| --- | --- | --- |
| [MCP client](mcp/README.md) | Connects an AI host to one or several Memoir servers. It is how an AI reads and saves. | `src/client-main.ts` and the modules it imports |
| [Atlas](atlas/README.md) | A read-only explorer in the browser. It shows one signed-in account at a time: pages, links, reading activity and, for an owner, editorial history. | `clients/atlas/` |
| [Orb](orb/README.md) | A drawing of a memoir's shape, saved as one HTML file that opens offline. | `clients/orb/` |
| Obsidian Export | Copies each selected account's home memoir, or the readable memoirs you list, into an Obsidian vault as notes. | `clients/obsidian/` |
| [Memoir Menu](menu/README.md) | A macOS menu bar app that shows whether each selected memoir is working: server, account, AI host and processing. It holds no credential: a small status package reads the same private settings and accounts file as the other clients. | `clients/menu/` |

Atlas and Orb both run on fictional data without a server or a provider: see their READMEs for the demo commands. Memoir Menu is built on a Mac with `clients/menu/build.sh`; it opens the installed Orb and Atlas and does not carry copies of them.

## What else is here

- `common/` holds what Atlas, Orb, the export and Memoir Menu's status package share: account selection for the viewers (`accounts.mjs`), the command transport (`transport.mjs`) and the viewers' brand (`brand.css`, `brand.mjs`). The MCP client uses none of it.
- `build.mjs` builds one client as a relocatable package: `node clients/build.mjs (orb | atlas | mcp | obsidian | menu) NEW_DIRECTORY`. A package runs with Node alone; the Obsidian export also uses Python 3. The `menu` package is the status report that the Mac app shows; it prints one JSON object and can be run by itself.
- `test/` checks the built packages and the installed settings.

## Where to go next

- [Run a client on its own computer](../docs/independent-clients.md): select accounts, build a package and launch it.
- [Build your own Memoir UI](../docs/custom-ui.md) and [Integrate an app or agent system](../docs/bridge-building.md): the contract for writing another client.
- [Visualizing a memoir](../manual/visualizations.md): what Atlas and Orb must keep doing.
