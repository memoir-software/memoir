# Memoir Orb

Pages grow out from the index as lights. Branches show parentage, fine arcs show other page links, and small motes beside a page represent cited footnotes (up to six, or nine at the index). Region colors distinguish branches. Page size reflects text length and descendants. Recent changes and measured account readership contribute to brightness. The disc has a ring of fine dust, and a pulse follows the length of each curved branch, reaches its page, and then continues into the children. The same amber-based palette is used in every memoir. The dust and far background stars are decorative.

Orb opens on the full memoir in **2D**. A dropdown appears when there are multiple memoirs to choose from. Choose **3D** to unfold the disc into a rotating sphere. Drag to pan in 2D or rotate in 3D. Scroll or pinch to zoom. Hover a page to see its title and opening narrative, with the full title path along the bottom. Click or tap the light to open the full page in a detailed snapshot. The region names focus their branches. Press **/** to find a page, **D** to switch dimensions, **P** to save the canvas as a PNG, and **Escape** to close a page or leave a branch.

From the repository root with Node 24.4 or newer in the 24.x series:

```sh
node visualizations/orb/orb.mjs --demo --out demo-orb.html
```

The offline demo lets you switch between two fictional memoirs, each with its own full tree and example sessions.

## Draw your account

Replace `--demo` with `--connection /private/connection.json`. A named connection file offers all configured accounts. Add `--account NAME` to restrict the snapshot to one connection. Each connection includes its home and the other ordinary memoirs in its readable server catalog. For two separate account files, use `--personal FILE --shared FILE`. Choose a new output filename each time.

The default portable snapshot contains numbered pages, relationships and coarse recency. Add **`--private-details`** for a private reading copy. It contains the selected memoir's name, identifiers, titles, complete page bodies including footnote definitions, update times, and available reading activity. Keep this HTML with your private data.

The graph opens at rest. Cross-reference sparks appear when a page is hovered or selected. **Replay sessions** plays dated history when available. It starts at the newest session and continues toward the oldest, with each session’s start time in the viewer’s local timezone. A wave lights the visited subtree while the surrounding tree dims. Pause, resume, or stop at any point. Playback stops after the last session.

Private snapshots include up to 50 recent dated external reading contexts for each configured account’s home memoir. First deliveries determine visit order where retained. With only delivery membership, the wave expands by depth through the current hierarchy. On earlier servers, **Replay sample** or **Replay samples** shows distinct sampled subtrees from the signed-in account, explicitly labeled as undated. If a snapshot has no replayable data, the replay control explains why. Viewing the snapshot creates no AI reading credit.

The renderer, layout and fictional demonstration are based on Seb Boyer's original Orb.
