# Memoir Orb

[Run the independent client and select its accounts](../../docs/independent-clients.md).

Pages grow out from the index as lights. Branches show parentage, fine arcs show other page links, and small motes beside a page represent cited footnotes (up to six, or nine at the index). Region colors distinguish branches. Page size reflects text length and descendants. Recent changes and measured account readership contribute to brightness. The disc has a slowly turning ring of fine dust, and a slow, shallow shimmer runs outward along every branch. The same amber-based palette is used in every memoir.

Orb draws itself outward from the index when it opens, and keeps moving at rest: a bright spark runs to a page that changed recently, and small motes drift along branches and across the links between pages. The motes, the dust and the far background stars are decorative; sparks come from the memoir's data.

Orb opens on the full memoir in **2D**. A dropdown appears when there are multiple memoirs to choose from. Choose **3D** to unfold the disc into a rotating sphere. Drag to pan in 2D or rotate in 3D (Shift-drag pans there). Scrolling always zooms toward the pointer, with a mouse wheel, two fingers on a trackpad or a pinch; the − and + buttons do the same, and a reset button appears once the view has moved. Hover a page to see its title and opening narrative, with the full title path along the bottom. Click or tap the light to open the full page in a detailed snapshot. The region names focus their branches. Press **/** to find a page, **D** to switch dimensions, **P** to save the canvas as a PNG, and **Escape** to close a page or leave a branch.

From the repository root with Node 24.4 or newer in the 24.x series, after `npm ci` there:

```sh
node clients/orb/orb.mjs --demo --out demo-orb.html
```

The offline demo lets you switch between two fictional memoirs, each with its own full tree and example sessions.

## Draw your account

Replace `--demo` with `--connection /private/connection.json`. A named connection file offers all configured accounts. Add `--account NAME` to restrict the snapshot to one connection. Each connection includes its home and the other ordinary memoirs in its readable server catalog. For two separate account files, use `--personal FILE --shared FILE`. Choose a new output filename each time.

The default portable snapshot contains numbered pages, relationships and coarse recency. Add **`--private-details`** for a private reading copy. It contains the selected memoir's name, identifiers, titles, complete page bodies including footnote definitions, update times, and available reading activity. Keep this HTML with your private data.

When a snapshot has reading sessions, **Watch your memory at work** plays them. The rest of the drawing dims a little, and each session grows from the index into the pages it read as a pale filament, branch by branch; each page it read sends out a ring and keeps a fine ring around it for a few seconds. A line under the orb carries one mark per session, earliest on the left, each placed at its local date and time, with the playing session's date above it. A marker moves along it from left to right as sessions play one after another, then starts again. Drag the marker, or focus it and use the arrow keys, to jump to a session. Inside a focused branch, only the part of each session that reached that branch grows. The × beside the line, or **Escape**, returns to the resting orb.

Private snapshots include up to 50 recent dated sessions for each configured account’s home memoir. First deliveries determine the order in which a session grows where retained. With only delivery membership, it expands by depth. When the server supplies only undated sessions, the line uses numbered positions. A snapshot without sessions has no usage button. Browsing creates no AI reading credit.

## Share the shape of your memoir

```sh
node clients/orb/orb.mjs --share --connection /private/connection.json --out my-memoir.mp4
```

This saves a short video of your memoir as a turning tree of lights, ready to post. It is private by default: the file holds only the shape. Each page becomes a numbered light, placed by where it sits in the tree. The file keeps the tree itself, the other links between pages and which pages changed in the past week. It never holds titles, page names or IDs, text, sources, dates, the memoir's name or the time you made it. The video shows the number of pages and links and a small memoir.page mark. Try it first with `--demo` in place of `--connection FILE`.

The name you give `--out` chooses what you get:

- `.mp4`, `.webm` or `.gif`: a video, 12 seconds by default. Change it with `--seconds N`.
- `.png`: one still image of the full tree.
- `.html`: one page that opens offline in any browser and keeps turning. Drag to turn it. Its **Save image** and **Save video** buttons record what you see.

Videos and images are drawn by Google Chrome, Chromium or Microsoft Edge running quietly on your computer. Videos and GIFs also need [ffmpeg](https://ffmpeg.org). If either is somewhere unusual, point to it with `--browser PATH` or `--ffmpeg PATH`. The HTML needs neither. `--size 1920x1080` changes the frame, which is square (1080x1080) by default.

A share uses one memoir: the home memoir of the first account in the connection file, or of the account you name with `--account NAME`. `--personal FILE` or `--shared FILE` also works.

Add **`--growth`** to watch the memoir grow from its index, page by page, in the order the pages were first written (15 seconds by default). The order comes from how the server lists pages, so treat it as approximate. Please look at the result before you post it.

### Open from a macOS menu

```sh
node clients/orb/macos-open.mjs --connection /private/connection.json --directory /private/orb-cache
```

The first launch builds a private snapshot. Later launches open the saved file immediately while the launcher refreshes that file for the next reload or visit. Refreshing keeps its existing URL and preserves the last complete snapshot on failure. A change in connections or credentials selects a separate cache. Use `--refresh-only` to prepare a snapshot without opening a browser.

The renderer, layout and fictional demonstration are based on Seb Boyer's original Orb.
