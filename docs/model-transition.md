# Change models or connections

Internal sessions run on Pi Durable, which stores each conversation's model by
name and asks Memoir's current configuration for it at every request
([Pi Durable sessions](local-processing.md#pi-durable-sessions)). To change the
model, reasoning or connection of a role, edit the runtime JSON and restart the
selected native processor through its authorized service or foreground procedure. Every session,
including one paused or under way, uses the edited selection from its next
request; nothing needs migrating. Outside hosts are unaffected.

A request in flight when the processor stopped is sent again with the model it was
recorded with. If that model is no longer the role's selection, the session
continues on the selected one.

## Select models by role

Runtime JSON requires `scribe`, `editor` and `system-test` workloads. The optional
`reviewer` workload overrides the scribe selection for independent reviewers;
without it they use `scribe`. Ordinary report scribes always use `scribe`.
The approved target for ordinary report scribes, editors and reviewers is Sol 6.2
at medium reasoning (decided November 17, 2026). This example shows that target alongside the other role selections; it
does not establish what the running processor has loaded:

```json
"workloads": {
  "scribe": {"connection":"personal-plan","model":"gpt-6.2-sol","thinkingLevel":"medium"},
  "editor": {"connection":"personal-plan","model":"gpt-6.2-sol","thinkingLevel":"medium"},
  "reviewer": {"connection":"personal-plan","model":"gpt-6.2-sol","thinkingLevel":"medium"},
  "system-test": {"connection":"personal-plan","model":"gpt-5.6-luna","thinkingLevel":"medium"}
}
```

Keep your existing connection name in each selection. The explicit reviewer
selection keeps independent reviewers on Sol 6.2 even if `scribe` changes. `system-test` is a separate diagnostic selection.

## Change a connection

A connection profile names an adapter, a provider and a credential reference. To
move a profile between the subscription and API-key routes, change only its
adapter and reference; for example `personal-plan` might change from:

```json
{"adapter":"chatgpt-subscription","provider":"openai","credentialRef":"personal"}
```

to:

```json
{"adapter":"api-key","provider":"openai","credentialRef":"env:MEMOIR_OPENAI_API_KEY"}
```

Pi's pinned registry can list a smaller capacity than the subscription catalog
(for example 272,000 for the older `gpt-6.1-sol`), and admission refuses a context ceiling
above the model's capacity (`model_context_capacity`). To keep the same ceiling
on the API-key route, declare the capacity on the profile:

```json
{"adapter":"api-key","provider":"openai","credentialRef":"env:MEMOIR_OPENAI_API_KEY","contextWindow":400000}
```

Pi 1.2 predates Sol 6.2. Memoir adds its explicit catalog entry through Pi’s
provider interface for both adapters; Pi retains ownership of serialization and
transport. The entry uses the published 1,050,000-token window, 128,000-token
output maximum and unchanged Sol rates and long-input tiers. An upstream entry
takes precedence after a Pi upgrade. This does not raise an operator’s configured
context ceiling.

The API key belongs in the processor's private environment, never the JSON file,
Git or command output. Keep the subscription reference to return later. The
selected models must exist on the new route; an unknown model or missing
credential fails rather than falling back.

## Switch the server's route

Select the intended private runtime configuration and connection under the
operator's existing provider and spending authority. Restart the selected native
processor through its maintained [unit setup](unit-setup.md#prepare-processing-separately) or
[service procedure](systemd-service.md); old database-selected processor launch
recipes are retired. Verify the loaded configuration and actual selected route
separately from source checks. A configuration edit neither releases an incident
hold nor grants a private continuation or recovery operation.

The old model/connection transition mutators are retired. Runtime configuration
is the source of future request selection; existing transition receipts remain
historical evidence and do not authorize replay or reconstruct provider state.

## What the provider receives

The stored conversation remains byte-for-byte intact. Pi 1.2.0's OpenAI Responses
serializer adapts prior messages when the selected model differs: it omits opaque
redacted reasoning, renders visible reasoning as text, removes model-specific
text/thought signatures, normalizes tool-call IDs and omits old response item IDs.
Tool-call arguments and complete Memoir tool/page-result text remain available;
call/result pairing is preserved. This is not byte-identical wire replay or a
promise that encrypted provider reasoning transfers between models.

Context admission keeps its anchor, the last provider-reported total. Catalog
capacity checks do not prove an exact token count for a different model; provider
usage remains the measurement after the change. A provider refusal stays a visible
failure or pause under ordinary [provider recovery](provider-recovery.md).

## Verify on fictional data

`node --test test/pi-durable-runner.slow.test.ts` kills a worker mid-request and
resumes it after its model was removed from the configuration: the session
continues on the new model with every earlier result in place.
`node --test test/inference.test.ts` checks role routing and the pinned
serializer's text and pairing behavior across models. These tests use scripted
responses and establish no semantic quality guarantee.
