# Released structural correction histories

These inert fictional inputs come from unchanged `af668edc` (`v0.3.25`)
Engine/loadSystem APIs. `producer.mjs` never writes records or events directly.
Its final SQL only reads original cells. The metadata binds producer source,
instructions, dependency lock, driver, source payload and actual call trajectory.

Run `node tools/v0325-corrections-fixture.ts /absolute/new.json VARIANT` with
pinned dependencies and that Git object already available. The generator retains
the original extracted source, copied driver and SQLite beside the new output.
Random identities make regenerated fixtures distinct: inspect before replacing.

The thirteen supported cases retain one owner-commissioned writer session, one
reviewer session, all rejected/superseded candidates and one final publication:
changed candidate; unchanged candidate; repeated corrections; rejection before
page reading; evolving plan/checks; a new page introduced by correction;
changed additional preparation; repeated stage delivery; reading after a
negative verdict; plan/check changes after final review; and a plan change after
publication; approval-time settlement of a previously delivered page with changed preparation; and rewriting a new child after its initial parent derivation. The last cases distinguish review-time plan/check evidence,
publication-time scratchpad and final task state.

The generator additionally supports `approved-dependency-probe`, which is an
authentic completed recheck after an approved proposal's dependency changes.
It is retained externally as an unsupported control, not in this positive set.
Correction preservation does not establish approved-dependency continuation,
multi-session structural work, multiple published stages, provider accounting,
whole-installation conversion or installed behavior.

Exact input restoration is shared with the existing immutable draft fixture
helper. Candidate code is used only after authentic generation, to inspect and
convert the result. The acceptance suite compares exact selected logical
records, creation order, events, history, receipts, credits, snapshot closures,
audiences, fresh authority and interrupted retry; it does not regenerate source
history from candidate behavior.
