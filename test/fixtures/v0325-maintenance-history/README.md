# Released automatic maintenance histories

These fictional histories were generated with unchanged v0.3.25 source
`af668edc56183c67a9be5a41c38fac7499872d5c`, its `Engine` and `loadSystem`,
and the checked-in `producer.mjs`. Every tracked source blob is verified before
and after generation. The driver performs no SQL writes: its final queries
capture original cells, row order, schema, events, receipts and credits.

Sixteen completed histories exercise the same automatic-maintenance lifetime:

- `post-completion-growth`: a successful target grows to 4,001–8,000 later.
- `repeat-two`, `repeat-seven`: later growth creates separate duties and exact
  earlier-work summaries, including six earlier duties and the latest five dates.
- `fixed-clock`: three completed duties share one timestamp. Event order remains
  distinct; a timestamp cannot split the two equal-time prior duties.
- `window-inclusive`, `window-excluded`: the actual producer clock is exactly
  thirty days later, or thirty days plus one millisecond later.
- `shrink-before-dispatch`: a created duty survives an ordinary shrink below
  4,000 before dispatch and receives real structural publication afterward.
- `growth-before-dispatch`, `growth-after-dispatch`: more ordinary work while
  the duty is pending or running; original citation warnings are confirmed.
- `finish-growth-repair`: later ordinary growth after structural publication
  blocks successful completion, then another reviewed stage repairs the target.
- `two-targets`: independent pending target duties dispatch in creation order.
- `skip-protected`: the earliest pending target is protected as another active
  automatic task's surrounding work; the next free target dispatches first.
- `append-before-dispatch`, `append-after-dispatch`: accumulated prior paragraphs
  and citations are preserved through growth, then split into new children.
- `bounded-warning`: ordinary citation reduction emits two warnings with more
  than five old passages each, exact bounded deliveries and explicit confirmation.
- `structural-warning`: the corresponding citation reduction occurs in a real
  independently reviewed automatic publication and its reviewer packet.

Two diagnostic histories, `pending-first` and `pending-second`, end after a
real oversized ordinary publication with an unconsumed pending maintenance
record. They must refuse conversion. They support deletion-of-duty negatives
without inventing or unwinding a producer history.

Each source contains an unrelated sibling memoir. Completed histories retain
every pending automatic manager result, every reviewer child result, exact
published evidence and no active protection. No manager has consumed the old
results. These are scripted source histories, not model-quality trials.

Regenerate a distinct fixture outside the checkout, with pinned dependencies:

```sh
node tools/v0325-maintenance-history-fixture.ts /absolute/new-output.json repeat-seven
```

The tool retains the extracted source and original SQLite beside the new output.
Random identities differ on each run. The committed JSON carries exact producer,
tree, lock, driver and trajectory digests; fixture restoration never runs the
candidate engine. The clock supplied by the driver is known in its trajectory;
the legacy store does not retain every internal clock sample. Converter admission
must not invent an exact sample merely to explain a recent-work suffix.

Complete conversion/rollback, pending work, private manager execution, providers,
runner files, foreign relationships and operational migration remain separate
acceptance boundaries. The current profile remains `conversionReady:false`.
