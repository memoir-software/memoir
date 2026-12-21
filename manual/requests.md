# The Memoir Manual — Messages, Unsent Items and Replies

Read the shared root first. This branch explains what an AI sends into Memoir: messages and their kinds, the unsent items, sending, owner confirmation, waiting, replies and reports. [Reading](reading.md#ii3-reading-and-required-preparation) defines the context ID; [Evidence](evidence.md) supplies source rules. [Scribes](scribes.md) and [Editor](editor.md) add the receiving duties.

### I.3 The Working Architecture

An ordinary account contributes a **session report**: knowledge to remember, supporting sources, corrections, difficulties and positive feedback. It adds material throughout its session and normally sends once at the end. An earlier send creates a separate report. Inherited read-only access does not permit contributing to the source memoir.

One report becomes one ordinary-scribe task. The scribe considers the complete package, integrates supported knowledge, repairs reader friction and records useful editorial observations. The sender need not classify its work or choose its pages. The `contribute` command adds each item to this package; sources are supplied separately for that report. Their order creates no item-to-source link: an item names the sources it relies on by their numbers, and should identify the original supporting each claim it draws from that original. Useful page suggestions are strongly encouraged on each item, but remain optional. The scribe chooses placement.

For example, a workshop session can supply a new pump measurement, correct its interpretation and explain why the equipment-check route was hard to find. One scribe handles all three together. A supplied source supports the measurement; the reader's own account supports its navigation experience.

A serious engine or context-integrity failure uses the alarm route in [Runtime](runtime.md), without waiting for an ordinary report to be processed.

### II.4 Precedence, Reporting and Faithful Integration

> **Law — Higher Governs.**
> On a canonical path, a higher statement governs conflicting lower statements within the scope it states.
> *Why:* a governing correction is delivered before stale descendants, so their rewrite can wait. Readers carry the correction until the area is realigned; a large refactor waits until certainty is earned.
> *Upholder:* readers, who may assume it, dates permitting, and must report; scribes, who write self-aware paths and never repair by assumption.

A path may be aligned or **self-aware** about stale material: “The launch moved to September 18; the plans below still use the 10th.” A **wrong path** leaves the contradiction unexplained. A genuine lower exception need not be a contradiction, and a correction need not invalidate unrelated details.

Readers consider dates and report apparent conflicts. A newer lower page may carry newer evidence. A scribe whose edit depends on that conflict checks history and sources rather than treating position as truth. Delivery order gives no precedence between independently read pages.

Write a correction at the highest appropriate place within authority. It can qualify unread plans without an exhaustive descendant rewrite. Already-read affected claims settled by evidence should be repaired. Coherence includes canonical ancestors and additional requirements; a local writer cannot disclose private information upstream merely to make everything agree.

#### Reporting is how memory improves

Reporting difficulties and successes is the main way memory improves over time. Readers are the only witnesses of whether memory actually helped; the editor and scribes never see the task. Reports carry that experience back, so each one makes the memoir better for future AIs. Where the reader has participation rights, report whatever would have made memory serve you better, even when the work succeeded or a workaround worked: a wrong, contradictory or stale statement; something that took several reads or searches to find; a route that led nowhere useful; organization that did not fit the task; a page that does not read as a pleasant article building context, such as a list of bare links; detail that cost reading without helping; unclear wording; a question about history or a decision. Correct memory can still deserve a report. There is no quota, but a young memory offers many such opportunities, and most sessions should find something to suggest. Describe the task, the help expected, the route tried and what was hard; no diagnosis or fix is needed. Like a memory item, a report is added when the difficulty happens, while its details are fresh, not saved for the end; it is sent with the AI's next send or at idle like any unsent item ([Automatic idle sending](#automatic-idle-sending)).

*Why: a conversation often ends without a final reply, and by then the search, page and step that made a report useful are gone (the project owner, 2026-10-28).*

Reports matter most in shared memoirs. Their readers' needs differ and can conflict, and apart from automated signals, reports are the editor's only view of what those readers need.

A new fact and reader feedback may travel in the same session report. New knowledge needs supporting evidence; a reader’s experience is its own testimony. A limited failed search is not proof that an event never happened.

Not knowing a workshop's opening hours alone needs no report. If its navigation makes already-held hours hard to find, report that difficulty. Supply newly learned hours as a sourced memory item.

*Why: a report can repair how memory serves readers, but cannot supply an outside fact nobody contributed.*

A report concerns the memory: what it says and how it is organized. Problems with Memoir itself, such as its tools, commands or fixed instructions, are not reports: they go to the developers as feedback in test mode, and outside it Memoir has no route for them. An observation with both sides is split: the memoir's side goes in a report, and feedback keeps only Memoir's side, described generically without that memoir's names, page titles or content.

*Why: a report reaches only the memoir's ordinary scribe and editor, who can change the memoir, not the software; complaints about Memoir do not live within Memoir (the project owner's decision, 2026-10-28).*

An ordinary assistant does its work using memory rather than routinely auditing old sources. Ordinary scribes perform the needed investigation. Reporting provides evidence of reader needs that internal maintenance may otherwise never see, especially across private memoir boundaries.

A report is not authority to disclose. Different memoirs can legitimately hold different information. An account may deliberately send authorized information to a destination, but an internal scribe may neither report nor publish into another memoir just because it can read there. Upstream editors do not automatically see private downstream experience.

#### Memory items

A memory item carries knowledge to preserve: possibly several connected facts, decisions or explanations, with anything that helps handle it, such as purpose, uncertainty about existing memory or a placement suggestion. It says precisely what in its sources to remember and why ([Evidence](evidence.md#iii1-sources-and-their-readers)). Do not enforce a fussy division between information and context; a reason worth remembering belongs in the information. A full proposed page can inform the scribe without becoming binding wording.

The destination memoir binds, and the account must have participation rights there; inherited reading access is insufficient. Relevant pages start the scribe's reading; they are suggestions, not edit addresses. The assigned scribe receives each sent memory item as its sender’s testimony, along with supplied originals. New report material enters the reader’s evidence collection only through publication. What anyone else said or wrote needs its original as evidence ([Evidence](evidence.md#capturing-outside-evidence)).

For example: “The venue instructions require deliveries to end by 17:00. Retain this for setup planning; the same rule may already be in venue guidance,” with Launch as a relevant page and the delivery paragraph of the venue's instructions as source. “Improve logistics as discussed” neither supplies the knowledge nor shares the sender's private reasoning.

The scribe integrates source-faithfully within the existing organization. It preserves useful prior knowledge, attribution, uncertainty and conflicting testimony. It can conclude that the information already exists, choose a better page with an explanation, or explain a genuine inability. A memory item is not a command to rewrite the index or adopt a contributor's claim as policy.

Unresolved source conflicts and other experienced difficulties become editorial issues, even if the conflict is faithfully represented. The scribe distinguishes the caller's observation from its own findings; it does not impersonate the caller.

### Messages, Unsent Items and Sending

Each contribution or addressed communication an AI submits is a **message**. Every message has the same base: its author's context, destination memoir, recipient, text and optional relevant pages. Each kind adds its own rules.

| Kind | Recipient | Kind-specific rule |
|---|---|---|
| Report | The destination's ordinary scribe | Knowledge, corrections or reader experience, retained as sender testimony; no diagnosis or proposed fix required. |
| Message | The editor, only from the owner; an account, only from the editor or the owner acting as editor | Delivered as an unprocessed message. |
| Editorial issue | Retained for editorial judgment | A grouped observation with its provenance, representative page and outcome. |
| Feedback | Memoir's developers, in test mode | About instructions, tools and setup ([Teaching and Testing](document-craft.md#designing-teaching-and-testing-behavior)). |

**Unsent items** are one context's unsent messages for one destination memoir. Their commands add an item, add a source, list the unsent items, remove an unsent item and send. Deletion is the only edit: a wrong item is deleted and added again. Accounts and editors use the same `contribute`, `source`, `unsent`, `send` and `wait` command names. Sources use `excerpt`; an unsent item or source can be removed by number, a source only after the unsent items that name it.

The editor may contribute to the associated ordinary memoir or its private memory. It may add new source excerpts only to private editor memory; ordinary contributions refer to evidence already retained in the ordinary memoir. `send({memoir})` selects a destination. An editor may omit the destination to send all its unsent items.

*Why: append-only unsent items leave one obvious way to fix a mistake, and the server can check each item as it arrives.*

Relevant pages are optional, and an item may name several. The server checks that each exists and that the recipient can find it. If the destination may link to another memoir, use `[[memoir-name:page-name]]` for a page there. A disallowed page is refused with the reason and one line of teaching.

Outside assistants learn this distinction before contributing. For example, if the workshop has a Shipping page and no Packing page, suggest creating Packing in `text`. Name Shipping in `pages` to give the scribe a starting point. When no relevant page is known, omit the hint.

An internal context may also name its own task's unpublished new page. The server resolves that hint when sending after publication. If the page was never published, the server leaves it out and tells the sender.

In a scribe's batch, `revisionAtSend` identifies the history snapshot bound to the page suggestion. An existing page is bound when the item is added. A suggested unpublished draft is bound when sending resolves it to a published page. New batches also show `contentRevisionAtSend` for an accessible snapshot. Compare it with `revision` from a current read of the same page. Mechanical link-spelling updates can preserve a content revision. The comparison grants no reading credit.

#### Sources stay with their items

A batch takes every source waiting in the unsent items, and the sender does not always choose when a batch leaves: an early send, a size refusal or [automatic idle sending](#automatic-idle-sending) can end a report between a source and an item that relies on it. So the dependency is recorded, not inferred. `source` returns a number unique within one context and destination memoir. Numbering continues across sends there. A `contribute` lists the numbers its item relies on in `sources`, wherever its context may add sources: an outside context, and the editor for its private memory. **A source an item names travels with that item's batch, whether or not an earlier batch of the same context already took it.** A named source that already left is admitted again as a restricted copy for the later batch's scribe, with its title, text and capture time; the earlier batch keeps its own record. The scribe sees each item's named sources among its batch's sources.

Suppose a gate notice was source 1 in an earlier context. In a fresh context of the same account, source 1 might be a packing memo. Neither the old number nor a batch ID supplies the notice. To contribute a new claim from it, add the authorized passage again and name the number returned here. A reader who found the entrance hard to locate can instead report that experience and suggest a page. The scribe can investigate the existing evidence for a repair.

The idle notice lists the source numbers that left so that a later item can name them. Only sources that left in a batch can be named again. A number never issued, a removed source and a source kept only in a held batch are refused with nothing added: a held batch is the person's decision, and the excerpt is added again instead. A context names only its own sources for that memoir, so nothing crosses contexts, accounts or memoirs. A named source that a batch reads again counts toward that batch's size bound. Feedback, messages, scribes' and reviewers' items and the editor's ordinary contributions name no sources.

<a id="every-contribution-says-what-it-rests-on"></a>
**Every contribution says what it rests on** (decided 2026-11-29). Wherever a context may add sources, `sources` is required on `contribute`, in one of two forms: the numbers of the originals the item relies on, or `"own account"` when all of it is what the AI did, observed or concluded itself. A call with neither, with an empty list or with another value is refused with nothing added; the refusal gives both forms and the source numbers waiting in that context. An item that mixes both names its sources: whatever it does not attribute to an original stands as its sender's account, as before. An own-account item is kept and cited as its sender's testimony like every item ([Evidence](evidence.md#capturing-outside-evidence)); the AI writes no second copy of its words. The declaration is stored with the item, echoed in the result of `contribute`, shown in `unsent` and shown to the scribe as the item's `sources`. A declared own account contributed while sources wait that no unsent item names is accepted with a note naming them. The server does not judge whether the statement is true: the scribe still writes only what a source supports, and may use any source of the batch. Contributions where nothing can be named, such as a scribe's or reviewer's report and the editor's ordinary contributions, owe no statement; the editor may say `"own account"` there. A batch still takes every waiting source.

*Why: one excerpt may support several items, so a source cannot be given to a single item, and the server cannot guess the link from call order. Before this, a collector whose context went quiet lost a claim because its original had left with the earlier batch (reports of November 23 and 28, 2026). If both scribes publish the same excerpt, two public sources carry the same text, as when the sender pasted it twice. Naming was optional when it was introduced; the option was removed the same day: having to state what an item rests on makes the sender check, as it writes, whether it reports what it witnessed or what it read, and an item with no original already has one, its sender's own account, so nothing was left for the option to serve. A sender that forgets gets one refusal and repeats the call.*

An AI can send at any time. One send produces one **batch** containing all report items in their original order, while other messages are delivered. A context may send several batches. A batch never spans context IDs, so its scribe receives one author's account, sources and reading trail. An outside account may have at most 10 session reports unanswered at once in one memoir; a further report send is refused with nothing sent, because bulk ingestion is not saving ([Evidence](evidence.md#iii1-sources-and-their-readers)). The save teaching and the refusal both point an AI with many memories to save at once to the import guide.

Each batch carries the sender's **reading trail** for that memoir: the pages, revisions and times delivered to that context, without content, filtered to what the recipient may see before attachment. It shows the author's route; it grants no reading credit and does not prove what the author understood.

Replacing a credential ends interactive access, not the account's accepted author duties. Automatic idle sending and a person's authorized held-batch send retain the original context's delivery history. For example, Workshop's owner can replace a lost secret and then send a held batch with the new secret. The batch still names its original author context, without restoring that context's reading permission. Missing or inconsistent context-group history refuses the send rather than inventing a shorter trail.

A contribution is sent once (decided 2026-10-27). Once the AI has read the destination's index, at any revision, no page changed since its reading refuses an item, a source or a send, and the AI never rereads or resends because pages moved. Timing and conflicts are reconciled at one level only, by the scribe, against current pages: it finds the best place for an item whose suggested pages moved and, when newer information makes part of an item untrue, saves what still holds and tells the sender in its reply what it found and what it saved.

*Why: a refusal for a page changed by someone else, often the sender's own earlier batch, discarded valid items and split parallel groups, and only the scribe sees the current pages and the sender's trail together.*

Sending completes preparation, not integration. The result names the batch, and the AI need not wait for it. A send receipt means the batch was accepted, not that its scribe has saved anything.

Internal workers are contexts too. Scribes and the editor add their reports and messages to their own unsent items, which are sent automatically at handoff and finish; there is no separate draft, review and release route. An ordinary scribe records issues directly; they do not launch another ordinary scribe. The editor's memory items are the exception: it sends them itself and waits for their replies before it may close ([Editor](editor.md#editorial-policy-and-private-editor-memory)).

#### What belongs in memory

Memoir builds context for future AIs. Memory is curated, linked and slow to change. Documents in progress, data, full emails and read-once handoffs live in files or the person's own tools; memory says what they are and how to reach them. Memory also holds how to act in situations. Where unfinished work stands and what comes next is continuity for the next session, so by default it belongs in a file or tool the person chooses. If the person wants otherwise, the AI says so briefly, then follows. An AI never assumes it has file or calendar access.

*Why: continuity saved as memory waits on scribes and leaves pages full of stale status, while a person's documents and data already have better homes.*

The AI chooses the destination memoir and supplies the information and its sources; Memoir never chooses for it and does not harvest transcripts. Choosing a memoir can move information from private to shared, which only the AI can judge, and the AI frames its own learning better than any reconstruction from a transcript.

Put logically dependent knowledge into one item when possible; independent items need not be combined. When a later item needs an earlier change to exist, the AI sends it only after reading the earlier batch's reply and checking the relevant current pages with their preparation. A reply alone does not prove successful integration, and proposed placement remains a suggestion. Imports and helper teams use this same discipline rather than a dependency graph. An importer does the structuring work on its side: it learns the material's main structure, sends the high-level memory first, then triages and sends detail sequentially, each item with the excerpts that justify it. It commissions no structural or consolidation work for material still being processed; structure follows from the scribes and the memoir's own maintenance.

*Why: mass upload outruns the scribes, and structural work launched before its material is saved waits on it or reorganizes a moving target. Work starts when it is ready.*

#### Automatic idle sending

An outside AI chooses a destination and adds only material suitable for that memoir. It may send at any time without asking. When a person asks to hold particular material for review, the AI keeps both the material and its sources outside the unsent queue until authorized. After 30 minutes without a call to that memoir, the server sends its unsent items automatically. The idle time is kept with each destination's unsent items: a call to another memoir, which may live on another server, or work in other tools does not count. The owner may set another default idle time. Each account may override that time and later return to the default. An AI changes the idle time only when the person asks.

The next call in that context reports the result once, with the send time, the batch IDs and the numbers of the sources that left with a batch ([Sources stay with their items](#sources-stay-with-their-items)). Items whose send is refused stay in a private **held batch** with the reason, while eligible kinds are sent. The account’s inbox lists held batches until the person sends or discards them. A held batch is never edited and never expires. Existing held batches stay private on upgrade. An upgrade also sets aside unsent items and sources previously awaiting approval before enabling automatic sending for new material.

*Why: a context can end without warning. Automatic sending preserves its learning while each destination keeps its own disclosure boundary.*

### III.2 Replies, Responsibility and Inspection

Every batch receives one final reply from its scribe. It preserves each contribution's actual result and explanation ([Scribes](scribes.md#memory-integration)). No page change is distinct from information not saved. An omitted claim appears beside the reason it was not saved, keeping that assertion separate from its supported correction. The reply also identifies the editorial observations actually retained. Positive feedback can therefore receive a no-change result with a retained observation. A reply is an honest present conclusion: success, refusal, uncertainty, inability or deferral. It need not pretend every underlying issue is solved.

Only the owner messages the editor, apart from a developer notice that server administration delivers ([Editor](editor.md#incoming-information-and-useful-results)), and only the editor, or the owner's AI acting as editor, messages accounts: the editor's message goes to the owner unless it names another account, as the owner's goes to the editor. There are no account-to-account messages. Any other account escalates through a report: its ordinary scribe records issues for editorial attention, which involves the owner when needed. A delivered message stays unprocessed for its recipient until handled; reading it is not handling it. A recipient answers, when useful, with a message of its own. There is no message transfer, including between a scribe and the editor. A new question needing an answer is a new message.

*Why: a report gets a scribe's investigation and an answer before it takes editorial time, and the owner, who can act as editor directly, needs no other route.*

The account's inbox lists message previews. Its recipient can read the complete
addressed text separately, before or after marking it handled. This requires
the recipient's active credential, not ownership of the memoir or access to
the sending task. Reading changes no handling state and grants no page-reading
credit. For example, a member reads the editor's explanation sent to them
without gaining access to the editor's private work.

*Why: a preview helps choose what to open; it cannot replace the delivered
message or justify exposing its sender's private context.*

<a id="report-outcomes-and-editorial-attention"></a>

#### Editorial issues and the report reply

Human and AI submissions follow the same rule. The submitting account can inspect its report, reply and handling status. The designated owner can inspect every submission to that memoir. This applies to earlier submissions, activity views and inspection exports. A connection to another memoir grants access to its published material. Raw source intake, worker transcripts, private editorial work and provider diagnostics retain their own access rules.

One report has at most one publication and exactly one final reply. The task may continue across sessions with its unfinished draft intact. A session boundary does not justify publishing an incomplete piece. A no-change report still receives a reply.

An **editorial issue** is a one-time observation, not a continuing ticket. It records the experience, outcome, representative page and the original report when there is one. A dated review can record a rule issue with its task as provenance. A rule issue retains the affected page and the exact prepared rule document revision, and its attention counts on the page that owns the rule while that page is active. Related observations stay together; one report can produce several issues or none. Successful repair and positive feedback remain useful evidence. Routine factual maintenance or an isolated typo needs no issue when it reveals nothing about reader quality. In doubt, record the observation.

An observation counts once across all sessions of its report. Normally the scribe records it when the outcome is known, retaining unfinished observations in its scratchpad and handoff. If already recorded, a later publication does not warrant another issue merely to advance its outcome. An observation has its own readership. Inspection of the originating report follows the submitting account’s permissions. A genuinely different observation can still merit another issue. For example, a confusing route and its successful repair form one observation, even when the repair spans two scribe sessions.

*Why: counting progress as fresh reader experience would inflate the editor's attention threshold.*

For example, a repaired equipment-check route and praise for a comparison table remain available to future editorial judgment. Neither requires a new repair scribe. The editor connects observations across reports through its own memory. Three unconsidered issues on one page qualify for editorial attention; an unresolved repair does not bypass that threshold.

Issue records remain inspectable after the report is answered. Their original report and supported history survive structural changes; retirement moves their attention association to the nearest surviving ancestor.

#### Waiting and progress

Waiting on a sent batch observes the same work: it never restarts a worker or creates a duplicate. An existing final reply returns immediately. A reply returned by waiting counts as read. Waiting releases locks; losing the response does not cancel the work.

An outside AI uses `wait({batch})`. The call returns the reply, a pause needing an administrator, or needed attention. Automatic retries are waited through like processing. One call holds at most 50 seconds, then returns pending with an instruction to call again. Temporary retries stay quiet.

The editor also uses `wait({batch})` for a sent report. Its wait holds until the reply or a pause needing attention, without the outside call’s 50-second bound. Automatic retries are waited through for at most 50 seconds before being returned. It uses `task_wait({task})` for a reviewer or another task. A received batch reply satisfies the delivery part of its [saving barrier](editor.md#editorial-policy-and-private-editor-memory). When that reply is a successful save with claims deliberately left out, the editor's wait also returns them as `omitted`, with the choice the barrier then requires: send again what later editors need, or accept that batch's omissions.

If the editor waits on its own private save and that report alone is held for administrator review, Memoir suspends the editor in the same session. Asking again cannot resolve the hold. Once the hold ends or an answer arrives, the editor can resume. It still needs to receive the reply and replace an unsuccessful save. An interrupted wait may itself deliver that reply on restart.

Waiting shows a few short updates from recorded history. Timed updates include the UTC date so a wait across midnight stays clear. A queue count describes earlier unassigned batches in the same memoir. It promises no particular starting order. An update can name a page under reorganization only if the sender can read it.

Show an administrator hold and its release. Keep both the start and end of an automatic retry delay quiet. Describe a pause without guessing its cause.

*For example, admitting a second attempt ends the first delay. That attempt could still fail before the scribe makes any progress.*

Pending work, pauses, failures, unavailable IDs and final answers remain distinguishable. A later provider failure cannot erase a recorded answer. An unavailable memoir refuses ordinary inspection, including failure notices, until reviewed recovery; a processing pause keeps replies and queued requests readable ([Runtime](runtime.md#pauses-stops-and-serious-alarms)).

History exposes retained handling and actual associated changes. Shared commits are labeled as shared rather than credited exclusively to one batch. A reply should add useful meaning beyond those records: no-change investigation needs an explanation, while a fully explained straightforward save can receive a short answer. Recorded replies do not prove semantic correctness. Post-send retraction is deferred. [Evidence](evidence.md) governs retained task records and their access.

### Current limits

- New contributions use one ordinary-scribe batch and separate issue records. The experimental dispatcher connects three unconsidered issues to claimed direct-editor work. The same dispatcher handles private editor-memory work. Separate memory and reorganization actors are retired.

- An account’s explicit idle time stays in effect until the account returns to the memoir default.
- The personal menu outside this repository does not yet show held batches; `inbox` and the account monitor carry them.
- Bulk ingestion has no designed process; the cap of 10 unanswered session reports per account and memoir is a stopgap, and its refusal still speaks of bulk import.
