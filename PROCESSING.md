# Enable the internal AI workers

Use the private directories and unit from the [install guide](README.md). Keep all configuration, budgets and credential files outside the release. Enter secrets in a local private editor or through the provider sign-in screen.

1. Copy `runtime.json` or `runtime.api-keys.example.json` into the private directory as `runtime.json`. Select available models for your provider. For a ChatGPT subscription run `node src/connect.ts login /absolute/private/provider/chatgpt` and complete browser sign-in, then use `node src/connect.ts models /absolute/private/provider/chatgpt` to check the catalog. For an OpenAI API key, set the connection to `{"adapter":"api-key","provider":"openai","credentialRef":"file:openai.json"}` and put `{"apiKey":"YOUR_KEY"}` in the provider directory’s mode-0600 `openai.json`.
2. Prepare a private processing configuration based on `processing.example.json`. Supply the private runtime path and provider directory as `privateStateRoot`. Choose one resource name throughout, for example `openai`. Start with one parallel turn, finite limits and no `ordinaryMemoirs` setting. Set prices for every selected processing model and a positive `unknownUsageMicrodollars` bound. Get the owner’s approval for the initial balance and limits. A dollar amount is expressed in integer microdollars (1 USD equals 1,000,000 microdollars).
3. Each accounting price entry needs the resolved `provider`, `api`, configured `model`, source URL, ISO `asOf` date, and `rates` for `input`, `cacheRead`, `cacheWrite` and `output` in microdollars per million tokens. Use current applicable standard prices and a `longContext` entry with `aboveInputTokens` and its own rates where applicable. Confirm model availability and prices for your route. API-equivalent accounting also applies on a subscription.
4. While processing is stopped, write a private proposal JSON with `processing` set to the completed configuration object and `balances` mapping the ordinary memoir ID returned by creation to its approved balance. Run the following from the installed code. Review the preview, use its actual review token, and save the applied receipt’s `processing` object as the private `processing.json`.

```sh
node src/dollar-cutover.ts preview --unit /absolute/private/unit /absolute/private/proposal.json
node src/dollar-cutover.ts apply --unit /absolute/private/unit /absolute/private/proposal.json REVIEW_TOKEN
node src/local-admin.ts host-resource /absolute/private/host/state.sqlite openai paused
```

5. Start `node src/local-process.ts watch --unit /absolute/private/unit /absolute/private/processing.json --host-state /absolute/private/host/state.sqlite` in a separate terminal. Check its release and ready status. Once inference is approved, run `node src/local-admin.ts host-resource /absolute/private/host/state.sqlite openai available`. To pause, repeat that command with `paused`. Use ordinary graceful termination when stopping the foreground processes.
