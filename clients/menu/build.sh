#!/bin/zsh
# Build "Memoir Menu.app" into .build/ (or --output). Nothing is installed, started or stopped.
#
#   ./build.sh               the app: .build/Memoir Menu.app, bundle id org.memoir.menu
#   ./build.sh --test-aids   a test build: .build/Memoir Menu Test.app, bundle id
#                            org.memoir.menu.test, compiled with -D TESTAIDS (see README.md)
#   --settings FILE          the settings file the app reads (absolute, or starting with ~/),
#                            written to Info.plist as MemoirMenuSettings. Without it the app
#                            reads ~/.memoir-mac/client-settings/menu.json.
#   --status FILE            another status script (absolute), written to Info.plist as
#                            MemoirMenuStatus. Without it the app runs the one built into it.
#   --obsidian FILE          the launcher for one Obsidian refresh (absolute, or starting
#                            with ~/), written to Info.plist as MemoirObsidian. Without it
#                            the app looks for ~/.memoir-mac/current/obsidian.
#   --output DIR             an existing folder to build the app into, instead of .build/.
#                            The Mac installer (tools/install-mac.py) uses these options.
#
# MEMOIR_NODE chooses the Node whose path is written into Info.plist (MemoirNode):
# it builds the status package now and runs it for the app later. Default: the
# node on PATH. It must be Node 24.4 or later in the 24 series.
#
# Needs the Swift toolchain and the repository's build dependencies
# (bash tools/install-deps.sh, npm ci --prefix clients). The app is built in a
# staging folder and moved into place at the end, so a failed build leaves no
# app behind. It is signed ad hoc with the hardened runtime.
set -euo pipefail
here=${0:A:h}
repo=${here:h:h}

stop() { print -r -- "$1" >&2; exit 1; }
usage() { stop "usage: ./build.sh [--test-aids] [--settings FILE] [--status FILE] [--obsidian FILE] [--output DIR]"; }

test_aids=0
settings=""
status_script=""
obsidian=""
output=""
while (( $# )); do
  case $1 in
    --test-aids) test_aids=1 ;;
    --settings) (( $# >= 2 )) || usage; settings=$2; shift ;;
    --status) (( $# >= 2 )) || usage; status_script=$2; shift ;;
    --obsidian) (( $# >= 2 )) || usage; obsidian=$2; shift ;;
    --output) (( $# >= 2 )) || usage; output=$2; shift ;;
    *) usage ;;
  esac
  shift
done
[[ -z $settings || $settings == /* || $settings == \~/* ]] || stop "build failed: --settings needs an absolute path, or one starting with ~/"
[[ -z $status_script || $status_script == /* ]] || stop "build failed: --status needs an absolute path"
[[ -z $obsidian || $obsidian == /* || $obsidian == \~/* ]] || stop "build failed: --obsidian needs an absolute path, or one starting with ~/"
[[ -z $output || ( $output == /* && -d $output ) ]] || stop "build failed: --output needs the absolute path of an existing folder"

# Node: the one named, checked before anything is built.
node=${MEMOIR_NODE:-node}
[[ $node == */* ]] || node=$(command -v "$node" || true)
[[ -n $node ]] || stop "build failed: no node on PATH. Install Node 24.4 or later in the 24 series, or set MEMOIR_NODE."
node=${node:a}
[[ -f $node && -x $node ]] || stop "build failed: $node is not an executable file (MEMOIR_NODE)."
version=$("$node" -p 'process.versions.node' 2>/dev/null || true)
if [[ $version =~ '^24\.([0-9]+)\.[0-9]+$' ]] && (( match[1] >= 4 )); then :; else
  stop "build failed: Memoir Menu needs Node 24.4 or later in the 24 series; $node is ${version:-not a working Node}. Set MEMOIR_NODE."
fi

# The status package is built by clients/build.mjs, which needs esbuild and the
# repository's own packages.
[[ -d "$repo/clients/node_modules/esbuild" ]] || stop "run npm ci --prefix clients first"
[[ -d "$repo/node_modules/yaml" ]] || stop "run bash tools/install-deps.sh first"

if (( test_aids )); then
  name="Memoir Menu Test"; bundle_id=org.memoir.menu.test; flags=(-D TESTAIDS)
else
  name="Memoir Menu"; bundle_id=org.memoir.menu; flags=()
fi
[[ -n $output ]] || { output="$here/.build"; mkdir -p "$output"; }
final="$output/$name.app"
rm -rf "$final"
stage=$(mktemp -d "$output/.staging.XXXXXX")
trap 'rm -rf "$stage"' EXIT
app="$stage/$name.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"

# Targets the macOS version Info.plist declares (LSMinimumSystemVersion 13.0).
swiftc -O -parse-as-library -target "$(uname -m)-apple-macos13.0" $flags -o "$app/Contents/MacOS/MemoirMenu" \
  "$here/MemoirMenu.swift" "$here/MemoirModel.swift" "$here/MemoirStatus.swift" "$here/MemoirViewers.swift" \
  "$here/MemoirWindow.swift" "$here/MemoirSnapshots.swift" "$here/MemoirIcons.swift" \
  || stop "build failed: the Swift sources did not compile."

# The app's only connection to Memoir: status.mjs with the clients' common code,
# as one relocatable package. The script is then at Resources/menu/clients/menu/status.mjs.
"$node" "$repo/clients/build.mjs" menu "$app/Contents/Resources/menu" \
  || stop "build failed: the status package did not build (node clients/build.mjs menu)."
[[ -f "$app/Contents/Resources/menu/clients/menu/status.mjs" ]] \
  || stop "build failed: the status package has no clients/menu/status.mjs."

plist="$app/Contents/Info.plist"
cat > "$plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>$name</string>
  <key>CFBundleIdentifier</key><string>$bundle_id</string>
  <key>CFBundleExecutable</key><string>MemoirMenu</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>2.0</string>
  <key>CFBundleVersion</key><string>2</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>LSUIElement</key><true/>
</dict></plist>
EOF
# The paths go in through plutil, which escapes them.
plutil -insert MemoirNode -string "$node" "$plist"
[[ -z $settings ]] || plutil -insert MemoirMenuSettings -string "$settings" "$plist"
[[ -z $status_script ]] || plutil -insert MemoirMenuStatus -string "$status_script" "$plist"
[[ -z $obsidian ]] || plutil -insert MemoirObsidian -string "$obsidian" "$plist"
plutil -lint "$plist" >/dev/null || stop "build failed: Info.plist is not valid."

# Ad hoc, with the hardened runtime (no library can be injected into the app).
signing=$(codesign --force --options runtime --sign - "$app" 2>&1) \
  || stop "build failed: codesign refused the app. $signing"
codesign --verify --strict "$app" || stop "build failed: the signature does not verify."

mv "$app" "$final"
print -r -- "Built $final ($bundle_id, Node $version at $node, signed ad hoc with the hardened runtime). Nothing was installed."
