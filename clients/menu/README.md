# Memoir Menu

Memoir Menu is a small macOS app that shows whether your Memoir is working. It lives in the menu bar and opens a desktop window when you need more.

## What you see

**Menu bar.** A quill while Memoir is writing your saves into pages, stars when nothing is waiting. Click it for one status line, "Open Memoir…" and "Quit".

**Window**, with six pages:

- **Home**: the status line, up to three numbers (saves in progress, scribes at work, your last AI session), the work in progress, and a request you can copy to start Memoir's onboarding with your AI assistant.
- **Status**: one card per account, in three parts that each say what they are and what their current value means: **Memoir**, **Processor** and **In progress**. A "How this works" card explains the client, the server and how a save becomes memory. When something needs a look, the page writes out a request for your AI assistant in full, with a Copy button. The app never repairs anything itself.
- **Setup**: the four things Memoir needs to work, each detected from the server. Every step lists what was checked; a step that is not done also shows a request for your AI assistant where one helps.
- **Viewers**: opens Memoir Orb and Memoir Atlas when they are in `~/Applications`; otherwise it says where they come from.
- **Memoirs**: one card per account (memoir name, role, identity), and a "Refresh Obsidian copy" button when the Mac installation's Obsidian launcher exists (`~/.memoir-mac/current/obsidian` by default).
- **Settings**: read-only. The accounts in use, the settings file and the accounts file, and open at login.

Keyboard: ⌘1 to ⌘6 switch pages, ⌘R checks now.

## How it reaches Memoir

The app holds no credential and makes no network call itself. Its only connection to Memoir is `status.mjs`: the app runs `node status.mjs --settings <settings file>` and shows the one JSON report that script prints. The script is built into the app together with the Memoir clients' common code, so it selects accounts and calls the server the way Orb, Atlas and the Obsidian export do, placement proof included.

The script asks each selected account four things: whether a Memoir command endpoint answers (a `GET` without any credential), the `contract`, the `monitor` command, and one line of `reading_history`. The report holds no credential, and every problem in it is a fixed code that the app turns into its own sentence. Text a server chose (a memoir's name, a save's title) is shown on a page as data and never placed in a request for your AI assistant.

The app runs the script with an argument array and three environment variables (`HOME`, `PATH=/usr/bin:/bin`, `TMPDIR`), and stops it after 90 seconds. It checks every 2 minutes, every 15 seconds while Memoir is writing, and when the menu or the window opens if the last check is older than 30 seconds.

## Settings file and accounts file

Memoir Menu shows the accounts named in its settings file: `~/.memoir-mac/client-settings/menu.json`, the folder where the Mac installer keeps each client's settings, unless the app was built with `--settings`. The Mac installer creates that file once, naming every signed-in account, and does not change it afterwards: edit it to show fewer accounts.

By hand, it is a private file (mode 600) beside the private accounts file that every Memoir client on this Mac shares (`docs/independent-clients.md`):

```json
{"accountsFile": "accounts.json", "accounts": ["name"]}
```

It holds only those two keys and names one to 32 distinct accounts that exist in the accounts file. Neither file may be reached through a symbolic link. The credentials live in the accounts file, never in this app.

While the settings file is missing or refused, Home, Status, Setup and Settings say so, with the file's path and a request for your AI assistant.

## Setup: the four steps

| Step | Detected when |
|---|---|
| 1. Memoir server reachable | a `GET` of the endpoint is answered with Memoir's JSON error (status 400, or 503 when the memoir is not available); no credential is sent for this |
| 2. Account selected | the settings file names an account and `contract` succeeds with its credential |
| 3. AI host connected | `reading_history` shows an AI session, or a save is waiting on the server |
| 4. Processing provider set | `monitor` reports the processor running, or lists recently written saves (view `done`) |

Steps 3 and 4 are indirect: the app looks for the effects of an AI host and of a provider. With a member account, step 3 only sees that account's own sessions.

## Install

The Mac installer ([release preparation](../../docs/release-install.md)) builds the app on your Mac when the Swift toolchain is present, with the installation's own Node, settings file and Obsidian launcher, and links it as `~/Applications/Memoir Menu.app` beside Memoir Orb and Memoir Atlas. Each update builds it again. Without the Swift toolchain the installer says so and installs the rest; `~/.memoir-mac/current/menu` prints the status report as JSON either way. The installer does not build the app when an existing companion menu is selected with `--menu-settings`.

Two limits to know. The app is signed ad hoc on the Mac that builds it, so it is not a download: a copy moved to another Mac will not open without that Mac's owner allowing it. And "Open at login" registers the copy that was running when you switched it on: after an update, switch it off and on again from the new copy. Neither has been tried on a Mac other than the developers'.

## Build

```sh
bash tools/install-deps.sh       # from the repository root, once: the repository's packages
npm ci --prefix clients          # once: the clients' build tool
cd clients/menu && ./build.sh    # builds .build/Memoir Menu.app
```

You need a Mac with the Swift toolchain (the command line tools are enough), Node 24.4 or later in the 24 series, and a checkout of the Memoir repository. `build.sh` compiles the Swift files, builds the status package into the app with `node clients/build.mjs menu`, writes `Info.plist`, and signs the app ad hoc with the hardened runtime. It installs nothing, starts nothing and stops nothing, and a failed build leaves no app behind.

- `MEMOIR_NODE` chooses Node (default: the `node` on your `PATH`). Its path is written into the app, which runs the status script with it: if that Node moves or changes series, build again.
- `--settings FILE` makes the app read another settings file.
- `--status FILE` makes the app run another status script instead of the one built into it.
- `--obsidian FILE` names the launcher for one Obsidian refresh (default `~/.memoir-mac/current/obsidian`).
- `--output DIR` builds the app into an existing folder instead of `.build/`.

## Test aids

The normal build reads no environment variable. `./build.sh --test-aids` makes a separate test build, `.build/Memoir Menu Test.app` with bundle identifier `org.memoir.menu.test`, which reads these:

```sh
out=$(mktemp -d)   # a private folder
app=".build/Memoir Menu Test.app/Contents/MacOS/MemoirMenu"
MEMOIR_MENU_SETTINGS=/path/to/menu.json MEMOIR_MENU_DUMP=1 "$app" > "$out/dump.txt"
MEMOIR_MENU_SETTINGS=/path/to/menu.json MEMOIR_APP_SNAPSHOTS="$out/shots" "$app"
```

| Variable | Effect |
|---|---|
| `MEMOIR_MENU_DUMP` | prints the menu, the pages' wording and each AI request as text, then quits |
| `MEMOIR_APP_SNAPSHOTS` | renders every page to PNG files in that folder (light, dark and full height), then quits |
| `MEMOIR_MENU_SETTINGS` | the settings file to use; the two aids above refuse to run without it |
| `MEMOIR_MENU_STATUS` | another status script |
| `MEMOIR_MENU_FAKE_MONITOR` | a JSON file whose keys (`requests`, `workers`, `processingHealth`…) are laid over each `monitor` answer, to see a save in progress without sending one |
| `MEMOIR_MENU_HOME` | a folder used in place of your home folder when looking for the installed viewers and the Obsidian launcher |

The aids create no menu bar item and no window on screen, and never touch the pasteboard. The snapshot folder is made private (mode 700) and its files are written with mode 600: the pictures show addresses, memoir names and save titles.

## What it does not do

- It does not hold, read or store a credential, and its Swift code makes no network call.
- It writes no file except its own preference (the window's position) and, in the test build, the aids' output.
- It does not start, stop, pause or repair Memoir, send saves or change memory.
- It does not contain Orb, Atlas or the Obsidian export, and it does not read or write Obsidian's configuration. It opens or runs the installed ones.
- `build.sh` does not install the app.
- It does not support Memoir v0.3 servers (`/v1/mcp`).

## Files

| File | What it does |
|---|---|
| `status.mjs` | The status report: the app's only connection to Memoir |
| `MemoirStatus.swift` | Runs the status script, decodes its report, and holds the app's sentences for codes |
| `MemoirModel.swift` | What the report means: health, the four setup steps, the requests for the AI assistant |
| `MemoirMenu.swift` | App shell: menu bar item, short menu, window, main menu, test aids |
| `MemoirWindow.swift` | The desktop window and its pages |
| `MemoirViewers.swift` | Opens the installed Orb and Atlas, runs the installed Obsidian launcher |
| `MemoirSnapshots.swift` | Test aid: renders every page to PNG |
| `MemoirIcons.swift` | Menu bar and app icons |
| `build.sh` | Build script |
