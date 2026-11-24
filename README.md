# Memoir

Memoir lets your AI save sourced knowledge and read it from a later conversation. This revision is available under the [MIT License](LICENSE.md). Refer to the license included in the revision you install. Your machine stores the memoir. Enabling its internal AI workers sends the material they need to your chosen provider.

Explore a fictional memoir with [Atlas](visualizations/atlas/README.md), or make a shareable [Orb](visualizations/orb/README.md). To work on Memoir, start with [Contributing](CONTRIBUTING.md) and the [Manual](manual/README.md).

## Install a release

Give your coding agent this request:

> Install this tagged Memoir release locally for me. Follow these steps with me. Keep my credentials on my machine. Ask me to approve the provider and budget before enabling processing. Confirm that a fresh chat can read back a fact and its source.

Use Git, Bash and Node 24.4 or newer in the **24.x** series. Follow the [release preparation guide](docs/release-install.md) to choose the latest stable release or a verified development checkout and install its pinned dependencies in a separate directory.

1. Set `umask 077`. Under a new private, non-synced directory outside the code, create a client directory, a provider directory and a host-state directory. Use real absolute paths without symlinks. On macOS keep them outside Desktop, Documents and Downloads. The commands below run from the new release directory.
2. Create a private JSON file containing your chosen names and a free local port, for example `{"name":"My memoir","account":"Owner","endpoint":"http://127.0.0.1:4319/v1/commands"}`. Run `node src/local-admin.ts unit-create /absolute/private/unit my-memoir /absolute/private/create.json`. Retain its receipt, unit ID and connection file path. If interrupted, retry with the identical request, path and operation key.
3. Install the connection in a dedicated client. Replace the paths below with the actual returned connection file and new private client directory.

```sh
node --input-type=module - /absolute/private/connection.json /absolute/private/client/install.json <<'JS'
import {readFileSync, writeFileSync} from 'node:fs';
const [entry, request] = process.argv.slice(2);
const connection = JSON.parse(readFileSync(entry, 'utf8'));
writeFileSync(request, JSON.stringify({mode:'stdio', expectedHash:null,
  configuration:{connections:[connection]}}), {flag:'wx', mode:0o600});
JS
node src/local-admin.ts client-config /absolute/private/client/client.json my-client /absolute/private/client/install.json --dry-run
node src/local-admin.ts client-config /absolute/private/client/client.json my-client /absolute/private/client/install.json
```

4. Run `node src/memory-service.ts --unit /absolute/private/unit 4319` in a dedicated terminal. In your AI host add a stdio MCP server named `memoir`. Its command is the absolute Node executable. Its two arguments are the absolute path to this release’s `src/client-main.ts` and the absolute path to the private `client.json`. Keep that config and its adjacent state across updates. In a fresh chat ask the agent to use Memoir startup and read your new index.
5. Follow [Processing](PROCESSING.md) to enable saves with your own provider. The reader and processor run in separate terminals while your machine is awake. Send a harmless fact with its source, wait for processing to finish and read the resulting page and source from a fresh chat.

## Update an existing memoir

Use GitHub’s watch settings to subscribe to releases or check this repository’s Releases page. Ask your agent to perform the update and report the loaded version and a successful readback.

1. Read the new release notes for any required migration. Keep the current version available. Prepare the new tagged revision in its own directory using the release preparation guide and verify its RELEASE stamp. Keep the same private unit, host state, credentials, client configuration and endpoint.
2. Finish outstanding work. Stop the processor gracefully, then the reader and any other writers. Stop any service manager that automatically restarts them and verify all have stopped. Keep private configuration and credentials and a verified backup. From the current release, `node src/unit-routine-backup.ts run /absolute/private/unit /absolute/private/backups` makes a native unit database backup in a dedicated private backup directory. Check its receipt. Configuration and credentials require separate preservation.
3. For a compatible same-schema update, run `node src/local-update.ts update --unit /absolute/private/unit --keep 3` from the new release. Review the result and backup. If it reports a fault, hold or incompatible schema, preserve both versions and the receipt and contact the beta maintainer before continuing.
4. Start the reader and processor from the new directory. Change the AI host’s MCP executable arguments to the new code directory, keeping the original private config path. Restart its connection. Confirm the release reported by each service, then open your earlier page and source from a fresh conversation. After new writes, retain both states and get recovery guidance before rolling back.
