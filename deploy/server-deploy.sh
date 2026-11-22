#!/bin/bash
# Server half of memoir-deploy.sh for one instance, run as root from the staged release:
#   server-deploy.sh COMMIT RELEASES RUNTIME INSTANCE SERVICE_USER READER PROCESSOR [BACKUP_UNIT [BACKUP_AT [FEEDBACK]]]
# Independent updater additionally passes DEPS_ROOT independent BACKUP_COPIES
# and MEMOIR_UPDATE_RECEIPT; publisher callers retain the existing defaults.
# Stops both services, runs the routine update (backup, end stranded work,
# compatible teaching), points both units and the instance's scheduled backup
# (BACKUP_UNIT, default READER-backup without .service, daily at BACKUP_AT
# UTC, default 09:00) at this release and restarts them, then, with FEEDBACK
# "feedback" (the default), binds the developer feedback command to this
# release and instance; "no-feedback" leaves that command alone. It prunes
# nothing: memoir-deploy.sh prunes once every instance is updated.
set -euo pipefail
commit=$1 releases=$2 runtime=$3 instance=$4 user=$5 reader=$6 processor=$7
backup=${8:-${reader%.service}-backup} backup_at=${9:-09:00} feedback_command=${10:-feedback}
deps_root=${11:-$(dirname "$releases")/d459-deps}
mode=${12:-deploy} backup_copies=${13:-}
case $mode in deploy|independent) ;; *) echo "unsupported update mode" >&2; exit 1;; esac
case $feedback_command in feedback|no-feedback) ;; *) echo "FEEDBACK must be feedback or no-feedback, not $feedback_command" >&2; exit 1;; esac
next="$releases/$commit/next"
step() { printf '%s %s\n' "$(date -u +%T)" "$*" >&2; }
# RELEASE is "VERSION COMMIT", or a bare commit from before versions, whose
# processes report its short hash as the version.
read -r first second < "$next/RELEASE" || true
[ "${second:-$first}" = "$commit" ] || { echo "release $next does not match $commit" >&2; exit 1; }
[ -n "$second" ] && version=$first || version=${commit:0:7}

# This updater knows only the old shared-database service profile. Refuse a
# native package before dependency installation, database updates or service changes.
"$runtime" -e 'const fs=require("node:fs");const p=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));if(p.memoirRuntime==="unit"){console.error("Native unit package refused by the legacy server updater; no services or data were changed. Use a separately reviewed native cutover.");process.exit(1);}' "$next/package.json"

# memoir-deploy.sh holds the server deploy lock throughout this script, and
# this script and its commands hold the step lock it waits for (fd 7): the
# service account's commands run under runuser, which keeps that descriptor
# open (sudo closes it), so an update left running after an interrupted
# deploy keeps the lock until it ends. Capture
# the reader's selected package before update changes the database or units.
# local-update.oldRelease identifies teaching, not a Git commit. An unavailable
# identity stays explicit in the receipt so the off-server drill cannot guess.
previous_directory=$(systemctl show -p WorkingDirectory --value "$reader" 2>/dev/null || true)
step "$reader runs ${previous_directory:-no known release} before this update"
pre_update_release=$("$runtime" --no-warnings --input-type=module - "$next/src/release.ts" "$previous_directory" <<'EOF'
import {readFileSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {pathToFileURL} from 'node:url';
const [modulePath,workingDirectory]=process.argv.slice(2);
const {parseRelease}=await import(pathToFileURL(modulePath).href);
let commit=null,error=null;
try {
  if(!isAbsolute(workingDirectory))throw new Error('reader WorkingDirectory is unavailable or not absolute');
  const release=parseRelease(readFileSync(join(workingDirectory,'RELEASE'),'utf8'));
  if(!release)throw new Error('reader RELEASE does not contain a full commit');
  commit=release.commit;
} catch(e) { error=e.message; }
console.log(JSON.stringify({workingDirectory,commit,error}));
EOF
)

# Dependencies are shared by every release with the same lockfile.
lock=$(sha256sum "$next/package-lock.json" | cut -c1-16)
deps="$deps_root/$lock"
if [ ! -d "$deps/node_modules" ]; then
  step "installing dependencies $lock"
  mkdir -p "$deps.incoming"
  seed=""
  for other in "$releases"/*/next; do
    if [ -d "$other/node_modules/" ] && cmp -s "$other/package-lock.json" "$next/package-lock.json"; then seed=$(readlink -f "$other/node_modules"); break; fi
  done
  if [ -n "$seed" ]; then cp -a "$seed" "$deps.incoming/node_modules"
  else cp "$next/package.json" "$next/package-lock.json" "$deps.incoming/"
    (cd "$deps.incoming" && PATH="$(dirname "$runtime"):$PATH" npm ci --omit=dev --no-audit --no-fund >&2)
  fi
  mv "$deps.incoming" "$deps"
fi
[ "$(readlink "$next/node_modules" 2>/dev/null)" = "$deps/node_modules" ] || ln -sfn "$deps/node_modules" "$next/node_modules"

# Stops unconditionally, which also cancels a pending automatic restart, then
# resets a failed state: a unit that hit its start limit (supervise.conf) would
# otherwise refuse the start below.
stop() { # unit, grace seconds
  if ! timeout "$2" systemctl stop "$1"; then
    step "$1 did not stop within $2s; killing it"
    # systemctl kill can fail on auxiliary processes after the main one died
    # (2026-10-23: "Invalid argument"); the unit's state below decides.
    systemctl kill --signal=SIGKILL "$1" || true
    for _ in $(seq 30); do systemctl is-active -q "$1" || break; sleep 1; done
    if systemctl is-active -q "$1"; then echo "$1 is still active after SIGKILL" >&2; return 1; fi
  fi
  systemctl reset-failed "$1" 2>/dev/null || true
}
started() { # unit, journal pattern
  local since; since=$(date -u '+%Y-%m-%d %H:%M:%S')
  systemctl start "$1"
  for _ in $(seq 90); do
    if journalctl -u "$1" --since "$since UTC" -o cat --no-pager | grep -q "$2"; then return 0; fi
    systemctl is-active -q "$1" || break
    sleep 1
  done
  journalctl -u "$1" --since "$since UTC" -o cat --no-pager | tail -20 >&2
  echo "$1 did not report release $version ($commit)" >&2; return 1
}

# Only the deploy selects a release. A drop-in on the backup service or timer
# survives their rewrite below and could keep an older ExecStart or add a
# second daily time; an ExecStart or Environment naming a release directory
# would start that code whatever release.conf selects. Either refuses here,
# and the rewritten units are checked once systemd has read them.
for d in "/etc/systemd/system/$backup.service.d" "/etc/systemd/system/$backup.timer.d"; do
  if compgen -G "$d/*.conf" >/dev/null; then
    echo "$d holds drop-ins, which the deploy does not rewrite: remove them, since it writes this service and timer from backupUnit and backupAt (docs/deploy.md#adopt-an-existing-instance). Nothing was stopped" >&2; exit 1
  fi
done
for unit in "$reader" "$processor"; do
  named=$(systemctl show -p ExecStartPre -p ExecStart -p ExecStartPost -p Environment -p EnvironmentFiles --value "$unit")
  if [[ $named == *"${releases%/}/"* ]]; then
    echo "$unit names a release under ${releases%/}/ in its ExecStart or Environment settings: name files by paths relative to the release (WorkingDirectory) or outside it (docs/deploy.md#adopt-an-existing-instance). Nothing was stopped" >&2; exit 1
  fi
done

# One scheduled backup per instance: another unit already backing up this
# instance (made by hand, or named before backupUnit chose the name) would run
# beside this one on the shared lock with older code.
for f in /etc/systemd/system/*.service; do
  [ -f "$f" ] && [ "$f" != "/etc/systemd/system/$backup.service" ] || continue
  while IFS= read -r line; do
    case $line in *scheduled-backup.sh*" $instance "*|*scheduled-backup.sh*" $instance") ;; *) continue;; esac
    echo "$(basename "$f" .service) already backs up $instance: set this instance's backupUnit to that name to adopt it (docs/deploy.md#adopt-an-existing-instance). Nothing was stopped" >&2; exit 1
  done < "$f"
done

# The scheduled backup and the compression of older backups run under this
# Node and on this host's cores, which can differ from the Mac's that ran the
# release checks (#276: 24.21 refused an option 24.4 accepted; #840: zstd
# worker threads failed on a large backup on fewer cores), and so does the
# daily pass compressing history. Their tests take a few seconds, on
# fictional data, before anything stops.
step "checking the scheduled backup under Node $("$runtime" --version)"
scratch=$(mktemp -d)
if ! (cd "$next" && TMPDIR=$scratch "$runtime" --no-warnings --test --test-reporter=dot \
    --test-name-pattern='a scheduled backup copies' --test-name-pattern="zstd's input buffer" test/routine-update.test.ts >&2); then
  rm -rf "$scratch"; echo "the scheduled backup fails under $runtime; nothing was stopped" >&2; exit 1
fi
# The daily pass after it compresses history with zstd too (src/content-packs.ts).
if ! (cd "$next" && TMPDIR=$scratch "$runtime" --no-warnings --test --test-reporter=dot test/content-packs.test.ts >&2); then
  rm -rf "$scratch"; echo "compressing history fails under $runtime; nothing was stopped" >&2; exit 1
fi
rm -rf "$scratch"

# The processor exits about ten seconds after SIGTERM, cutting off model
# requests still in flight (src/local-processing.ts, stopLimits); 120 s only
# backstops a hang. The reader finishes the calls it has already received.
step "stopping $processor"; stop "$processor" 120
step "stopping $reader"; stop "$reader" 30
step "backup and routine update"
if ! update=$(cd "$next" && runuser -u "$user" -- "$runtime" --no-warnings src/local-update.ts update "$instance"); then
  # A refused storage conversion puts the version 2 file back itself; only an
  # update killed during its conversion leaves the kept version 2 file.
  case $(bash "$next/deploy/conversion-state.sh" "$instance") in
    version-2-in-place) step "update stopped during the storage conversion, before replacing the database: the version 2 file is still in place. Nothing was started; rerun this deploy, which settles it (docs/local-update.md)"; exit 2 ;;
    converted-in-place) step "update stopped during the storage conversion, after replacing the database: the previous release cannot start on it. Nothing was started; rerun this deploy, which puts the version 2 file back or keeps the committed conversion (docs/local-update.md)"; exit 2 ;;
  esac
  step "update refused; restarting the previous release"
  systemctl start "$reader" "$processor"; exit 2
fi

# The independent updater validates the previous loaded package before stopping.
# Check and copy its exact backup with that package, before new services can
# accept writes. A failure after update leaves the database committed and both
# services stopped; never guess that old code can read it or restore it silently.
if [ "$mode" = independent ]; then
  "$runtime" -e 'console.log(JSON.stringify({...JSON.parse(process.argv[1]),preUpdateRelease:JSON.parse(process.argv[2])},null,2))' "$update" "$pre_update_release" > "${MEMOIR_UPDATE_RECEIPT:?independent updater receipt path required}"
  backup_file=$("$runtime" -e 'console.log(JSON.parse(process.argv[1]).backup.file)' "$update")
  (cd "$(dirname "$backup_file")" && sha256sum -c "$(basename "$backup_file").sha256" >&2)
  runuser -u "$user" -- "$runtime" --no-warnings "$previous_directory/src/backup.ts" check "$backup_file" >&2
  copy="$backup_copies/$(basename "$backup_file")"
  [ ! -e "$copy" ] && [ ! -e "$copy.incoming" ] || { echo "backup copy already exists: $copy; inspect it before retrying" >&2; exit 1; }
  cp -- "$backup_file" "$copy.incoming"; chmod 600 "$copy.incoming"
  "$runtime" --no-warnings "$previous_directory/src/backup.ts" check "$copy.incoming" >&2
  [ "$(sha256sum "$copy.incoming" | cut -d' ' -f1)" = "$(sha256sum "$backup_file" | cut -d' ' -f1)" ] || { echo "backup copy checksum mismatch" >&2; exit 1; }
  mv -- "$copy.incoming" "$copy"
  cp -- "$backup_file.sha256" "$copy.sha256"
  printf '%s\n' "$pre_update_release" > "$copy.producer.json"
  chmod 600 "$copy.sha256" "$copy.producer.json"
  if ! "$runtime" -e 'const r=JSON.parse(process.argv[1]);process.exit(r.faultedTasks?.length||r.heldForReview?.length?1:0)' "$update"; then
    printf '%s\n' "$update"
    echo "update committed but requires review; both services remain stopped. Preserve this receipt and backup; do not restart processing or restore automatically" >&2; exit 3
  fi
fi

# Deploy-owned drop-ins: release.conf selects the release and supervise.conf
# restarts a unit that exits on its own (a crash, or the processor's admission
# window ending) and starts both at boot. The processor's held exit status 20
# (src/local-process.ts) is not restarted; at most five starts in ten minutes.
# Older drop-ins keep their other settings; their WorkingDirectory lines
# (earlier hand-made selections) go.
for unit in "$reader" "$processor"; do
  d="/etc/systemd/system/$unit.d"; mkdir -p "$d"
  for f in "$d"/*.conf; do
    [ "$f" = "$d/release.conf" ] || [ "$f" = "$d/supervise.conf" ] || [ ! -e "$f" ] && continue
    sed -i '/^WorkingDirectory=/d' "$f"
    grep -qvE '^[[:space:]]*(\[Service\])?[[:space:]]*$' "$f" || rm "$f"
  done
  printf '[Service]\nWorkingDirectory=%s\n' "$next" > "$d/release.conf"
  if [ "$mode" = deploy ]; then
  { printf '[Unit]\nStartLimitIntervalSec=600\nStartLimitBurst=5\n[Service]\nRestart=always\nRestartSec=10\n'
    if [ "$unit" = "$processor" ]; then printf 'RestartPreventExitStatus=20\n'; fi; } > "$d/supervise.conf"
  fi
done
# The scheduled backup (#276): a daily timer runs this release's
# scheduled-backup.sh, which copies the running database if it changed since
# the newest backup, at low CPU and I/O priority. 09:00 UTC is night in America;
# instances sharing the server keep their times apart (docs/deploy.md#scheduled-backups).
printf '[Unit]\nDescription=Memoir backup of %s if it changed (docs/deploy.md)\n[Service]\nType=oneshot\nTimeoutStartSec=1h\nNice=10\nIOSchedulingClass=idle\nExecStart=/bin/bash %s/deploy/scheduled-backup.sh %s %s %s\n' \
  "$instance" "$next" "$runtime" "$instance" "$user" > "/etc/systemd/system/$backup.service"
printf '[Unit]\nDescription=Daily Memoir backup of %s\n[Timer]\nOnCalendar=*-*-* %s:00 UTC\nPersistent=true\n[Install]\nWantedBy=timers.target\n' \
  "$instance" "$backup_at" > "/etc/systemd/system/$backup.timer"
systemctl daemon-reload
[ "$mode" != deploy ] || systemctl add-wants multi-user.target "$reader" "$processor"
systemctl enable -q --now "$backup.timer"
for unit in "$reader" "$processor"; do
  [ "$(systemctl show -p WorkingDirectory --value "$unit")" = "$next" ] || { echo "$unit does not select $next" >&2; exit 1; }
  [ "$(systemctl show -p Restart --value "$unit")" = always ] || { echo "$unit does not restart: another drop-in overrides supervise.conf" >&2; exit 1; }
done
systemctl is-active -q "$backup.timer" || { echo "$backup.timer is not active" >&2; exit 1; }

step "starting $reader"; started "$reader" "\"release\":\"$commit\",\"version\":\"$version\""
step "starting $processor"; started "$processor" "\"processing\":\"ready\",\"release\":\"$commit\",\"version\":\"$version\""
# The scheduled backup as systemd read it runs this release's script alone, at
# backupAt alone: a drop-in from elsewhere than the directories refused above
# fails the deploy, after the services are back since it concerns only the backup.
execs=$(systemctl show -p ExecStart --value "$backup.service")
[ "$(wc -l <<<"$execs")" -eq 1 ] && [[ $execs == *"argv[]=/bin/bash $next/deploy/scheduled-backup.sh "* ]] ||
  { echo "$backup.service does not run $next/deploy/scheduled-backup.sh alone: a drop-in overrides it ($execs)" >&2; exit 1; }
calendar=$(systemctl show -p TimersCalendar --value "$backup.timer")
[ "$(wc -l <<<"$calendar")" -eq 1 ] && [[ $calendar == *"OnCalendar=*-*-* $backup_at:00 UTC ;"* ]] ||
  { echo "$backup.timer does not run only at $backup_at UTC: a drop-in overrides it ($calendar)" >&2; exit 1; }
# The TCP ports the reader's main process listens on, as a JSON list, for
# memoir-deploy.sh to compare with the instance's verify.port.
listen_ports() { # unit
  local pid; pid=$(systemctl show -p MainPID --value "$1")
  printf '[%s]' "$({ ss -Hltnp || true; } | awk -v p="pid=$pid," 'index($0,p){n=split($4,a,":");print a[n]}' | sort -un | paste -sd, -)"
}
reader_ports=$(listen_ports "$reader")

# The backup above stays raw for a fast rollback; its predecessors are
# compressed now that the services are back, at low priority, outside the
# downtime (docs/deploy.md#backups-and-rollback). A failure keeps them raw.
step "compressing older backups"
(cd "$next" && nice -n 10 ionice -c 3 runuser -u "$user" -- "$runtime" --no-warnings src/local-update.ts compress "$instance" >&2) ||
  step "WARNING: older backups stay uncompressed (above); the deploy is otherwise complete"

# The developer feedback command (docs/hosted-trial-operator.md) runs this
# release's inspector on the one instance configured for it, bound like the
# units above; the sudoers entry naming it stays the operator's. One rename
# replaces the previous command, and the deploy fails unless the installed
# command reports this release. Other instances leave it alone.
feedback=/usr/local/bin/memoir-feedback
if [ "$feedback_command" = feedback ]; then
  step "installing $feedback for this release"
  incoming=$(mktemp "$feedback.XXXXXX")
  if ! "$(dirname "$0")/render-feedback.sh" "$runtime" "$next/src/developer-feedback.ts" "$instance/instance.sqlite" > "$incoming"; then
    rm -f "$incoming"; echo "cannot render $feedback; the previous command is unchanged" >&2; exit 1
  fi
  chown root:root "$incoming"; chmod 755 "$incoming"; mv -f "$incoming" "$feedback"
  reported=$(sudo -u "$user" "$feedback" 0 1 | "$runtime" -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(JSON.parse(s).release)}catch{}})') || true
  [ "$reported" = "$commit" ] || { echo "$feedback reports release ${reported:-none}, not $commit" >&2; exit 1; }
fi

"$runtime" --input-type=module - "$update" "$pre_update_release" "$reader_ports" <<'EOF'
const [update,preUpdateRelease,readerPorts]=process.argv.slice(2).map(JSON.parse);
console.log(JSON.stringify({...update,preUpdateRelease,readerPorts}));
EOF
