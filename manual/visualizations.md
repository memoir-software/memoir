# Visualizing a memoir

[Run the independent client and select its accounts](../docs/independent-clients.md).

Atlas and Orb are the two clients made for people. Like [every client](../clients/README.md), each uses an account's credential on the server's one command surface.

[Atlas](../clients/atlas/README.md) helps a person investigate one signed-in account at a time. A reader can follow the page hierarchy and links, open pages, and explore the libraries available to that account. An owner can go deeper into reading activity, usage and editorial investigations. The server checks permission for each operation. A viewer must never enlarge the account’s access. Human browsing creates no AI reading credit.

[Orb](../clients/orb/README.md) is Seb Boyer’s original visual design. Preserve its sphere, flat disc, transition between them, colors, page lights, branch regions and motion when adapting the interface. Each viewer presents one memoir at a time. Orb opens on the entire tree and offers a memoir chooser when multiple ordinary memoirs are available. The default portable account view carries numbered pages, relationships and coarse recent activity. Orb opens in 2D. An explicitly selected private-detail view shows narrative openings on hover, complete pages on click, and title paths along the bottom. Orb draws itself outward from the index and keeps moving at rest: on the disc its branches sway together, decorative motes drift along branches and page links, and a spark runs to a recently updated page. Reading sessions stay out of the resting view. One button plays the account’s sessions: the rest of the drawing dims, a timeline shows each session at its local date and time with the earliest on the left, and sessions run from earliest to latest, each growing from the index into the pages it read by recorded first visits or by depth through the known subtree. The person can jump to a session on the timeline and leave playback at any time. Its HTML is private. PNG export captures whatever the canvas currently shows, including visible labels.

Both viewers use the original memoir.page four-node symbol and lowercase Georgia wordmark, with Arial/Helvetica for interface text and graph labels.

## Current limits

Atlas exposes the measurements the server supplies for the selected account. Owner metrics can be unavailable on older servers. Orb is a snapshot. Its motion animates the drawing, and a new snapshot is needed to show later changes. The two viewers can run locally against fictional data without a provider.
