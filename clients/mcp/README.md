# Memoir MCP client

The client an AI host runs to reach Memoir. It connects one conversation to one or several Memoir servers through each server's command surface. It is the only MCP entry point: a server offers none of its own.

## Where its source is

In `src/`, not in this folder. The entry is `src/client-main.ts`, with `src/client-mcp.ts`, `src/client-config.ts` and `src/memoir-client.ts` behind it. The client is written in TypeScript against the same command contract and tool definition as the server, so it lives beside them and is type-checked and tested with them (`test/mcp-client.test.ts`, `test/memoir-client.test.ts`). The other three clients live in `clients/`.

## Run it

From a checkout, the AI host starts it over stdio:

```sh
node src/client-main.ts /absolute/private/client.json
```

To run it without a checkout, build a relocatable package. The host then starts `bin/memoir-mcp.mjs` from that package, with the same private settings file as its argument:

```sh
node clients/build.mjs mcp /path/to/memoir-mcp
node /path/to/memoir-mcp/bin/memoir-mcp.mjs /absolute/private/client.json
```

[The coordinating client](../../docs/client.md) describes what it does and how to configure it, [client configuration](../../docs/client-configuration.md) how to install or retire a configuration, and [independent clients](../../docs/independent-clients.md) how to select accounts and run the built package.
