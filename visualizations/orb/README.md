# Memoir Orb

Orb draws one account’s memory as a rotating constellation. Each light is a page. The branches follow the page hierarchy, finer lines connect related pages, and warm lights mark pages updated in the week before the snapshot. Drag the drawing or focus it and use the arrow keys. The rotation respects the browser’s reduced-motion setting.

From the repository root, with Node 24.4 or newer in the 24.x series, run:

```sh
node visualizations/orb/orb.mjs --demo --out demo-orb.html
```

Open the printed file in a browser. To draw the ordinary memoir visible to your own account, replace `--demo` with `--connection /private/connection.json`. A connection file contains your command endpoint and token and must have permissions 600. For a named connection collection, add `--account NAME`. Choose a new output filename each time.

**Save image** downloads the drawing as a PNG. The offline HTML also includes its page count, indexed relationships and one recent-change flag per page. Both forms reveal the shape of the memory. Titles, passages, account names, credentials, page identifiers and exact timestamps stay out of the drawing. The HTML works without a server, external fonts or network access. Generate a new snapshot to show later changes. Use [Atlas](../atlas/README.md) to open a page or inspect account activity.
