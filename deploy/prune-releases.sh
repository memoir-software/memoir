#!/bin/bash
# Remove old releases, for memoir-deploy.sh (the Mac) and server-deploy.sh:
#   prune-releases.sh RELEASES CURRENT [FILE...]
#   prune-releases.sh --server RELEASES CURRENT [FILE...]
# Keeps the five newest releases, CURRENT, and every release whose path a
# running process or one of the optional FILEs names. On the Mac a release is
# a verified one (.verified); unverified builds are left alone, and a release
# also stays while a LaunchAgent plist names it, so launchd can still start an
# independent server that runs from it (#1020; MEMOIR_LAUNCH_AGENTS, default
# ~/Library/LaunchAgents). This protects
# active server/hooks and deliberately retained pre-cutover processes. Direct
# MCP hosts have no pinned local client release. On the server (--server)
# every directory in RELEASES is a release, hand-staged ones included, and a
# release also stays while a systemd unit names it (its WorkingDirectory,
# ExecStart or unit file) or a process runs in it.
# Then removes the shared dependency directories no kept release uses (#214).
set -euo pipefail
server=false; if [ "${1-}" = --server ]; then server=true; shift; fi
releases=$1 current=$2; shift 2
names=$(ps axww -o command=)
for f in "$@"; do if [ -f "$f" ]; then names+=$'\n'"$(cat "$f")"; fi; done
if $server; then
  names+=$'\n'"$(systemctl show --all -p WorkingDirectory -p ExecStart '*.service' 2>/dev/null || true)"
  names+=$'\n'"$(grep -rhs . /etc/systemd/system /run/systemd/system || true)"
  for p in /proc/[0-9]*/cwd; do names+=$'\n'"$(readlink "$p" 2>/dev/null || true)"; done
  list() { ls -1dt "$releases"/*/ 2>/dev/null | sed 's#/$##' || true; }
  dir() { printf '%s\n' "$1"; }
else
  for f in "${MEMOIR_LAUNCH_AGENTS:-$HOME/Library/LaunchAgents}"/*.plist; do
    if [ -f "$f" ]; then names+=$'\n'"$(plutil -convert xml1 -o - "$f" 2>/dev/null || cat "$f")"; fi; done
  list() { ls -1dt "$releases"/*/.verified 2>/dev/null || true; }
  dir() { dirname "$1"; }
fi
# A release is named by its path or its physical path.
. "$(dirname "$0")/named.sh"
list | tail -n +6 | while read -r old; do
  r=$(dir "$old")
  [ "$r" = "$current" ] && continue
  if named "$names" "$r" || named "$names" "$(cd "$r" && pwd -P)"; then continue; fi
  rm -rf "$r"
done
"$(dirname "$0")/prune-deps.sh" "$releases" "$(dirname "$releases")/$($server && echo d459-deps || echo deps)"
