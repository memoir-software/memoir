# Run a Memoir client on its own computer

A client connects to the Memoir command endpoint for each account you select. The server may be on another computer. Obsidian Export also uses Python 3 on macOS or Linux to update the vault. A client needs Node 24.4 or later in the 24.x series. You can copy a built client directory to another computer and run it there with Node. Each package includes its dependencies and assets.

## Select accounts

Keep one private JSON file for the account secrets. For example, `accounts.json` might contain the following fictional connections.

```json
{
  "connections": [
    {"name": "studio", "endpoint": "https://studio.example/v1/commands", "token": "fictional-studio-secret"},
    {"name": "workshop", "endpoint": "https://workshop.example/v1/commands", "token": "fictional-workshop-secret"}
  ]
}
```

Give each client its own private settings file. Put it alongside the account file for this example.

```json
{"accountsFile": "accounts.json", "accounts": ["workshop"]}
```

Names are case-sensitive local selectors. List one to 32 distinct accounts in viewing order. A second client can deliberately use the same file with `["studio", "workshop"]`. An unknown or repeated name is an error. A client's settings file resolves `accountsFile` relative to its own directory. Protect both files with mode 600 and use paths without symbolic links. Keep account secrets off the command line and out of browser pages and exported notes.

A connection uses HTTPS, or HTTP on loopback, with a command path ending in `/v1/commands`. For a placed account, keep its operator-supplied `identity` and complete signed-route configuration. It can carry an explicit `endpoint` and `placement`, or an `identity` and `lifecycle` path to the recipient's trusted routing store. A relative lifecycle path resolves beside the account file. Every authenticated call to a placed account first challenges the endpoint with a fresh nonce and checks its signature against the pinned identity. Failed proof, a deleted route, or an unverified replacement sends no account token to that endpoint.

An account can also name its memoir with an `identity` and no placement. That is what creating a memoir returns: a new memoir has no placement signing key, so there is nothing to prove yet. The name is then a pin. Each client compares it with the memoir that answers the account's contract before asking anything else, and refuses an address that answers for another memoir. A pin does not protect the token, which travels with that first request; only a placement proves the endpoint before the token leaves. The MCP client makes the same comparison whenever the contract reports an identity, as every server since v0.4.2 does for an ordinary token; unlike the other clients, it accepts a contract that reports neither an identity nor routes.

MCP settings may also specify `startup` (an array of selected names whose indexes open by default) and the existing `startupPages` option. Hosted MCP can use `accountsFile` and `accounts` inside each independently authenticated bundle. Keep the MCP settings filename and location when converting an existing installation so its context database stays beside it. Keep the same selected connection names and routes for the same participants. Existing inline MCP configurations and viewer connection files remain supported.

## Build and launch one package

From the contributor checkout, install the pinned build dependencies with `bash tools/install-deps.sh` and `npm ci --prefix clients`. For Atlas also run `npm ci --prefix clients/atlas` to build its browser interface. Choose a new output directory with an existing parent.

```sh
node clients/build.mjs orb /path/to/memoir-orb
node clients/build.mjs atlas /path/to/memoir-atlas
node clients/build.mjs mcp /path/to/memoir-mcp
node clients/build.mjs obsidian /path/to/memoir-obsidian
node clients/build.mjs menu /path/to/memoir-menu
```

Copy only the desired output directory to the client computer. Open a terminal in that directory.

| Client | Launch |
| --- | --- |
| Orb | `npm start -- --settings /private/orb.json --out snapshot.html`. Open the HTML file in your browser. |
| Atlas | `npm start -- --settings /private/atlas.json`. Open the loopback address it prints. |
| MCP | Configure the AI host's stdio command as `node` with the absolute paths to `bin/memoir-mcp.mjs` and your private MCP settings as the two arguments. For a hosted binding, append `--listen PORT`. |
| Obsidian Export | `npm start -- --settings /private/export.json` runs one update. |
| Memoir Menu status | `npm start -- --settings /private/menu.json` prints one JSON report of the selected accounts: whether each server answers, whether the account is accepted, what is being written and whether an AI host has read the memoir. It never prints a credential. The Mac app in `clients/menu` shows this report. |

Orb's portable default contains numbered pages, relationships and coarse recency. Add `--private-details` to include page text and account reading activity. An existing snapshot opens offline. A refresh requires a reachable account. Atlas requests live content from its loopback browser interface. Discarding a package removes the application code. The private settings, credentials, MCP state and any saved snapshots reside at their separately chosen locations.

## Existing Mac installation

The development-channel Mac installer builds four relocatable packages and points its Finder apps, Atlas service and MCP launcher at them. With the default installation root, `~/.memoir-mac/current/obsidian` runs a single vault refresh. The installer seeds each client’s settings under `~/.memoir-mac/client-settings` and preserves edits on later updates. When you supply MCP settings already using `accountsFile`, that original file remains the MCP settings file. The other clients can choose their own accounts.

An existing private inline MCP connection file can serve as the shared accounts file. Its legacy startup choices seed the MCP settings on the first install. Other clients ignore those choices. The MCP launcher uses `--state-for PRIOR_CONFIG` to locate the existing conversation store. Rotating a secret in the shared file reaches each client using it. The menu retains its named sign-in records and verifies the corresponding credentials when launching Atlas or signed status.

The first install copies the existing menu’s Obsidian vault path and memoir selection when present. Otherwise, set `vault` in the export settings before the first refresh. An explicitly empty selection leaves the vault untouched.

## Choose an Obsidian vault

Add `"vault": "/path/to/existing-vault"` to the export settings. Use an empty directory or a vault previously generated by the companion menu. By default the mirror refreshes the home memoir of each selected account. To track specific readable memoirs, add a `memoirs` array of stable IDs from the account's `memoirs` command with `ids: true`. Relative vault paths resolve beside the settings file.

Each memoir has its own directory. The root index links to the exported memoirs. Existing generated notes refresh when their contents still match the last export. A local edit prevents that memoir's refresh and the command identifies the conflicting note. Another selected memoir can still update. An unavailable server leaves its last copy in place. Old notes with local changes and unrelated files stay in the vault. Run the command again when you want another snapshot.
