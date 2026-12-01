# Guides

Every file in this folder, grouped by who reads it. The [Manual](../manual/README.md) states what Memoir is meant to do; these guides say how to install, run, extend and change what is built. Many were written while v0.4 was being developed and still call it a "candidate" or "native" unit: that is the current product. Commands in them use fictional names and placeholder paths.

New here? Hand [Set up Memoir with your coding agent](agent-onboarding.md) to your coding agent to run your own, or follow [Install or update your own Memoir](install.md) by hand. Read [Start using hosted Memoir](start-here.md) if someone else runs the server.

## Using a memoir

For a person whose AI reads and saves through Memoir.

| Guide | What it covers |
| --- | --- |
| [start-here.md](start-here.md) | Getting access to a memoir that someone else hosts, and the pack to hand your AI. |
| [onboarding-assistant.md](onboarding-assistant.md) | The brief your own AI follows to set that access up. |
| [hosted-client.md](hosted-client.md) | The short version for Claude Code or Codex with an HTTPS endpoint and a token. |
| [connect-chatgpt-claude.md](connect-chatgpt-claude.md) | Adding Memoir to ChatGPT or Claude.ai as a connector with an OAuth login. |
| [direct-hosts.md](direct-hosts.md) | Configuring Claude Code, Codex and other hosts that take an MCP connection directly. |
| [first-use.md](first-use.md) | A first fictional contribution to try after setup. |
| [readable-export.md](readable-export.md) | Browsing pages, earlier revisions and evidence as Markdown files in Obsidian. |
| [independent-clients.md](independent-clients.md) | Running Atlas, Orb, the MCP client or the Obsidian export on its own computer. |
| [owner-and-feedback.md](owner-and-feedback.md) | How an owner directs the care of a memoir, and the optional test mode that sends feedback to developers. |
| [history.md](history.md) | Tracing a remembered claim to its publication, evidence and earlier versions. |
| [dated-reviews.md](dated-reviews.md) | Reminders that bring a dated passage back for review. |

## Installing and running a server

For the operator of one memoir or several. These need shell access to the machine and stay outside the ordinary tool interface.

| Guide | What it covers |
| --- | --- |
| [agent-onboarding.md](agent-onboarding.md) | The same route written for your coding agent: nine stages from the first question to a daily feed, each with a clear "done". |
| [install.md](install.md) | The whole route for one new memoir on a Mac or a Linux machine, and updating it. |
| [release-install.md](release-install.md) | Preparing a published release or a verified development checkout to install from; the complete Mac installer. |
| [unit-setup.md](unit-setup.md) | Creating a unit, connecting a client, inspecting, binding and ending it: the reference behind the install route. |
| [memoir-creation.md](memoir-creation.md) | Adding another memoir on the same server. |
| [semantic-search.md](semantic-search.md) | For the administrator: how `find` matches whole pages by words and meaning, and how to enable it. |
| [local-processing.md](local-processing.md) | The processor that runs the internal AI workers: configuration, limits, pauses and recovery. |
| [dollar-accounting.md](dollar-accounting.md) | Prices, budgets and the cutover to dollar accounting. |
| [model-transition.md](model-transition.md) | Changing models or provider connections. |
| [provider-recovery.md](provider-recovery.md) | What happens on temporary provider failures and how work resumes. |
| [macos-service.md](macos-service.md) | Running the reader and processor as LaunchAgents in a macOS login session. |
| [systemd-service.md](systemd-service.md) | Preparing Linux system services for a unit. |
| [remote-memory.md](remote-memory.md) | Running the memory service and its private account operations. |
| [public-https.md](public-https.md) | Publishing a server and the MCP client over HTTPS, with OAuth for connector hosts. |
| [client.md](client.md) | The MCP client that connects one AI conversation to one or several servers. |
| [client-configuration.md](client-configuration.md) | Installing, replacing or retiring a client configuration. |
| [credentials.md](credentials.md) | Granting, replacing and revoking a participant's access. |
| [connection-scope.md](connection-scope.md) | Limiting a credential to named memoirs. |
| [connected-reading.md](connected-reading.md) | One AI context reading memoirs on independent servers. |
| [delegated-reading.md](delegated-reading.md) | Signed reading authorization between independent servers. |
| [delegated-administration.md](delegated-administration.md) | The administrator commands that configure signed reading. |
| [remote-worker-reading.md](remote-worker-reading.md) | An internal worker reading another server. |
| [local-update.md](local-update.md) | Updating a unit's fixed teaching from a new release; also earlier storage conversions. |
| [update-availability.md](update-availability.md) | Optional notices to an owner's AI that a newer version exists. |
| [unit-routine-backup.md](unit-routine-backup.md) | Routine database backups of a unit. |
| [unit-backup.md](unit-backup.md) | Capturing one unit database and checking a disposable copy. |
| [unit-restore.md](unit-restore.md) | Restoring an exact held snapshot at the same place. |
| [unit-move.md](unit-move.md) | Moving a unit to another host deliberately. |
| [memoir-transfer.md](memoir-transfer.md) | What replaced per-memoir export and import, and removing an old local copy. |
| [local-recovery.md](local-recovery.md) | Inspecting retained work and settling specific interrupted tasks. |
| [task-stop.md](task-stop.md) | Deliberately stopping one healthy paused task. |
| [recovery-inspection.md](recovery-inspection.md) | Establishing what an interrupted worker actually saved. |
| [installation-capture.md](installation-capture.md) | An experimental capture of named private directories. |
| [deploy.md](deploy.md) | The maintainers' one-command deployment to their own Linux server, kept with the scripts in [`deploy/`](../deploy/README.md). |

## Building on Memoir

For someone writing another client, bridge or interface.

| Guide | What it covers |
| --- | --- |
| [repository-scope.md](repository-scope.md) | What ships in this repository and what is left to other projects. |
| [bridge-building.md](bridge-building.md) | Integrating an app or an agent system: the command API, contexts and saving. |
| [custom-ui.md](custom-ui.md) | The account operations a menu, dashboard or export uses. |
| [hosted-menu.md](hosted-menu.md) | How a menu for people uses those operations. |

## Working on the code

For contributors. Start with [CONTRIBUTING](../CONTRIBUTING.md).

| Guide | What it covers |
| --- | --- |
| [implementation.md](implementation.md) | Working in the code: running the checks, connecting a provider, selecting models and driving the editorial work. |
| [testing.md](testing.md) | Which tests own which behavior, how to run them and what a change must pass. |
| [report-loop.md](report-loop.md) | A driver that studies report repair with fictional readers and a real model. |
| [editor-inspection.md](editor-inspection.md) | The editor's tools for exploring how a memoir is used. |
| [publication-freshness.md](publication-freshness.md) | When a reviewed change must be reviewed again before publication. |
| [prose-counts.md](prose-counts.md) | The page-size count that writers and reviewers receive. |
| [native-usage.md](native-usage.md) | A fictional experiment on token usage and context capacity before a request. |
| [model-input-storage.md](model-input-storage.md) | How exact model inputs are stored and inspected. |
| [snapshot-storage.md](snapshot-storage.md) | How review snapshots are stored and older ones compacted. |

## Design notes and measurements

Studies and records behind decisions. They describe the state at the time they were written.

| Note | What it records |
| --- | --- |
| [v04-foundation.md](v04-foundation.md) | The unit model introduced in v0.4, contract by contract. |
| [v04-contracts.md](v04-contracts.md) | The implementation boundary chosen for the v0.4 transition. |
| [v04-ownership.md](v04-ownership.md) | A source inventory of what each unit must own. |
| [v04-manual-map.md](v04-manual-map.md) | Which Manual chapters had been reconciled with v0.4, and what remained, when it was written. |
| [peer-publication.md](peer-publication.md) | An earlier study of publication across servers. |
| [backup-memory.md](backup-memory.md) | Memory use of the complete backup, measured on fictional data. |
| [complete-export-memory.md](complete-export-memory.md) | Memory use of the complete readable export, and its repair. |

## Installations made before v0.4

Mostly for an installation that already exists in the older shared-instance layout; a new installation follows none of these. The last two say what replaced the retired commands, and current guides link to them.

| Guide | What it covers |
| --- | --- |
| [v03-operator-transition.md](v03-operator-transition.md) | Moving a running v0.3 installation to v0.4. |
| [v04-conversion.md](v04-conversion.md) | The one-time import of v0.3 memory: its input and the importer. |
| [local-setup.md](local-setup.md) | Inspecting an existing legacy local instance. |
| [local-backup.md](local-backup.md) | Backing up and restoring a complete legacy local instance. |
| [backup.md](backup.md) | The database backup and restore commands under that route. |
| [server-update.md](server-update.md) | The updater for the older Linux deployment profile. |
| [memoir-removal.md](memoir-removal.md) | The read-only assessment behind removing a memoir in the older layout. |
| [failure-recovery.md](failure-recovery.md) | What remains of the retired failure-settlement commands. |
| [host-repair.md](host-repair.md) | What remains of the retired host-repair commands. |
