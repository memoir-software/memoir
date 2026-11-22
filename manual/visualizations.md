# Visualizing a memoir

[Atlas](../visualizations/atlas/README.md) helps a person investigate one signed-in account at a time. A reader can follow the page hierarchy and links, open pages, and explore the libraries available to that account. An owner can go deeper into reading activity, usage and editorial investigations. The server checks permission for each operation. A viewer must never enlarge the account’s access. Human browsing creates no AI reading credit.

[Orb](../visualizations/orb/README.md) shows the shape of one memoir on a single page. Each light represents a page. Branches and links show relationships, and warm lights mark pages that changed in the week before the snapshot. Rotation and image export are its primary controls. Someone can share a view without distributing excerpts or account credentials. Page count, relationships and coarse recent activity are visible in a shared view.

## Current limits

Atlas exposes the measurements the server supplies for the selected account. Owner metrics can be unavailable on older servers. Orb is a snapshot. Motion rotates the drawing, and a new snapshot is needed to show later changes. The two viewers can run locally against fictional data without a provider.
