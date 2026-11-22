# Find whole pages by words and meaning

When navigation has not located a subject, `find` combines word matches with
whole-page semantic similarity. A query about renting DIY equipment can find a
page about lending drills and saws even when none of those query words occurs.
Results show the page's opening narrative and stable ID. They are leads: use
`read` and satisfy its preparation before relying on a result. Search supplies
no reading credit.

This guide is for the administrator of an existing TypeScript Memoir instance.
Read the [bridge guide](bridge-building.md) for account and context boundaries.
The server performs search; remote clients need no embedding credentials.
The same engine route serves ordinary clients and internal workers.
Sources, history and unpublished drafts are outside this page-search index.

## Enable the full-page OpenAI route

Use Node 24 and the pinned dependencies in `package-lock.json` (`npm ci`
from the repository root). The selected launch provider is OpenAI `text-embedding-3-large`,
with 3,072 dimensions and an 8,192-token input limit. Its complete-input tokenizer
is bundled with the pinned `js-tiktoken` dependency. No local model download or
inference process is needed. This metered embedding route is separate from Pi
subscription inference; it changes no internal worker model or retry policy.

Embedding sends each uncached page's complete title and body prose, and uncached
search queries, to OpenAI. Only enable memoirs whose disclosure to that provider
is authorized. An account's reading access alone is not provider-disclosure
consent. A new private memoir is not automatically enabled. The host configuration
names the exact memoirs approved for this route; unlisted memoirs receive word
matches and an explicit notice without sending page or query text. `system`, the
released instructions, follows the same rule: list it to send its search queries.

For a candidate [native unit](unit-setup.md), the selected database is
`PRIVATE_UNIT_DIRECTORY/unit.sqlite`, so its sidecar is
`PRIVATE_UNIT_DIRECTORY/unit.sqlite.search.json`. Use the exact ordinary memoir
identity from that unit's descriptor and creation result. Its private editor
scope has a separate identity and needs its own provider-disclosure approval;
neither unit creation nor enabling indexing enrolls either scope automatically.
The native reader and processor index only their selected unit, and recheck
current placement before loading pages and before each provider dispatch.

For a legacy instance, obtain the exact memoir ID with
`node src/local-admin.ts inspect /absolute/private/instance-directory` for an
existing instance described by [legacy inspection](local-setup.md).
An authorized client's `status` also identifies its bound memoir. Save the
following as `DATABASE.search.json`, where `DATABASE` is the exact SQLite path
used by the service. For `/var/lib/memoir/trial/memoir.sqlite`, this is
`/var/lib/memoir/trial/memoir.sqlite.search.json`:

```json
{
  "provider": "openai",
  "model": "text-embedding-3-large",
  "apiKeyCommand": ["/absolute/path/to/owner-credential-helper"],
  "memoirs": ["m_EXACT_APPROVED_MEMOIR_ID"],
  "revision": ""
}
```

Replace the helper path and memoir ID. Leave `revision` empty for initial setup;
it is an optional manual cache-version label, explained below. The helper must print the API key to its
standard output and exit successfully. Use an absolute executable path and an
argv array; Memoir adds no shell. The helper runs with the service user's access,
a ten-second timeout and bounded captured output. A failing helper or provider
produces a safe unavailable notice; its output and provider response bodies never
appear in ordinary errors. No inherited `OPENAI_API_KEY`, fallback provider or
automatic retry is used. Requests go only to the fixed OpenAI embedding endpoint;
redirects are refused.

Keep credentials out of the JSON, repository, Drive, chat and evidence. Reuse the
owner's protected credential helper where available. On a server without that
secret store, provision a separate key file under a private directory outside
source and shared storage, readable only by the Memoir service user. A helper
configuration such as `["/usr/bin/cat", "/var/lib/memoir/secrets/embeddings.key"]`
then reads it internally. Transfer the secret through a protected channel from
the existing helper's stdout directly to the destination's stdin; never put its
value in a command argument, environment setup example, log or intermediate Drive
file. Set directory mode 700 and file mode 600 before use, and verify service-user
readability without displaying the value. Source access grants no key-transfer
authority; use the deployment's authorized operator procedure.

Keep the sidecar private. Restart the service and any local processor using that
database after configuring it. Each engine reads the sidecar when search or
indexing first needs it;
configuration changes, including removal from `memoirs`, require restart.
Missing or invalid configuration leaves word search available with a notice.
To disable semantic search, move the sidecar aside and restart those processes.

## Complete input, cache and access

The tokenizer counts the entire title and body before any credential lookup or
API call. Footnote definitions identifying retained sources are excluded, while
reference markers and all remaining body text stay in the input. Provider-reported
input usage must match that exact local count; a mismatch rejects that response
without caching it and reports unavailable semantic coverage. Inputs over 8,192 tokens remain
word-searchable with an explicit oversized count; nothing is truncated or split.
Characters and tokens differ: 8,000 characters is the reorganization trigger,
not a hard page limit. The fictional check below covers English and French pages
above 10,000 characters. Unusual dense text can still exceed the provider limit.
The [OpenAI embedding guide](https://developers.openai.com/api/docs/guides/embeddings)
and [API reference](https://developers.openai.com/api/reference/resources/embeddings/methods/create)
describe the tokenizer, dimensions and input boundary.

Word matches and semantic similarity are ranked independently, then combined.
A query word matches whole terms only (`#876` does not match 8765, and
`D-525` matches `D-525` or `d 525`, not every word with a d), except in scripts
written without spaces between words.
Results that rank well in both lists receive both contributions. Scores are
ranking aids, not probabilities. There is no fixed similarity cutoff, so results
can include weak leads; read their narratives and pages.

Permissions filter the requested memoir before body loading, embedding, coverage
and ranking. There is no global vector lookup followed by filtering. Access is
checked again before new API dispatch and before returning the result; revocation
cannot unsend a request already dispatched. If publication changes the scoped
pages during inference, the response gives current word matches and asks for a
new search. No search changes reading evidence or the memory database.

The disposable `DATABASE.search.sqlite` cache retains at most 10,000 content-keyed
entries containing content hashes, vectors and token counts, without raw page or
query text. Provider/model/tokenizer/revision identity
separates incompatible vectors. Credentials and the memoir allowlist do not alter
vector compatibility, but allowlist checks apply before cache use. Unchanged page
text survives restart without another embedding call. A process also retains up
to 64 query embeddings; restarting it can embed a query again. If a provider
announces a changed model behind the same name, change the optional `revision`
string and restart. Unannounced provider changes cannot be detected automatically.

The cache contains derived private data and must remain in protected server
storage. It can be discarded while the service is stopped and rebuilt on demand;
it is neither memory evidence nor a required part of complete-instance backup.
Restore the private sidecar and credential route separately before re-enabling
search after recovery. Never bundle credentials with readable memoir exports.

## Warm a memoir and control costs

Pages are indexed when they change, not when someone searches. The reading
service and the processor each index the pages they write, one whole page at a
time, after a ten-second quiet delay that folds rapid rewrites into the current
text. The reading service also checks every memoir it serves once at start and
embeds only pages without a current vector; unchanged pages cost nothing. A `find`
embeds only its query, ranks with the vectors already present and reports
indexed, oversized and missing counts. It hands the pages still missing to its
process's indexer, which recovers changes made by short-lived tools without
waiting for the next start. A provider failure ends the indexing pass without
retry; a later page change or start begins another, and missing-page hints from
`find` wait ten minutes. Each hint carries at most eight pages. Whatever makes a
memoir unavailable to readers (an incident, a restore hold, an integrity or
emergency halt, retirement) also stops its indexing before the next provider
call. A query never waits behind queued page work: indexing dispatches no page
while a `find` waits for its query embedding, though one page already in flight
finishes first. The same administrator command can also warm an exact
memoir's current pages in one explicit run, from the repository root:

```sh
node src/search-warm.ts /absolute/private/memoir.sqlite m_EXACT_APPROVED_MEMOIR_ID
```

The command embeds the exact memoir's current snapshot sequentially and exits.
It reads the memory database without migrations or writes; only the cache changes.
It requires the same provider allowlist and uses no reader credential. Its result
reports `total`, `indexed`, `oversized` and `maxTokens`; a fully covered snapshot
has `indexed` equal to `total` and `oversized: 0`. A failure
retains successful entries for a later explicit run. Changes after the snapshot
are indexed by the running services. More than 10,000 distinct inputs cannot remain fully cached.

Ordinary search waits at most three seconds for its query embedding, below the
coordinating client's five-second call deadline. At that deadline it
returns word matches and visible incomplete coverage. Before this change each
`find` embedded up to eight missing pages first, so a memoir with many changed
pages answered slower than the client waited, and the client's retry repeated the
same slow work.
The provider serializes work with a bounded queue and a 30-second HTTP timeout,
following the helper's separate ten-second timeout. No automatic retries or
periodic refresh processes are added. Avoid concurrent bulk warming in separate
processes: cache reuse survives restart, but in-flight deduplication is per process.

The recorded model price is $0.13 per million input tokens; check current provider
pricing before planning substantial use. The fictional acceptance run used 7,926
input tokens, an estimated $0.00103 at that rate. Cached pages avoid repeated
charges; changed pages and new queries incur calls. This is distinct from Memoir's
internal task-funding allocation and does not establish a new spending allowance.

There is no work scheduled while idle. Each requested search scans current scoped
pages and compares cached vectors, so search cost grows linearly with memoir size.
Full 3,072-dimensional vectors also make the bounded cache larger than the old
512-dimensional local cache. Large-instance performance remains unmeasured.
Ordinary bridges return up to 20 matches with an optional `offset`; pagination
repeats the query against current memory and can reflect later changes.

## Verify configuration and the running service

Offline checks need no credentials or provider calls:

```sh
npm run check
node --test test/openai-embeddings.test.ts test/semantic-search.test.ts test/semantic-search-remote.test.ts
```

For a small live provider check, explicitly supply the protected helper argv as
JSON in `MEMOIR_TEST_OPENAI_COMMAND` and run:

```sh
MEMOIR_TEST_OPENAI_COMMAND='["/absolute/path/to/owner-credential-helper"]' node --test test/semantic-search-openai.test.ts
```

This sends only generated fictional material. It creates a temporary isolated
memoir and tests whole English/French pages above 10,000 characters, zero-word-overlap
paraphrases, exact tail phrases, private-scope refusal, preparation, revisions,
cache reuse, restart and a short idle sample. It prints lengths, token counts,
rankings and timings, never the helper output or credential. The exact 8,192/8,193
token boundary and hostile response handling are offline transport checks. The
live fixture repeats representative prose to reach full-page length; it is a
narrow acceptance sample, not a broad retrieval-quality benchmark.

A passing checkout does not prove a running service loaded it. After deployment
and restart, use an authorized fictional account to search a known contributed
page with a paraphrase, then read it with preparation. Compare the search match's
`revision` with the read result's `revision`; agreement identifies the same page
version. A publication between the calls can legitimately change that revision.
Confirm the loaded source and private configuration through the deployment's
operator procedure. Interpret coverage as follows:

- `complete`: all current scoped pages and the query have embeddings.
- `partial`: pages are missing or oversized. Missing pages are indexed in the
  background after they change; oversized pages remain word-searchable.
- `unavailable`: setup, disclosure selection, credential/provider access or the
  wait budget prevented complete semantic search. Inspect the private setup.
- `query_oversized`: shorten the query to obtain semantic ranking.

For `unavailable`, first check the sidecar JSON, exact approved memoir ID and
absolute helper executable path, then the service user's permission to execute
the helper and read its protected secret. Do not run the helper directly in a
terminal where it would display the key. Use the isolated fictional provider
check above under that same service identity to check the helper/provider route.
If it fails, inspect the provider account's key validity and available quota through
the operator's normal private console. Errors intentionally omit upstream bodies;
they do not identify a precise provider cause. If that check passes, inspect
coverage on a small fictional memoir to separate provider access from first-search
refresh or deadline limits. After a configuration repair, restart and make a new
explicit check; do not assume earlier incomplete results have become complete.

Test an inaccessible memoir and a readable but unlisted memoir separately. The
former must reveal no matches or coverage; the latter must return word matches
and its not-enabled notice. The offline mocked-transport checks establish zero
provider calls for unlisted scopes; a visible deployed result alone does not
prove network silence. Remote clients use the server's configuration. Native
Claude behavior, deployment, general retrieval quality and server capacity need
their own evidence.

## Retained local-model option

The earlier `local-jina-v2-small-en` provider remains available for old fixtures
and installations. It is English-oriented and accepts only 2,048 tokens per whole
input; that compromise does not meet the launch's full-page search requirement.
Do not select it merely to avoid configuring the authorized full-page provider.
It makes no runtime network calls. Its explicit public-model installer is:

```sh
node src/search-setup.ts /absolute/private/models/jina-small
```

The parent must exist and the new model directory must not. The command verifies
four pinned model files and prints its legacy sidecar configuration. Its model
child uses two threads, unloads after 60 idle seconds and has a 120-second operation
timeout. The opt-in `MEMOIR_TEST_MODEL` tests in `semantic-search-model.test.ts`
retain local-model evidence; they are not needed for OpenAI setup and are not
full-page launch acceptance. Switching providers selects separate cached vectors
without changing memory, history or sources.
