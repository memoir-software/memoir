# Inspect page size

Internal writers and reviewers can compare a page with a numerical size objective
without estimating from its rendered Markdown. Successful `read`,
`draft_read` and `review_page` results include `proseCharacters`, the exact count
in UTF-16 code units used by the engine's page-size rules. For example,
`Maybe 🌱.` counts as 9 because the emoji occupies two code units.

The number belongs to the stored body selected by that operation. An ordinary writer's
`read` of an existing page counts its published body; `draft_read` counts
that writer's active draft. An owned new, unpublished page also opens through
`read` and counts that draft. A structural writer's `read` counts its task
branch. A review's `old` and `proposed` values count their respective frozen
bodies, even when current published memory has changed. If prerequisite pages
remain unread, the operation returns a withheld result without a count.
Inaccessible pages remain unavailable.

For example, the body `Keep doubt: maybe.[^note]` followed by a footnote definition
has `proseCharacters: 18`. The qualification remains in the counted text; the
citation marker and definition do not. Generated dated-review identity comments
also do not count, while their visible `#remind/YYYY-MM-DD` tags do.
Those generated comments have the form `<!-- memoir-review:dr_<32 hexadecimal digits> -->`.

The existing `proseLength` helper first removes footnote definition lines beginning
`[^label]:` and their following indented lines. It then trims surrounding whitespace,
whether or not definitions were present, and removes generated dated-review identity
comments and inline footnote markers. Remaining body whitespace and Markdown
formatting count; the page title and YAML are outside the body.
Displayed link names can differ from stored names, so counting rendered output
can give a different number. This field reports the engine's stored-body measure.

The thresholds remain unchanged: size work starts strictly above 8,000; an
automatically assigned size task's target page must reach at most 4,000 for
successful completion; every new
structural page must meet the 4,000 publication cap. A count does not replace
complete page delivery, source investigation, preservation checks or independent
stage review. Publication candidates and stage packets retain their existing
serialized text and identities; counts are per-page response metadata.

The fictional regressions in `test/prose-counts.test.ts` exercise citation and
dated-review exclusions, Unicode, both threshold boundaries, withheld reads,
draft isolation, frozen/current differences and the actual worker tool results.
They establish source behavior, not deployed service behavior or model use.
