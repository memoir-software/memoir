# Install or update your own Memoir

Already running v0.3? Start with the [operator and coding-agent transition guide](v03-operator-transition.md)
before creating a unit or changing a service.

Use this route for one new native v0.4 memoir on a Mac or a Linux machine with
systemd. A coding agent with shell access to that machine can follow it. macOS
uses your login session and serves while the Mac is awake. Linux uses system
services under a non-root account and can serve without an interactive login.
The default reader listens on loopback. Run the AI host's stdio MCP client on
the same machine, or plan a separate [HTTPS setup](public-https.md) if the
client needs to reach the reader from another machine.

Give the agent access to this source checkout and the intended
machine. Choose a memoir name, an owner display name and either an eligible
ChatGPT subscription, an OpenAI API key or an Anthropic API key. When you enable processing, Memoir
sends the material needed by internal scribes and editors to the selected
provider. Confirm the models, applicable charges and inference limits before
enabling it. Enter credentials on the machine through the steps below.

A request you can give the agent:

> Install this tagged Memoir release locally for me. Follow these steps with me. Keep my credentials on my machine. Ask me to approve the provider and budget before enabling processing. Confirm that a fresh chat can read back a fact and its source.

You need Git, Bash and Node 24.4 or newer in the 24.x series.

## 1. Prepare the code and private paths

Choose a [stable release or verified development checkout](release-install.md#choose-stable-or-development) and record its full commit. That guide installs the pinned dependencies in a separate directory. Keep either code directory fixed while a service or client uses it.

Create one new mode-0700 directory outside source, shared folders and synced
storage. Use its real absolute path with no symlink components. On macOS keep
it outside Desktop, Documents and Downloads. On Linux use a
simple path without spaces and do the private setup as the existing service
account. Run each step from the prepared package root (the release's `next/`
directory or the development checkout). The examples use these locations.

| Under your private root | Purpose |
| --- | --- |
| `unit/` and its sibling placement catalog | The memoir and its local storage authority. Creation makes this directory. |
| `host/state.sqlite` | The processor's on/off switch and host state |
| `client/client.json` and its adjacent `.state` | The MCP connection and its surviving contexts |
| `provider/`, `runtime.json`, `processing.json` | Provider credentials, model settings and processing policy |
| `service-spec.json`, `service-RELEASE/` | Stable service settings and generated files for each code release, when you run services |

Use `umask 077` for the private setup and create `client/`, `provider/` and
`host/` with mode 0700. Keep the same root and connection path
afterwards. Keep the actual Node path, code directory, reader port and exact
service names in the private installation notes so an updater can identify
what is installed.

## 2. Create the memoir and the client

Write a private JSON file with the memoir's name, the owner's display name and
a free local port. Use port 4319 if free.

```json
{"name":"My memoir","account":"Owner","endpoint":"http://127.0.0.1:4319/v1/commands"}
```

Create the unit in a directory that does not exist yet. The second argument is
an operation key of your choice.

```sh
node src/local-admin.ts unit-create /absolute/private/unit my-memoir /absolute/private/create.json
```

Retain its receipt, the memoir ID and the `connection` file path it returns.
The command does not display the generated credential. If creation is
interrupted, retry with the identical request, path and operation key.
[Create and connect](unit-setup.md#create-and-connect) gives the recovery
limits.

Install the returned connection in a dedicated client. Replace the first path
below with the returned connection file. The script writes the credential only
to the new private request file.

```sh
node --input-type=module - /absolute/private/unit/connection.json /absolute/private/client/install.json <<'JS'
import {readFileSync, writeFileSync} from 'node:fs';
const [entry, request] = process.argv.slice(2);
const connection = JSON.parse(readFileSync(entry, 'utf8'));
writeFileSync(request, JSON.stringify({mode:'stdio', expectedHash:null,
  configuration:{connections:[connection]}}), {flag:'wx', mode:0o600});
JS
node src/local-admin.ts client-config /absolute/private/client/client.json my-client /absolute/private/client/install.json --dry-run
node src/local-admin.ts client-config /absolute/private/client/client.json my-client /absolute/private/client/install.json
```

In the AI host add a stdio MCP server named `memoir`. Its command is the
absolute Node executable. Its two arguments are the absolute path to
`src/client-main.ts` in this release and the absolute path to
`client/client.json`. Keep the client configuration path and its adjacent
state fixed across releases. The reader starts in step 4.

## 3. Select OpenAI credentials and set processing limits

Reading and sending work without this step; saving sent contributions into
pages needs it. Dollar accounting prices OpenAI's Responses protocols and
Anthropic Messages today ([prices](dollar-accounting.md#configure-prices-and-amounts)),
so the internal workers run on OpenAI models, through a ChatGPT subscription
or an OpenAI API key, or on Anthropic models through an Anthropic API key.
[Processing](../PROCESSING.md) gives the same procedure as a
numbered list with its commands.

Copy `runtime.json` to the private root and use the chosen route below.
Model names in the example are starting selections. Check availability and
the supported reasoning effort on the chosen route. Use the same approved
model for several roles if that simplifies the first install.

- **ChatGPT subscription.** Keep the `chatgpt-subscription` adapter and
  `credentialRef: "chatgpt"`. If the machine has a desktop browser, the
  subscription owner runs `node src/connect.ts login /absolute/private/provider/chatgpt`
  and completes the browser sign-in. Keep the command running until it
  completes. For a headless server, follow [manual browser sign-in over SSH](implementation.md#sign-in-on-a-headless-server)
  from your own private terminal. Choose the API-key route if you cannot open
  the sign-in page and reach the loopback callback. Use
  `node src/connect.ts models /absolute/private/provider/chatgpt` to check the
  granted catalog. [Subscription details](implementation.md#connect-a-chatgpt-subscription)
  cover provider eligibility and recovery.
- **OpenAI API key.** Set the selected connection to
  `{"adapter":"api-key","provider":"openai","credentialRef":"file:openai.json"}`.
  Keep the workloads pointed at that connection. The operator writes
  `provider/openai.json` locally with exactly one `apiKey` field containing
  the key. The service account must own the directory and mode-0600 key file.
  Use a private editor or secret-management tool and pass only the filename
  to the agent. The processor checks and reads the file when making a request.
  Sign-in and key use are separate choices with separate provider terms and
  billing. Each route uses only its selected credential.
- **Anthropic API key.** Copy `runtime.anthropic.example.json` instead of
  `runtime.json`. Its connection is
  `{"adapter":"api-key","provider":"anthropic","credentialRef":"file:anthropic.json"}`;
  the operator writes `provider/anthropic.json` the same way as the OpenAI
  key file. Claude Opus 5.5, Sonnet 5.5 and Haiku 5.5 accept thinking levels
  `low` to `max`; `off` and `minimal` are refused before any call.

Use the completed `processing.example.json` as the shape for the private
`processing.json`. Point `runtime` at your private model configuration and
`privateStateRoot` at the absolute `provider/` directory. Use one resource
name consistently, for example `openai`. Omit `ordinaryMemoirs`, keep finite
call ceilings and select `parallelTurns: 1` for the first check.
The example's null unknown-usage bound and empty price list are placeholders
that refuse to load until you fill them.
Prepare the prices, unknown-usage bound and explicitly approved initial balance
using [dollar accounting](dollar-accounting.md#configure-prices-and-amounts).
While processing is stopped, follow the
[unit's dollar cutover](dollar-accounting.md#review-and-apply-an-explicit-cutover)
and save the returned `processing` object as the private configuration.
Create the resource in the paused state.

```sh
node src/local-admin.ts host-resource /absolute/private/host/state.sqlite openai paused
```

## 4. Start and verify

Run the reader and the processor either in two terminals or as services. Both
ways use the same unit, host state, processing file and port.

**In two terminals.** This serves while the terminals stay open and the
machine is awake.

```sh
node src/memory-service.ts --unit /absolute/private/unit 4319
node src/local-process.ts watch --unit /absolute/private/unit /absolute/private/processing.json --host-state /absolute/private/host/state.sqlite
```

Reading needs only the first command. Start the second once step 3 is done.
Use ordinary graceful termination (Ctrl-C) to stop either one.

**As services.** Use the [macOS LaunchAgent procedure](macos-service.md#prepare-files) or
[Linux systemd procedure](systemd-service.md#prepare-as-the-selected-service-identity).
Supply the same memoir, host state, processing file and port in
`service-spec.json`. Prepare the two files in a new `service-RELEASE/` directory,
then register them using the commands for that platform.

Verify both processes loaded the intended code and that the processor reports
ready. With the resource
paused, start the configured MCP client and issue `startup` followed by
`read` of the new memoir's index: in a fresh chat, ask the AI to use Memoir
startup and read your new index. Read the complete startup response and check
that it says startup completed. If it reports a preparation or connection
failure, inspect that result before trying another command. Record the context
ID for update verification.

When the owner has authorized inference, set the resource to `available`
using the same `host-resource` command. Send one small, harmless sourced contribution
through MCP, verify that the processing result shows it saved, and have a
fresh context read the resulting page and its source. If a step fails, inspect the existing
receipt and service status before retrying. A ready process or accepted batch
alone is evidence of intake, while a successfully processed batch and read
establish that this installation can save through the selected provider.

## Update a native v0.4 installation

New versions appear on this repository's Releases page; GitHub's watch
settings can notify you of releases. You can ask your agent to perform the
update and report the loaded version and a successful readback.

Use the same memoir directory, endpoint, account credential, client state,
provider files and settings. A compatible same-schema target can be installed
directly from the running patch even if intermediate patches were skipped.
Before stopping anything, read the target's release notes and review its published transition instructions
against the **installed** release and check for storage or configuration
changes. Preserve the old release and prepare the exact new one beside it,
in its own directory, using the [release preparation guide](release-install.md),
and verify its `RELEASE` stamp.
Stop for a separate reviewed migration if the target needs a different storage
schema or declares another required transition.

1. Finish outstanding work. Pause inference if needed to control when processing resumes. Stop and
   disable the installed processor and reader in the order described for
   [macOS](macos-service.md#stop-recover-update-and-remove) or
   [Linux](systemd-service.md#existing-linux-supervision-and-recovery). For
   processes in terminals, stop the processor gracefully, then the reader. Stop
   any other writers and any service manager that restarts them automatically,
   and verify cessation and processor ownership release.
2. Keep the private configuration and credentials, and take a verified backup.
   From the **current** code directory,
   `node src/unit-routine-backup.ts run /absolute/private/unit /absolute/private/backups`
   makes a native unit database backup. On its first run the backup directory
   must not exist yet; later runs add to it. Check its receipt. The backup
   holds the database only: configuration and credentials need their own
   preservation.
3. From the **new** code directory run
   `node src/local-update.ts update --unit /absolute/private/unit --keep 3`.
   Follow the [update receipt and backup checks](local-update.md#offline-same-schema-v04-unit-update).
   This installs the target's teaching onto the current database. Stop and
   preserve both versions and the receipt if it reports a fault, a hold for
   review, an incompatible schema or an unexpected transition. Before
   continuing, [open an issue](https://github.com/memoir-software/memoir/issues)
   that gives the reported state without private content (page text, paths or
   credentials). The database-only snapshot has
   [recovery limits](local-update.md#offline-same-schema-v04-unit-update).
4. Start the reader and processor from the new code directory. For services,
   prepare the same service spec into a new service directory with the new
   code. Replace only the matching stopped registrations after reviewing the
   generated changes. Start and verify both services point to the target.
   Point the host's MCP command at the new absolute `src/client-main.ts` path
   and restart it with the same private config path and adjacent state. Resolve
   any release-specific configuration changes before enabling inference.
5. Check the loaded release of each changed process. Read from the original
   MCP context and check that previously accepted work is still present.
   Start a fresh context and read an earlier page and its source again. Review the processor receipt before
   restoring its intended availability. After new writes, preserve both states
   and get reviewed recovery guidance before rolling back.

The Mac login-job and Ubuntu 24.04 systemd paths have been rehearsed using
isolated installations, paused processors and fictional intake. Each platform
completed a direct update between same-schema development commits and kept the
original MCP context and accepted batch. Clean installs with a fictional
file-backed API key reached processor readiness and authenticated MCP reading.
Published-release installation, real-provider saves and updates across storage
schemas require separate verification.

The [legacy Linux updater](server-update.md) applies to the older
shared-instance layout. Moving that layout to v0.4 uses the separate
[one-time conversion](v04-conversion.md).
