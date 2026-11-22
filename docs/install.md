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
ChatGPT subscription or an OpenAI API key. When you enable processing, Memoir
sends the material needed by internal scribes and editors to the selected
provider. Confirm the models, applicable charges and inference limits before
enabling it. Enter credentials on the machine through the steps below.

## 1. Prepare the code and private paths

Use Git, Bash and Node 24.4 or later within Node 24. Use
[release preparation](release-install.md) with the exact reviewed stable tag
and full commit. For a rehearsal before a tag exists, use a clean checkout of
the reviewed commit with its pinned dependencies and record the commit
separately. Keep either code directory fixed while a service or client uses it.

Create one new mode-0700 directory outside source, shared folders and synced
storage. Use its real absolute path with no symlink components. On Linux use a
simple path without spaces and do the private setup as the existing service
account. Run each step from the prepared package root (the release's `next/`
directory or the development checkout). The examples use these locations.

| Under your private root | Purpose |
| --- | --- |
| `memoir/` and its sibling placement catalog | The existing memoir and its local storage authority |
| `host.sqlite` | The processor's on/off switch and host state |
| `client/client.json` and its adjacent `.state` | The MCP connection and its surviving contexts |
| `provider/`, `runtime.json`, `processing.json` | Provider credentials, model settings and processing policy |
| `service-spec.json`, `service-RELEASE/` | Stable service settings and generated files for each code release |

Use `umask 077` for the private setup and create `client/` and `provider/` with
mode 0700. Keep the same root and connection path
afterwards. Keep the actual Node path, code directory, reader port and exact
service names in the private installation notes so an updater can identify
what is installed.

## 2. Create the memoir and the client

Use [create and connect](unit-setup.md#create-and-connect) with the new
`memoir/` path, the owner request JSON and the operation key of your choice.
Use port 4319 if free. Skip the foreground reader command if you are setting
up the service in step 4. Use the returned `connection` file path to install the
dedicated `client/client.json` using that section's stdio setup. Its local
script handles the generated credential without displaying it. Keep the same
creation request and operation key if creation is interrupted.

In the coding host configure the Memoir MCP command as the absolute Node
executable with two arguments, the absolute path to `src/client-main.ts` in
this release and the absolute path to `client/client.json`. Keep the client
configuration path fixed across releases. The reader runs in step 4.

## 3. Select OpenAI credentials and set processing limits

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

Use the completed `processing.example.json` as the shape for the private
`processing.json`. Point `runtime` at your private model configuration and
`privateStateRoot` at the absolute `provider/` directory. Use one resource
name consistently, for example `openai`. Omit `ordinaryMemoirs`, keep finite
call ceilings and select `parallelTurns: 1` for the first check.
Prepare the prices, unknown-usage bound and explicitly approved initial balance
using [dollar accounting](dollar-accounting.md#configure-prices-and-amounts).
While processing is stopped, follow the
[unit's dollar cutover](dollar-accounting.md#review-and-apply-an-explicit-cutover)
and save the returned `processing` object as the private configuration.
Create the resource in the paused state.

```sh
node src/local-admin.ts host-resource /absolute/private/host.sqlite openai paused
```

## 4. Start and verify

Use the [macOS LaunchAgent procedure](macos-service.md#prepare-files) or
[Linux systemd procedure](systemd-service.md#prepare-as-the-selected-service-identity).
Supply the same memoir, host state, processing file and port in
`service-spec.json`. Prepare the two files in a new `service-RELEASE/` directory,
then register them using the commands for that platform. Verify both services
loaded the intended code and that the processor reports ready. With the resource
paused, start the configured MCP client and issue `startup` followed by
`read` of the new memoir's index. Read the complete startup response and check
that it says startup completed. If it reports a preparation or connection
failure, inspect that result before trying another command. Record the context
ID for update verification.

When the owner has authorized inference, set the resource to `available`
using the same `host-resource` command. Send one small sourced contribution
through MCP, verify that the processing result shows it saved, and have a
fresh context read the resulting page. If a step fails, inspect the existing
receipt and service status before retrying. A ready process or accepted batch
alone is evidence of intake, while a successfully processed batch and read
establish that this installation can save through the selected provider.

## Update a native v0.4 installation

Use the same memoir directory, endpoint, account credential, client state,
provider files and settings. A compatible same-schema target can be installed
directly from the running patch even if intermediate patches were skipped.
Before stopping anything, review the target's published transition instructions
against the **installed** release and check for storage or configuration
changes. Preserve the old release and prepare the exact new one beside it.
Stop for a separate reviewed migration if the target needs a different storage
schema or declares another required transition.

1. Pause inference if needed to control when processing resumes. Stop and
   disable the installed processor and reader in the order described for
   [macOS](macos-service.md#stop-recover-update-and-remove) or
   [Linux](systemd-service.md#existing-linux-supervision-and-recovery). Stop
   any other writers and verify cessation and processor ownership release.
2. From the **new** code directory run
   `node src/local-update.ts update --unit /absolute/private/memoir --keep 3`.
   Follow the [update receipt and backup checks](local-update.md#offline-same-schema-v04-unit-update).
   This installs the target's teaching onto the current database. Stop and
   preserve the receipt if it reports a fault, a hold for review or an
   unexpected transition. The database-only snapshot has
   [recovery limits](local-update.md#offline-same-schema-v04-unit-update).
3. Prepare the same service spec into a new service directory with the new
   code. Replace only the matching stopped registrations after reviewing the
   generated changes. Start and verify both services point to the target.
   Point the host's MCP command at the new absolute `src/client-main.ts` path
   and restart it with the same private config path and adjacent state. Resolve
   any release-specific configuration changes before enabling inference.
4. Check the loaded release of each changed process. Read from the original
   MCP context and check that previously accepted work is still present.
   Start a fresh context and read again. Review the processor receipt before
   restoring its intended availability. After new writes, preserve both states
   and use reviewed recovery if something fails.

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
