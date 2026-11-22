# The Memoir Manual — Reading Models and Local Splitting

This branch is part of the Memoir Manual. Read the root before using it. It develops I.6 and II.8's account of shared preparation and the limits of local reorganization. The root and governing branches state binding rules. The semantic-set formalization and preservation results below are models under stated assumptions, not additional policy, semantic validators, or an implemented optimizer.

## Structures with different jobs

Each memoir has a canonical tree for discovery and mandatory ancestry, with one parent per non-index page. A separate permission graph authorizes reading between memoirs and may cycle. Recommendations and doors offer additional context; they may also cycle. Neither creates access or extends canonical preparation. Fixed system dependencies and task obligations remain mandatory independently of this ordinary-page model.

Research Email belongs beneath Research and recommends Email in the shared tool area. Research supplies the work's purpose and conventions. A reader can open Email for general operating knowledge when its task needs it. Research Calendar need not encounter that advice through an overly broad Research Tools ancestor.

```mermaid
flowchart TD
    I[Index] --> R[Research]
    I --> T[Shared tool knowledge]
    R --> RE[Research Email]
    R --> RC[Research Calendar]
    T --> E[Email]
    RE -. recommends .-> E
    RE --> RS[Research Email Style]
    E --> ES[Email Style]
    RS -. recommends .-> ES
```

Solid arrows are canonical parent-to-child links. Dotted arrows recommend context without opening it. Recommending Email does not deliver Email or Email Style. The finer recommendation offers a more specific choice. Nothing requires a research counterpart for every child of Email.

## A model of semantic scope

A page's semantic scope describes the situations, aspects and questions its content helps explain. It is not the set of files beneath the page. Research and Email overlap as subjects despite occupying separate branches.

For a proposed formalization, let Ω contain pairs of a situation and a question about it. Let S(P) contain the pairs in page P's scope. With A as its canonical parent, a candidate containment condition is:

**S(P) ⊆ S(A).**

This is a model of useful organization, not an enforced semantic rule. A recommendation B can help some tasks involving P without covering its whole scope. It therefore adds no compulsory scope intersection or read closure.

Ground scopes independently of links. Defining Email as “whatever currently recommends Email” makes the advice self-justifying. Defining it as “the files beneath Email” excludes useful cross-branch context.

The organizing proposal calls for a strict zoom into a subject. Proper containment, S(P) ⊊ S(A), needs a precise universe and granularity. Style can narrow a subject by aspect while applying to every email situation. Whether equal-scope layers are legitimate remains open; inventing a topic distinction merely to satisfy a symbol does not settle it.

## Containment is not usefulness

A page called Email can consist entirely of links. Its stated scope may contain Research Email perfectly while its prose supplies no intrinsic context. Set inclusion passes; the root's usefulness principle fails.

Each normally read page must add context beyond routing. That contribution may be a definition, qualification, comparison, assumption, or account of how a subject fits together. A method-selection discussion can matter even to a reader who chooses a different method. The test is not that every word appear in the answer or every definition be named explicitly by a descendant.

A reader who judges that an entire normally encountered page added nothing of value must report it. An apparently unnecessary read may expose a poor opener, bad placement, or an overly broad recommendation. The report is evidence, not proof of which edit to make. An irrelevant destination reached through `find` is the stated exception; it neither permits useless canonical preparation nor bypasses the Cascade.

The model also does not establish correct evidence, permissions, disclosure authority, or precedence. The access invariant is separately enforced: the originating memoir must be authorized to obtain its referenced information, including preparation. Cross-memoir verification concerns the actual reader context. Higher Governs applies on canonical paths, not between independently read pages merely because one was delivered first.

## Selective grouping changes prominence

Suppose P has children A, B, C, and D. A and B develop a coherent shared subject, while C and D remain especially relevant to readers entering P. A local reorganization may place A and B beneath a new group G and leave C and D directly visible.

```text
P                              P
├─ A                           ├─ G: useful shared explanation
│  └─ deeper pages             │  ├─ A
├─ B                           │  │  └─ deeper pages
│  └─ deeper pages             │  └─ B
├─ C                           │     └─ deeper pages
└─ D                           ├─ C
                               └─ D
```

This is a choice about relative relevance as well as semantic fit. Grouped children become one level less prominent to incoming readers. They may still hold facts crucial to a narrow task. The new group and revised parent need useful narratives and coherent boundaries; reducing a list's length alone does not justify another read.

In the scope model, a group could satisfy:

**⋃ S(grouped children) ⊆ S(G) ⊆ S(P).**

The relation permits a shared explanation broader than the union of its current children. It does not select that explanation or prove its value. Choosing an orientation through the subject space is a writing decision, not an adopted clustering algorithm.

## A limited structural preservation result

The pure-grouping model starts with a canonical tree. Insert G between P and selected children, leaving all old substantive content and deeper parent relationships in place. For each old page v, let C(v) be its canonical ancestors, excluding v. If V is the old page set:

**C_new(v) ∩ V = C_old(v).**

The proof contracts each new group. A former child→P obligation becomes child→G→P. Contracting G restores the old tree. No old ancestor disappears and no cycle is introduced. Total reading can still increase because G itself must be read.

This result concerns canonical ancestry, not recommendation traversal or fixed system/task dependencies. It also says nothing about editorial policy. A new companion on G can change inherited guidance for every grouped descendant; the structural review must examine that change.

Grouping stays inside the assigned memoir and creates no foreign access. Its prose must suit that memoir's audience. A structurally valid group cannot import private information. The result explains why meaningful grouping can stay local while deeper organization remains intact; it does not certify prose, editing authority or arbitrary text movement.

## Moving explanations changes what readers find

Email Style defines “brief opening,” and Research Email Style recommends it for that explanation. A split moves the definition into a new Length child. The old recommendation still reaches Email Style, but the target no longer directly supplies what its opener promises.

Check recommendations into a split page as carefully as doors. The reference may need retargeting, its opener may need rewriting, or the common explanation may belong higher. These are consistency judgments within the assigned memoir. They create no universal audit of inaccessible foreign pages.

A parent may recommend Length, but that does not make Length mandatory preparation. Its own canonical parent remains mandatory. Keeping the same page IDs proves neither preserved meaning nor preserved editorial scope.

One sufficient pattern illustrates the canonical limit. Keep an intelligible introduction in P, move its remaining common explanation into one new child G, and route every old child through G. Readers of those children still receive the explanation. Readers who only open P do not, so incoming recommendations deserve separate consideration. This is a conditional model, not an adopted split protocol or permission to rewrite another memoir.

Distributing explanation across several groups needs more knowledge of readers' tasks. Unchanged words can still mean something different when their order or governing scope changes. A correction moved from an ancestor to a sibling loses its canonical precedence.

## Limits of a one-extra-page bound

Moving a child one level deeper adds one canonical ancestor, but does not bound the additional reading a task may choose. A research-style investigation may need both Length and Tone after a split. Each target has its own canonical preparation.

One extra page suffices only when all needed moved material lies in one new child and its preparation adds nothing else. Blindly recommending every new child is not a general solution; it leaves the arriving reader to diagnose the writer's organization.

No general reading-cost bound follows from the picture. Useful local splitting remains a maintenance hypothesis supported by conditional structural reasoning.

## What the maintenance hypothesis explains

Growth repeatedly creates opportunities to reconsider useful shared context and prominence. Reports reveal routes whose preparation no longer fits. Local grouping can preserve much of the existing structure; larger changes remain necessary when a subject is misplaced, its importance changes, or frequently recommended context would make a better canonical parent.

This offers a plausible improving process without another numerical cap. It does not show that every local change reduces present reading cost or that repeated changes converge. A small provider page may acquire many references without growing. A rarely read private consumer can lose meaning without an immediately visible complaint. Semantic judgment, permitted evidence, and broader maintenance still matter.

Editors doing structural work need old and proposed canonical paths and their companion consequences. Ordinary readers need intelligible recommendations and a low-friction reporting duty. The staged source comparison checks assigned information and substantive changes. Independent publication-stage review and fixed memoir authority apply. An automatic size task retains its target and completion size; valid intermediate stages need not finish that target. Conditional grouping models do not replace the source, meaning, policy and connection review in II.12.

The governing result is narrower and practical: one organized discovery tree per memoir, shared context with explicitly authorized recommendations, intrinsically useful normal reading, and a common consistency responsibility when organization changes. The models explain those choices and their limits; they do not replace them.
