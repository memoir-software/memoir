#!/bin/bash
# MCP client half of memoir-deploy.sh, run as root from the staged release once
# every instance runs it (docs/deploy.md#the-memoir-mcp-client):
#   mcp-client-deploy.sh COMMIT RELEASES RUNTIME UNIT PORT
# Optional --check only validates the installed profile and live MCP client;
# --independent also requires an unchanged MCP client to pass its live check.
# Compares the MCP client's code (mcp-client-code.ts) in the release the MCP client
# runs with this release's. Unchanged, it leaves the MCP client alone: a restart
# would interrupt connected calls unnecessarily. Intact contexts are retained. Changed,
# it points the unit at this release through its release.conf drop-in,
# restarts it and checks that the restarted MCP client runs this release and
# answers on 127.0.0.1:PORT; failing that, it goes back to the release the
# MCP client ran and fails. Prints one JSON line: the outcome and the release
# the MCP client ran before.
set -euo pipefail
commit=$1 releases=$2 runtime=$3 unit=$4 port=$5
next="$releases/$commit/next" dropins="/etc/systemd/system/$unit.d"
step() { printf '%s %s\n' "$(date -u +%T)" "$*" >&2; }
# A release as its RELEASE file names it ("VERSION COMMIT"), else its path.
label() { local r; r=$(head -c 200 "$1/RELEASE" 2>/dev/null | tr -d '\n' || true); printf '%s' "${r:-$1}"; }
report() { "$runtime" -e 'console.log(JSON.stringify({mcpClient:process.argv[1],previous:process.argv[2]}))' "$1" "$2"; }

# Only the deploy selects the MCP client's release, through release.conf: another
# drop-in, a WorkingDirectory in the unit file itself or an ExecStart or
# Environment naming a release would select or start other code
# (docs/deploy.md#adopt-the-mcp-client). Nothing is restarted.
[ "$(systemctl show -p LoadState --value "$unit")" = loaded ] || { echo "the MCP client unit $unit is not installed: check the mcpClient entry of the deploy configuration" >&2; exit 1; }
found=$(systemctl show -p DropInPaths --value "$unit")
case $found in ""|"$dropins/release.conf") ;; *)
  echo "$unit has drop-ins the deploy does not write ($found): fold them into the unit file (docs/deploy.md#adopt-the-mcp-client). The MCP client was left as it is" >&2; exit 1;; esac
fragment=$(systemctl show -p FragmentPath --value "$unit")
if grep -q '^[[:space:]]*WorkingDirectory=' "$fragment" 2>/dev/null; then
  echo "$fragment selects a release itself (WorkingDirectory): move that line to $dropins/release.conf (docs/deploy.md#adopt-the-mcp-client). The MCP client was left as it is" >&2; exit 1
fi
named=$(systemctl show -p ExecStartPre -p ExecStart -p ExecStartPost -p Environment -p EnvironmentFiles --value "$unit")
if [[ $named == *"${releases%/}/"* ]]; then
  echo "$unit names a release under ${releases%/}/ in its ExecStart or Environment settings: name files relative to the release (WorkingDirectory) or outside it (docs/deploy.md#adopt-the-mcp-client). The MCP client was left as it is" >&2; exit 1
fi
[ -d "$next/node_modules/" ] || { echo "$next has no dependencies installed: an instance's server half installs them first. The MCP client was left as it is" >&2; exit 1; }

# Healthy: active, its process runs in DIR, and its MCP path answers an
# unauthenticated request with the 401 challenge, without any token.
answers() {
  "$runtime" -e 'fetch(`http://127.0.0.1:${process.argv[1]}/v1/mcp`,{method:"POST",headers:{"content-type":"application/json"},body:"{}"})
    .then(r=>process.exit(r.status===401&&r.headers.has("www-authenticate")?0:1),()=>process.exit(1))' "$port"
}
healthy() { # dir
  local pid; systemctl is-active -q "$unit" || return 1
  pid=$(systemctl show -p MainPID --value "$unit")
  [ "${pid:-0}" -gt 0 ] && [ "$(readlink -f "/proc/$pid/cwd" 2>/dev/null || true)" = "$(readlink -f "$1")" ] && answers
}
if [ "${6:-}" = --check ]; then
  selected=$(systemctl show -p WorkingDirectory --value "$unit")
  healthy "$selected" || { echo "MCP client preflight: $unit must be active, run its selected release and answer on port $port; nothing was restarted" >&2; exit 1; }
  report checked "$selected"; exit 0
fi
# Restarts the unit and waits up to a minute until it is healthy in DIR.
restarted() { # dir
  local since; since=$(date -u '+%Y-%m-%d %H:%M:%S')
  systemctl restart "$unit" || true
  for _ in $(seq 60); do
    healthy "$1" && return 0
    if ! systemctl is-active -q "$unit"; then case $(systemctl is-active "$unit" || true) in activating|reloading) ;; *) break;; esac; fi
    sleep 1
  done
  journalctl -u "$unit" --since "$since UTC" -o cat --no-pager | tail -20 >&2 || true
  return 1
}
# Selects DIR through release.conf; restore_selection puts back its earlier text ($saved).
select_release() { # dir
  mkdir -p "$dropins"; printf '[Service]\nWorkingDirectory=%s\n' "$1" > "$dropins/release.conf"; systemctl daemon-reload
  [ "$(systemctl show -p WorkingDirectory --value "$unit")" = "$1" ] || { echo "$unit does not select $1 after daemon-reload" >&2; return 1; }
}
restore_selection() {
  if [ -n "$saved" ]; then printf '%s\n' "$saved" > "$dropins/release.conf"; else rm -f "$dropins/release.conf"; fi
  systemctl daemon-reload
}

# The release the MCP client runs: its process's directory, or the unit's while it is stopped.
pid=$(systemctl show -p MainPID --value "$unit")
running=""; [ "${pid:-0}" -gt 0 ] && running=$(readlink -f "/proc/$pid/cwd" 2>/dev/null || true)
[ -n "$running" ] || running=$(systemctl show -p WorkingDirectory --value "$unit")
target=$(readlink -f "$next")
if [ "$(readlink -f "$running" 2>/dev/null || true)" = "$target" ]; then
  if healthy "$next"; then step "MCP client already runs $(label "$next")"; report current "$running"; exit 0; fi
  # Left down on this release by an earlier attempt: there is no earlier release to compare with.
  step "MCP client selects $(label "$next") but does not answer on port $port: restarting $unit"
  restarted "$next" || { echo "the MCP client still fails its check on $(label "$next"): $unit is $(systemctl is-active "$unit" || true); select the release it ran before as docs/deploy.md#the-memoir-mcp-client says" >&2; exit 1; }
  step "MCP client runs $(label "$next") and answers on port $port"; report updated ""; exit 0
fi
# Code that cannot be listed counts as changed, whatever the two messages say.
compared=true
old=$("$runtime" --no-warnings "$next/deploy/mcp-client-code.ts" "$running" 2>&1) || { compared=false; step "cannot list the MCP client's code in $running ($old): treating it as changed"; }
new=$("$runtime" --no-warnings "$next/deploy/mcp-client-code.ts" "$next" 2>&1) || { compared=false; step "cannot list the MCP client's code in $next ($new): treating it as changed"; }
if $compared && [ "$old" = "$new" ]; then
  step "MCP client unchanged, left on $(label "$running")"
  if [ "${6:-}" = --independent ]; then
    healthy "$running" || { echo "unchanged MCP client does not pass its live check; update incomplete" >&2; exit 1; }
  fi
  systemctl is-active -q "$unit" || step "WARNING: $unit is not running ($(systemctl is-active "$unit" || true)); the deploy leaves it as it is"
  report unchanged "$running"; exit 0
fi

step "MCP client changed: restarting $unit on $(label "$next"); connected AI sessions reconnect using retained context state"
saved=$(cat "$dropins/release.conf" 2>/dev/null || true)
select_release "$next" || { restore_selection; exit 1; }
if restarted "$next"; then step "MCP client runs $(label "$next") and answers on port $port"; report updated "$running"; exit 0; fi
# Back to the release it ran, so that sessions can reconnect while the cause is found.
echo "the MCP client failed its check after the restart: $unit is $(systemctl is-active "$unit" || true) and does not answer on port $port with $(label "$next"); going back to $(label "$running")" >&2
restore_selection
if restarted "$running"; then
  echo "the MCP client runs $(label "$running") again and answers on port $port" >&2
else
  cat >&2 <<EOF
the MCP client does not answer on $(label "$running") either: $unit is $(systemctl is-active "$unit" || true). It ran $running before this deploy. To select it by hand (docs/deploy.md#the-memoir-mcp-client):
  printf '[Service]\nWorkingDirectory=%s\n' '$running' | sudo tee $dropins/release.conf
  sudo systemctl daemon-reload && sudo systemctl restart $unit
EOF
fi
exit 1
