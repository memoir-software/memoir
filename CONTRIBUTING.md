# Contribute to Memoir

This repository is where Memoir changes are reviewed, merged and released. Use the [Manual](manual/README.md) to find the intended behavior and the [implementation guide](docs/implementation.md) to locate the code. The server and client live in `src/`, actor instructions in `instructions/`, and behavioral tests and their fictional fixtures in [`test/`](test/README.md). The [README](README.md#where-things-live) lists every folder. The clients that ship with Memoir, among them [Atlas and Orb](manual/visualizations.md), are described in [`clients/`](clients/README.md), where the viewers and the Obsidian export have their own source and checks.

## Choose the size of your change

A documentation correction, a small bug fix or a focused regression test can go directly to a pull request. For a bug, say what you expected, what happened, the revision you used, and how to reproduce it with fictional data.

Before building a new feature, changing permissions or stored data, or starting a large refactor, open an issue describing who benefits, the behavior you propose and the trade-off. Search existing issues first. Wait for maintainer agreement on direction before investing in the implementation. Maintainers may close duplicates or proposals outside the project’s scope. Keep each PR focused so it can be reviewed independently.

Please keep real memoirs, credentials, account connection files and private logs out of issues, screenshots and patches. A fictional example makes a report reproducible for everyone. The issue forms ask for these points. Report a vulnerability privately, as [Security](SECURITY.md) describes, not in an issue.

## Run a check from a fresh checkout

Use Node 24.4 or later in the 24.x series. In the repository root run:

```sh
npm ci
npm run check
npm run test:core
```

`tools/install-deps.sh` installs the same pinned dependencies from a store shared between worktrees on one machine, and runs `npm ci` where it cannot. Use it in place of `npm ci` if you keep several checkouts.

For a change to how a report is saved, for example, run `node tools/run-tests.ts test/e2e-sending.test.ts`. [Testing Memoir](docs/testing.md) maps behaviors to checks and describes the full suite. The default checks use fictional data without paid inference. The viewer guides include their own demonstrations and tests.

## Read the code

Numbers such as `#1212` and `D-561` in comments, test names and guides refer to the issue tracker and decision log used before this repository was published. They do not point at issues or pull requests here.

The source style is dense on purpose: long lines, little vertical space, no formatter or linter configuration. Match the code around your change and do not reformat what you are not changing.

## Open a pull request

Submit the branch against `main`. Explain the user-visible result, how to verify it and any remaining limit. Link a relevant issue when one exists. Update the Manual alongside changes to intended behavior. For a documentation-only correction, say what you checked. The [PR template](.github/pull_request_template.md) keeps this short.

Maintainers review and merge changes here. A release is prepared from a reviewed commit on this repository’s main branch. Merging a PR by itself grants no access to a deployed memoir. Contributions to this project are made under the [MIT license](LICENSE.md). Third-party dependencies retain their own licenses.
