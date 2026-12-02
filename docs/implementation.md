# Memoir TypeScript foundation

The repository root holds the TypeScript server, canonical tools and internal worker runtime as one Node package. It is independent of the earlier Python engine. Atlas and Orb are included. Other external bridge implementations are independent; their shared contracts and building guidance remain here. Deployment and migration require the applicable operating procedure and authority.

A memoir is one independently maintained memory organized as connected pages. An external assistant contributes a request and its evidence; a scribe is the internal AI assigned to integrate it. For example, a venue instruction can become a sourced statement on a workshop page. Publication makes the reviewed page change live. Replying answers the contributor, a handoff continues the task in a fresh context, and completion ends the task. Those actions remain separate so an interruption cannot turn a saved page into an invented reply.

The core retains those records in SQLite. Readers must receive a page's required context, such as its ancestors, before the page itself, and each AI context has its own reading record. The internal runner uses `@earendil-works/pi-agent-core`, Pi's agent-loop library, with only Memoir tools. Scripted checks and real inference with fictional inputs through a ChatGPT subscription have exercised it. Successful publication is distinct from source-faithful content; the retained trials still include semantic failures.

For a complete first contribution and fresh recall, follow
[Start a fresh local memoir](first-use.md). It joins setup, the separate
provider connections, processing, later use and preservation in one route.
For setup alone, use [native unit setup](unit-setup.md), then [connect Claude](direct-hosts.md).
The initializer starts with zero funds and no running workers. Use
[bounded foreground processing](local-processing.md) to drain accepted
contributions or watch for new work with explicit internal resources and limits.
Apps and external host integrations remain separate ([scope](repository-scope.md)). Native teaching updates use the explicit [offline unit update](local-update.md); historical [deployment scripts](deploy.md) do not establish native installed-update support.

## Run the checks

Use Node 24.4 or later in the Node 24 series. The tested host was Node 24.4.1, whose SQLite module emits an experimental warning. Dependencies are pinned by `package-lock.json` and install locally. Start these commands in the repository root:

```sh
npm ci  # or tools/install-deps.sh: the same dependencies from a store shared between worktrees
npm run check
npm run test:core  # add the owning focused files while iterating
# One integrated gate before source merge: npm test, then npm run test:slow
```

To retain a scripted changing-memory scenario, supply a new directory. The parent directory must already exist. The scenario creates one native unit, integrates a fictional venue delivery deadline through prepared publication, answers its contributor, and completes the task:

```sh
npm run scenario -- checks/venue-trial-unique
```

A successful run prints its output directory, task ID, and operation count. Start with `operations.json` for exact results; `memory.json` shows the exported memory. `manifest.json` identifies the fixture, dependency lock and system-memory version. `unit/unit.sqlite` retains the native database; `unit/unit.json` describes its ordinary and private-editor scopes; `source/` and `system/` freeze the code and instructions used. Markdown copies identify each page revision. These copies are derived exports, not live editing inputs. A completed scripted scenario proves its programmed operations, not an AI's understanding or preservation quality.

Each sent session report becomes one ordinary-scribe task:
`e.tasks.launchBatch(batch, key)` assigns it after `e.funding.admission(memoir)`
checks funding. Separate reports keep separate tasks. The event-driven local
dispatcher launches pending batches in sending order.

Execution admission and usage settlement belong to `e.funding`
(`engine/funding.ts`): the dispatcher, configured runner and durable runner use
that one owner for provider/funding gates and live call reservations. `e.tasks`
retains task creation, continuation and terminal state; settling a task releases
only its future call bound, never unknown usage or provider holds. Ordinary and
private editor work share their memoir's balance. Reservations are process-local;
persisted unknown usage blocks spending after reopen.

Scribes can also [schedule dated passage reviews](dated-reviews.md) using tags in published pages. The deadline-driven local dispatcher launches their retained report tasks; tags create no outside reminders or editor activation.

## Connect a ChatGPT subscription

The optional sign-in helper follows [OpenAI's local-project flow](https://developers.openai.com/siwc/token-sharing-open-source/sign-in). It uses a loopback callback, fresh state and nonce, PKCE, signed identity validation, and owner-only credential files. It never discovers credentials from Codex, Pi, or other applications. Keep its state directory outside Google Drive, Git, and shared evidence folders.

```sh
node src/connect.ts login "$HOME/Library/Application Support/Memoir/chatgpt"
```

This opens the system browser so the user can choose an account and grant Memoir access to ChatGPT plan usage. The command performs sign-in only; it does not launch inference. Eligibility and granted permission are determined by OpenAI. The implementation currently retains one registration per state directory; use a separate directory for another account. Several processors may share one state directory. Locks (`auth.lock` and `signin.lock`) are never removed automatically by another process. If a crash leaves either lock, first stop every process using that state directory and confirm none remains, including other hosts sharing it. Only then may an operator remove the abandoned lock. An old timestamp or absent PID alone is insufficient; a concurrent replacement could otherwise be removed. Removing a lock while a refresh or sign-in is active can corrupt the saved connection.

After sign-in, inspect the account's available models:

```sh
node src/connect.ts models "$HOME/Library/Application Support/Memoir/chatgpt"
```

`src/chatgpt-connection.ts` owns subscription catalog checks, token renewal and request restrictions. Its selected model must appear in both the account catalog and Pi's model registry. It sends the full conversation with streaming enabled, storage disabled and no automatic retries. Unsupported fields are omitted, including `max_output_tokens` and `truncation`. There is no metered API fallback.

Before the first real run, the developer and the account owner must agree the model and test limits. The example drivers below have fixed bounds: one inference call for the smoke test, or 32 calls and a configured 32,000-token context ceiling for the scribe trial. Different limits are explicit arguments to the programmatic `runConfiguredWorker` interface, not fields in `runtime.json`. Inspect retained events and assess source faithfulness separately from protocol completion. Sign-in or catalog access alone does not demonstrate successful inference or context retention.

References: [registration and sign-in](https://developers.openai.com/siwc/token-sharing-open-source/sign-in), [models and inference](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference).

### Sign in on a headless server

1. In a private SSH terminal on the server, run the helper from the prepared
   package directory as the account that will own the credentials.

   ```sh
   node src/connect.ts login /absolute/private/provider/chatgpt --manual-browser
   ```

   The helper prints the callback port and the sign-in URL. Keep the URL in
   your own terminal and browser. It can contain account information during
   reauthorization. Keep it out of agent transcripts, logs and messages.
2. In a second terminal **on the computer running your browser**, forward both
   loopback addresses using the printed port in both places. Replace `PORT`
   and `user@server` with the port and your SSH destination.

   ```sh
   ssh -NT -o ExitOnForwardFailure=yes -L 127.0.0.1:PORT:127.0.0.1:PORT user@server
   ```

   The browser returns to `127.0.0.1:PORT` on your computer, and SSH carries
   the callback to the helper on the server. SSH must allow local forwarding.
   If the local port is already in use, free it if you can or let the helper
   time out and start a new sign-in. If you interrupt the helper, follow the
   abandoned-lock guidance above before starting again. Use the port and URL
   from the same attempt.
3. Open the original sign-in URL in your browser within 15 minutes. Keep the
   helper and tunnel running until the helper reports the outcome, then close
   the tunnel.

## Select models and connections

`runtime.json` is the editable host configuration. It selects `gpt-6.2-sol` for ordinary report scribes, editors and their independent reviewers, all at medium effort, matching the [selected runtime profile](../manual/runtime.md#the-internal-runner). System diagnostics retain `gpt-5.6-luna` at medium. The optional `reviewer` selection falls back to `scribe` when absent. Native configurations select `editor`; retired manager and reorganization workload keys are refused, not translated. After an edit, restart the processor: each internal session, including one already under way, uses the edited selection from its next request ([change models or connections](model-transition.md)). Keep diagnostics separate from tests of worker judgment.

Each workload names a connection profile, a model and a reasoning effort. A
profile's adapter selects the authentication and request route. Its provider
identifies the service in Pi's registry. Its credential reference identifies
the credential source. Several profiles can use different keys for the same
provider, or different providers. `runtime.api-keys.example.json` illustrates
separate foreground keys using `env:VARIABLE`. Persistent service profiles use
`file:NAME`. It names a single file directly under `privateStateRoot`, beginning
with an ASCII letter or digit and containing only ASCII letters, digits, dots,
underscores or hyphens. The file has exactly one JSON field, `apiKey`, holding a
nonempty single-line key. The processor checks the file's owner and private
permissions and reads it on each provider request. Keep all keys out of runtime
configuration. Account access and model support still need verification. A
subscription reference instead names a directory under the same state root.
The default `chatgpt` reference selects the directory created by the login command.

The host builds profiles through `localConnections`; `resolveInference` selects the configured profile and model. `runConfiguredWorker` supplies the resolved model, effort and stream to the core runner. The runner has no subscription, credential or model-name policy. The API-key adapter uses the host's Pi provider registry and explicitly bound key; it does not inherit subscription payload restrictions. Unknown models, missing credentials and unsupported effort fail rather than silently selecting a fallback. Other authentication methods can implement the same connection interface. Actual provider compatibility still needs its own checks of tools, usage and context retention; the interface is not a claim that every provider has passed them.

Inspect the configured models and supported efforts in the installed Pi registry before inference. This local command reads no credentials and makes no provider call. Subscription selections must also appear in the account catalog shown by `connect.ts models`; registry presence alone does not verify account access. From the repository root:

```sh
node --input-type=module <<'JS'
import { builtinModels } from '@earendil-works/pi-ai/providers/all';
import { getSupportedThinkingLevels } from '@earendil-works/pi-ai';
import { loadRuntimeConfig } from './src/runtime-config.ts';
const config = loadRuntimeConfig('./runtime.json');
const registry = builtinModels();
for (const [workload, selection] of Object.entries(config.workloads)) {
  const provider = config.connections[selection.connection].provider;
  const model = registry.getModel(provider, selection.model);
  console.log({ workload, provider, model: selection.model,
    knownToPi: !!model, supportedEfforts: model ? getSupportedThinkingLevels(model) : [] });
}
JS
```

The retained development drivers accept the private state root, not its `chatgpt` child. Despite its historical filename, the fictional driver uses the configured scribe connection, including an API-key profile. From the repository root, run an authorized trial with a new output directory and an optional config file:

```sh
node tools/fictional-subscription-trial.ts run "$HOME/Library/Application Support/Memoir" checks/venue-trial-unique ./runtime.json
```

Use `prepare` in place of `run` to create the native fictional unit, ordinary intake and pending task without opening provider state or making an inference call. The unit lives in `unit/`; explicit resources and test feedback live in sibling `resources.sqlite`. Preparation does not establish a successful model trial.

`node tools/subscription-smoke.ts --approved-one-request PRIVATE_STATE_ROOT [CONFIG_FILE]` uses the configured system-test model for one inference call. Neither driver discovers credentials from other apps or switches to API billing on failure. The scribe driver retains its config and code and uses synthetic test accounting rather than claiming provider charges.

Before each worker request, context admission combines the last provider-reported total with a conservative allowance for new transcript material and response headroom. Nothing is pruned or summarized. This estimate catches large tool results but is not exact tokenization or a guaranteed cap on an in-flight response. A reported overrun stops subsequent tool effects. The tested ChatGPT subscription route rejects the output-cap parameter, so its remaining limitation stays explicit.

## Investigate saved claims and test actor experience

The `source_reference` tool follows a page's footnote to the complete retained source. Supply `page`, the footnote `reference` without brackets, and optionally the `revision` returned by that page's read; without it, the revision this context last read is used. Its core equivalent is `Engine.sourceReadReference(token, page, reference, revision?)`. It checks access and current preparation and refuses changed pages. A working citation establishes an evidence route; the reader must still judge what the source supports.

`tools/reader-from-publication.ts` runs two questions against the exact prose from a frozen fictional venue trial: ordinary recall, then source verification. From the repository root, its arguments are the private state root, the earlier trial directory, a new output directory and optionally the runtime config. It selects the configured scribe model for representative judgment, with 24 calls and a 32,000-token configured ceiling. It seeds an independent memoir through scripted writes, remapping identifiers while preserving prose. This is a reader fixture, not a database restore or another scribe trial. Its manifest, source copy, raw events, answers and feedback stay in the output directory. Completed protocol does not assert correct answers.

Both live trial drivers enable test mode and export `feedback.json`. For a programmatic scribe test, include `sys_testing` in the task launch's `required` pages and pass `testMode: true` to the runner; omission of the required page is refused. The tool takes `{text, final}` and asks what confused the actor and what would make its work easier. A separate final reflection is required before closing.

The shared `testFeedbackTool` (internal workers) and outside contexts' unsent items of kind `feedback` record these observations as `test_feedback` events in the instance database, separately from normal replies and reports. A restricted report’s working events remain within its processing boundary. Developer feedback follows its separate developer audience. Trusted host access can inspect the database, so this is not secrecy from its administrator. The editor runner uses the same component, with private feedback records. One bounded fictional editor workflow has also completed through the configured subscription and retained final feedback; broad semantic acceptance remains unfinished. Read exact feedback alongside actual results: actors can report a smooth experience while making a substantive mistake.

## Finish a report and retain editorial observations

One sent session report creates one ordinary-scribe task. It integrates supported knowledge, repairs within its mandate and returns one final reply. `item_confirm` records each contribution's actual result; it does not create an editorial message. `curation_issue` retains a useful observation, its outcome, representative page and a link to its report. For restricted intake, readers see item dispositions and resulting publication IDs. Successful repair and positive feedback remain useful observations. Recording an issue neither launches another scribe nor bypasses the three-issue threshold.

The implementation is `engine.batches`. A repeat operation key returns the same effect; a new observation is distinct from a revised confirmation. One report has at most one publication across its sessions. A handoff retains its unfinished draft rather than publishing a partial report. An answered no-change report still receives its final reply.

## Run qualified editorial work

`engine.editor` owns activation, claims, intake and direct editorial work. Three unconsidered issues on a page, an owner message, an oversized page or excessive cumulative rules qualify work. The same conditions apply in private editor memory. There is no daily cadence, cooldown or delegated structural writer. Founding, funding and routine publication do not themselves qualify work.

`engine.editor.launch(memoir, {required?, trigger?}, operationKey)` atomically claims one eligible condition and creates its direct editor task. Distinct conditions may run concurrently; an active claim prevents duplicate work. Every session prepares the ordinary index and private editor-memory index before its attention list. `editor_attention` identifies the claimed work; `curation_issue_read` delivers issues and their original reports; `editor_consider` records consideration. Opening an issue alone does not consider it. Size work remains unresolved until the required published reduction is met.

`editor_inbox({after?, limit?})` previews assigned messages, with a non-null `next` continuing as `after`. Previews grant no delivery credit. `editor_message_read` delivers one complete message. Later arrivals remain outside the task's fixed intake. Authenticated lifecycle and developer notices may accompany independently qualified work; they do not wake an idle memoir. Every assigned message is opened before completion, and a notice requiring a retained conclusion uses `editor_conclude`. Live alignment inspection and acknowledgment are retired; original historical records remain offline evidence.

The editor writes pages and editorial rules directly through the shared document commands. It records source investigation, plans and protection for structural work. Every editorial publication, including a small edit or a rule-only change, receives independent review. Review children remain distinct from delegated writers. Normal preparation, source, audience and concurrency checks still apply after the two-round review limit.

The editor contributes lasting reasoning to `<memoir>-editor-memory`, using the same contribution and source commands as ordinary saving. An ordinary scribe maintains that private tree. The editor cannot close until its chosen contributions are sent, handled and their replies received; the barrier proves delivery, not the usefulness of the resulting memory. Ordinary review packets and exports contain no private editorial conversation or reasoning. See [editorial inspection](editor-inspection.md) and the [owner guide](owner-and-feedback.md).

The dispatcher reacts to committed work and resource changes. Its timer serves actual provider retries, dated review or idle sending, with no alignment scan. One host callback executes editors, ordinary scribes and reviewers using configured capacity and provider controls. The following composition assumes an admitted engine, its ordinary/private-editor IDs and explicitly configured execution resources. The [unit processor](local-processing.md#process-an-admitted-v04-unit) supplies that composition:

```ts
const dispatcher = new Dispatcher(engine, {
  memoirs: [memoirId, editorMemoryId], ordinary: [memoirId],
  capacity: 8,
  run: (task, resumeRun) => runConfiguredWorker(engine, task, config, connections,
    {...limits, ...(resumeRun ? {resumeRun} : {})}),
  onError: (id, error) => console.error('Processing failed', id, error)});
await dispatcher.reconcile();
```

The class comes from `src/dispatcher.ts`, its first-in-first-out policy from `src/scheduler.ts`, and the configured runner from `src/configured-runner.ts`; [foreground processing](local-processing.md) composes them. The constructor subscribes immediately, while the explicit `reconcile()` recovers existing durable work. Reconciliation dispatches callbacks without waiting for their execution. Callbacks can overlap; each returned promise must span its worker invocation, ending at completion, handoff or pause. At most `capacity` invocations execute at once, except that a child of an executing task starts at once, so an occupied editor slot never prevents its child from starting.

After another process changes work or resources, call `reconcile()`. It also rechecks active child waits. `idle()` waits for currently dispatched worker invocations and can remain pending on a child wait; it does not wait for future deadlines. `dispose()` removes subscriptions and the deadline timer but does not stop active workers. A session interrupted by a crash resumes as described in [Resume a worker session](#resume-a-worker-session).

Run `node --test test/manager-lifecycle.test.ts test/manager-runner.test.ts` from the repository root for the scripted checks. They exercise delivery/cutoffs, restart, authority, parent failure, notification races, cross-process result observation and idle operation counts. A mock Pi editor retrieves an attention message, commissions a scribe, waits, replies and finishes using the immutable system-memory instructions supplied by the runner. The dispatcher handles temporary usage-settlement pauses. These are programmed actions, not evidence of model understanding, management judgment or live-provider recovery.

## Run structural maintenance

Publication queues size work when a changed page exceeds 8,000 prose characters. `Engine.launchAutomaticReorganization(memoir, operationKey)` selects one pending oversized page and creates its retained task. The index qualifies at the same strictly-above-8,000 prose-character threshold. It returns `{task, status}`, with a null task and `no_size_work` when idle. Repeated dispatch with the same operation key returns the existing launch. Several structural tasks of one memoir, automatic or editor-directed, run concurrently within capacity; each launch claims the earliest size work whose target no other task protects. A failed task can leave page protection that blocks further structural launches in its memoir. The old private incident-release and stage-abandonment commands are retired; preserve the database, incident and task records for separately reviewed recovery, as the [repair guide](host-repair.md) explains.

The structural writer records its source investigation, protects the existing pages it will replace, and builds drafts owned by its task. Readers continue seeing published pages; contributions remain durably accepted. `reorganization_protect` selects pages or their current subtrees and can expand protection. `read` supplies the writer's draft and preparation, while `source_reference` follows that delivered version. Handoff keeps the drafts and protection, but supplies no reading credit to the next context. Moving a child to another canonical parent retains its page ID: change the protected parents’ links, then read the resulting paths. A substantial replacement can retire the old page through the reviewed process below.

`page_rename` takes `{page, title}`; the core method is `Engine.renamePage(token, page, title, operationKey)`. Only structural writers receive it. It drafts the new title while retaining the page ID, requirements and accepted request references. Read and protect the target and any referring pages listed by a refusal, then retry. These pages contain named links such as `[[travel]]`. It returns `{page, title, name, status: "draft", updatedLinks}`. The name is the lowercase title with spaces replaced by dashes, without `:`, `|`, `[` or `]`: `Journey Planning: routes` yields `journey-planning-routes`. Submit the title and link spelling changes together with `publication_review`, as explained below. Reverting a required link draft does not omit that rewrite from publication while its target remains renamed.

For example, renaming Travel to Journeys updates local `[[travel]]` links. Their stored target identities do not change. Mechanical updates retain content timestamps and valid reading credit while remaining in revision history. The title change itself is a new content revision. Previously delivered link bindings and existing drafts preserve their targets if an old name is reused; an intentional retarget uses a page ID. A held ordinary draft cannot restore the old title or publish a duplicate name. These checks preserve reference identity, not the semantic accuracy of surrounding prose. Rename currently inspects the stored pages at the explicit operation and publication checks; it adds no background polling.

`page_retire` takes `{page}` and stages removal of a read, protected local page; the core method is `Engine.retirePage(token, page, operationKey)`. It returns the staged status, local incoming references, children and a preservation reminder. Move useful meaning and repair local connections before review; neither retirement nor retained revisions prove preservation. The index cannot retire. Use `draft_revert` to cancel a pending retirement. Publication removes the ID from current navigation while retaining its history, without a successor redirect. Old accepted requests remain usable through historical inspection and the scribe's choice of current placement. See [retired pages and old contributions](history.md#retired-pages-and-old-contributions) for concrete historical calls and cross-memoir limits.

The first `publication_review` launches one read-only reviewer task with a fresh session under the writer’s account. It receives stage metadata through `review_stage` and requests each old/proposed page through `review_page`, which enforces the snapshot's preparation: like `read`, it returns only the chosen page or withholds it and lists the preparation in that version that still needs a call, without bodies. The reviewer chooses each subsequent read. The stage metadata, and the structural writer's own review result, include `structure`: for each created, changed or retired page its title, body state (`new`, `changed`, `same`, `retired`), canonical parent and ordered requirements (a value, or `{old,new}` when they differ), child links and doors as `{kept,added,removed}`, and doors and requirements reaching it from outside the stage; `outside` titles the other IDs. It is computed from the frozen snapshots, filtered by what the caller may read at delivery, and carries no page text or reading credit. Approval requires whole changed-page delivery and separate source, preservation and connection findings. The reviewer can inspect authorized scribe history; current-writer, editor, external and other reviewer conversations remain unavailable.

`review_verdict` takes `{review, approved, findings}`. A negative verdict records findings against that exact review ID and suspends the intact reviewer context in `waiting_revision`. The writer's `task_wait` returns the findings in `reviewFeedback`. After repairs, `publication_review` returns a new token and the same unfinished reviewer ID. It retains both candidates and prior findings, then wakes the reviewer. The original assignment and conversation continue. `review_stage` identifies the current candidate and supplies `reads`: every `review_page` call this context still owes, in an order in which none is withheld and after which the verdict finds nothing unread. Comparison pages follow the stage's own order, the candidate's and then the retired pages, each as its old version and then its proposed one, after the preparation it still lacks. A comparison page that prepares an earlier one is listed where that page needs it, its old version still first. Each entry carries `version`, `page`, `title`, `proseCharacters` and `because`: `{relation:"comparison"}` for a page the review compares in that version, otherwise the `parent` or `required` relation to the page it prepares (`of`, `ofTitle`). `page` and `of` name the page as that version names it, as the `missing` entries of a withheld `review_page` do, so an entry passes to `review_page` as the reviewer is shown it even when the stage renames the page; the published name selects nothing in the proposed version of a renamed page. `review_page` takes a name as the requested version's own page before it looks in the other version, so the entry also reaches its page when the stage gives one page's old name to another. An empty list means no outstanding page delivery. The list itself grants no page credit. One rule decides what is owed for this list, for the `missing` pages of a withheld `review_page` and for the verdict, whose `review_pages_unread` refusal carries the same `reads`. When a comparison page is not available to the reviewer's context, that refusal says so without naming the page and carries the reads the context can still make; no reading there makes the approval acceptable. Its `sources` list the writer's selected sources, then any the stage's old or proposed pages cite without selecting, each with its `characters` and `selected`. An exact revision already delivered whole in this same context is not listed; the read that follows it, or the verdict, credits it once its complete preparation in that version is credited. The exception is a comparison page whose text in that version was not the text delivered: a mechanical rename keeps a page's revision and rewrites its link names. It is listed so that the reviewer receives that text: at its own turn in the stage's order, or earlier, where a page below it would otherwise have it credited as preparation. Credit still goes by revision, so an approval does not wait for such an entry, and a reviewer who leaves the listed order can have the page credited as preparation without its text: the list then no longer names it. `review_page` returns `already_delivered`, with credit for the requested version, when that exact revision was already delivered whole in this context. Fresh sessions must do their own reading. The reviewer must check the correction and its wider consequences. Approval requires explicit successful `task_finish`; completed tasks never reopen. Partial or unable completion leaves publication blocked. These are mechanical safeguards, not semantic correctness certificates.

`publication_commit` requires the reviewer’s approval and the exact unchanged candidate and base. It atomically publishes the stage, saves its plan/reviews and releases protection. Its result counts the pages it created, changed and retired (`pageCounts`), the protections released and any still held, all taken from the records the commit wrote. Further stages may continue in the same session. New pages must contain at most 4,000 prose characters; successful automatic completion also requires its target to meet that limit or be retired through the reviewed preservation process. An intermediate stage may leave the target oversized. `reorganization_abandon` preserves an unpublished draft in history and releases unchanged published pages after reviewer children finish or while they wait for corrections. Waiting reviews are stopped with findings retained and no invented AI completion message. Active or faulted reviewers still block abandonment. It does not undo earlier publication. For example, a required page in a connected memoir can become unavailable. Negative completion and abandonment remain possible without delivering that blocked content. A stuck or failed reviewer still requires host investigation. The old private stage-abandonment repair command is retired. Preserve stranded-stage, incident and task evidence for separately reviewed engineering recovery; the [repair guide](host-repair.md) supplies no native override.

Required reviewers draw from the same memoir budget as their writer. Creating a reviewer makes no child allocation and changes no pool balance. Per-call admission and usage settlement govern spending; insufficient funds preserve the unfinished review and pause further inference.

The same dispatcher starts structural writers and reviewers, including editor-started structure, and resumes retained review conversations once a revised candidate arrives. Reorganizations of one memoir run concurrently; the dispatcher holds size work whose target another task protects, and all structural launches while a stranded freeze awaits recovery. Nothing polls while idle. The host must supply execution capacity that allows reviewers to run while their writer waits; a reviewer is a child of its executing writer, so it starts regardless of the dispatcher's capacity.

With the engine, selected memoir, configuration, connections and authorized run limits from the preceding examples, this callback serializes reviewer invocations while letting their writer wait:

```ts
let reviewQueue: Promise<unknown> = Promise.resolve();
const execute = (task: string, resumeRun?: string) => {
  const invoke = () => runConfiguredWorker(engine, task, config, connections,
    {...limits, ...(resumeRun ? {resumeRun} : {})});
  if (engine.store.get(task)?.data.role !== 'reviewer') return invoke();
  const result = reviewQueue.then(invoke);
  reviewQueue = result.catch(() => undefined);
  return result;
};
const dispatcher = new Dispatcher(engine, {memoirs: [memoirId], ordinary: [],
  capacity: 8, run: execute,
  onError: (id, error) => console.error('Structural work failed', id, error)});
await dispatcher.reconcile();
```

Each callback promise spans one worker invocation through completion, handoff or pause. A call with `resumeRun` continues an existing run after resources or a revised candidate become available; a call without it starts a pending task. After another process writes, reconcile explicitly. Funding restoration wakes resource-paused work. The queue limits reviewer invocations only: a waiting writer must not occupy a slot that prevents its reviewer from running.

`test/reorganization-runner.test.ts` uses the Pi runner with scripted responses and a host queue to run a reviewer in a context separate from its writer. It exercises the released instructions, source-preserving structural publication, the reviewer receiving changed snapshot pages after their preparation, and usage-settlement recovery. General host capacity and provider-quota recovery are still unfinished. No live structural-model trial is claimed.

From the repository root, run `node --test test/rename.test.ts test/retirement.test.ts test/retirement-runner.test.ts test/reorganization.test.ts test/reorganization-runner.test.ts`. Setting the environment variable `MEMOIR_REORGANIZATION_EVIDENCE` to a new output-directory path records `instance.sqlite`, `mock-structural.json` with exact events, and `reorganization-delivered.txt`/`reviewer-delivered.txt` with the startup, instructions and tool descriptions; for example, `MEMOIR_REORGANIZATION_EVIDENCE=checks/structural-capture-unique node --test test/reorganization-runner.test.ts`. Select a new directory for every capture. Keep captured files unchanged while another process or reader reviews them. Each explicit stage review still snapshots all authorized pages. Structural approvals bind the affected page dependencies and actually consulted context described in [publication freshness](publication-freshness.md); approvals from earlier builds are refused. Graph loading, validation and snapshot construction still cost work proportional to retained pages; this is not an idle scan or a scalable cross-host solution.

## Test a correction against later evidence

The correction driver starts an independent fictional memoir with the exact prose from a retained print-workshop trial, remapping IDs through scripted publication. It admits a coordinator's clarification, runs a report scribe, and then gives a fresh ordinary reader two questions in the same instance. Use an output directory from the earlier `tools/fictional-subscription-trial.ts` command as the frozen input: it must contain `memory.json` with memoir name `Fictional print workshop`. This driver currently supports that fixture only. From the repository root:

```sh
node tools/correction-trial.ts PRIVATE_STATE_ROOT FROZEN_TRIAL_DIRECTORY NEW_OUTPUT_DIRECTORY [CONFIG_FILE]
```

The parent output directory must exist. The driver uses the configured scribe model for both actors, with at most 32 scribe calls and 24 reader calls, each with an estimated 32,000-token context ceiling. Use the existing private Memoir state root, not its `chatgpt` child. A reader runs only after the report task ends; a partial result can still be read, so completion does not imply a correct repair.

The output retains the input, before/after memory, source clarification, database, task events, editor messages, reader answers, exact feedback, configuration, dependencies and code/teaching snapshots. Start with `manifest.json` for run IDs and bounds, then compare `clarification.json`, `before.json`, `memory.json`, `task.json`, `editor-messages.json` and `reader-result.json`. Exact actor observations are in `scribe-feedback.json` and `reader-feedback.json`. Compare the sources, changed prose, original reply, editor message and fresh answers independently. The driver reports protocol completion, not semantic acceptance. Seeding preserves the old wording, not the earlier instance's complete history; the correction and its preceding seeded revision are retained together in the new instance.

## Resume a worker session

Internal sessions run on Pi Durable ([Pi Durable sessions](local-processing.md#pi-durable-sessions)). Each session's conversation lives in its own file in the directory named by the runner option `durable.storageDir` (the instance's `durable` directory under the processor); `durable.lostRequestCharge` is the amount charged for a request a crash cut off. The file is deleted when the session ends. A local host passes a run ID as `resumeRun` to `runConfiguredWorker` to continue that same session with its reading credit and remaining call allowance. A request cut off by a crash is sent again and a cut-off tool call runs again; every Memoir tool returns its stored result for a repeated call ID, so nothing acts twice. Finished, stopped or handed-off tasks return their existing state without restarting the old session.

`runConfiguredWorker(engine, taskId, config, connections, limits)` returns `{run, task, state, calls}`. It resolves the task's model once, under its catalog retry handling; a caller whose limits depend on that model, such as a context ceiling within its window, passes `limits` as a function of the resolved inference instead of resolving the model itself. A process that died leaves its runner row `running`. At start, with no other processor running, the host calls `reconcileDurableRunners(engine, storageDir, charge)` from `src/durable-runner.ts`: it settles the requests the dead process left unknown, deletes the files of sessions that can no longer resume and returns the cut-off runs as `orphans`. The dispatcher resumes those, and records paused for unavailable resources or a scheduled provider retry once those conditions clear:

```ts
const {orphans} = reconcileDurableRunners(engine, limits.durable.storageDir,
  limits.durable.lostRequestCharge);
const dispatcher = new Dispatcher(engine, {memoirs, ordinary,
  capacity: 8, orphans: new Set(orphans),
  run: (task, resumeRun) => runConfiguredWorker(engine, task, config, connections,
    {...limits, ...(resumeRun ? {resumeRun} : {})}),
  onError: (id, error) => console.error('Worker recovery failed', id, error)});
await dispatcher.reconcile();
```

It also wakes on local work changes, committed resource changes and after a pause finishes recording, so an earlier notification cannot strand a run. A review waiting for corrections is eligible only after a revised candidate has arrived. Resume callbacks can overlap, allowing a waiting parent and its child to progress; the host supplies model capacity. `idle()` waits for current reconciliation and dispatched invocations; `dispose()` disconnects the dispatcher. Each wake inspects paused or waiting runs; the one timer serves only a scheduled provider retry or another real deadline. A separate process changing resources must signal `reconcile()` explicitly. This is local host plumbing, not a running service or cross-host notification protocol. A session held for administrator review remains held. The old [continuation command](local-recovery.md#continue-a-pi-durable-session-held-for-review) is retired; automatic temporary retry is a separate bounded path.

An alarm (for example, a model that stops twice without closing) marks the task `fault` and records an active `incident`, inspectable through `engine.store.list('incident', {state: 'active'})`. That incident pauses AI processing for the task's memoir; reading and sending continue ([Runtime](../manual/runtime.md#serious-alarm)). Its retained `model_request`, `model_message`, `tool_result` and `alarm` events explain known execution. Inspecting a record does not clear the fault. The [repair guide](host-repair.md) distinguishes retained evidence from the retired incident-release and structural-repair commands. This build supplies no general native incident clearance.

`test/pi-durable-runner.slow.test.ts` kills a worker process mid-tool and mid-request and resumes it on another model; `test/durable-processing.slow.test.ts` kills whole processors at arbitrary points, including during a deploy's graceful stop. Each finishes every task once.

## Boundaries of this increment

For native preservation, use [unit capture](unit-backup.md) or [routine backup](unit-routine-backup.md). [Exact held-snapshot restore](unit-restore.md) has its own narrow authority and closed-handoff rules. Raw [historical backup](backup.md) preserves data without admitting a legacy Engine or restoring a writer. The ordinary `exportMemoir` result remains an audience-limited inspection export. Fictional checks do not establish safe deployment, migration or installed recovery.

The administrative `Engine` object and its database handle belong to a trusted local host. The scribe runner exposes `workerTools` and optional `test_feedback`; the reader test adapter uses a permitted subset plus its answer tool. This is an application-level tool boundary, not an operating-system sandbox. External hosts use the Memoir MCP client's authenticated HTTP MCP endpoint, which reaches a server only through its `/v1/commands`; the server dispatch classes are core implementation, not shipped local bridges. See the [integration guide](bridge-building.md).

The tests cover individual transitions and adverse cases, including competing processes and the crash drills above. They do not certify every crash boundary, and the local dispatcher does not yet provide a complete production scheduling or recovery service. The implementation must not be deployed with those gaps hidden.

Connections between servers, supported local updates and processor recovery have source implementations and fictional checks. Their [connected-reading](connected-reading.md), [update](local-update.md) and [processing](local-processing.md) guides distinguish tested behavior from installed acceptance. Broader behavior tests on the selected worker models remain necessary. The implemented historical investigation route and its limits are described in [Investigating remembered claims](history.md); external tool ergonomics still need completion. Whole-page hybrid search supports the explicitly configured OpenAI route; see [search setup and coverage](semantic-search.md).

The graph validator checks the stored graph during publication. Publication reviews, ordinary and structural, bind [affected dependencies and consulted context](publication-freshness.md), so unrelated publication leaves them valid, and a stale refusal names what changed. This narrower boundary does not establish scalable distributed concurrency. Normal status and pending-task lookup do not rebuild event history. Full exports, graph validation, and explicit task-history inspection traverse their requested stored material.

Amounts in the deterministic accounting tests are fictional integer microdollars. Default estimates in the early task API are fixture parameters, not calibrated production resource policy. Node dependencies and model catalogs may evolve; compatibility belongs to the exact tested versions.
