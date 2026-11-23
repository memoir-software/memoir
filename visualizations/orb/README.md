# Memoir Orb

Orb is Seb Boyer’s original visualization. Pages grow out from the index as points of light, branches occupy colored regions, and fine arcs connect related pages. Click **2D** or press **D** to flatten the sphere into a disc. Use the same control to return to 3D. Drag to rotate, zoom, focus a branch, or replay its growth.

From the repository root with Node 24.4 or newer in the 24.x series:

```sh
node visualizations/orb/orb.mjs --demo --out demo-orb.html
```

Open the printed file. Seb’s fictional example includes **Personal**, **Shared** and **Both**, cross-memoir threads, source motes and an owner readership overlay. **PNG** saves the current canvas, including any displayed labels. The page includes its fonts and runs offline.

## Draw your account

Replace `--demo` with `--connection /private/connection.json`. For a named collection, add `--account NAME`. For two separate account files, use `--personal FILE --shared FILE`. Choose a new output filename each time.

The default account snapshot uses numbered pages, their relationships and a recent-change flag. Titles, passages, account names, credentials, original page IDs and exact update times stay out of the file. Some visual detail depends on information absent from this portable view.

For Seb’s full view of your own data, explicitly add **`--private-details`**. This private HTML contains the selected memoir’s name, page identifiers, titles, opening passages, update times, linked pages, source counts and available readership. These drive the original node sizes, freshness highlights, source motes, searchable titles and page cards. Keep that HTML with your private data. For sharing, use the default portable snapshot or review what is visible before saving a PNG. Viewing the local snapshot creates no AI reading credit.

The renderer, graph layout and fictional demonstration are Seb Boyer’s work. Geist, Geist Mono and Instrument Serif are bundled under their licenses in [fonts](fonts/).
