# Memoir Menu

Memoir Menu is a small macOS app that shows whether your Memoir is working and helps you look at it. It lives in the menu bar and opens a desktop window when you need more.

It is a Memoir v0.4 client like any other: it signs in with an account credential and talks to your Memoir server only through `POST <endpoint>/v1/commands`. It does not inspect your Mac, read other apps' configuration files, or start, stop or change any Memoir service. Everything it shows comes from the server.

We hope it is useful to you. It is still young, so please tell us what feels unclear or broken.

## What you see

**Menu bar.** A quill while Memoir is still writing your saves into pages, stars once everything is written. Click it for one status line, "Open Memoir…" and "Quit".

**Window**, with six pages:

- **Home**: the status line, a few numbers (pages in your local copy, saves in progress, scribes at work, your last AI session) and the work in progress.
- **Status**: one card per signed-in account, read from the server's `monitor` command, in three parts, each saying what it is and what its current value means: **Memoir** (which memoir, on which server, seen as owner or member; for an owner, a note that renaming is not possible yet, because the server has no command for it), **Processor** (the server's background worker; its state and processing health) and **In progress** (saves not yet written; a small quill moves beside each save a scribe is writing). A "How this works" card explains the client (this app), the server, and how a save becomes memory. When something needs a look, the page writes out a request for your AI assistant in full, with a small Copy button. The app never repairs anything itself.
- **Setup**: the four things Memoir needs to work, each detected from the server. There is nothing to tick. Every step lists what the app checked and what the server answered; a step that is not done also shows a request for your AI assistant where one helps.
- **Viewers**: opens Orb and Atlas, the viewers from the Memoir repository, which ship inside the app, with this app's sign-in.
- **Memoirs**: an Obsidian copy of each memoir, refreshed when you open it, and a complete export with history and sources.
- **Settings**: your accounts (sign in, sign out), open at login, and the folders the app uses.

Keyboard: ⌘1 to ⌘6 switch pages, ⌘R checks now.

## Setup: the four steps

| Step | Detected when |
|---|---|
| 1. Memoir server reachable | `GET <endpoint>` answers with Memoir's JSON error (the server is up; no credential is sent for this check) |
| 2. This app signed in | `{"operation":"contract"}` succeeds with the app's credential |
| 3. AI host connected | the account's `reading_history` shows at least one AI session, or saves are arriving |
| 4. Processing provider set | `monitor` reports the processor running, or recent saves were written (`monitor` view `done`) |

Steps 3 and 4 are indirect: the server has no command that lists AI hosts or provider settings, so the app looks for their effects. With a member credential, step 3 only sees that account's own sessions.

## Signing in

A Memoir v0.4 server has no self-service sign-in. The app is given an existing account credential, usually as a connection file (`connection.json`) that the server's administrator hands out when the memoir is created or when an account is granted access.

**We recommend your owner credential.** The owner sees every account's saves and sessions, so the Status and Setup pages show your whole memoir. A member credential also works, but the app then sees only that account's own activity, and it says so.

In Settings, choose **Import connection file…** (or paste the command address and the credential), check the name and label, then **Sign In**. The app:

1. checks that the address is a Memoir command endpoint (HTTPS, or HTTP on loopback only, ending in `/v1/commands`);
2. verifies the credential with the server's `contract` and remembers the memoir's identity, then re-checks it on every contract;
3. keeps the credential in your macOS Keychain (service "Memoir Menu account credential") and a record without any secret in `~/Library/Application Support/Memoir Menu/accounts.json`.

The app reads each credential from the Keychain once per run and keeps it in memory, so macOS asks for access at most once per account each time the app starts. Choose **Always Allow** to stop the question. macOS remembers that answer only for the same app signature, so build with a stable signing identity (see Build) or it asks again after each rebuild.

The **name** is the app's own short name for the account (letters, digits, `-` or `_`). If you already have an Obsidian copy made by an earlier version, use the same name so the app recognises it. **Sign Out** removes the credential from the Keychain and forgets the record; your memoir and its local copy are not touched.

The app follows the client rules in the Memoir repository (`clients/README.md`, `docs/custom-ui.md`): account credential only, no administrator credential, no database access, no `context` (so it never opens an AI reading session), `ids: true`, a fresh contract and one retry on `contract_mismatch`, redirects refused, no `Origin` header, and no logging of credentials or headers.

## How often it checks

One `monitor` call per account every 2 minutes, every 15 seconds while Memoir is writing, and whenever the menu or the window opens (if the last check is older than 30 seconds). These calls run no model and open no AI session. This light timer keeps the menu bar icon honest; note that the repository's reference menu does not poll while idle.

## Local copies (Obsidian)

**Refresh and open in Obsidian** fetches the memoir's current pages (`current_pages`) and writes them as Markdown into `~/Documents/Memoir/Memoir <label>`, then opens that folder in Obsidian. A page you edited inside the copy is never replaced without asking; earlier copies go to `~/Documents/Memoir/.previous`. **Complete export…** downloads the full memoir with page history and every source (`readable_export`) into `~/Documents/Memoir/.exports`.

This runs `memoir-copies.mjs` with Node (bundled in the app's Resources). The app passes the credential on the script's standard input, never on the command line, in the environment or in a file. Node is needed only for copies and viewers; status and setup do not depend on it.

## Viewers (Orb and Atlas)

Orb and Atlas ship inside the app, so there is nothing to choose or install besides Node 24. When the app is built, `build.sh` takes them from the Memoir repository and copies into `Contents/Resources/viewers/` only what they load when they run, in the repository's own layout: their scripts, the shared client code and the few core files it imports, their two npm packages (`typebox`, `yaml`, at the versions the repository pins) and Atlas's built browser interface. The repository commit is written to `viewers/SOURCE` and shown on the Viewers page. The app then runs them with Node exactly as their READMEs describe (`clients/orb/macos-open.mjs`, `clients/atlas/server.mjs`). To pick up a newer Orb or Atlas, build the app again.

Both viewers read a private connection file. Just before opening one, the app writes such a file (permissions 600) in `~/Library/Application Support/Memoir Menu/viewers/`, with each signed-in account's name, address and credential, and deletes it as soon as the viewer has loaded it: when Orb's launcher finishes, or once Atlas answers on `http://127.0.0.1:43129`. Leftover files are removed when the app starts. An Atlas started by the app stops when you quit the app or sign out.

## Build

```sh
./build.sh            # builds .build/Memoir Menu.app; nothing is installed
./build.sh --install  # also moves it into ~/Applications and opens it (quits a running copy first)
```

Requirements: macOS 13 or later, the Swift toolchain (Xcode or the command line tools), git, and Node 24.4 or later in the 24.x series with npm. Node is also what the built app uses for local copies and viewers. `MEMOIR_NODE` chooses Node (default: the one on your `PATH`); `MEMOIR_MENU_BUNDLE_ID` overrides the bundle identifier (`org.memoir.menu`) for test builds.

**Signing.** Run `./make-signing-identity.sh` once per Mac. It adds a self-signed code-signing certificate, "Memoir Menu Local Signing", to your login keychain (usable by `codesign` only, not marked as trusted), and `build.sh` signs with it whenever it is present. The app's signature then stays the same across rebuilds, so the Keychain keeps trusting it. The first build that uses it may ask whether `codesign` can use the key: enter your login password and choose **Always Allow**. Without the identity, `build.sh` signs ad hoc and says so; macOS then treats every rebuild as a new app and asks again for the credentials. `MEMOIR_MENU_SIGN_NAME` names another identity (an Apple Development certificate, for instance).

The viewers come from the Memoir repository this folder sits in (at `HEAD`), or from the checkout named by `MEMOIR_REPO`, by default a `memoir` folder beside this one (at `origin/main`; fetch it first for the latest). `MEMOIR_REF` picks another commit. The build installs Atlas's build tools with `npm ci` in a temporary folder, so it needs the network unless npm already has them in its cache. The viewers add about 8 MB to the app.

## Files

| File | What it does |
|---|---|
| `MemoirMenu.swift` | App shell: menu bar item, short menu, window, main menu, test aids |
| `MemoirClient.swift` | The v0.4 transport, endpoint rules, Keychain and sign-in records |
| `MemoirModel.swift` | Server checks, health, the four setup steps, sign-in, local copies |
| `MemoirViewers.swift` | Orb and Atlas launch from the app bundle with a short-lived private connection file |
| `MemoirWindow.swift` | The desktop window and its pages |
| `MemoirSnapshots.swift` | Test aid: renders every page to PNG |
| `MemoirIcons.swift` | Menu bar and app icons |
| `memoir-copies.mjs` | Obsidian copies and complete exports (v0.4 only, credential on stdin) |
| `build.sh` | Build script, including the viewers |
| `make-signing-identity.sh` | Creates the local signing identity, once per Mac |
| `viewer-files.mjs` | Build helper: lists the files and packages Orb and Atlas load when they run |

## Testing without touching a real install

All test aids only read. Use scratch sign-in records and a separate Keychain service so nothing of a real install is involved:

```sh
export MEMOIR_MENU_STATE=/tmp/memoir-menu-test           # scratch app folder
export MEMOIR_MENU_KEYCHAIN_SERVICE="Memoir Menu test"   # scratch Keychain service
export MEMOIR_MENU_SIGNIN_FILE=/path/to/connection.json  # signs in through the normal path first
MEMOIR_MENU_DUMP=1 ".build/Memoir Menu.app/Contents/MacOS/MemoirMenu"              # prints the menu as text
MEMOIR_APP_SNAPSHOTS=/tmp/shots ".build/Memoir Menu.app/Contents/MacOS/MemoirMenu" # PNG of every page, light and dark
security delete-generic-password -s "Memoir Menu test" -a <name>                   # remove the test credential afterwards
```

`MEMOIR_MENU_FAKE_MONITOR=<file.json>` (test aids only) lays the keys of that file (`requests`, `workers`, `processingHealth`…) over the server's `monitor` answer, to see a save in progress or a stopped processor without causing one. The dump and the snapshot aid also print each AI-assistant request the window shows and check that its Copy button puts exactly that text on the pasteboard (the previous pasteboard text is put back). `MEMOIR_MENU_SIGNIN_LABEL` sets the label for that test sign-in, `MEMOIR_MENU_CODE` a Memoir repository checkout to run the viewers from instead of the bundled copy, `MEMOIR_MENU_ATLAS_PORT` the Atlas port, and `MEMOIR_VAULT_ROOT` (read by `memoir-copies.mjs`) the copies folder.

## What it does not do

- It does not read the Memoir MCP client's credential file, launchd jobs, service files or AI app configuration.
- It does not start, stop, pause or repair Memoir, and it never sends saves or changes memory.
- It does not support Memoir v0.3 servers (`/v1/mcp`).
