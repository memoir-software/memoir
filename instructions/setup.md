---
name: setup
title: Set up Memoir
requires: []
readers: [owner]
---
# Set up Memoir

This page is for the AI (Claude Code, Codex or similar) helping a person set up their own Memoir. Before Memoir is connected, read it as `instructions/setup.md` in a Memoir checkout. It covers only the minimum; everything else waits until the memoir runs, when the owner's AI suggests next steps one at a time from → [[sys_onboarding]]. If someone else runs the server for the person, follow `docs/start-here.md` instead.

Work with the person one step at a time, in plain words; skip questions you can answer and say what you assumed. Secrets stay on this computer: never ask for a key or password in chat, print or commit one. Keep the memoir's private folders out of synced storage and Git. Ask before spending money or reading a private source. If an earlier Memoir is installed, stop and ask. When something fails, read its receipt or status before retrying with the identical request and operation key; never delete a folder to start over.

1. **Purpose.** Ask what the memoir is for, which AI apps will use it and what it must never keep. Done: one sentence the person agrees with.
2. **Install.** Check the prerequisites in `docs/install.md`: macOS or Linux with systemd, Node 24.x from 24.4, Git, Python 3, the GitHub CLI and an eligible ChatGPT subscription or OpenAI API key. Install the stable release (`docs/release-install.md`) and create the memoir and its client in one new private folder (`docs/install.md` steps 1 and 2). Done: the reader reports the release and commit.
3. **Connect one AI host and make startup automatic.** Look for an existing `memoir` entry in the host's configuration first. Register a stdio MCP server named `memoir` (`docs/unit-setup.md`, create and connect). Memoir only helps when the AI calls its startup before anything else; a session that starts without it works without memory. So strongly recommend one sentence in the instruction file every session reads (the user `CLAUDE.md` for Claude Code, `AGENTS.md` for Codex, custom instructions elsewhere), and add it with the person's approval: “Whatever the request, first call the memoir tool's startup command and follow what it returns.” The exception is a memoir meant for only some work, such as a company memoir: its sentence names that work (“Before any work for <company>, call…”), or sits in a skill for that work. Done: a new chat that is told nothing about Memoir calls startup first and reads the index.
4. **Provider and budget.** Explain that filing sends what Memoir's scribes and editor need to the provider and spends dollars from one budget; when it runs out, filing pauses and reading continues. Only with the person's explicit yes to provider, models and amount, follow `PROCESSING.md` and `docs/install.md` step 3. On a Mac, finish with the Mac installer (`docs/release-install.md`), which adds background services, Atlas, Orb and a daily backup; elsewhere, `docs/systemd-service.md`. Done: both services report ready and processing is on.
5. **First save, read back.** Save the sentence from step 1 with its source: the person's own statement today. Wait for the scribe's reply. Done: a fresh chat reads it back with its source; a receipt alone is not done.

Keep a private installation note: paths, release, what changed in host configuration and how to stop and remove it, with no secrets. Then tell the person setup is complete, and that their AI will suggest what to do next, one step at a time, until they say they no longer need it.
