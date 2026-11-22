# Released ordinary publication cycles

These six fictional fixtures come from immutable v0.3.25 commit
`af668edc56183c67a9be5a41c38fac7499872d5c`, using its unmodified Engine and system
teaching. The checked-in producer uses only normal Engine APIs. It does not
import the candidate converter, edit rows directly, or call a provider.

Each task receives two memory items and one supporting notice. One session
publishes Friday's deadline and confirms item 1, then hands off. A successor
prepares Saturday's draft and an unused review, then hands off. The next session
reads the actual source and draft, creates its own review and publishes. Item 2
is confirmed and the task sends one reply on completion. Six variants expose
normal producer state which cannot be inferred from only the terminal draft:

- `v0325-publication-cycles.json`: the second publication rewrites the child;
  its original draft and base records are overwritten. The old index draft
  remains retained and published without being included in the later candidate.
- `v0325-publication-cycles-changed-set.json`: the second publication creates a
  different child and edits the index. The first child's old published draft
  and null base remain retained but are not published a second time.
- `v0325-publication-cycles-empty-first.json`: an initial context hands off
  before drafting. It owns the namespace for every later publication, although
  all actual delivery, review and publication contexts are different.
- `v0325-publication-cycles-closure-only.json`: after the final publication, a
  further fresh context only confirms the remaining item and finishes. It has
  no draft credit or publication. Its original `closedWriting:true` comes from
  the no-change completion barrier.

- `v0325-publication-cycles-reconfirmation.json`: the final session confirms
  item 1 again after confirming item 2. The same item and pages have distinct
  original context authority and different event-time unconfirmed lists.
- `v0325-publication-cycles-closure-no-reread.json`: only the first session reads
  the batch, and the final no-write context does not reread the child. Earlier
  task publications allow confirmation without inventing fresh page credit.

All variants keep the unchanged founded manager and public guidance, two
ordinary participants, an unrelated sibling with its own reader, old teaching,
source handles and exact original records, events, history, credits and receipts.
They have zero provider spending and no runner/model-input artifacts. Earlier
published contexts are `handed_off` and `closedWriting:true`; the intermediate
unpublished context is `handed_off` and `closedWriting:false`. The unused
historical review remains active.

| Variant | Records | Events | History | Credits | Receipts |
|---|---:|---:|---:|---:|---:|
| Same page | 279 | 89 | 75 | 52 | 28 |
| Changed candidate set | 287 | 91 | 76 | 53 | 29 |
| Empty first | 294 | 104 | 75 | 63 | 30 |
| Closure only | 296 | 105 | 75 | 64 | 30 |
| Reconfirmation | 279 | 90 | 75 | 52 | 29 |
| Closure without rereading | 291 | 101 | 75 | 63 | 30 |

Regenerate into a **new** output path with pinned dependencies installed:

```sh
node tools/generate-v0325-publication-cycles-fixture.ts /absolute/new-output.json same-page
node tools/generate-v0325-publication-cycles-fixture.ts /absolute/new-output.json changed-set
node tools/generate-v0325-publication-cycles-fixture.ts /absolute/new-output.json empty-first
node tools/generate-v0325-publication-cycles-fixture.ts /absolute/new-output.json closure-only
node tools/generate-v0325-publication-cycles-fixture.ts /absolute/new-output.json reconfirmation
node tools/generate-v0325-publication-cycles-fixture.ts /absolute/new-output.json closure-no-reread
```

The generator archives the immutable Git object without fetching, checks its
lockfile against the checkout, runs the driver in that archive and records Git
source/instruction trees, Node version and the driver/payload/trajectory digests.
Identities are randomized by the original producer, so regeneration changes the
payload digest. Review structure, calls and preservation rather than expecting
byte-identical fixtures. SQLite remains in the reported temporary directory; the source extraction is
removed on exit because the named commit reproduces it.

The acceptance file checks producer consistency, exact selected-unit record and
history preservation, original record order, retired authority and fresh-context
preparation, ordinary audience inspection, sibling isolation, input immutability,
and interruption recovery after data and activation commits. It does not claim
normally used installation conversion or model usefulness. The separate
[ordinary completion fixtures](v0325-completions-README.md) cover no-publication
tasks and other normal completion outcomes. Structural continuation and actual
runner artifacts remain separate preservation work.
