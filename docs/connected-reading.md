# One AI context reading connected memoirs

A client can use independent memoir servers without connecting their knowledge.
A personal memoir can stay local while a shared memoir stays hosted. Each keeps
its own credentials, preparation and processing. Deliberate transfer by the
outside assistant remains distinct from a memoir's authorized reading connection.

The [Manual's reading contract](../manual/reading.md#account-access-and-directional-connections)
defines the intended connection model. This guide separates it from the existing
client and worker components; documentation alone implements none of its gaps.

## Reading access and participation

A → B means A permits its information into B. B's readers and internal workers
may read A, and B can author official doors to A. Reading is transitive: if
Company → Finance and Finance → Personal, Personal's readers may read Company.
No reverse access or contribution rights follow. Source editor memory and
owner-only records retain their separate access boundaries.

An outside client uses an already-loaded destination account when accessing that
memoir. Otherwise it uses reading access inherited through the receiving memoir.
Following an authorized door needs no separate signup merely to read. Sending
memories, reports or other contributions requires independently authorized
participation in that destination. A receiving worker cannot borrow an outside
person's contributor account and remains assigned to its own memoir.

Independent servers use the [signed reading authorization](delegated-reading.md)
source API. Its selected policy permits thirty-minute authority with automatic
client handling and no per-read remote entitlement request. The coordinating
client implements this for outside reading chains and mixed cohost routes. Loaded-account precedence authorizes no silent
fallback after refusal. No global account system, permanent enrollment or billing
authority is implied.

## Optional doors and required preparation

An official door or recommendation requires an allowed information-flow path and explains when
and why the target is useful. Stable memoir and page identities keep a rename
from silently redirecting it. Named reads select the current live page with that
name; a stored link renders its target's current known name, while text already
delivered can become stale. Text mentioning a memoir is not an official door.
No reference creates a grant. New, retargeted or additional occurrences need
current authorization at review and publication. Unopened retained occurrences
remain independently editable; following them still checks current access.
Foreign canonical children are forbidden.

For example, Finance can link to Company's common expense method, then keep
Finance-specific practice locally. A Finance scribe can open Company to find the
right target, describe it faithfully, investigate a misleading Finance door or
reorganize Finance within its mandate. It need not load all Company knowledge or
poll every connected door. It can report local trouble in Finance, never send
Finance's experience back into Company through its read-only grant.

A temporarily unavailable or revoked remote door is explicit, but does not block
its containing local page. That outage may prevent a particular investigation;
unrelated local work remains usable. Previously incorporated knowledge and
retained local evidence are not erased when the connection changes.

In v0.4 units, additional editable `requires` references recommend context on
the same server or another server. They are visible advice, never recursive
preparation or a cycle gate. They can remain unavailable without withholding
the local page, its history or an independently prepared edit. Source consultation
and locally retained evidence remain distinct from current foreign-page access.
Operational engines always select admitted native units. Raw historical
conversion is separate and supplies no second runtime or reading policy.

The source still enforces canonical ancestors, fixed system dependencies and
explicit task obligations when a page is opened.
Outside startup, each read returns only the requested page or lists missing
preparation without page bodies, with each page's size and the total still to
deliver. The AI reads those pages sequentially, then requests the target again.
An outside assistant can instead ask the server it is connected to for a page
with its unread required pages in one result (`read_with_preparation`); a signed
route to another server refuses that command before any request, so preparation
there stays one page per read. The actual context must receive each page whole. A
missing mandatory source preparation cannot be bypassed because the arriving door was
optional. Local publication and evidence gates remain in force. The earlier proposed
validation-time source/grant relaxation is not accepted. Optional observations
do not create a new global freshness guarantee through local commit. Historical
evidence keeps its ordinary meaning; retained delivery is no new access grant.

## Which context ID does the AI use?

The coordinating client's startup returns one client-facing context ID. It maps
that ID to a separate authenticated backend context for each connection. The AI
names the destination memoir; it does not alternate backend IDs by hand.

| Actual context | Reading records |
|---|---|
| One intact assistant session | One client ID, with separate backend context mappings. |
| Helper or fresh session after compaction | Fresh client ID and fresh backend preparation. |
| Intact internal worker session | Its own source contexts under configured worker authority. |

Equal ID strings on two servers prove neither shared permission nor shared
reading. Configured clients persist their mappings and delegated reading keys:
restarting the process preserves the intact AI’s context ID and preparation. Server contributions remain durable, so inspect uncertain effects
before repeating them.

System teaching is a narrow implemented reuse mechanism. A server can adopt an
acknowledgment of the exact system presentation already delivered in this intact
context after checking its current revision, rendering and prerequisites. It
cannot use that mechanism to import ordinary-page credit or account rights.

## Current components and limits

Within one server, outside readers and local workers follow current transitive
public grants. Inherited bindings retain names across rename, route changes and
revocation. Optional source bodies are never preloaded. Existing optional door
identities can remain during local prose edits; new or additional doors need
current access, and required preparation stays binding. Co-hosted account
precedence uses the destination identity without fallback after refusal.

The [client foundation](client.md) routes separately configured account
connections, delivers whole output and retains exact pending-response recovery.
It discovers signed source routes through authenticated doors and known memoir
aliases, preserving exact path identity and loaded-account
precedence by authenticated identity, including unavailable pinned accounts.
It bounds ordinary waiting and startup, but still permits one in-flight call per
client context. An intentional long wait occupies that context. Startup can defer
healthy peers after earlier attempts exhaust its budget. A later explicit startup
with the same client context initializes those connections; ordinary calls name
this recovery step without loading pages. These limits are not a complete failure-isolation claim.

[Remote worker reading](remote-worker-reading.md) supplies explicit exploration
with signed task-derived authority or legacy dedicated read-only credentials.
Signed source access includes public cohost preparation. Legacy credentials
remain limited to one ordinary memoir and system teaching. The source offers
authenticated route discovery, selected cohost reading and onward signing.
Sealed workers follow chains on demand from admitted remote doors or observed
retained doors in their assigned memoir. They can use a reachable local ordinary
issuer and select remote ordinary cohosts under the signed authority.

The source retains no ordinary read response or page-acknowledgment record. The
requester retains pending input for current-source retry and admitted output for
local transcript recovery. Admitted worker observations grant no local page
credit or reservation of source revisions. Door review and publication validate
the exact stored target through the selected route, then recheck the local candidate.

The retired foreign-requirement and peer-publication experiments remain
[historical source evidence](peer-publication.md#retired-source). They supply no
active admission service or distributed commit protocol.

## Checks for the adopted design

`test/v04-unit-chains.test.ts` exercises authenticated reading between separate
native units, including cohosted listeners, source revocation and private-scope
refusals. `test/foreign-doors.test.ts` checks exact foreign identity, authored
references and revocation between review and commit. These scripted mechanics
establish neither model judgment nor deployed acceptance. Client-chain checks cover
three stores, mixed cohost paths, loaded terminal/intermediate accounts, ambiguity,
expiry and interrupted delivery. `test/worker-chains.test.ts` covers sealed
worker chains, pending-input recovery, local door publication and fresh successor
preparation. `test/worker-mixed-host.test.ts` covers local issuer selection, remote
cohost selection and shared aliases with separate target state. These are also
scripted source checks. A person's independent contributor account must not
enlarge a worker's authority.

Check official door authorization, source preparation, fresh contexts, revocation
and unavailable sources. An unavailable optional door must leave its local page
usable; a genuinely required source prerequisite must remain enforced. Retain
lost-output recovery and independent local work without treating an old delivery
as new authorization. The delegated source checks cover pinned issuer keys, possession, expiry, current
source-local grants and renewal-bound contexts. Client checks cover bounded chain discovery, renewal and exact delivery;
stored optional doors and signed worker chains, including mixed cohost routes,
are also source-tested.
Native/model and installed pilot acceptance remain separate work.

These are design acceptance cases, not tests run by this documentation change.
Inference for B's workers belongs to B; external assistants use host resources.
Source serving still has costs. Cross-operator charging and rate policy are open.
