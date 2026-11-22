#!/bin/bash
# Take this Mac's deploy lock, for memoir-deploy.sh (#167):
#   deploy-lock.sh LOCK PID DESCRIPTION
# LOCK is a symbolic link whose target names its holder ("PID DESCRIPTION"),
# created atomically (macOS has no flock). A held lock refuses; a lock whose
# holder is no longer a running memoir-deploy.sh (it crashed or was killed) is
# taken over. The holder removes LOCK when it exits.
set -euo pipefail
lock=$1 pid=$2 what=$3
mkdir -p "$(dirname "$lock")"
for _ in 1 2 3; do
  ln -s "$pid $what" "$lock" 2>/dev/null && exit 0
  holder=$(readlink "$lock") || continue
  case $(ps -p "${holder%% *}" -o command= 2>/dev/null) in
    *memoir-deploy.sh*)
      printf 'deploy refused: another deploy is running on this Mac (pid %s).\n' "$holder" >&2
      printf 'Wait for it to finish. If it hung, end it (kill %s); its lock is then released or taken over.\n' "${holder%% *}" >&2
      exit 1;;
  esac
  rm -f "$lock"
done
printf 'deploy refused: cannot take the lock %s\n' "$lock" >&2; exit 1
