---
name: recovery-help
title: Preserve effects after interruption
requires: ["purpose"]
---
# Preserve effects after interruption

A lost acknowledgment can hide a successful effect. Before retrying, inspect what was retained. In the same outside context, check `unsent` for a missing contribution or source. Check `sent` for a missing send or possible idle send. Internal workers check their task. Preserve uncertainty when tools cannot establish it. Time passing, a funding pause or a model stop does not complete work.

Outside contexts recover a lost page, a restart or lost context through → [[sys_recovery]].

Internal workers keep their recorded context and follow the exposed recovery path. A serious engine fault or unrecoverable required context requires immediate alarm and owner-controlled investigation. Stop dependent work, preserve known effects and records, and call `session_alarm({reason})`. If it fails, stop dependent work and preserve the failed call in the task record; do not claim notification or stopping succeeded. Do not silently replace the failed worker or clear protections.

Expected permission refusals, missing preparation and stale reviews are ordinary checks. Follow their legitimate next step; never bypass required preparation diagnostically. Resource-only pauses retain the same work for resumption. A deliberate intact-context handoff is normal continuation, not recovery of lost context.
