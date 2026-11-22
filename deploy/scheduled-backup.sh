#!/bin/bash
# Scheduled backup of the running instance (docs/deploy.md#scheduled-backups),
# run as root by the daily timer server-deploy.sh installs:
#   scheduled-backup.sh RUNTIME INSTANCE SERVICE_USER
# It copies the database only if it changed since the newest backup, then
# compresses history that became rarely read (content-packs.ts). It holds
# the server deploy lock, which every instance on the server shares. Another
# instance's backup holding it is waited for; a deploy holding it is not,
# since this release may be one it is replacing: this run is skipped, and a
# deploy started meanwhile is refused, naming this backup.
set -euo pipefail
runtime=$1 instance=$2 user=$3 lock=${MEMOIR_SERVER_LOCK:-/run/lock/memoir-deploy.lock}
exec 9>>"$lock"
if ! flock -n 9; then
  holder=$(cat "$lock")
  case $holder in
    *"scheduled backup"*) flock -w 1800 9 || { echo "skipped: the scheduled backup holding the server lock did not end within 30 minutes ($(cat "$lock"))"; exit 0; } ;;
    *) echo "skipped: a deploy holds the server lock ($holder); it backs up each instance it updates, and the next scheduled run backs up this one"; exit 0 ;;
  esac
fi
# A deploy's server step still running keeps the step lock even if the
# deploy's holder of the server lock was killed (memoir-deploy.sh).
exec 7>>"$lock.step"
flock -n 7 || { echo "skipped: a deploy's server step still runs (sudo fuser -v $lock.step lists it)"; exit 0; }
exec 7>&-
echo "pid $$, scheduled backup of $instance since $(date -u +%FT%TZ)" >"$lock"
cd "$(dirname "$0")/.."
runuser -u "$user" -- "$runtime" --no-warnings src/local-update.ts backup "$instance"
# Then compress history that became rarely read since the last day
# (src/content-packs.ts): nothing when no task crossed its 14 days.
exec runuser -u "$user" -- "$runtime" --no-warnings src/local-update.ts pack "$instance"
