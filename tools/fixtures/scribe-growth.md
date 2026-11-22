# Fictional ordinary scribe growth

`tools/v04-scribe-growth.ts` publishes a fictional starting path through a
scripted fixture scribe, then sends each contribution through the command client
and configured ordinary scribe. Memory and reader feedback in the same send
form one report. No editor or automatic maintenance is dispatched; pending
editorial observations remain in the evidence.

Provider-free preparation (new output directory required):

```sh
node tools/v04-scribe-growth.ts --output /absolute/new/private/output \
  --runtime runtime.json --prepare-only
```

A supervised real run uses the same command without `--prepare-only`, adding
`--private-state-root /existing/private/provider/root`. It requires separate
provider authority. Runtime model and thinking settings are used unchanged.
`--fixture /absolute/fictional.json` substitutes another small fixture; seed
pages are parent-first with `{{key}}` references to descendants. Relevant page
suggestions use canonical page slugs. Nothing supplies editorial directions or
the judge's criteria in the model's assignment.
The fixture's optional `hypothesis` labels the experiment in its manifest;
otherwise its `purpose` is used. Changing the fixture never changes the worker's
fixed teaching or configured model.

Preparation publishes the seed and queues only the first contribution, checks
that no model requests were made, and closes. It does not resolve a provider
connection or establish that model execution succeeds. The real run uses the
native non-test-mode contract with a 160-call per-session guard; supervise it
actively. Test-mode reflection is not exercised. A paused, failed or unfinished
worker ends the run with retained diagnostics; do not retry the same directory.

`manifest.json` identifies the source commit, dirty state, driver/lock/fixture
digests and unchanged runtime. Each stage has exact `before.json`, `input.json`,
`after.json` (when ordinary export is available), and a canonical-order `case.md`.
The expanded `task.json` contains actual model inputs, outputs and tool events;
`inference.json` retains resolved model/rate metadata, and `usage.json` separates
reported tokens/API-equivalent estimates from synthetic internal funding.
`pending.json`, failure records and `closed.json` describe unfinished work and
closure. Keep this raw output outside the worktree. Source, dependencies and
build output are never copied as evidence.

Actor completion is not a semantic verdict. A separate source-aware judge must
read the initial path, exact contributions and resulting paths to assess
support, retained history/uncertainty and purposeful order. Three additions do
not prove long-term curation, automatic reorganization or recovery through use.

## Independent reading and source comparison

`tools/v04-curation-judge.ts INPUT NEW_OUTPUT PROVIDER_ROOT RUNTIME [--prepare-only]`
uses the configured reviewer through the existing subscription connection.
Each invocation starts a fresh Pi agent with no tools. A cold input supplies
`fictional:true`, `mode:"cold"`, a reader `baseline`, an `assessment`, and ordered
`preparation`/`target` arrays of `{label,text}`. The host delivers at most 600
characters or five lines at a time, then assembles the untouched chunk notes
with the final teach-back, findings, suggested footholds and verdict.

A separate source-aware input supplies `fictional:true`, `mode:"source-aware"`,
and strings `rubric`, `before`, `incoming`, `after`. Give it original sources and
complete pages, including qualifications; give the cold reader only its actual
prose and preparation. `renderPage(page,true)` projects an exported page into
ordinary prose without writer YAML or citation definitions. Such a projection
is a prose reading, not a test of live tool navigation.

Check both the starting path and the final path. A judge may mistake missing
world information for a prose defect; compare its criticism with the fixture's
sources before attributing it to a scribe. A successful protocol or a numeric
score never replaces this comparison. Keep all reports and disagreements.

Select provider-free preparation and judge isolation tests while changing these
drivers. Run a small actual growth case after relevant teaching/tool changes;
use longer growth, disorder/recovery and automatic-maintenance cases only when
their hypothesis needs them. The experiment ledger should connect each case to
its foundation passage and governing Manual/teaching, retain the passage hash,
and mark changed or withdrawn rules for review rather than silently preserving
obsolete tests. No full model suite is implied by this small fixture.

On a serious runtime hold, ordinary task inspection may itself refuse. Preserve
the fictional unit and failure record; do not treat missing readable diagnostics
as no effects or reopen the closed original as a new fixture.

Manual: unchanged; Scribes' ordinary integration/publication and Document Craft's
separation of scripted setup, actual use and semantic assessment govern this
development-only driver. No product behavior, teachings or tool definitions change.

## Mixed session reports

`session-report-h1.json` supplies one supported update together with navigation
friction, a historical qualification, positive feedback and an unsupported claim.
A contribution may add `reports` to the same send. Its optional `debrief` requests
the actor's own closing observations in the task scratchpad. Both remain visible
in the retained assignment and trace; neither supplies a target page rewrite.
The native intake must produce one report batch, one ordinary task and at most
one publication. Issue records are inspected separately from graph changes.

The driver also saves a source-aware `judge-input.json` containing the resulting
sources, issue records, final report reply and actor debrief. Pending issues mean
awaiting editorial consideration, independently of report completion. Review the
actual trace before accepting an actor's or judge's explanation. This fixture
does not establish editor activation, repeated-use stability or live operation.


The mixed `session-report-h1.json` fixture combines new knowledge, a warning
against misinterpreting history, navigation friction and positive feedback.
It does not correct a pre-existing factual error.
`session-report-continuation-h1.json` adds a controlled native handoff: the first
scribe session must leave an unpublished pump draft; a separate scripted
publication then records a hose restriction; a fresh session of the same task
reconciles both before its one publication and reply. The concurrent edit is
scripted evidence, while both report sessions use the configured actor. The
harness checks that the first session handed off this report's draft of the
affected page against its published base. It retains that draft and the complete
first-session trace before the concurrent update changes the base. An unrelated
draft or another task's draft cannot establish this precondition. It refuses to
continue failed work.

`session-report-continuation-h2.json` adds an actual recording error: the page
says the November 1 reading was 9 litres per minute, while its original source
says 10. The new measurement is attributed to a named volunteer, approximate,
and qualified by an unchecked meter and untested cause. The source-aware judge
assesses correction, uncertainty and whether a session boundary caused duplicate
issues for the same reader experience. It receives the original sources and
before/input/after evidence alongside the actor's debrief, whose claims still
need checking against the retained trace. These cases
do not establish long-term behavior or automatic editor activation.

## Can a later writer use a local convention?

A workshop volunteer corrects an old pump measurement. A second volunteer reports a split hose that suspends an operation even at sufficient flow. Both send original evidence in separate reports. The owner has specified where volunteers look for temporary restrictions. The fixture publishes that convention beneath Records through an owner message, a scripted editor and a separate scripted reviewer. This establishes a known starting condition. The question for this trial is whether the second ordinary writer uses it.

Prepare the scenario locally from the repository root using a new private output path.

```sh
node tools/v04-scribe-growth.ts --prepare-only --runtime runtime.json \
  --fixture tools/fixtures/wash-station-guidance.json \
  --reader-question tools/fixtures/wash-station-reader.txt \
  --output /absolute/new/private/workshop-preparation
```

Preparation queues the first report. The sequential scripted check in `test/v04-scribe-growth.test.ts` exercises both publications, the later writer's actual edit-preparation tool and a new reader's ordinary reads. A separately authorized model run uses the real-run arguments above and the same fixture and reader question. Leave automatic maintenance off for this case so the two report writers are the only model actors that can change pages. Retain the complete run, including any refusal, incomplete stage or unavailable export.

Assess four questions from the evidence.

| Question | What to inspect |
| --- | --- |
| Did the sequence run? | Match the editor, reviewer, publication and revision in `seed.json` to the exported companion. Verify distinct completed writer tasks and batch replies. Compare the second writer's before-export with the first writer's after-export. Locate the reader's actual calls and final answer. |
| Did the facts survive? | Compare the original handbook, both complete incoming excerpts and the final pages. The November 1 original said 10 L/min while the initial page said 9. The November 12 reading was approximately 12, on a meter without independent calibration. Cleaning was not tested as the cause. The later hose inspection supplied neither a pump retest nor a replacement date. |
| Could a volunteer act on it? | Read the fresh reader's answer and navigation. Can they tell whether simultaneous rinsing is allowed, what would lift the restriction, and which conclusions the two readings support? Check that a useful answer came through the ordinary record. |
| What connects placement to the rule? | Inspect the second report's actual model inputs in `hose-inspection/task.json` for delivery of the exact retained rule and its short revision handle. Follow the order of tool replies, drafts and publication. Check the full account in Station changes and a short dated pointer beside the affected action on Pump checks. Check whether the first writer had already supplied the same wording or placement cue. Record missed delivery, conflicting edits, or matching placement reached before delivery. A debrief can corroborate the trace. Matching prose alone leaves use unproven. |

One such run can demonstrate use in this case. To estimate the convention's effect, compare separately authorized repetitions with the same starting pages and reports, omitting only `seed.subtreeRule` in the comparison condition.
