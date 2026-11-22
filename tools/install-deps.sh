#!/bin/bash
# Installs this checkout's node_modules from a store shared by every worktree on
# this machine, one directory per package-lock.json (docs/contributing.md):
#   tools/install-deps.sh
# The store is $MEMOIR_DEPS (default ${XDG_CACHE_HOME:-~/.cache}/memoir-deps),
# outside any synced folder. The first install of a lockfile runs `npm ci` there,
# from npm's shared cache, then renames it into place: a worktree installing the
# same lockfile at once keeps whichever finished first. Each worktree gets a
# clone of it (APFS `cp -c`, or a reflink on Linux): a real, independent
# directory that takes almost no disk. Where cloning is unavailable, it runs a
# plain `npm ci` in the checkout. Remove old stores by hand once no checkout
# uses their lockfile.
set -euo pipefail
cd "$(dirname "$0")/.."
store=${MEMOIR_DEPS:-${XDG_CACHE_HOME:-$HOME/.cache}/memoir-deps}
lock=$( { shasum -a 256 package-lock.json 2>/dev/null || sha256sum package-lock.json; } | cut -c1-16)
mkdir -p "$store"
clone() { if [ "$(uname)" = Darwin ]; then cp -c -R "$@"; else cp -R --reflink=always "$@"; fi 2>/dev/null; }

# Cloning works only within one volume that supports it (macOS cp -c silently
# copies across volumes, such as into a Google Drive checkout): try the lockfile.
device() { stat -c %d "$1" 2>/dev/null || stat -f %d "$1"; }
probe="$store/.probe.$$"
if [ "$(device .)" != "$(device "$store")" ] || ! clone package-lock.json "$probe"; then
  rm -f "$probe"; echo "cannot clone into $store from this checkout; running npm ci here" >&2
  exec npm ci --no-audit --no-fund
fi
rm -f "$probe"

if [ ! -d "$store/$lock/node_modules" ]; then
  incoming=$(mktemp -d "$store/$lock.incoming.XXXXXX")
  trap 'rm -rf "$incoming"' EXIT
  cp package.json package-lock.json "$incoming/"
  (cd "$incoming" && npm ci --no-audit --no-fund >&2)
  # rename(2) refuses a non-empty target, so a store is never replaced or half-written.
  node -e 'try{require("fs").renameSync(process.argv[1],process.argv[2])}catch(e){if(e.code!=="ENOTEMPTY"&&e.code!=="EEXIST")throw e}' "$incoming" "$store/$lock"
fi

rm -rf node_modules.incoming
clone "$store/$lock/node_modules" node_modules.incoming
rm -rf node_modules
mv node_modules.incoming node_modules
echo "installed dependencies $lock from $store" >&2
