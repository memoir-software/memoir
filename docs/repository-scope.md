# What ships with Memoir

The repository contains the server, system instructions, operator tools, Manual and the four [clients](../clients/README.md): the coordinating MCP client, both [human-facing viewers](../manual/visualizations.md) and the Obsidian export. The [contributor guide](../CONTRIBUTING.md) explains where to propose changes.

Memoir servers expose one authenticated account command surface. AI hosts connect through the coordinating MCP client. Atlas uses account commands for inspection. Orb obtains a current-page snapshot and converts it into a portable drawing. A host’s native app, optional hooks, database, account credentials and deployment configuration belong to that installation.

Use the [integration guide](bridge-building.md) and [human UI contract](custom-ui.md) to build other clients. Provider adapters and internal worker dispatch belong to the core runtime.
