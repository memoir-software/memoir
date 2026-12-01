#!/bin/bash
# Readable version of one commit, for memoir-deploy.sh:
#   release-version.sh REPO COMMIT                 print its version
#   release-version.sh REPO COMMIT --push VERSION  tag COMMIT as VERSION if needed, push the tag to origin
# A commit with a v* tag keeps it. Otherwise it gets v<series>.<N>: the series
# is the commit's VERSION_SERIES (next/VERSION_SERIES in an older commit) and N is one more than the highest patch
# already tagged in that series, or 0. An untagged commit without
# VERSION_SERIES predates versions and prints nothing.
set -euo pipefail
repo=$1 commit=$2
if [ "${3:-}" = --push ]; then
  version=$4
  if [ "$(git -C "$repo" rev-parse -q --verify "refs/tags/$version^{commit}" || true)" != "$(git -C "$repo" rev-parse "$commit^{commit}")" ]; then
    git -C "$repo" tag -a "$version" -m "Memoir $version" "$commit"
  fi
  git -C "$repo" push -q origin "refs/tags/$version"
  exit
fi
existing=$(git -C "$repo" tag --points-at "$commit" -l 'v*' | grep -E '^v[0-9]+(\.[0-9]+)*$' | sort -V | tail -1 || true)
if [ -n "$existing" ]; then echo "$existing"; exit; fi
file=VERSION_SERIES
git -C "$repo" cat-file -e "$commit:$file" 2>/dev/null || file=next/VERSION_SERIES
git -C "$repo" cat-file -e "$commit:$file" 2>/dev/null || exit 0
series=$(git -C "$repo" show "$commit:$file" | tr -d '[:space:]')
[[ $series =~ ^[0-9]+\.[0-9]+$ ]] || { echo "$file must hold MAJOR.MINOR, not '$series'" >&2; exit 1; }
last=$(git -C "$repo" tag -l "v$series.*" | sed -nE "s/^v${series/./\\.}\.([0-9]+)$/\1/p" | sort -n | tail -1)
echo "v$series.$(( ${last:--1} + 1 ))"
