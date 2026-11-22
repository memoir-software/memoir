# Earlier cross-server publication study

The adopted [reading design](../manual/reading.md#independently-operated-peer-servers)
allows independent servers and transitive read-only connections without one
mandatory publication graph. Strong requirements within one server remain the
baseline. Whether to add cross-server hard requirements is open and outside that
baseline. Optional remote reading does not commission a distributed commit protocol.

This document preserves the boundaries and lessons of the earlier publication
study. Its constraints describe that experiment, not a selected implementation
phase. The retired source is linked below; it is not an active runtime capability.

## Scope coordination to the operation

The study considered publication into one writable memoir while validating
required context across independently operated servers. It rejected a permanent
group coordinator and a complete shared catalog. A server's authority covered its
own memoirs; remote participants should receive only authorized metadata.

Its candidate footprint included old and proposed preparation, consulted context,
grants and hosting authority. Checking only written pages missed stale
qualifications and concurrent graph changes. Opposite requirements proposed on
separate snapshots could jointly create a cycle, including through three servers.
Those problems concern a hard dependency graph, not the existence of read-only doors.

## Bounded communication, not durable remote blocking

The study required ordinary communication protection to end after about one or a
few seconds, without AI work inside that interval. A sleeping participant must
not indefinitely prevent a responsive server from editing. Reorganization's
explicit maintenance freeze remained local to its assigned memoir.

The historical blocking failure model did not meet that goal.
A YES vote retained an indefinite promise. Simply expiring that vote let a late
writer complete under obsolete authority and create a cycle. Its counterexample
rejects that shortcut; it does not select a replacement protocol.

Any later distributed-commit design would need to prevent stale late writes at
the actual publication boundary, preserve exact candidates and recover recorded
outcomes after lost responses. Clock disagreement, process suspension, restart,
delayed messages, revocation and hosting changes complicate such a promise.
No deadline, clock service, replication membership or recovery protocol was selected.

Actual-context reading, source rights, complete candidate delivery and independent
structural review remain real Engine gates. A vote or digest supplies none of
those. A lost reply proves neither commit nor abort; historical effects must not
be rewritten merely because recovery is uncertain.

## Evaluate whether cross-memoir cycles are needed

Earlier proposals explored an acyclic relation among memoirs to simplify required
preparation. That could prevent cross-memoir cycles when every local graph is
acyclic. It would also forbid some page dependencies that are individually safe,
and topology changes would still need authorized validation.

No acyclic permission restriction was selected. Reading grants may be reciprocal
and remain transitive; they do not merge memoirs, owners or contributor lists.
Cross-server hard requirements remain an open product question rather than an
assumed protocol obligation.

Another proposal considered validating retained source versions before local
commit without holding the source. The adopted reading design does not approve
that validation-time source or grant relaxation. It selects no stale access or
bypass of current preparation and local publication checks.

## Acceptance scenarios

The historical study considered two- and three-server cycle races, scoped
validation, interrupted decisions, late commits and changed grants or hosting
authority. The blocking model exercised small fictional schedules and retained
its failures. It did not establish production authentication, canonical trees,
retirement, actual-context preparation, source evidence or Engine publication.

A later decision to support hard remote requirements would need new acceptance
criteria under its selected semantics. The existing scenarios are research
evidence, not a required next phase for the optional-reading baseline.

## Useful evidence and approaches to reject

The former fixed-journal experiment remains at
commit 45ef6c2f.
Its complete group catalog, grants and single decision sequence lived on one
server. Its code was removed earlier; historical passing counts describe that
model alone. Electing a replacement journal would not by itself remove the
central authority assumption.

Exact candidate identity remains useful: `contentRevision` normalizes link
spelling and excludes update times, so it cannot identify exact serialized bytes.
The real Engine's review and publication records remain the reference for
candidate, evidence and task effects.

Independent snapshots do not establish atomic validation. Expiring prepared state
while accepting delayed commits, or repairing a cycle only after acknowledging
publication, does not preserve a hard dependency invariant.

The earlier research used [Gray and Lamport, *Consensus on Transaction Commit*](https://www.microsoft.com/en-us/research/publication/consensus-on-transaction-commit/)
and [UW Systems Lab, *TAPIR*](https://syslab.cs.washington.edu/research/tapir/)
to investigate commit and recovery. Neither paper selects Memoir's trust,
replication or disclosure policy. The model's checks are not operating or scaling
results for a production Memoir service.

## Retired source

The complete unshipped foreign-requirement admission, challenge/receipt service,
client/worker composition and blocking peer model remain at
4e94482f.
Their executable paths, fixture tests and runnable guides are retired together.
The draft experiments were not part of a released deployment. The scoped local
reference check found no installed consumer; it did not audit other machines.
No installed credential or live memory cleanup is part of their retirement.

Stores or transfer packages containing their experimental records are explicitly
unsupported. Preserve such fictional artifacts with their original source for
inspection. This version neither migrates nor deletes them, and does not treat
their formerly immutable receiving graphs as ordinary mutable memory. Supported
command/worker delivery records and authenticated remote preparation observations
remain in use.
