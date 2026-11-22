#!/bin/bash
# Server administration from the operator's machine, for one configured
# instance (--instance NAME, needed when several are configured). Usage:
#   deploy/memoir-server.sh [--instance NAME] COMMAND
#   deploy/memoir-server.sh status    services, running release, holds, pause, unfinished work, newest backup, disk
#   deploy/memoir-server.sh memoirs   every hosted memoir's activity as counts and dates
#   deploy/memoir-server.sh load      processing slots in use and waiting work, overall and by memoir
#   deploy/memoir-server.sh notice KEY TEXT_FILE [--dry-run]   developers' notice to every memoir's manager, once per KEY
# Uses the same private settings as memoir-deploy.sh (MEMOIR_DEPLOY_CONFIG,
# default ~/Library/Application Support/Memoir/deploy.json; see docs/deploy.md)
# and runs the running release's local-admin as the service account. Output
# is JSON; it never contains page text, record contents or credentials.
# Only notice without --dry-run writes.
set -euo pipefail
config=${MEMOIR_DEPLOY_CONFIG:-"$HOME/Library/Application Support/Memoir/deploy.json"}
only=()
if [ "${1-}" = --instance ] && [ "$#" -ge 2 ]; then only=("$2"); shift 2; fi
case "${1-}" in
  status|memoirs|load) [ "$#" -eq 1 ] || set -- usage;;
  notice) { [ "$#" -eq 3 ] || { [ "$#" -eq 4 ] && [ "$4" = --dry-run ]; }; } && [ -f "$3" ] || set -- usage;;
  *) set -- usage;;
esac
if [ "$1" = usage ]; then sed -n 4,8p "$0" | sed 's/^# \{0,1\}//' >&2; exit 2; fi
[ -f "$config" ] || { echo "missing $config" >&2; exit 1; }
. "$(dirname "$0")/instances.sh"
name=$(instance_names ${only[@]+"${only[@]}"}) || exit 1
[ "$(printf '%s\n' "$name" | wc -l)" -eq 1 ] || { echo "several instances are configured ($(printf '%s' "$name" | tr '\n' ' ')): name one with --instance NAME" >&2; exit 2; }
ssh_argv=(); while IFS= read -r a; do ssh_argv+=("$a"); done < <(ssh_command)
# Settings reach the remote script as single-quoted arguments, so paths may hold spaces (#371).
quote() { local s=$1 q="'\\''"; printf "'%s' " "${s//\'/$q}"; }
args=$(for key in runtime instance user reader processor releases; do quote "$(instance_setting "$name" "$key")"; done)
# notice passes its key, the text file's contents and --dry-run to local-admin.
extra=$(quote "$1"); [ "$1" != notice ] || extra+=$(quote "$2"; quote --text; quote "$(cat "$3")"; [ "$#" -eq 3 ] || quote --dry-run)
# The remote script starts with references.sh as $refs, for status's namedBy.
# Build it before SSH: non-status commands return before the status-only tail.
# Streaming it through a pipe lets that successful early return kill the writer
# with SIGPIPE and report failure after an administrator action already ran.
remote_script=$(mktemp)
trap 'rm -f "$remote_script"' EXIT
{ echo "IFS= read -r -d '' refs <<'MEMOIR_REFERENCES' || true"; cat "$(dirname "$0")/named.sh" "$(dirname "$0")/references.sh"; echo MEMOIR_REFERENCES
  cat <<'REMOTE'
set -euo pipefail
runtime=$1 instance=$2 user=$3 reader=$4 processor=$5 releases=$6 command=$7
shift 7
cd /
# The reader's working directory is the running release (server-deploy.sh writes it).
release=$(systemctl show -p WorkingDirectory --value "$reader")
admin=$(sudo -u "$user" env -i PATH=/usr/bin:/bin HOME=/ LANG=C.UTF-8 "$runtime" --no-warnings "$release/src/local-admin.ts" "$command" "$instance" "$@")
if [ "$command" != status ]; then
  # The finite script still contains status-only commands. Consume them before
  # closing stdin, without running them or repeating the administration command.
  cat >/dev/null
  printf '%s\n' "$admin"
  exit
fi
state() { systemctl is-active "$1" || true; }
stamp() { tr -d '\n"\\' < "$1/RELEASE" 2>/dev/null || true; }
other=$(systemctl show -p WorkingDirectory --value "$processor")
# Disk: free space beside the instance and the releases, and every entry of at
# least 100 MB there that no rotation or pruning manages (docs/deploy.md#inspect-the-server),
# with what still names it (namedBy, from references.sh).
# Managed: the live database files, durable/, routine backups, the releases
# and their shared dependencies, the runtime.
json() { tr -d '\n"\\'; }
routine='^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9-]+Z\.sqlite(\.zst|\.sha256)?$'
free=$(for d in "$(dirname "$instance")" "$(dirname "$releases")"; do
  printf '{"path":"%s","freeMB":%s},' "$(printf %s "$d" | json)" "$(df -Pk "$d" | awk 'NR==2{print int($4/1024)}')"; done)
unmanaged=$(
  { for e in "$(dirname "$instance")"/* "$instance"/* "$instance"/backups/* "$(dirname "$releases")"/*; do
      case $e in ("$instance"|"$instance"/instance.sqlite*|"$instance"/oauth.sqlite*|"$instance"/durable|"$instance"/backups) continue;; esac
      case $e in ("$instance"/backups/*) [[ "${e##*/}" =~ $routine ]] && continue;; esac
      case $e in ("$releases"|"$(dirname "$releases")"/d459-deps|"$(dirname "$runtime")") continue;; esac
      [ -e "$e" ] && printf '%s\t%s\n' "$(du -sxm -- "$e" | cut -f1)" "$e"
    done; true; } | awk -F'\t' '$1>=100' | sort -rn | while IFS=$'\t' read -r mb e; do
    by=$({ bash -c "$refs" references.sh --on-server "$e" </dev/null || true; } | awk -F'\t' 'NF>1{print $1}' | sort -u |
      while IFS= read -r s; do printf '"%s",' "$(printf %s "$s" | json)"; done)
    printf '{"path":"%s","mb":%s,"namedBy":[%s]},' "$(printf %s "$e" | json)" "$mb" "${by%,}"; done)
printf '{"services":{"reader":"%s","processor":"%s"},"release":"%s","processorRelease":"%s","disk":{"free":[%s],"unmanaged":[%s]},"instance":%s}\n' \
  "$(state "$reader")" "$(state "$processor")" "$(stamp "$release")" "$(stamp "$other")" "${free%,}" "${unmanaged%,}" "$admin"
REMOTE
} > "$remote_script"
"${ssh_argv[@]}" "sudo bash -s -- $args $extra" < "$remote_script"
