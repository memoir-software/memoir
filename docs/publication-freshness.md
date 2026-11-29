# Publication freshness

A publication review covers a reviewed change and the context it depends on.
Concurrent work on an unrelated branch should not make the writer review again,
and for a structural stage buy another independent review. A changed ancestor,
incoming referrer or investigated page can change the meaning of the change and
requires reconsideration.

Every review, ordinary or structural, records `dependencyScope: page-dependencies-1`
(ordinary reviews since #109; before that they fingerprinted every active page and
grant on the instance, so any publication anywhere staled them). Their
published-page fingerprints cover:

- Every proposed or retired page that already has a published version.
- Old and proposed canonical ancestors and recursive requirements.
- Old and proposed outgoing door targets and those targets' preparation.
- Pages with direct incoming doors, canonical links or requirements to a proposed
  or retired page, plus those referrers' preparation, in both graph versions.
- Published pages actually read by the writer in the reviewing context, including
  published bases a reorganization writer read with `base_read`, plus their
  preparation. Writer investigation across same-task handoffs remains a
  dependency footprint. Additional pages read by the writer after review creation and
  investigated by the reviewer across correction rounds and handoffs must still
  match the final review's retained published snapshot when the writer commits. These dependency
  identities do not transfer reading credit to another context.

A fresh review of a candidate whose reviewer already approved it keeps that
approval, without a reviewer run or a review round, when the candidate, its
stated intent and evidence, the published versions it replaces and all of these
dependencies are identical (`approvalCarried`). Any visible or hidden dependency
change still goes to the reviewer as a delta recheck.

To compare a reviewed page with its numerical size objective, use the
[`proseCharacters` count on its whole-page read](prose-counts.md). Old and proposed
review counts belong to their frozen bodies; current-page counts belong to the
current body. Counts grant no reading credit or approval.

The grant snapshot includes all grants originating in the memoirs represented by
these page dependencies and memoirs the writer is authorized to read, covering
additional context the reviewer may investigate. State, availability and readable
bindings are compared; a new grant in one of these memoirs can therefore
conservatively invalidate an
approval even if it is not used by this candidate. Permission is never inferred
from another memoir's grants.

Publication recomputes the dependency set against current published memory and
the current drafts. A new incoming referrer cannot escape because it was absent
at review time. The exact candidate and retirement set must still match, the
independent reviewer must have approved and completed, and current graph
validation still checks names, canonical placement, preparation cycles and the
originating memoir's access to linked preparation. It covers the memoir and
every memoir a grant connects to it in either direction, whatever the grant's
state. This enumeration follows the implemented direct-grant model (#877);
the intended transitive access model still needs corresponding validation
and dependency coverage. Source, citation-removal,
reading, protection and atomic history gates remain in force.

A page already retired when this review was created remains historical
investigation. The retained history sequence cutoff distinguishes it from a
retirement after review creation, which still invalidates current context.
Unpublished candidate pages and discarded unpublished alternatives have no
published base; the exact candidate check governs the surviving proposal.

A review without a dependency scope was made by an earlier build. It is refused
(D-521: no backward compatibility) with a message asking for a fresh review; it is
never reinterpreted.

## What a stale refusal says

`stale_review` names what changed so the writer rereads exactly that instead of
repeating the whole review blind. Publication checks, in order:

1. The writer's own drafts and retirements against the reviewed candidate:
   `changed` lists `draft added`, `draft reverted`, `draft edited`,
   `retirement added` or `retirement withdrawn` per page.
2. Published dependencies: `changed` lists each page as `edited`, `retired`,
   `added` (a new or newly linked page joined the candidate's context) or
   `unlinked`; `connections` lists changed grants. Pages and connections
   outside the writer's access are only counted in `outsideAccess`.
3. For a structural stage, pages the writer or reviewer investigated after the
   snapshot.

A closed review names its state (`published` or `abandoned`). Request release and
reviewer verdicts use the same code with their own details. The refusal never
publishes and leaves drafts and the review record unchanged.

Optional investigation that became stale before a corrected review was created
is a preexisting limit: the renewed snapshot alone does not prove that every
optional passage was reread. Required old/proposed candidate delivery and its
preparation remain enforced. This repair prevents post-snapshot interference;
it does not certify semantic freshness of all carried findings.

This repair reduces false conflicts and the number of page bodies hashed for a
new structural approval. Since #877 a session's page graph is its own
memoir's branch, read once per transaction until a page or draft is written;
other memoirs' pages are read when reached, and link names are refreshed when a
body is read. Validation, incoming referrers and reviewer snapshots still visit
the memoir and its connected or readable memoirs. Those costs,
reviewed incoming referrers and genuinely shared preparation can still grow or
cause contention. Source regressions establish bounded behavior; they do not
establish deployed behavior or whole-product 100× capacity.
