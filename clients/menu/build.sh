#!/bin/zsh
# Build "Memoir Menu.app" into .build/ (the default; nothing installed or relaunched).
# ./build.sh --install also moves it into ~/Applications, quitting a running copy
# first and opening the new one.
# MEMOIR_NODE chooses Node 24 (default: the one on PATH), which runs local copies
# and the viewers. MEMOIR_MENU_BUNDLE_ID overrides the bundle id, for test builds.
#
# Orb and Atlas ship inside the app, taken from the Memoir repository: the
# repository this folder sits in (clients/menu, at HEAD), or MEMOIR_REPO (at
# origin/main). MEMOIR_REF picks another commit. The build needs npm and the
# network once, to build Atlas's interface; the commit used is written to
# Contents/Resources/viewers/SOURCE.
set -euo pipefail
here=${0:A:h}
node=${MEMOIR_NODE:-$(command -v node || echo /opt/homebrew/bin/node)}
bundle_id=${MEMOIR_MENU_BUNDLE_ID:-org.memoir.menu}
app="$HOME/Applications/Memoir Menu.app"
build="$here/.build/Memoir Menu.app"

rm -rf "$here/.build"
mkdir -p "$build/Contents/MacOS" "$build/Contents/Resources"
# Targets the macOS version Info.plist declares (LSMinimumSystemVersion 13.0).
swiftc -O -parse-as-library -target "$(uname -m)-apple-macos13.0" -o "$build/Contents/MacOS/MemoirMenu" \
  "$here/MemoirMenu.swift" "$here/MemoirModel.swift" "$here/MemoirClient.swift" "$here/MemoirViewers.swift" \
  "$here/MemoirWindow.swift" "$here/MemoirSnapshots.swift" "$here/MemoirIcons.swift" 2>&1 | grep -v "^$" || true
[[ -x "$build/Contents/MacOS/MemoirMenu" ]] || { echo "build failed"; exit 1; }
cp "$here/memoir-copies.mjs" "$build/Contents/Resources/memoir-copies.mjs"

# Orb and Atlas: only the files they load when they run, their two npm
# packages, and Atlas's built interface, in the repository's own layout.
if [[ -f "$here/../orb/macos-open.mjs" ]]; then repo=${MEMOIR_REPO:-${here:h:h}}; ref=${MEMOIR_REF:-HEAD}
else repo=${MEMOIR_REPO:-${here:h}/memoir}; ref=${MEMOIR_REF:-origin/main}; fi
git -C "$repo" rev-parse --verify -q "$ref^{commit}" >/dev/null \
  || { echo "build failed: no Memoir repository at $repo with $ref (set MEMOIR_REPO or MEMOIR_REF)"; exit 1; }
commit=$(git -C "$repo" rev-parse "$ref^{commit}")
src=$(mktemp -d)
trap 'rm -rf "$src"' EXIT
git -C "$repo" archive "$commit" | tar -x -C "$src"
(cd "$src/clients/atlas" && npm ci --no-audit --no-fund --loglevel=error >/dev/null && "$node" build.mjs) \
  || { echo "build failed: could not build Atlas's interface"; exit 1; }
viewers="$build/Contents/Resources/viewers"
mkdir -p "$viewers"
list=$("$node" "$here/viewer-files.mjs" "$src" clients/orb/macos-open.mjs clients/atlas/server.mjs)
(cd "$src" && print -r -- "$list" | "$node" -e 'const l=JSON.parse(require("fs").readFileSync(0,"utf8"));console.log(l.files.join("\n"))' \
  | rsync -a --files-from=- . "$viewers/")
cp -R "$src/clients/atlas/dist" "$viewers/clients/atlas/dist"
# The packages at the exact versions the repository pins, in a package.json
# that also marks the TypeScript sources as modules.
print -r -- "$list" | "$node" -e '
  const fs=require("fs"), l=JSON.parse(fs.readFileSync(0,"utf8")), root=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));
  const dependencies=Object.fromEntries(l.packages.map(p=>{ if(!root.dependencies?.[p]) throw new Error("no pinned version for "+p); return [p,root.dependencies[p]]; }));
  fs.writeFileSync(process.argv[2], JSON.stringify({name:"memoir-menu-viewers",private:true,type:"module",dependencies},null,2)+"\n");' \
  "$src/package.json" "$viewers/package.json"
(cd "$viewers" && npm install --omit=dev --no-package-lock --no-audit --no-fund --loglevel=error >/dev/null) \
  || { echo "build failed: could not install the viewers' packages"; exit 1; }
print -r -- "memoir-software/memoir $commit ($ref)" > "$viewers/SOURCE"

cat > "$build/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Memoir Menu</string>
  <key>CFBundleIdentifier</key><string>$bundle_id</string>
  <key>CFBundleExecutable</key><string>MemoirMenu</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>2.0</string>
  <key>CFBundleVersion</key><string>2</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>LSUIElement</key><true/>
  <key>MemoirNode</key><string>$node</string>
</dict></plist>
EOF
# Sign with a stable identity when this Mac has one (./make-signing-identity.sh),
# so the Keychain keeps trusting the app across rebuilds. Ad hoc otherwise:
# macOS then asks again for the credentials after each rebuild.
sign_name=${MEMOIR_MENU_SIGN_NAME:-Memoir Menu Local Signing}
if security find-certificate -c "$sign_name" >/dev/null 2>&1; then
  # errSecInternalComponent here means macOS did not let codesign use the key
  # (its dialog was denied, timed out, or could not be shown).
  codesign --force --sign "$sign_name" "$build" >/dev/null || {
    echo "build failed: codesign could not use the key of \"$sign_name\"."
    echo "Run ./build.sh in Terminal and, when macOS asks whether codesign may use the key, enter your login password and choose Always Allow."
    exit 1; }
  signed="signed as \"$sign_name\""
else
  codesign --force --sign - "$build" >/dev/null
  signed="signed ad hoc: run ./make-signing-identity.sh once so rebuilds keep Keychain access"
fi
if [[ "${1:-}" != "--install" ]]; then echo "Built $build, $signed (not installed; ./build.sh --install to install)"; exit 0; fi

pkill -x MemoirMenu 2>/dev/null || true
# Wait for the old copy to exit, or `open` can fail with error -600.
for _ in {1..50}; do pgrep -x MemoirMenu >/dev/null || break; sleep 0.1; done
mkdir -p "$HOME/Applications"
rm -rf "$app"
mv "$build" "$app"
rm -rf "$here/.build"
open "$app"
echo "Installed $app, $signed"
