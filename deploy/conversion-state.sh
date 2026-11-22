#!/bin/bash
# What an update killed during the storage conversion left in INSTANCE
# (docs/local-update.md#storage-version-3-the-content-store), for the deploy:
#   none                no conversion was interrupted
#   version-2-in-place  killed before the swap: instance.sqlite is still version 2
#   converted-in-place  killed after it: instance.sqlite is the converted file
# Usage: conversion-state.sh INSTANCE
set -euo pipefail
db=$1/instance.sqlite kept=$1/instance.sqlite.version-2
if [ ! -e "$kept" ]; then echo none
elif [ "$db" -ef "$kept" ]; then echo version-2-in-place
else echo converted-in-place
fi
