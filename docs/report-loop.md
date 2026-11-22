# Study report repair with fictional readers

`tools/report-loop.ts` measures one bounded part of the repair loop: a supplied
reader report, its actual report scribe, the resulting pages and reply, and a
fresh reader's later answer. It uses the normal batch launch and configured Pi
worker. It does not fabricate a successful report outcome for the editor.

The initial cases are a source-backed correction, a mistaken interpretation and
an unsupported claim. The correction includes a delayed duplicate from a second
context that read the old page. Each case keeps the delivery deadline alongside
the venue, so an apparently successful venue repair can still lose useful detail.

## Prepare and run

Use pinned dependencies and the provider authority described in
[Contributing](contributing.md). The output directory must be new and outside the
checkout. Setup uses no provider:

```sh
node tools/report-loop.ts setup /absolute/new/setup-output
```

For one supervised model probe, supply the already configured private provider
state root and runtime file. Neither command provisions authentication, changes
the provider or touches a running installation:

```sh
node tools/report-loop.ts run /absolute/new/trial-output \
  /absolute/private/provider-state /absolute/private/runtime.json \
  supported-correction
```

Omit the final case name to run all cases sequentially. Other names are
`mistaken-report` and `unsupported-claim`. Keep one process per subscription
credential. Observe call progress; a provider error or incomplete actor stops the
run. Preserve that output and diagnose it before another attempt. A new run uses
a new directory, never an overwritten success file. The generous per-actor call
guard is not a target; supervision and actual resource controls still apply.

## Read the evidence

The manifest records the runtime, revision and selected cases. Frozen source,
tools, teaching and lockfile remain beside the run after a worktree is removed.
No provider state or credentials are copied.

Each case creates a native unit in `CASE/unit/`, with ordinary and private
editor memory only. Execution resources and developer feedback use the separate
`CASE/unit.host.sqlite` host store; no historical guidance memories are founded.
The scripted ordinary writer explicitly prepares its current editorial path.

Each case retains its fictional sources, initial and final pages, scripted
reporters' actual deliveries, before/after reader answers and ordered events.
Each attempt retains the input batch and task, complete task inspection, actual
confirmations, reply, editor outcomes, added reports, publication IDs, model responses and usage.
Reader request/message records are written incrementally; the scribe also uses
durable worker records. Failure files preserve incomplete attempts and any edits
that landed before failure. Costs are API-equivalent estimates, not subscription
charges.

`complete` means the actors completed the measured protocol. It is **not** a
semantic passing grade. Compare the supplied evidence with the exact changed
pages and each fresh answer. Check the venue, date, deadline, uncertainty and
whether the reply distinguishes correcting a mistake from recording a move.
No-change is expected for unsupported and mistaken reports; inspect its reason
and outcome rather than rewarding edits. In the delayed duplicate, inspect
whether the first repair remained intact without needless further work.
An empty content diff alone does not mean no work occurred: check publication
IDs and draft/review tool calls too, including any same-text publication.

## Scope and remaining work

The reporter's testimony and route are scripted. This does not measure whether
an unprompted reader notices a problem or sends a useful report. The independent
reader uses the existing sealed trial adapter, not a complete external host, and
its unsent/sent incidental reports remain visible but are not silently processed
as part of the supplied case. Pending incidental reports are listed in the result.

Editor outcomes are observed; editor judgment, structural escalation and
long-term pattern learning are not exercised. Each report attempt runs one
configured worker session. A valid handoff therefore leaves this probe incomplete;
the driver does not resume sessions or run the dispatcher's retry loop. A failed
run preserves its effects but is not a recovery drill. These are further study dimensions, not capabilities
proved by this baseline. Use the editor suite for its own scope, while remembering
that its supplied report outcomes bypass report-scribe investigation.

The deterministic observer tests in `test/report-loop.test.ts` validate snapshots,
stale trails, fresh contexts, outcomes and failure retention. They use scripted
actors and do not establish model judgment or repair quality.
