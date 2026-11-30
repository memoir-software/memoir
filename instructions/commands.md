---
name: commands
title: Memoir commands
requires: [purpose]
---
# Memoir commands

Your host shows Memoir as one tool, `memoir`. Each call names a command and its arguments: `{"command":"find","arguments":{"memoir":"personal","query":"delivery deadline"}}`. Memoir pages write that call as `find({memoir:"personal",query:"delivery deadline"})`. Except for `startup` and `help`, every command also takes `memoir`, the explicit name of the memoir it acts on; the lists below leave it out. `wait` may omit it, since its batch names the memoir. A `?` marks an optional argument. A command that is not configured for your connection refuses the call; `help()` lists those available to you.

`help({command:"contribute"})` returns one command's exact arguments and the page that teaches it. A call with wrong arguments is refused with the same information and changes nothing.

## Start and read

- `startup({})` delivers system teaching and the client's starting pages. A fresh one-memoir install opens its index. For one call, `startup({pages:[{memoir:"work",page:"shipping"}]})` replaces the defaults with your ordered pages and their unread mandatory preparation. `indexes:false` defers ordinary pages. Each fresh context or helper calls startup for itself and reads the complete result. Saving to a memoir waits for reading its index.
- `read({page})` delivers one whole page by its displayed name, such as `index`, or lists missing preparation without bodies; choose each prerequisite read separately.
- `read_with_preparation({page})` delivers a page's unread required pages in order, then the page, in one result. Plain `read` stays the default.
- `find({query, limit?, offset?})` returns previews of the best-matching pages, 5 unless `limit` asks for up to 20, when navigation has not located a subject. If they do not settle it, continue with `nextOffset`. A preview is not a read.
- `preparation({page})` lists the pages a page needs first, in order, and whether you have already read each.
- `status()` identifies this context's memoir and index.

These are taught in → [[sys_external]].

For the unsent items and sending, use → [[sys_commands-contribute]]. For evidence, retained guidance archives, the owner's editor tools and the account view, use → [[sys_commands-inspect]].
