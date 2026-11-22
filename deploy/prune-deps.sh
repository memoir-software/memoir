#!/bin/bash
# Remove shared dependency directories no remaining release uses (#214):
#   prune-deps.sh RELEASES DEPS
# Run after pruning releases, on the Mac (DEPS = deps, node-HASH and menu-HASH)
# and on the server (DEPS = d459-deps, HASH). A release uses a directory when its
# next/node_modules (every release keeps its package in next/) or
# apps/macos-menu/.venv link points into it; a directory a
# running process names also stays. Unfinished installs (*.incoming) are left
# alone, and so is everything when no release links anywhere (a wrong path).
set -euo pipefail
releases=$1 deps=$2
used=$(ps axww -o command=) links=0
for r in "$releases"/*; do
  for l in "$r/next/node_modules" "$r/apps/macos-menu/.venv"; do
    if [ -L "$l" ]; then used+=$'\n'"$(readlink "$l")/"; links=$((links+1)); fi
  done
done
[ "$links" -gt 0 ] || exit 0
for d in "$deps"/*; do
  [ -d "$d" ] || continue
  case $d in *.incoming) continue;; esac
  case $used in *"$d/"*) continue;; esac
  rm -rf "$d"
done
