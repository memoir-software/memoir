#!/bin/bash
# Deploy one Memoir server/tools commit to every configured server instance.
# Personal menu installation is managed separately. Usage, from any checkout of the repository:
#   deploy/memoir-deploy.sh [--instance NAME [--mcp-client]] [COMMIT]   (default: origin/main, every instance)
# Site settings live in the private file named by MEMOIR_DEPLOY_CONFIG
# (default ~/Library/Application Support/Memoir/deploy.json); see docs/deploy.md.
# The release is built, checked and tagged once; then each instance, in
# configuration order, gets its server half, its backup copy with restore
# check and its account verification. The first failure stops the deploy,
# which then says which release each instance runs. Once every instance runs
# the release, a configured Memoir MCP client follows it if its code changed;
# an --instance run leaves the MCP client alone unless --mcp-client asks for it.
set -euo pipefail
config=${MEMOIR_DEPLOY_CONFIG:-"$HOME/Library/Application Support/Memoir/deploy.json"}
repo=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
t0=$(date +%s)
step() { printf '[%3ss] %s\n' "$(( $(date +%s) - t0 ))" "$*" >&2; }
fail() { printf 'deploy failed: %s\n' "$*" >&2; exit 1; }
usage="usage: memoir-deploy.sh [--instance NAME [--mcp-client]] [COMMIT]"
only=() with_mcp_client=false
while [ "$#" -gt 0 ]; do case $1 in
  --instance) [ "$#" -ge 2 ] && [ ${#only[@]} -eq 0 ] || fail "$usage"; only=("$2"); shift 2;;
  --mcp-client) with_mcp_client=true; shift;;
  *) break;; esac; done
[ "$#" -le 1 ] || fail "$usage"
[ ${#only[@]} -gt 0 ] || ! $with_mcp_client || fail "--mcp-client goes with --instance: a deploy of every instance includes the MCP client; $usage"
[ -f "$config" ] || fail "missing $config"
. "$(dirname "$0")/instances.sh"
# Refuse before fetch, staging, pruning or service changes until the operator
# explicitly completes the separately reviewed personal-menu migration.
[ -z "$(setting local.menuApp)" ] || fail "personal menu migration required: install its separate source, then remove local.menuApp from deploy configuration; see docs/hosted-menu.md"
[ -z "$(setting local.codexSource)" ] || fail "external integration migration required: preserve and migrate hook consumers outside core releases, then remove local.codexSource; see docs/repository-scope.md"
# Every instance's settings are checked before anything changes.
deployable || exit 1
names=(); list=$(instance_names ${only[@]+"${only[@]}"}) || exit 1
while IFS= read -r n; do names+=("$n"); done <<<"$list"
node=$(setting local.node)
lrel=$(setting local.releases); ldeps="$(dirname "$lrel")/deps"
ssh_argv=(); while IFS= read -r a; do ssh_argv+=("$a"); done < <(ssh_command)
# The MCP client (docs/deploy.md#the-memoir-mcp-client) follows a deploy of
# every instance, or of one with --mcp-client.
mcp_client=$(setting mcpClient.unit)
[ -z "$mcp_client" ] || [ ${#only[@]} -eq 0 ] || $with_mcp_client || mcp_client_skipped=true
[ -n "$mcp_client" ] || ! $with_mcp_client || fail "--mcp-client: the deploy configuration has no \"mcpClient\""
# fd 8 feeds the server lock's holder (below): no ssh session keeps it open.
remote() { "${ssh_argv[@]}" "$@" 8>&-; }
# Single-quotes one word for the remote shell: a server path may hold spaces (#371).
quote() { local s=$1 q="'\\''"; printf "'%s' " "${s//\'/$q}"; }

git -C "$repo" fetch -q --tags origin
commit=$(git -C "$repo" rev-parse --verify "${1:-origin/main}^{commit}")
short=${commit:0:7}
# Readable version (docs/deploy.md): the commit's v* tag, or the next one in
# VERSION_SERIES. RELEASE holds "VERSION COMMIT"; commits from before
# versions get the bare commit their own code reads, and report no version.
# Every release keeps its package in next/ (release-archive.sh), whichever
# layout the commit has (D-561).
version=$("$(dirname "$0")/release-version.sh" "$repo" "$commit") || fail "cannot choose a version"
if git -C "$repo" cat-file -e "$commit:VERSION_SERIES" 2>/dev/null || git -C "$repo" cat-file -e "$commit:next/VERSION_SERIES" 2>/dev/null; then stamp="$version $commit" shown=$version
else stamp=$commit shown=""; fi
label=${version:-$short}
# A server half from before instance settings (a rollback past them) binds the
# feedback command to whatever it updates, names the backup timer after the
# reader at 09:00 and has scripts that read only "server": only the one
# instance of a configuration without "instances" can go back to it.
# grep reads to the end: grep -q would exit at the match, and under pipefail the
# writer's SIGPIPE (any script larger than the pipe buffer) reads as "no match".
if ! { git -C "$repo" show "$commit:deploy/server-deploy.sh" 2>/dev/null || git -C "$repo" show "$commit:next/deploy/server-deploy.sh" 2>/dev/null; } | grep BACKUP_UNIT >/dev/null; then
  [ -z "$(setting instances)" ] || fail "$short predates per-instance deploy settings; deploy it only with a configuration without \"instances\" (docs/deploy.md#configuration)"
  name=${names[0]}
  [ "$(instance_setting "$name" feedback)" = true ] && [ "$(instance_setting "$name" backupAt)" = 09:00 ] &&
    [ "$(instance_setting "$name" backupUnit)" = "$(instance_setting "$name" reader | sed 's/\.service$//')-backup" ] ||
    fail "$short predates per-instance deploy settings: its server half would bind the feedback command to $name and rename its backup timer"
fi
# One deploy at a time (#167). This Mac's lock covers the local release, tag
# and app steps; the server's lock below covers staging and every server half
# from any machine. Both refuse, naming the holder; the server's outlives this
# script only while a server step it started still runs.
deploy_lock="$(dirname "$lrel")/deploy.lock"
"$(dirname "$0")/deploy-lock.sh" "$deploy_lock" $$ "$label ($short) since $(date -u +%FT%TZ)" || exit 1
trap 'rm -f "$deploy_lock"' EXIT; trap 'exit 130' INT TERM HUP
# This Mac stays awake until the deploy ends (2026-10-28: idle sleep during a
# server half cut its connection, and the deploy waited forever).
if command -v caffeinate >/dev/null; then caffeinate -i -s -w $$ </dev/null >/dev/null 2>&1 & fi
step "deploying $label ($short, $(git -C "$repo" log -1 --format=%s "$commit")) to ${names[*]}"

# 1. Local release: exact commit tree plus RELEASE, shared pinned dependencies.
dir="$lrel/$commit"
if [ ! -f "$dir/.verified" ] || [ "$(cat "$dir/next/RELEASE" 2>/dev/null)" != "$stamp" ]; then
  rm -rf "$dir.incoming"; mkdir -p "$dir.incoming" "$ldeps"
  # tar can finish before the producer writes its final archive padding.
  # Drain that finite tail without interpreting it or losing either failure.
  "$(dirname "$0")/release-archive.sh" "$repo" "$commit" "$stamp" | (
    extract_status=0 drain_status=0
    tar -x -C "$dir.incoming" || extract_status=$?
    cat >/dev/null || drain_status=$?
    [ "$extract_status" -eq 0 ] || exit "$extract_status"
    exit "$drain_status"
  )
  lock=$(shasum -a 256 "$dir.incoming/next/package-lock.json" | cut -c1-16)
  if [ ! -d "$ldeps/node-$lock/node_modules" ]; then
    step "installing Node dependencies $lock"
    rm -rf "$ldeps/node-$lock"; mkdir -p "$ldeps/node-$lock"
    cp "$dir.incoming/next/package.json" "$dir.incoming/next/package-lock.json" "$ldeps/node-$lock/"
    (cd "$ldeps/node-$lock" && PATH="$(dirname "$node"):$PATH" npm ci --no-audit --no-fund --loglevel=error >&2)
  fi
  ln -s "$ldeps/node-$lock/node_modules" "$dir.incoming/next/node_modules"
  step "verifying: typecheck and service tests"
  (cd "$dir.incoming/next" && "$node" node_modules/typescript/bin/tsc --noEmit &&
    "$node" --test --test-reporter=dot test/routine-update.test.ts test/account-monitor.test.ts >/dev/null 2>&1) >&2 ||
    fail "verification of $short failed"
  touch "$dir.incoming/.verified"; rm -rf "$dir"; mv "$dir.incoming" "$dir"
fi

# The tag reaches origin only once the release has passed its checks.
if [ -n "$version" ]; then
  "$(dirname "$0")/release-version.sh" "$repo" "$commit" --push "$version" || fail "cannot push tag $version to origin"
fi

# 2. The server lock, held for the whole run by one session (#167): neither
# another deploy nor a scheduled backup starts between two instances. Its
# holder, a cat waiting for this script's end, names this run. Each later
# session (staging, server half, pruning) checks that the lock is still held
# under that name and takes the step lock beside it, which its commands
# inherit. Closing fd 8 (this script ending, however it ends) ends the cat;
# the holder then waits for the step lock before it exits, so a server half
# orphaned by an interrupted run keeps the server lock until it ends too.
run="$$-$(date +%s)-$RANDOM" held="$dir/server-lock.out" fifo="$dir/server-lock.fifo"
check_lock="set -e; lock=\${MEMOIR_SERVER_LOCK:-/run/lock/memoir-deploy.lock}; exec 9>>\"\$lock\" 7>>\"\$lock.step\"
    if ! flock -n 7; then echo \"deploy stopped: a server step of another deploy still runs; sudo fuser -v \$lock.step lists it\" >&2; exit 75; fi
    if flock -n 9 || ! grep -qF \"run $run\" \"\$lock\"; then echo \"deploy stopped: it no longer holds the server lock (\$(cat \"\$lock\"))\" >&2; exit 75; fi"
# The bounded server operation must finish without the SSH transport. Ignore
# hangup and give its child regular files before it can stop a service. Only
# replay the records to SSH after it ends; a broken pipe then cannot abort the
# update or MCP client recovery. The subshell and child inherit the step lock.
# Keep this snippet free of single quotes: it goes inside the remote bash -c.
run_step=$(cat <<'SH'
run_step() (
  records=$(mktemp -d "$1/deploy-step.XXXXXX")
  shift
  printf "server step records: %s\n" "$records" >&2
  trap "" HUP
  status=0
  bash "$@" </dev/null >"$records/result.json" 2>"$records/stderr.log" || status=$?
  printf "%s\n" "$status" >"$records/status"
  cat "$records/stderr.log" >&2
  cat "$records/result.json"
  exit "$status"
)
SH
)
rm -f "$fifo" "$held"; mkfifo "$fifo"
remote "sudo bash -c 'lock=\${MEMOIR_SERVER_LOCK:-/run/lock/memoir-deploy.lock}; exec 9>>\"\$lock\"
    if ! flock -n 9; then echo \"deploy refused: another deploy or a scheduled backup is running on the server (\$(cat \"\$lock\")). A deploy releases the lock once it and the server step it started have ended, a backup once it has. sudo fuser -v \$lock.step lists a running server step, sudo fuser -v \$lock the holders; for a deploy that hung, sudo kill its server step, and its holder then releases the lock.\" >&2; exit 75; fi
    holder=\"pid \$\$, $label ($short) by \${SUDO_USER:-root} since \$(date -u +%FT%TZ), run $run\"; echo \"\$holder\" >\"\$lock\"
    echo held; cat >/dev/null; exec 7>>\"\$lock.step\"
    flock -n 7 || { echo \"\$holder; its deploy ended at \$(date -u +%FT%TZ) while its server step still runs, which keeps this lock\" >\"\$lock\"; flock 7; }'" <"$fifo" >"$held" &
holder=$!
exec 8>"$fifo"; rm -f "$fifo"
trap 'exec 8>&-; rm -f "$deploy_lock"' EXIT
for _ in $(seq 600); do grep -qx held "$held" 2>/dev/null && break; kill -0 "$holder" 2>/dev/null || break; sleep 0.1; done
grep -qx held "$held" 2>/dev/null || fail "the server lock was not taken (see messages above)"

# Each instance's reader and the MCP client: whether it is active, and the release it selects.
releases_now() {
  local units="" n i=0; for n in "${names_all[@]}"; do units+=$(quote "$(instance_setting "$n" reader)"); done
  [ -z "$mcp_client" ] || units+=$(quote "$mcp_client")
  remote "sudo bash -c 'for r; do d=\$(systemctl show -p WorkingDirectory --value \"\$r\" 2>/dev/null || true)
      printf \"%s %s\\n\" \"\$(systemctl is-active \"\$r\" 2>/dev/null || true)\" \"\$(head -c 200 \"\$d/RELEASE\" 2>/dev/null | tr -d \"\\n\" || true)\"; done' releases $units" |
    while read -r state release; do
      if [ "$i" -lt ${#names_all[@]} ]; then printf '  %s: %s (reader %s)\n' "${names_all[$i]}" "${release:-unknown}" "$state"
      else printf '  MCP client: %s (%s)\n' "${release:-unknown}" "$state"; fi; i=$((i+1)); done
}
names_all=(); while IFS= read -r n; do names_all+=("$n"); done < <(instance_names)
stop() { # instance, reason
  printf 'deploy failed at %s: %s\nreleases now running:\n' "$1" "$2" >&2
  releases_now >&2 || printf '  (cannot read them from the server)\n' >&2
  exit 1
}

first=true
for name in "${names[@]}"; do
  t1=$(date +%s)
  # 3. Server half (server-deploy.sh): stops this instance's services, backs up,
  # updates, switches and restarts them. Its settings reach the remote script
  # as single-quoted arguments ($1 is server.releases).
  feedback=no-feedback; [ "$(instance_setting "$name" feedback)" != true ] || feedback=feedback
  server_args=$(for key in releases runtime instance user reader processor backupUnit backupAt; do quote "$(instance_setting "$name" "$key")"; done; quote "$feedback")
  update="$dir/server-update-$name.json"
  step "$name: staging, stopping, backing up, updating, restarting"
  # The first session stages the release; the others find it staged. tar stops at
  # the end-of-archive marker; draining the rest keeps git archive from a SIGPIPE
  # that pipefail would report as a failed step.
  if $first; then archive=("$(dirname "$0")/release-archive.sh" "$repo" "$commit" "$stamp"); else archive=(cat /dev/null); fi
  status=0
  "${archive[@]}" | remote "sudo bash -c '$check_lock
    $run_step
    d=\$1/$commit
    if [ \"\$(cat \"\$d/next/RELEASE\" 2>/dev/null)\" = \"$stamp\" ]; then cat >/dev/null; else
      rm -rf \"\$d.incoming\"; mkdir -p \"\$d.incoming\"
      extract_status=0 drain_status=0
      tar -x --no-same-owner -C \"\$d.incoming\" || extract_status=\$?
      cat >/dev/null || drain_status=\$?
      [ \"\$extract_status\" -eq 0 ] || exit \"\$extract_status\"
      [ \"\$drain_status\" -eq 0 ] || exit \"\$drain_status\"
      chmod -R go-w \"\$d.incoming\"; rm -rf \"\$d\"; mv \"\$d.incoming\" \"\$d\"; fi
    run_step \"\$d\" \"\$d/next/deploy/server-deploy.sh\" $commit \"\$@\"' memoir-deploy $server_args" > "$update" || status=$?
  first=false
  # Exit 2: the update refused, or stopped during a storage conversion; the messages above say which.
  # Exit 255: ssh lost the connection, and the server half may have run on.
  [ "$status" -ne 255 ] || stop "$name" "the connection to the server failed or was lost (ssh status 255), so its server half may have finished or may still run; deploy again once the server lock is free (--instance $name repeats only this instance)"
  [ "$status" -eq 0 ] || stop "$name" "server step failed with status $status (see messages above)"
  /usr/bin/python3 - "$update" >&2 <<'EOF'
import json,sys
r=json.load(open(sys.argv[1]))
print(f"  backup {r['backup']['file']} ({r['backup']['bytes']/1e6:.0f} MB, sha256 {r['backup']['sha256'][:12]})")
print(f"  teaching pages changed {len(r['changedPages'])}; "
      f"tasks failed {r['failedTasks']}; "
      f"update ms {r.get('timings')}")
EOF
  # Off-server copy of that backup on this Mac (memoir-backup.sh), then its
  # restore drill: the server's byte copy is not otherwise read through SQLite.
  # The services are already back, so a failure warns instead of failing the deploy.
  step "$name: copying the new backup to this Mac"
  backup=$(/usr/bin/python3 -c 'import json,os,sys; print(os.path.basename(json.load(open(sys.argv[1]))["backup"]["file"]))' "$update")
  if "$(dirname "$0")/memoir-backup.sh" --instance "$name" pull "$backup"; then
    # This exact pre-update copy belongs to the instance's prior reader release,
    # even if another workstation deployed it or a newer local copy exists.
    prior=$(/usr/bin/python3 -c 'import json,sys; r=json.load(open(sys.argv[1])).get("preUpdateRelease"); r=r if isinstance(r,dict) else {}; print(r.get("commit") if isinstance(r.get("commit"),str) else ""); error=r.get("error"); print("Prior reader release unavailable: "+str(error),file=sys.stderr) if error else None' "$update")
    "$(dirname "$0")/memoir-backup.sh" --instance "$name" check "$(instance_setting "$name" backups)/$backup.zst" --release "$prior" ||
      printf 'WARNING: the copy of %s is unverified (restore check above); inspect %s preUpdateRelease and stage its exact prior package before retrying memoir-backup.sh --instance %s check FILE --release COMMIT; see docs/deploy.md#off-server-copies\n' "$backup" "$update" "$name" >&2
  else printf 'WARNING: no off-server copy of %s; retry with deploy/memoir-backup.sh --instance %s pull %s\n' "$backup" "$name" "$backup" >&2; fi

  # 4. Refresh this instance's off-server backup schedule; external integrations are separate.
  # Daily off-server copy (#276): a launchd agent of its own runs this release's
  # memoir-backup.sh scheduled at noon, or at the next wake after it, so the
  # server's nightly backup reaches this Mac between deploys. A release from
  # before instance settings reads "server" alone and takes no --instance.
  label_agent=$(instance_setting "$name" agent)
  agent="$HOME/Library/LaunchAgents/$label_agent.plist" log="$(dirname "$lrel")/backup-copies.log"
  [ "$label_agent" = memoir.backup ] || log="$(dirname "$lrel")/backup-copies-$name.log"
  which=(--instance "$name"); grep -q -- '--instance' "$dir/next/deploy/memoir-backup.sh" || which=()
  mkdir -p "$(dirname "$agent")"
  /usr/bin/python3 - "$agent" "$label_agent" "$dir/next/deploy/memoir-backup.sh" "$config" "$log" "$(dirname "$(command -v zstd)"):/usr/bin:/bin:/usr/sbin:/sbin" ${which[@]+"${which[@]}"} <<'EOF'
import plistlib,sys
agent,label,script,config,log,path,*which=sys.argv[1:]
with open(agent,'wb') as f: plistlib.dump({'Label':label,'ProgramArguments':['/bin/bash',script,*which,'scheduled'],
  'StartCalendarInterval':{'Hour':12,'Minute':0},'ProcessType':'Background','StandardOutPath':log,'StandardErrorPath':log,
  'EnvironmentVariables':{'PATH':path,'MEMOIR_DEPLOY_CONFIG':config}},f)
EOF
  launchctl bootout "gui/$(id -u)/$label_agent" 2>/dev/null || true
  launchctl bootstrap "gui/$(id -u)" "$agent" ||
    printf 'WARNING: the daily backup copy of %s is not scheduled on this Mac; retry with launchctl bootstrap gui/%s %s\n' "$name" "$(id -u)" "$agent" >&2

  # 5. Verify each of the instance's own accounts (verify.accounts) over a
  # temporary forward to its reader's port (verify.port). The server half
  # reports the ports this instance's reader listens on: a verify.port naming
  # another instance's reader, whose accounts may accept the same tokens,
  # would otherwise pass without reaching this one. A server half from before
  # instance settings reports none.
  port=$(instance_setting "$name" port)
  ports=$(/usr/bin/python3 -c 'import json,sys; p=json.load(open(sys.argv[1])).get("readerPorts"); print("unreported" if p is None else " ".join(map(str,p)))' "$update")
  if [ "$ports" = unreported ]; then printf '  this release does not report its reader port; verify.port %s is unchecked\n' "$port" >&2
  elif [[ " $ports " != *" $port "* ]]; then stop "$name" "its reader listens on ${ports:-no port}, not verify.port $port"; fi
  step "$name: verifying accounts report $label ($short)"
  "$node" "$(dirname "$0")/verify-accounts.ts" "$(instance_setting "$name" verify)" "$commit" "$shown" ||
    stop "$name" "account verification failed"
  printf '{"instance":"%s","version":"%s","commit":"%s","at":"%s","seconds":%s}\n' "$name" "$label" "$commit" "$(date -u +%FT%TZ)" "$(( $(date +%s) - t1 ))" >> "$(dirname "$lrel")/deploy-log.jsonl"
  step "$name: deployed $label ($short) to reader and processor"
done

# 6. The MCP client, once every selected instance runs the release
# (mcp-client-deploy.sh): restarted on the release only if its code changed.
# A release from before MCP client deploys leaves it alone.
mcp_client_previous=""
if [ -n "$mcp_client" ] && [ -z "${mcp_client_skipped-}" ]; then
  if ! { git -C "$repo" cat-file -e "$commit:deploy/mcp-client-deploy.sh" 2>/dev/null; }; then
    printf '  MCP client left as it is: %s predates MCP client deploys\n' "$short" >&2
  else
    step "MCP client: comparing its code with $label ($short)"
    status=0
    remote "sudo bash -c '$check_lock
      $run_step
      run_step \"\$1/$commit\" \"\$1/$commit/next/deploy/mcp-client-deploy.sh\" $commit \"\$@\"' memoir-deploy $(for v in "$(setting server.releases)" "$(setting server.runtime)" "$mcp_client" "$(setting mcpClient.port)"; do quote "$v"; done)" </dev/null > "$dir/mcp-client-update.json" || status=$?
    [ "$status" -eq 0 ] || stop "MCP client" "MCP client step failed with status $status (see messages above)"
    mcp_client_previous=$(/usr/bin/python3 -c 'import json,sys; r=json.load(open(sys.argv[1])); print(r["previous"] if isinstance(r.get("previous"),str) else "")' "$dir/mcp-client-update.json")
  fi
elif [ -n "$mcp_client" ]; then printf '  MCP client left as it is: --instance without --mcp-client\n' >&2; fi

# 7. Once every selected instance runs the release: keep recent rollback
# releases, the current one and anything a unit, process, LaunchAgent or the
# feedback command names (prune-releases.sh), on this Mac and on the server.
# On the server, the release each instance ran before this deploy stays too,
# so it can be rolled back to (docs/deploy.md#backups-and-rollback).
"$(dirname "$0")/prune-releases.sh" "$lrel" "$dir"
previous=""; [ -z "$mcp_client_previous" ] || previous+="$(quote "$mcp_client_previous") "
for name in "${names[@]}"; do
  previous+="$(quote "$(/usr/bin/python3 -c 'import json,sys; r=json.load(open(sys.argv[1])).get("preUpdateRelease"); d=r.get("workingDirectory") if isinstance(r,dict) else None; print(d if isinstance(d,str) else "")' "$dir/server-update-$name.json")") "
done
remote "sudo bash -c '$check_lock
    keep=\$(mktemp); printf \"%s\\n\" \"\${@:2}\" >\"\$keep\"; status=0
    bash \"\$1/$commit/next/deploy/prune-releases.sh\" --server \"\$1\" \"\$1/$commit\" /usr/local/bin/memoir-feedback \"\$keep\" || status=\$?
    rm -f \"\$keep\"; exit \$status' memoir-deploy $(quote "$(setting server.releases)") $previous" ||
  printf 'WARNING: the server kept its older releases (pruning failed above)\n' >&2
step "deployed $label ($short) to ${names[*]} in $(( $(date +%s) - t0 ))s; releases now running:"
releases_now >&2 || printf '  (cannot read them from the server)\n' >&2
