# Standard API-equivalent dollars

Internal responses can be compared in USD even when inference uses a subscription.
This is a reference cost, not a subscription bill, available quota or permission
to spend. External hosts keep their own accounting.

Choose `accounting.kind: "api-equivalent"` for new installations. The processing
example deliberately has no funded amounts or model prices until an administrator
chooses them. `configured-per-call` exists for legacy installations and fictional
fixtures; its historical amounts are synthetic units, even where old fields were
named `microdollars`. Do not convert those records by renaming their unit.

## Configure prices and amounts

Dollar amounts are nonnegative integer microdollars: **1 USD = 1,000,000
microdollars**. `unknownUsageMicrodollars` must be positive. There is one budget pool per memoir, with no task or child allocations and no session estimate. Per-call reservations protect concurrent spending; actual charges remain attributable to each actor and task. Select funding deliberately; an example supplies no live authority. Populate a price entry for every selected workload's exact
resolved provider, API and configured model ID. Missing prices refuse inference.

`rates` are integer **microdollars per million tokens**. For example, an input
price of $2 per million tokens is `2000000`, not `2`. A dated GPT-6.2 Sol Standard
reference, checked November 17, 2026 against the [official pricing tables](https://developers.openai.com/api/docs/pricing)
and [model pricing conditions](https://developers.openai.com/api/docs/models/gpt-6.2-sol), is:

```json
{
  "provider": "openai",
  "api": "openai-responses",
  "model": "gpt-6.2-sol",
  "source": "https://developers.openai.com/api/docs/models/gpt-6.2-sol",
  "asOf": "2026-11-17",
  "rates": {"input": 2000000, "cacheRead": 100000, "cacheWrite": 2500000, "output": 10000000},
  "longContext": {
    "aboveInputTokens": 272000,
    "rates": {"input": 4000000, "cacheRead": 200000, "cacheWrite": 5000000, "output": 15000000}
  }
}
```

The `api` field is the resolved model protocol, not its authentication method.
The current subscription adapter and OpenAI registry both resolve Sol as
`openai-responses`; a separately configured Codex Responses model may resolve as
`openai-codex-responses`. Match the actual resolved metadata. Selecting prices
does not change the provider route or create credentials. Accounting supports
these two OpenAI Responses protocols and Anthropic Messages
(`anthropic-messages`, through an Anthropic API key). Other providers need
verified usage normalization and explicit price support before activation. Recheck prices
when changing models; the stored snapshot, rather than an implicit catalog update,
determines each call's accounting.

The trusted Responses terminal usage supplies ordinary input, cache-read and
cache-write counts, normalized into the same disjoint categories as Pi 1.2.0.
This also covers failed terminals that Pi leaves at default zeros. Output already
includes reasoning; do not add reasoning a second time.
The long-context threshold compares the sum of all three input categories, then
uses the higher rates for the entire request. Sum category costs exactly and round
up once to the next microdollar. A request with 100k ordinary input, 50k cached
reads, 10k cache writes and 10k output costs $0.33 at the example rates.

Anthropic Messages reports usage across two stream events: `message_start`
carries the input counts and `message_delta` the final output count, which
already includes thinking. Memoir records the call's usage at `message_stop`.
Anthropic's `input_tokens`, `cache_read_input_tokens` and
`cache_creation_input_tokens` are already disjoint, so they map directly to
`input`, `cacheRead` and `cacheWrite`. The `cacheWrite` rate is the
five-minute cache write. Memoir always requests five-minute caching on this
route, even if `PI_CACHE_RETENTION=long` is set. If a response still reports
one-hour cache writes, which cost more, the call stays unresolved rather than
priced at the five-minute rate. A stream that fails before `message_stop`,
for example on a provider overload event, has no trusted usage and is charged
the `unknownUsageMicrodollars` estimate.

A reference for the current Claude models, read from Anthropic's pricing page
on December 6, 2026, follows. It is an example to review against the
[official pricing page](https://platform.claude.com/docs/en/about-claude/pricing)
before use, not a built-in default. Haiku 5.5 charges higher rates for the
whole request above 100,000 prompt tokens:

```json
[
  {"provider": "anthropic", "api": "anthropic-messages", "model": "claude-opus-5-5",
   "source": "https://platform.claude.com/docs/en/about-claude/pricing", "asOf": "2026-12-06",
   "rates": {"input": 4000000, "cacheRead": 200000, "cacheWrite": 5000000, "output": 20000000}},
  {"provider": "anthropic", "api": "anthropic-messages", "model": "claude-sonnet-5-5",
   "source": "https://platform.claude.com/docs/en/about-claude/pricing", "asOf": "2026-12-06",
   "rates": {"input": 2000000, "cacheRead": 100000, "cacheWrite": 2500000, "output": 10000000}},
  {"provider": "anthropic", "api": "anthropic-messages", "model": "claude-haiku-5-5",
   "source": "https://platform.claude.com/docs/en/about-claude/pricing", "asOf": "2026-12-06",
   "rates": {"input": 100000, "cacheRead": 10000, "cacheWrite": 125000, "output": 500000},
   "longContext": {"aboveInputTokens": 100000,
     "rates": {"input": 500000, "cacheRead": 50000, "cacheWrite": 625000, "output": 2500000}}}
]
```

The reference is explicitly **Standard** API pricing. Observed subscription
service tiers are retained as provenance and do not silently change the price
basis. Fast/priority/ultrafast, regional charges, batch discounts and negotiated
terms are not this comparison. A returned different model ID remains unresolved
rather than borrowing another model's price. Model aliases must be investigated
and supported deliberately, not silently equated.

## Admission, missing usage and failures

Each call reserves a conservative amount from the shared memoir pool before
inference. It uses the largest ordinary/cache input rate across configured
context tiers, the configured context ceiling, and the model's full output
capacity. The subscription adapter strips the requested output-token cap, so
`responseReserve` cannot supply the monetary output bound. At 400k input and
128k output, the example Sol reference reserves $3.92. If the explicit
unknown-usage estimate is larger, reserve that instead. An explicitly selected
$3.92 fallback fits this Sol configuration; it is an estimate and must be
recalibrated when the model or limits change. The reservation is not a
charge or a proof of actual token limits. An unexpected overrun is charged and
remains visible; exhausted pools pause further work.

A real provider usage observation is required. Pi's default zero-filled usage
object is not evidence of a free response. Valid reported usage is priced even
on a failure. A successful response with missing/malformed usage, a different
model identity or an unsupported observation remains unresolved and blocks further
spending; restart does not replace it with a made-up actual cost.

A failed subscription response without provider usage retains the existing zero
allocation convention, explicitly labelled as unknown usage. A failed API request
without usage uses the administrator's `unknownUsageMicrodollars` estimate.
A request interrupted by a crash uses the estimate saved with that request before
dispatch, even if later configuration changes. A request cut off by a processor
stop is settled at the stop as a failed request, by the two rules above, and its
usage record carries `cutOff: "processor_stop"`. These estimates are separate from
usage-priced charges. Refusal before dispatch is recorded separately at zero.
No accounting convention alone authorizes a retry or clears an integrity fault.

## Review and apply an explicit cutover

The operation is private server administration. Finish/drain all internal tasks
in the selected pools, resolve unknown charges, and stop the processor through
its normal controls. Never discard tasks just to pass this gate. A fresh instance
also uses the cutover so its zero synthetic balance cannot masquerade as dollars.

Prepare a private proposal JSON with exactly two fields: `processing`, containing
the completed new processing configuration, and `balances`, mapping every selected
ordinary memoir ID to its explicitly approved new balance in microdollars.
Auxiliary memoirs use their ordinary memoir's pool. These are new allocations,
not a conversion factor for old synthetic balances. Keep paths absolute in the
proposal; review the runtime model choices and matching prices before applying.

```sh
node src/dollar-cutover.ts preview /absolute/private/INSTANCE /absolute/private/PROPOSAL.json
node src/dollar-cutover.ts apply /absolute/private/INSTANCE /absolute/private/PROPOSAL.json REVIEW_TOKEN
```

For an admitted v0.4 unit, select it explicitly instead of the legacy instance:

```sh
node src/dollar-cutover.ts preview --unit /absolute/private/UNIT /absolute/private/PROPOSAL.json
node src/dollar-cutover.ts apply --unit /absolute/private/UNIT /absolute/private/PROPOSAL.json REVIEW_TOKEN
```

The unit proposal must be a private regular JSON file without symlink path
components. Omit `ordinaryMemoirs` or select exactly that unit's ordinary memoir.
Its `balances` has exactly that one ordinary pool; private editor work shares it.
Unit proposals retain finite `maxCalls` and `maxCallsPerRun`; their removal needs
unsupported unit test mode and refuses before storage.
Existing placement authority, teaching and holds are checked before a writable
Store opens. Fenced or staged units cannot use this operation. No sibling database
is opened. The review token also binds the unit descriptor, generation and host
placement. A token or completed receipt from an earlier placement refuses after
movement, including a return to the same host.

Preview is read-only. It reports old budget snapshots, unfinished tasks, unknown
charges, proposed USD balances and an exact review token binding configuration
and state. Apply acquires exclusive processor ownership and rechecks the token
inside the same transaction as all pool changes. Any changed proposal or pool
state requires a new preview. Active processing, unfinished tasks or unknown
charges refuse apply without changes. A lost apply acknowledgement can be retried
with the exact same proposal/token: its retained receipt returns without funding
again, even after later legitimate spending.

Each pool retains its old balance/basis and new allocation in a cutover receipt.
A unit receipt binds the processing proposal by digest and records the selected
placement; host-private runtime and credential paths stay in the private proposal.
Keep that proposal with the review token for an exact retry. Legacy instance
receipts retain their existing complete-proposal format. Old usage and task
records remain unchanged. New tasks
carry their own accounting basis; historical tasks lacking it remain legacy.
`editor_status` identifies Standard API-equivalent USD and the microdollar scale.

Apply does not install a configuration, enable a resource or start processing.
Write its returned `processing` configuration to the intended private processing
file, then start through the normal [processing guide](local-processing.md).
Dollar configuration refuses unconverted pools; legacy configuration refuses
converted pools. Rollback to an older release must not resume processing against
the converted database: that release does not understand its monetary basis.
Preserve the matching database/configuration backup for an authorized rollback.

Fictional tests cover price arithmetic, long-context thresholds, actual zero versus
unknown usage, concurrent reservations, crash estimates, untouched history,
review-token conflicts and exclusive/drained apply. They do not prove live
subscription usage coverage, measured invoices or semantic worker quality.
