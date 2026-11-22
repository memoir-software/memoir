# Check native usage before the next request

A response can report a small prompt, then a tool can return a large page. The next
request must account for that page and leave room for the model's response.
Checking only the previous response's token count misses this growth.

Read the [bridge guide](bridge-building.md) and request-gate diagnostic
first. This guide covers the standalone fictional usage/capacity experiment.
There is no provider forwarding, production admission or dollar accounting here.

## Distinguish the evidence

The driver captures the complete request and response at the local HTTP boundary.
The following fields have different meanings:

| Value | What this experiment knows |
|---|---|
| Request bytes, model and `max_tokens` | Actual fields sent by the native host. The output limit is requested, not observed consumption. |
| Response input, cache-read, cache-write and output counters | Reported by the endpoint for that request. Here the endpoint scripts them, so they are synthetic usage, not measured inference. |
| Full-request UTF-8 JSON byte count plus configured overhead | The fixture counts each byte as one estimated token, then adds a token overhead. It includes schemas, system text, history and new tool results. This heuristic is neither exact tokenization nor a proven upper bound. |
| Configured context ceiling and response reserve | Fictional admission parameters. They do not establish a provider's capacity or account entitlement. |
| Native displayed cost or token reminder | Host output derived from the scripted counters. It cannot establish a subscription-dollar conversion or real charge. |

Anthropic's [cache documentation](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)
defines total input as uncached input plus cache creation plus cache reads.
Its [streaming documentation](https://platform.claude.com/docs/en/build-with-claude/streaming)
describes cumulative usage counters: output values of 10 then 20 mean 20 output
tokens, not 30. Even the provider's [token-count endpoint](https://platform.claude.com/docs/en/build-with-claude/token-counting)
returns an estimate. This diagnostic does not call it for admission.

## Parse observations without inventing missing usage

[`NativeUsageGate`](../tools/native-usage.ts) belongs to one fresh native session
and one serialized request path. Construct it with `{model, ceiling,
responseReserve, overhead}`, or `null` when capacity is unknown. A new instance
has no earlier request to reconcile. Never create another instance to resume an
existing session.

All three numeric parameters use tokens; `overhead` adds estimated tokens to the
byte-based estimate. For example, from the repository root:

```ts
import {NativeUsageGate} from './tools/native-usage.ts';
const usage = new NativeUsageGate({model: 'claude-sonnet-4-5',
  ceiling: 200000, responseReserve: 32000, overhead: 4096});
```

These are test parameters. `responseReserve` is the minimum room left for the next
response; a larger native `max_tokens` takes precedence. Previous reported
occupancy means cache-inclusive input plus output from the last completed response.

`inspect(rawBody)` returns the decision, estimate and previous reported occupancy
without changing state. `begin(rawBody)` rechecks admission, allocates a sequence
number and marks that request outstanding. Call it inside `RequestGate.dispatch`,
immediately before sending the exact checked bytes.

After capture, `settle(sequence, capture)` verifies the request hash and parses
the complete response. The capture is the `Captured` object from the native sink;
it includes raw and parsed request, status, response text and completion flag.
Persist it before settlement. A recording failure must leave usage outstanding.
Calling `res.end()` alone does not mean capture and settlement have happened.

The parser requires a successful completed local HTTP response capture, matching response model,
message identity and explicit nonnegative integer input/cache/output counters.
For streaming responses, it requires the terminal usage event and message stop.
Missing fields, partial streams and unsupported events remain unknown. Explicit
zero is accepted; absence is never converted to zero. This is stricter than some
provider representations, which remain unsupported until mapped explicitly.

The helper keeps a private receipt containing the latest sequence, request/response
hashes and observation. Repeating `settle` with that same sequence and capture is
harmless. A conflicting latest receipt or wrong request identity blocks later
admission. An incomplete observation keeps the outstanding
slot; a later complete observation may settle that same request. The class retains
only the latest receipt and pending request. The recorder keeps full evidence.
These receipts deduplicate observations, not financial charges or outside effects.

## Reserve space for the next response

Admission uses the larger of the new request estimate and the previous reported
input-plus-output occupancy. It adds the larger of the request's `max_tokens` and
the configured response reserve. The sum must fit the configured ceiling.
For example, a 110,000-token estimate plus a 32,000-token response reserve refuses
a fictional 90,000-token ceiling even if the previous reported occupancy was 370.

Unknown capacity, outstanding usage, changed models, missing output limits and
unsupported request representations refuse. The fixture supports text, tool calls
and tool results, with thinking disabled. Claude can still send
`context_management.edits` with `clear_thinking_20251015` and `keep: "all"`.
The estimator accepts only that keep-all form; this is a request check, not another
setup action. Images, documents, thinking content, server tools and other
context transformations are unsupported. The independent gate still verifies the
complete protected page before usage admission. An estimate gives no reading credit.

The reserve covers one response. It does not guarantee room for later tool results
or a complete closing workflow. Capacity refusal
does not create a handoff, compact the context, grant allowance or complete a task.

## Run the fictional native checks

Use the existing Node 24 dependencies and authorized macOS Claude setup described
in the request-gate guide. From the repository root, choose a new absolute evidence directory
whose parent exists:

```sh
npm run check
node --test test/native-usage.test.ts test/request-gate.test.ts
node tools/claude-usage-probe.ts --run-native \
  /absolute/path/to/new-evidence-directory \
  "$(command -v claude)"
```

The driver supplies dummy credentials, isolated configuration, disabled compaction
and thinking, no built-in tools and a loopback-only sandbox. Socket controls verify
allowed and denied ports. Five native invocations each have a 30-second deadline,
four-model-request cap and 24-total-HTTP-request cap; the version query is separate.

| Case | Required observation |
|---|---|
| `allow` | Two requests receive responses; both usage records include caches and final cumulative output. |
| `missing-usage` | The first response omits a cache count. The intact follow-up reaches the gate and is refused for unknown usage. |
| `capacity-growth` | The large page reaches the next request intact; its estimate exceeds the configured room, so no second response is generated. |
| `cache-capacity` | The follow-up is refused because reported cached input plus response reserve exceeds the ceiling, while the byte estimate plus reserve fits. |
| `missing-capacity` | The initial request is refused with no response generated. |

Require root and case `result.json` files to report `passed: true`. Inspect each
case's `request-N.json`, `estimate-N.json`, `usage-N.json`, `decision-N.json` and
`dispatch-N.json`, alongside `process.json`. Request numbering includes all HTTP
traffic; usage and dispatch numbering count admitted model requests. Match raw
request SHA-256 values with dispatch and usage hashes. Every refused follow-up
must have a working first response and a captured intact page in the second request.
An early native error alone does not prove our gate refused anything.

For these five cases, estimate and decision numbers count model-request checks,
including refusals. Pair them with `/v1/messages` captures in order; an available
estimate also contains its request hash. Unknown usage or capacity can refuse
before an estimate exists, but the numbered decision record still explains why.

The root retains exact diagnostic source and the native binary version/hash.
The first cache fixture reported enough synthetic usage that Claude itself stopped
with “Prompt is too long” before a second request. The repaired fixture lowers the
reported count and Memoir's fictional ceiling so the request reaches our gate.
On another host version, retain any failed run unchanged before adjusting a fixture
or rerunning it. The current command runs the repaired fixture; it does not recreate
that historical failure.

Passing these cases demonstrates native transport and diagnostic decisions with
scripted counters. Actual provider observations, calibrated estimation, supported
production routing, general closing-workflow bounds and external accounting remain
unestablished. The production external boundary stays simulation-only.
