# Working on Memoir

Start with [Contributing](CONTRIBUTING.md) and the relevant chapter of the [Manual](manual/README.md). The Manual describes intended behavior. Code and executable tests show current behavior. Update the governing chapter when changing a product guarantee.

Use fictional fixtures and an isolated working branch. Exercise the behavior through its normal entry point. Use [the test guide](docs/contributing.md) for the scope of checks and [the integration guide](docs/bridge-building.md) for clients and bridges. A change to internal AI tools or teaching also needs a fictional workflow trial under an explicitly authorized model configuration before merge. Never use someone’s live memory, credentials or deployment for a test. A source checkout is enough for scripted development.

Follow the contribution workflow for PRs and design decisions. Release tags refer to commits in this repository. Account or hosting changes require separate operator authority.
