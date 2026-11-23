# Memoir Orb

Pages grow out from the index as lights. Branches show parentage, fine arcs show other page links, and small motes beside a page represent cited footnotes (up to six, or nine at the index). Region colors distinguish branches. Page size reflects text length and descendants. Recent changes and measured account readership contribute to brightness. Faint background stars are decorative.

Orb opens in **2D**. Choose **3D** to unfold the disc into a rotating sphere. Drag to pan in 2D or rotate in 3D. Scroll or pinch to zoom. Hover a page to see its title and opening narrative, with the full title path along the bottom. Click or tap the light to open the full page in a detailed snapshot. The region names focus their branches. Press **/** to find a page, **D** to switch dimensions, **P** to save the canvas as a PNG, and **Escape** to close a page or leave a branch.

From the repository root with Node 24.4 or newer in the 24.x series:

```sh
node visualizations/orb/orb.mjs --demo --out demo-orb.html
```

The offline fictional example includes Personal, Shared, Both, cross-memoir threads and example reading sessions.

## Draw your account

Replace `--demo` with `--connection /private/connection.json`. For a named collection, add `--account NAME`. For two separate account files, use `--personal FILE --shared FILE`. Choose a new output filename each time.

The default portable snapshot contains numbered pages, relationships and coarse recency. Add **`--private-details`** for a private reading copy. It contains the selected memoir's name, identifiers, titles, complete page bodies including footnote definitions, update times, and available reading activity. Keep this HTML with your private data.

The detailed snapshot requests up to six reading samples for the signed-in account in each memoir. Each sample lights the delivered pages and the branches connecting them. When the server supplies first-visit order, the lights arrive in that order. When history contains membership alone, the subtree lights together. Identical sampled traces appear once. The branches depict the current tree. The snapshot can show the graph even when no session history is available. Viewing a snapshot creates no AI reading credit.

The renderer, layout and fictional demonstration are based on Seb Boyer's original Orb.
