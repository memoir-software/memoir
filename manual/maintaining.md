# Maintaining the Memoir Manual

The Manual states the product's intended design; code and tests show what is
built. A design change updates its owning chapter, reconciles affected references
and records any remaining gap under that chapter's current limits. A full
consolidation is useful when accumulated or foundational changes leave the Manual
misleading throughout. It preserves decisions rather than making new ones.

Read [product governance](governance.md) and
[document craft](document-craft.md) before substantial Manual changes.
The [Manual root](README.md) routes to the subject branches.
No private project graph is needed for this work.

## Preserve the source and map the change

Keep an immutable source revision and review diff in Git. For each affected
decision, identify what must change, which later decision supersedes an older one,
and why a proposal or experiment needs no normative change. Implementation
observations do not grant new product authority. Leave an unresolved choice
explicit where it affects the design.

Rewrite each heavily affected chapter coherently and repair its consequences in
examples, references and glossary entries. Preserve reasons and introduce terms
before use. Keep the author responsible for repairs so independently suggested
changes do not turn into conflicting patches.

## Verify different kinds of correctness

Run mechanical checks for broken local links and section references, merge
markers, duplicate headings, shared Promise/Law block identity and document size.
Use an established checker when available; otherwise choose and report the
commands and counting method. Fail a check when its asserted property is broken.
Compare the complete quoted blocks, including reasons and upholders, in the
[Reference charter](reference.md#the-charter--verbatim-core-rules) with
their homes in this directory's `README.md` and `{reading,requests,writing,scribes}.md`.
Historical terminology needs interpretation rather than automatic rejection.

Independent coverage review compares the source decisions with the actual diff.
Classify every required change as represented, distorted, missing or unverifiable
from the supplied evidence. Check for unsupported additions, lost rationale and
open choices silently resolved.

A fresh reader checks the delivered reading route in order, logging confusion
before reading ahead and teaching the result back. Supply the reader's genuine
preparation, not the author's explanation or an answer key. Check that branch
openings deliver what the root's routing table promised. Use the fixed cold-read
brief in [document craft](document-craft.md#the-cold-read).

Scenario checks ask another reader concrete questions about the resulting rules.
Prepare expected answers separately; an unresolved mechanism can correctly remain
unresolved. Coverage, clarity and scenario understanding answer different
questions and do not prove runtime behavior.

Repair material findings, then recheck affected passages and mechanics. A
structural repair needs a fresh scoped read with its necessary preparation;
a few corrected words do not require another whole-Manual review. Record accepted
limitations rather than starting indefinite stylistic polishing.

## Leave an auditable result

The pull request
carries its `Manual:` line ([Governance](governance.md#decide-and-record-the-design))
and explains the resulting design, coverage and clarity checks, actual
source/model versions where relevant, and unverified limits. Do not claim an
experiment was rerun when only its wording was checked.

## Audit before a version and step back

Before each version, an AI compares every chapter's stated intent with the code
and tests. Each gap is either fixed, recorded under the chapter's current limits,
or tracked as a divergence issue; a stale limit that the code now meets is
removed.

Roughly weekly, an AI steps back from individual changes and asks whether the
Manual is still what the project wants and still useful. It proposes what to
remove, shorten or merge as readily as what to add, so the Manual stays a working
reference rather than a growing archive.
