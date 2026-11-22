#!/bin/bash
# Off-server copies of the server's SQLite backups, kept on the administrator's
# Mac (docs/deploy.md#off-server-copies). From any checkout of the repository,
# for one configured instance (--instance NAME, needed when several are configured):
#   deploy/memoir-backup.sh [--instance NAME] COMMAND ...
#   deploy/memoir-backup.sh pull [NAME]    copy the newest (or named) server backup here
#   deploy/memoir-backup.sh check [FILE] [--release COMMIT]   restore a copy to a scratch directory and verify it
#   deploy/memoir-backup.sh list           list the copies kept here, and their holds
#   deploy/memoir-backup.sh scheduled      pull the newest, and check it if it is new
#   deploy/memoir-backup.sh hold NAME UNTIL PURPOSE
#                                          keep a copy (pulled first if needed) until UNTIL (YYYY-MM-DD, UTC)
#   deploy/memoir-backup.sh fetch-hold REMOTE_PATH NAME UNTIL PURPOSE
#                                          copy any server file here as NAME and hold it
# memoir-deploy.sh pulls the backup it has just made, and installs a daily
# launchd agent per instance that runs `scheduled` (docs/deploy.md#off-server-copies). Copies are zstd-compressed
# files in the instance's backups folder (default local.backups, or else
# ~/Library/Application Support/Memoir/backups; owner-only), beside the .sha256 of the uncompressed file. Each pull keeps the
# newest local.backupKeep (default 3) and the newest copy of each of the
# local.backupDays (default 7) UTC days before the newest copy's. A held copy
# (NAME.hold: "UNTIL PURPOSE") is kept until its date has passed, then removed
# with its hold unless the rotation keeps it. Copies hold private memory: never open them.
set -euo pipefail
umask 077
TMPDIR=${TMPDIR:-/tmp}
config=${MEMOIR_DEPLOY_CONFIG:-"$HOME/Library/Application Support/Memoir/deploy.json"}
fail() { printf 'backup copy failed: %s\n' "$*" >&2; exit 1; }
usage="usage: memoir-backup.sh [--instance NAME] pull [NAME] | check [FILE] [--release COMMIT] | list | scheduled | hold NAME UNTIL PURPOSE | fetch-hold REMOTE_PATH NAME UNTIL PURPOSE"
only=()
if [ "${1-}" = --instance ]; then [ "$#" -ge 2 ] || fail "$usage"; only=("$2"); shift 2; fi
[ -f "$config" ] || fail "missing $config"
. "$(dirname "$0")/instances.sh"
names=$(instance_names ${only[@]+"${only[@]}"}) || exit 1
[ "$(printf '%s\n' "$names" | wc -l)" -eq 1 ] || fail "several instances are configured ($(printf '%s' "$names" | tr '\n' ' ')): name one with --instance NAME"
instance=$names
lrel=$(setting local.releases)
local_dir=$(instance_setting "$instance" backups)
keep=$(setting local.backupKeep); keep=${keep:-3}
days=$(setting local.backupDays); days=${days:-7}
pattern='^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9-]+Z\.sqlite$'
# Single-quotes one word for the remote shell: a server path may hold spaces (#371).
quote() { local s=$1 q="'\\''"; printf "'%s'" "${s//\'/$q}"; }
mkdir -p "$local_dir"; chmod 700 "$local_dir"

ssh_argv=(); while IFS= read -r a; do ssh_argv+=("$a"); done < <(ssh_command)
server_dir=$(quote "$(instance_setting "$instance" instance)/backups")

# Streams one server file here as NAME.zst after checking it against EXPECTED
# ("SHA256  NAME"), which is kept beside it as NAME.sha256.
transfer() { # quoted remote path, name, expected
  local remote=$1 name=$2 expected=$3 got t0 bytes incoming
  # Named for this process: a deploy and the daily agent may pull at once.
  incoming="$local_dir/$name.zst.incoming.$$"
  t0=$(date +%s)
  # zstd shrinks a 1.4 GB backup about twelvefold, in a few seconds of server CPU.
  # The server keeps all but its newest backup compressed, as NAME.zst: sent as it is.
  "${ssh_argv[@]}" "if sudo test ! -e $remote && sudo test -f $remote.zst; then sudo cat -- $remote.zst; else sudo zstd -q -3 -T0 -c -- $remote; fi" > "$incoming" ||
    { rm -f "$incoming"; fail "cannot transfer $name"; }
  got=$(zstd -dqc "$incoming" | shasum -a 256 | cut -d' ' -f1)
  [ "$got" = "${expected%% *}" ] || { rm -f "$incoming"; fail "$name does not match the server checksum"; }
  printf '%s\n' "$expected" > "$local_dir/$name.sha256"
  mv "$incoming" "$local_dir/$name.zst"
  bytes=$(stat -f %z "$local_dir/$name.zst")
  printf 'copied %s (%s MB compressed, sha256 %s, %ss) to %s\n' "$name" "$((bytes / 1000000))" "${got:0:12}" "$(( $(date +%s) - t0 ))" "$local_dir" >&2
}

# Copies the newest (or named) server backup, unless it is already here.
fetch() {
  local name expected
  name=${1:-$("${ssh_argv[@]}" "sudo ls -1 $server_dir" | sed 's/\.zst$//' | grep -E "$pattern" | sort | tail -1 || true)}
  [[ "$name" =~ $pattern ]] || fail "no server backup named '${name}'"
  if [ -f "$local_dir/$name.zst" ]; then echo "already copied: $name" >&2; return 0; fi
  expected=$("${ssh_argv[@]}" "sudo cat $server_dir/$name.sha256") || fail "cannot read $name.sha256 on the server"
  [ "${expected##* }" = "$name" ] || fail "unexpected $name.sha256 on the server"
  transfer "$server_dir/$name" "$name" "$expected"; copied=$name
}

# Expired holds go first: a held copy the rotation does not keep goes with its
# hold, as does a held copy of any other server file. Then, newest first, the
# rotation keeps the newest $keep backups and the newest one of each of the
# $days UTC days before the newest one's; held ones also stay. Never the
# scratch files of an interrupted pull.
rotate() {
  local today h until name newest first last="" n=0 day
  today=$(date -u +%F)
  for h in "$local_dir"/*.hold; do
    [ -e "$h" ] || continue
    read -r until _ < "$h" || true
    [[ "$until" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] || { echo "kept $(basename "$h"): it names no date" >&2; continue; }
    [[ "$until" < "$today" ]] || continue
    name=$(basename "${h%.hold}"); rm -f "$h"; echo "hold on $name ended ($until)" >&2
    [[ "$name" =~ $pattern ]] || { rm -f "$local_dir/$name.zst" "$local_dir/$name.sha256"; echo "removed held copy $name" >&2; }
  done
  newest=$(ls -1 "$local_dir" | grep -E "${pattern%$}\.zst$" | sort -r | head -1 || true)
  [ -n "$newest" ] || return 0
  first=$(date -u -j -v-"${days}"d -f %F "${newest:0:10}" +%F)
  ls -1 "$local_dir" | grep -E "${pattern%$}\.zst$" | sort -r | while read -r old; do
    n=$((n + 1)) day=${old:0:10}
    if [ "$n" -le "$keep" ]; then last=$day; continue; fi
    if [ "$day" != "$last" ] && [[ ! "$day" < "$first" ]] && [[ "$day" < "${newest:0:10}" ]]; then last=$day; continue; fi
    [ -f "$local_dir/${old%.zst}.hold" ] && continue
    rm -f "$local_dir/$old" "$local_dir/${old%.zst}.sha256"; echo "removed old copy ${old%.zst}" >&2
  done
  for old in "$local_dir"/*.incoming*; do
    [ -e "$old" ] && ! kill -0 "${old##*.}" 2>/dev/null && rm -f "$old"
  done
  return 0
}

# A hold is one line, "UNTIL PURPOSE"; holding again replaces it.
hold() { # name, until, purpose
  local name=$1 until=$2 purpose=$3
  printf '%s %s\n' "$until" "$purpose" > "$local_dir/$name.hold"
  echo "holding $name until $until: $purpose" >&2
}
holdable() { # until, purpose
  [[ "$1" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] && [ "$(date -u -j -f %F "$1" +%F 2>/dev/null)" = "$1" ] || fail "UNTIL must be a date, YYYY-MM-DD"
  [[ ! "$1" < "$(date -u +%F)" ]] || fail "$1 has passed"
  [ -n "$2" ] && [[ "$2" != *$'\n'* ]] || fail "PURPOSE must be one non-empty line"
}

# An explicit release must match its cached package; never fall back when it
# is unavailable. Without it, retain the manual/scheduled selection heuristic
# (which cannot establish a historical copy's producing release).
check() {
  local file=${1:-} code node got commit=${2:-} selected=${3:-false}
  [ -n "$file" ] || file="$local_dir/$(ls -1 "$local_dir" | grep -E "${pattern%$}\.zst$" | sort | tail -1 || true)"
  [ -f "$file" ] || fail "no local copy to check"
  code="$(cd "$(dirname "$0")/.." && pwd)"
  node=$(setting local.node)
  if [ "$selected" = true ]; then
    [[ "$commit" =~ ^[0-9a-f]{40}$ ]] || fail "unverified: --release requires the full pre-update commit; inspect the deploy's server-update-INSTANCE.json preUpdateRelease and the prior reader package (docs/deploy.md#off-server-copies)"
    code="$lrel/$commit/next"
    [ -d "$code/node_modules" ] || fail "unverified: missing cached release/dependencies at $code; stage that exact commit with pinned dependencies, then retry check FILE --release $commit (docs/deploy.md#off-server-copies)"
    "$node" --no-warnings --input-type=module - "$(cd "$(dirname "$0")/.." && pwd)/src/release.ts" "$code/RELEASE" "$commit" <<'EOF' || fail "unverified: cached RELEASE at $code does not match $commit; stage the exact prior package, then retry check FILE --release $commit"
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const [modulePath,file,commit]=process.argv.slice(2);
const {parseRelease}=await import(pathToFileURL(modulePath).href);
try { if(parseRelease(readFileSync(file,'utf8'))?.commit!==commit)process.exitCode=1; }
catch { process.exitCode=1; }
EOF
  elif [ ! -d "$code/node_modules" ]; then
    # This instance's last deploy; lines from before instance settings have no instance.
    commit=$(/usr/bin/python3 -c 'import json,sys
lines=[json.loads(l) for l in open(sys.argv[1]) if l.strip()]
print([l for l in lines if l.get("instance",sys.argv[2])==sys.argv[2]][-1]["commit"])' "$(dirname "$lrel")/deploy-log.jsonl" "$instance" 2>/dev/null) ||
      fail "no deployed release recorded for $instance; run npm ci in $code"
    code="$lrel/$commit/next"
  fi
  grep -q "command==='check'" "$code/src/backup.ts" || fail "unverified: $code has no supported backup checker; obtain the matching release checker before relying on this copy"
  tmp=$(mktemp -d "${TMPDIR%/}/memoir-restore.XXXXXX")
  trap 'rm -rf "$tmp"' EXIT
  zstd -dq -o "$tmp/instance.sqlite" "$file"
  got=$(shasum -a 256 "$tmp/instance.sqlite" | cut -d' ' -f1)
  [ "$got" = "$(cut -d' ' -f1 "${file%.zst}.sha256")" ] || fail "$(basename "$file") does not match its checksum"
  (cd "$code" && "$node" --no-warnings src/backup.ts check "$tmp/instance.sqlite") || fail "$(basename "$file") failed the restore check"
  echo "restored $(basename "${file%.zst}") to a scratch copy: checksum, schema, integrity and foreign keys ok; scratch copy removed" >&2
}

copied=""
case "${1:-}" in
  pull) fetch "${2:-}"; rotate ;;
  scheduled) echo "$(date -u +%FT%TZ) scheduled copy of $instance" >&2; fetch; rotate; [ -z "$copied" ] || check ;;
  check)
    if [ "$#" -le 2 ]; then check "${2:-}"
    elif [ "$#" -eq 4 ] && [ "$3" = --release ]; then check "$2" "$4" true
    else fail "usage: memoir-backup.sh [--instance NAME] check [FILE] [--release COMMIT]"; fi ;;
  list) ls -lh "$local_dir"; for h in "$local_dir"/*.hold; do [ -e "$h" ] && printf 'held: %s until %s\n' "$(basename "${h%.hold}")" "$(cat "$h")"; done; true ;;
  hold)
    [ "$#" -eq 4 ] || fail "usage: memoir-backup.sh hold NAME UNTIL PURPOSE"
    holdable "$3" "$4"
    if [ ! -f "$local_dir/$2.zst" ]; then [[ "$2" =~ $pattern ]] || fail "no copy named $2 here"; fetch "$2"; fi
    hold "$2" "$3" "$4" ;;
  fetch-hold)
    [ "$#" -eq 5 ] || fail "usage: memoir-backup.sh fetch-hold REMOTE_PATH NAME UNTIL PURPOSE"
    remote=$(quote "$2") name=$3
    [[ "$name" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]] && ! [[ "$name" =~ $pattern ]] || fail "NAME must be a plain file name other than a routine backup's"
    [ ! -e "$local_dir/$name.zst" ] || fail "a copy named $name is already here"
    holdable "$4" "$5"
    # A database's write-ahead log holds commits its main file may lack.
    "${ssh_argv[@]}" "sudo test ! -s $(quote "$2-wal")" || fail "$2-wal is not empty: the copy would miss its last commits"
    expected=$("${ssh_argv[@]}" "sudo sha256sum -- $remote") || fail "cannot read $2 on the server"
    transfer "$remote" "$name" "${expected%% *}  $name"
    hold "$name" "$4" "$5" ;;
  *) fail "$usage" ;;
esac
