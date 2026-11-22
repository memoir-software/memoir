# Sourced by prune-releases.sh and references.sh. named TEXT PATH succeeds
# when TEXT names PATH or anything under it: PATH followed by a slash, or
# ending a word ("WorkingDirectory=/x/r", "<string>/x/r</string>", a
# process's directory).
named() { case $1 in *"$2/"*|*"$2"[[:space:]\"\'\;\<\>,:\)\]\}]*|*"$2") return 0;; esac; return 1; }
