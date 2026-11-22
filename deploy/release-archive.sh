#!/bin/bash
# The release tree of one commit as a tar on stdout, for memoir-deploy.sh:
#   release-archive.sh REPO COMMIT STAMP
# Every release keeps its package in next/, with next/RELEASE holding STAMP:
# the systemd units, server-deploy.sh and the prune scripts use that path.
# A commit from before D-561 has the package in next/ already, so a rollback
# archives that directory. A later commit has it at the repository root; it is
# archived under next/ without what the release does not use: the workspace,
# the Manual, the decision log, the top-level guides and GitHub templates.
set -euo pipefail
repo=$1 commit=$2 stamp=$3
if git -C "$repo" cat-file -e "$commit:next/package.json" 2>/dev/null; then
  exec git -C "$repo" archive --format=tar --add-virtual-file="next/RELEASE:$stamp" "$commit" next
fi
git -C "$repo" cat-file -e "$commit:package.json" 2>/dev/null || { echo "$commit has no Memoir package" >&2; exit 1; }
exec git -C "$repo" archive --format=tar --prefix=next/ --add-virtual-file="next/RELEASE:$stamp" "$commit" -- . \
  ':(exclude)workspace' ':(exclude)manual' ':(exclude)DECISIONS.md' ':(exclude)AGENTS.md' ':(exclude)CONTRIBUTING.md' ':(exclude)README.md' ':(exclude).gitignore' ':(exclude).github'
