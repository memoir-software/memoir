#!/bin/bash
# The developer feedback command (memoir-feedback.sh beside this script) bound
# to one release, on stdout:
#   render-feedback.sh NODE FEEDBACK DATABASE
# server-deploy.sh installs it as /usr/local/bin/memoir-feedback for every
# release (docs/hosted-trial-operator.md). FEEDBACK is resolved first: through a
# symlinked directory the inspector's entry-point check fails and prints nothing.
set -euo pipefail
node=$1 database=$3
feedback="$(cd "$(dirname "$2")" && pwd -P)/$(basename "$2")"
safe='^/[A-Za-z0-9._/+@ -]+$'
for path in "$node" "$feedback" "$database"; do
  [[ $path =~ $safe ]] || { echo "the feedback command cannot fix this path: $path" >&2; exit 1; }
done
[ -x "$node" ] && [ -f "$feedback" ] || { echo "missing $node or $feedback" >&2; exit 1; }
sed -e "s|@TRUSTED_NODE@|$node|" -e "s|@TRUSTED_FEEDBACK@|$feedback|" -e "s|@DATABASE@|$database|" \
  "$(dirname "$0")/memoir-feedback.sh"
