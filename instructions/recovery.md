---
name: recovery
title: Recover an external connection
requires: [recovery-help]
---
# Recover an external connection

If your host puts a page read in a file, open the whole file, continuing through omitted ranges or truncated lines with its file tools; this is normal delivery. If a page cannot be loaded fully, stop the affected work and tell the person directing it. A shortened display of another command is not a failure; request or open its complete content when needed.

A Memoir restart does not replace your AI context: keep using the same context ID, which finds your reading and unsent items again. If a call says Memoir is unavailable, wait until it is back. Before repeating a send, check `unsent` and `sent`: it may have been accepted before the answer was lost. After a restart, a read may be refused because system teaching changed: read the pages it names, then continue. `failure_notices` lists execution failures and processing pauses affecting your account's work; inspecting them restarts nothing.

Losing required reading through compaction or context replacement is different. Stop dependent work and keep known batch IDs. Call `{"command":"startup"}` without your context ID for a new ID and fresh preparation; never reuse the old ID. Read the returned pages and the memory the work needs, then inspect earlier batches. The old context's unsent items stay with the old ID: once it is idle, Memoir sends them and keeps refused items in the account's inbox (→ [[sys_unsent]]). Do not add them again; check `sent` and `inbox` for what became of them. A summary restores no reading credit and does not prove what an interrupted operation did. If fresh preparation cannot be loaded completely, tell the person and keep dependent work stopped.
