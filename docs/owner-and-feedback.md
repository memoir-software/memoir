# Owner direction and shared developer feedback

A memoir owner directs its care through their own AI. The native editor
investigates, plans and performs page and policy changes
([Manual: The owner directing care](../manual/editor.md#the-owner-directing-care)).
Developers maintain the software and inspect purpose-written product feedback.
Memory ownership, software development and server administration are separate
authorities; one person may hold more than one.

## Inspect editorial work and retain private context

`src/editor-tools.ts` supplies the owner's inspection commands:
`editor_status`, `editor_inbox`, `editor_activity`, `editor_explore` and
`editor_page_usage`. The ordinary bridge offers them only to the designated
owner of its ordinary memoir. `help` lists them there; startup points to
`system:owner`. Read that page and its preparation before advising on care.
Every call names the intended `memoir`, including on multi-memoir connections.

The engine checks owner authority on every call. An ordinary account cannot
inspect private editor memory or direct the editor. Task-only commands such as
`editor_message_read`, `editor_conclude` and `editor_alignment` remain with
the native editor. The owner's assistant has no editor task or direct page-editing
powers and cannot commission a separate writer.

`editor_status` identifies private editor memory, the latest editor task,
eligibility and funds. The connection names private memory
`<memoir>-editor-memory`, such as `personal-editor-memory`. Use the returned
memoir and index names with `read`; headings, links and history use the same
namespace. Names grant no access or reading credit: credential scope and required
preparation still apply in every fresh context. Former report and writing
guidance are sealed historical archives, not live reading or contribution targets.
`editor_inbox` previews pending editor messages without handling them;
`editor_activity` inspects a bounded period of changes and editor runs.

Retain lasting decisions, reasons and reopening conditions through
`contribute`, `source`, `unsent` and `send`, naming private editor memory as the
destination. Preserve the owner's exact words and date as a source for claims
about their direction; distinguish your own observations and interpretation.
One ordinary scribe handles that report and returns a reply. Acceptance is not
saving. Sending private context alone does not direct the editor. To request care,
use the ordinary memoir's `message` flow below. Keep private editorial background
out of ordinary messages and contributions. No separate `memory` field selects a
scope.

## Messages between the editor and accounts

Only the owner messages the editor, with the `message` command; other accounts
contribute reports whose ordinary scribes retain useful editorial issues, and
their bridges do not offer the `message` kind. Only the editor or the owner's
assistant adds `to`: an account of the memoir by its ID or unique
name; role accounts are refused, and accounts never message each other. A delivered message is unprocessed until its recipient calls
`message_done({message})`, an account command that needs no context ID. Startup
mentions an account's unprocessed messages in one line, without their text. A
message needs no reply: a recipient answers, when useful, with a message of its
own. The owner's message makes an editor task eligible under the
[event-driven activation rules](../manual/editor.md#activation-from-activity), subject to execution resources.

The administrator [creates each memoir](memoir-creation.md) with one owner
and [grants ordinary access](credentials.md) to other participants. Fresh account
creation refuses a second owner. These are private server operations, not owner
tools. The old two-person provisioning command is retired.
Historical multiple-owner flags are never rewritten on opening. The editor's
tools and privileged editor-memory reads refuse ambiguous ownership. An administrator
must inspect the ownership configuration under explicit maintenance authority and
agree the designated account before a deliberate repair. There is no automatic
ownership migration or ordinary-account transfer command in this release.

The [canonical client check](../test/memoir-client.test.ts) exercises private
owner contributions, selected-source reads, ordinary-account refusals and owner
message eligibility over two HTTP backends. The
[direct-editor checks](../test/direct-editor.test.ts),
[private-editor checks](../test/private-editor.test.ts) and
[editorial-review checks](../test/editorial-review.test.ts) cover native task
claims, private saving and independent publication review. These are scripted
source checks; native model judgment and installation need separate evidence.

## Opt into shared dogfood feedback

This mode is optional and is not required for the owner's editor tools. It deliberately shares
newly authored product feedback with developers; it does not publish private history.

Ensure participants understand the shared developer audience before opting in.
Native trial intake uses the explicitly selected, existing private host-state
file, outside every portable unit. It requires no GitHub connection. Start both
native roles with test mode to enroll outside assistants and newly created
internal work, including ordinary/private scribes, editors and reviewers:

```sh
node src/memory-service.ts --unit /private/units/workshop 4319 --host-state /private/host/state.sqlite --test-mode
node src/local-process.ts watch --unit /private/units/workshop /private/processing.json --host-state /private/host/state.sqlite --test-mode
```

The flag order above is exact. Existing service specs can set `"testMode": true`
when preparing their reader/processor files. Omitted test mode stays off. The
host-state file must already be admitted; neither role creates or adopts it.
Use the same host-state file for the trial units whose feedback developers should
inspect together. Only purpose-written feedback and bounded participation metadata
enter it; this does not combine their content or grant cross-memoir access.

Start fresh outside AI contexts after enabling the mode so startup delivers its
instructions and advertises `feedback`. Earlier internal tasks keep their original
preparation and finish without enrollment. Newly enrolled internal tasks retain
their reflection duty through pause, handoff and restart, even if new enrollment
is later disabled. Finish participating outside chats before disabling the reader's
mode; its ordinary command list then omits `feedback`. Retained reports are never
erased by disabling enrollment. Finite native call ceilings remain required.

The developer inspector below reads this host-state file directly through the
restricted operator route. Its cursor allows development work to collect new
reports without forwarding them to GitHub or reopening private memoirs. A retained
report is available for inspection; it does not wake a development chat by itself.
Native processing still rejects `MEMOIR_FEEDBACK_CONFIGURATION` and performs no
GitHub forwarding. The forwarding section below describes retained legacy intake.

Provider-free harnesses can also opt into `testMode: true` on their connection or
service factory. Current system teaching must match the source release. Enabling
these runtime flags does not itself change teaching or require a teaching rewrite;
if the release changes the teaching, follow the [update step](local-update.md).

Unsent items of kind `feedback`, sent with `send`, submit purpose-written product observations to the instance's
development team (internal workers also use `feedback`). Every completed participating context must retain a final
reflection at the end of its closing memory work, even “no suggestions.” In
ordinary conversation, closing memory items and reports are sent first, so the reflection includes Memoir's side of that experience. Internal writers,
reviewers and editors have
the same obligation as native main/helper contexts. Native multi-memoir contexts
share one obligation across participating connections; submit through any
participating connection, since the developer destination is instance-wide. Memory-content problems
still use their own memoir's ordinary reporting route.

The testing page explains the shared audience and asks for self-contained problems:
the exact call and what Memoir returned, with placeholders for private names. It
does not automatically sanitize text or guarantee future authors will never disclose private information. Only deliberately submitted new feedback
enters the shared destination. Earlier private `test_feedback` event history stays
in place and is not published by the developer command. Existing private diagnostic
events remain available under their original audience rules.

Internal task finish/handoff refuses closure until a final reflection is retained.
Outside assistants follow `system:testing`; a disconnected or killed host does
not prove that its context completed. Inspection labels open contexts as
unconfirmed, potentially still open or interrupted. A missing reflection remains
missing; there is no inferred success or fabricated final text.

### Forward submitted feedback to private GitHub intake

Newly sent feedback creates a `feedback-delivery` record atomically with shared
feedback and its audience-scoped event. Adding an unsent item, holding it privately or discarding it creates no delivery record. A replayed known send keeps
one record; separately authored equal text remains two submissions. Older shared
rows and private events are not backfilled. A send receipt means local retention,
not GitHub delivery.

The existing foreground processor forwards this queue when its operator supplies
`MEMOIR_FEEDBACK_CONFIGURATION`, an absolute path to an owner-only JSON file:

```json
{"repository":"fictional/private-intake"}
```

Use the intended private repository and the operator's existing `gh` authentication
under the processor's actual user, HOME and PATH. Check that identity's repository
access separately before activation. The processor verifies that the repository
is private before each upload. It creates ordinary issues with a `[Feedback intake]`
title; human triage decides usefulness, duplicates and labels. It never creates
labels, permissions or credentials. Missing or invalid configuration disables
forwarding and reports `disabled` or `configuration_unavailable` in the ready line.
Reading and local intake continue. Source checks use fake transport; they establish
neither installed authentication nor permission for a live test submission.

Admission freezes submitted text and explicit metadata: feedback ID, submission
time, role, optional bounded host, account and memoir IDs, and source release/version.
No mutable names, private pages, sibling items, sources, transcripts or logs are
resolved or attached. The terminal feedback marker and SHA-256 of the complete
body identify that exact submission. Matching a marker inside authored text is
insufficient. No AI filters or rewrites the submission.

A rendered body over 60,000 UTF-16 characters or 128 KiB of UTF-8 remains complete
in the developer inspector and `blocked` with `payload_too_large` in the queue.
It is never truncated or split. Per-memoir transfer excludes instance-wide feedback;
whole-instance backups retain it.

The processor persists a claim and pins the repository before requesting GitHub.
Each request has a five-second timeout and one-MiB output limit. Failed private
repository checks make no create request: two retries wait one and two minutes,
then the item is blocked for operator attention. A new submission remains independent.
A create timeout, failed process or invalid response leaves the item `uncertain`.
No search result, including zero matches, authorizes another create automatically.

At processor start, a bounded pass checks interrupted and uncertain deliveries.
It fetches at most three search candidates and requires exactly one candidate with
the exact title, terminal ID, full body digest and repository issue URL. Missing,
edited, ambiguous or unavailable results stay uncertain. Later activity does not
poll these rows. Restart after investigation can repeat that read-only check.
Changing configuration cannot redirect a claimed item to another repository.

Private status reads bounded metadata without opening the engine, writing or
resolving payload bodies:

```sh
node src/feedback-delivery.ts EXISTING_PRIVATE_DATABASE [AFTER] [LIMIT_1_TO_100]
```

The output includes state, attempts, pinned repository, due time and confirmed
issue URL when present. `dispatch: "processor_configured_separately"` does not
claim the processor is configured or running. This command is not exposed through
the developer wrapper or ordinary Memoir endpoint.

A supported backup restore holds the instance before activation. Activation turns
retained undelivered payloads into uncertain deliveries, including rows that were
pending in the snapshot: GitHub might have accepted them after capture. Existing
confirmed receipts and oversized blocks remain. A verified match can close that
uncertainty; zero matches cannot authorize automatic creation. Before reconciling
rows without a saved repository pin, restore and verify the original intended
private repository configuration. Records absent from the backup are not recovered.
The documented [raw SQL restore](deploy.md#backups-and-rollback) requires the private
`restore-reconcile` command before restarting either service. A raw rollback that
omits this step cannot be detected from its own reverted database. Structured
[backup activation](backup.md#review-before-continuing-work) applies it automatically.

After investigating a named uncertain or preflight-blocked item, an operator can
stop processing, preview it and explicitly accept the risk of a duplicate:

```sh
node src/feedback-recovery.ts preview PRIVATE_DIR FEEDBACK_ID
node src/feedback-recovery.ts retry PRIVATE_DIR FEEDBACK_ID REVIEW "Investigation reason" UNIQUE_KEY --effects-reviewed --duplicate-risk-accepted
```

Use the preview's exact review value. Retry requires the existing exclusive local
ownership boundary and records the decision and duplication warning. Replaying its
same key returns that decision without authorizing another retry. Start processing
afterward to execute the authorized attempt in its pinned repository. Oversized
or invalid payloads cannot use this command. The original submission stays frozen.

## Expose only the feedback inspection command to developers

The server-side command reads the existing database in SQLite read-only mode. It
names the `release` and `version` whose inspector produced the output (null from a
checkout) and returns new shared feedback, feedback IDs, opaque context IDs, role, host,
sender, timestamps and completion/reflection metadata. `host` is the bounded User-Agent an
outside host sent with its startup request, or `internal` for Memoir's workers; it
is absent when the host sent none or the feedback predates it. An item's optional
`intakeRelease` is the commit of the installed process that first accepted it
as unsent feedback. Sending or inspecting it on another release preserves that
value. Older items and unstamped development builds omit it. A report may describe
an earlier interaction, whose build this field cannot establish. `sender.account`
is the sending participant's opaque ID. In native operation the separately
selected feedback host store holds no portable participant or memoir records,
so the inspector returns no resolved `name` or memoir name. It performs no
cross-unit join. Retained older single-Store inputs may supply `name` and `memoir`
from their own local records. For an older unattributed item, that same input's
`test_feedback` event columns can supply attribution, never its event text.
Missing attribution stays missing; it does not authorize opening another unit.
Test-mode feedback is a trial and dogfood mechanism, so this
attribution is between trusted participants; the official release does not ship
it. It never returns account credentials, private editor memory, transcripts or
the text of private feedback events:

```sh
node src/developer-feedback.ts EXISTING_PRIVATE_DATABASE [AFTER] [LIMIT_1_TO_100]
```

Feedback defaults to 50 items in creation order; follow `next` as `AFTER`. The
separate `recentContexts` section covers the latest 100 enrolled contexts and marks
missing reflections explicitly. It is bounded recent metadata, not a complete
session history or a semantic assessment of submitted text.

Each deploy installs a root-controlled wrapper bound to its release, with the
instance database path fixed and the Node executable, release script and
dependencies protected from ordinary developer edits. It executes as the separate
Memoir OS service account and allows only bounded cursor/limit arguments. Expose that narrow read-only result through the
restricted operator route. Do not grant a general service-account shell, arbitrary
script/path selection or raw database access. The ordinary Memoir HTTP endpoint
has no developer-inspection method. A developer need not own any memoir to use the
operator-provided route. Root administrators can deliberately override OS guards;
the guard prevents accidental access during routine development.

The wrapper, service-account permissions and running release require separate
operational verification. Source tests use fictional databases and do not establish
that a deployed service has loaded these changes.
