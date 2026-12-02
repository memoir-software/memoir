# Deployment scripts

The maintainers' own tooling for the hosted instances they run: a Mac that builds and tags a release and pushes it over SSH to a Linux server with systemd, and the server-side halves of that job. It is published because releases are made with it and the tests exercise it, not as a way to install Memoir. To run your own memoir, follow [Install or update your own Memoir](../docs/install.md); nothing there needs this folder.

[Deploy Memoir with one command](../docs/deploy.md) is the guide to these scripts. Site settings (hosts, accounts, instance names) live in a private file outside the repository.

| Files | What they do |
| --- | --- |
| `memoir-native-release.py`, `native_release*.py` | The release job for installed Linux units: plan, stage, switch services, record receipts and recover ([guide](../docs/deploy.md#release-installed-native-linux-units)). |
| `memoir-deploy.sh`, `server-deploy.sh`, `instances.sh`, `deploy-lock.sh`, `verify-accounts.ts` | The older one-command deploy of a shared instance from the administrator's Mac, and its server half ([guide](../docs/deploy.md#deploy-a-legacy-shared-instance)). |
| `mcp-client-deploy.sh`, `mcp-client-code.ts` | Moving the hosted MCP client to a new release when its code changed. |
| `release-archive.sh`, `release-version.sh` | The release tree of one commit as an archive, and its version tag. The [release preparation guide](../docs/release-install.md) uses the first. |
| `memoir-backup.sh`, `scheduled-backup.sh` | Off-server copies and the scheduled backup of a deployed instance. |
| `memoir-server.sh`, `memoir-feedback.sh`, `render-feedback.sh` | Administration questions over SSH, and the developer feedback command installed on the server. |
| `prune-releases.sh`, `prune-deps.sh`, `references.sh`, `named.sh`, `conversion-state.sh` | Housekeeping: old releases and dependency directories, what still uses a path, and the state an interrupted storage conversion left. |
| `memoir-update.sh` | The updater for an independently run server in the older layout ([guide](../docs/server-update.md)). |
| `Caddyfile` | The HTTPS proxy configuration described in [Publish Memoir over HTTPS](../docs/public-https.md). |

Several of these scripts say "this Mac" or assume `launchd`, `caffeinate` and BSD tools: they were written for one operating setup. The files of this folder are part of every release archive, and the release job verifies them against the tested commit.
