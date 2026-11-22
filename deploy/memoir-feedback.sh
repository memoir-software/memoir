#!/bin/sh
# Template of the developer feedback command. Each deploy renders it for its
# release (render-feedback.sh) and installs it root-owned as
# /usr/local/bin/memoir-feedback. Invoke through sudo -u memoir, never by granting
# a generic service-account shell or caller-selected script/database path.
set -eu
if [ "$#" -gt 2 ]; then echo 'Usage: memoir-feedback [AFTER_0_TO_999999999999999] [LIMIT_1_TO_100]' >&2; exit 2; fi
after=${1-0}
limit=${2-50}
case "$after" in ''|*[!0-9]*) echo 'Invalid cursor' >&2; exit 2;; esac
case "$limit" in ''|*[!0-9]*) echo 'Invalid limit' >&2; exit 2;; esac
if [ "${#after}" -gt 15 ] || [ "${#limit}" -gt 3 ] || [ "$limit" -lt 1 ] || [ "$limit" -gt 100 ]; then
  echo 'Cursor or limit outside allowed range' >&2; exit 2
fi
cd /
exec /usr/bin/env -i PATH=/usr/bin:/bin HOME=/var/lib/memoir LANG=C.UTF-8 \
  '@TRUSTED_NODE@' --no-warnings '@TRUSTED_FEEDBACK@' '@DATABASE@' "$after" "$limit"
