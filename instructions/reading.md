---
name: reading
title: Read prepared memory
requires: ["purpose"]
views:
  - readers: [external]
    replace: "Missing or changed preparation is listed without bodies; read those pages individually, then request the target again."
    with: "Asking for a page costs nothing when its preparation is missing: `read` then lists the missing pages without bodies, with each page's size and the total still to deliver, and `find` shows the same total for each match. Look at that total before you commit to a page. Then read those pages individually and request the target again: one page at a time is the default, because after each page you can reconsider what to open next. Once you have seen the total and want the page whatever its parents say, `read_with_preparation({memoir,page})` delivers its unread required pages in order, then the page, in one result."
---
# Read prepared memory

Read the index of the memoir you use, then follow useful links. Each ordinary page has one parent except the index; the path from index to page supplies context. Preparation includes canonical ancestors, fixed system dependencies and explicit task obligations. Additional `requires` references on editable pages are advisory: choose useful context without traversing it automatically. Cyclic, missing or unavailable recommendations do not withhold this page. Outside startup, choose one page per read. Missing or changed preparation is listed without bodies; read those pages individually, then request the target again. Receive the whole result before relying on it; if your host puts it in a file, open the whole file. Previews, summaries and a sender's reading trail give clues, not reading credit. Open a linked target before acting on its contents.

`read({memoir,page,document:"editorial-rules",revision?})` optionally inspects that page’s current rules or one retained rule revision. It supplies no page or edit credit and is never required for ordinary reading.

Search when navigation has not located the subject; a failed search does not prove absence. On a canonical path in ordinary memory, a higher statement governs conflicting lower detail within its stated scope. Position does not prove truth; independently read pages gain no precedence from delivery order.

Missing required preparation blocks dependent work, even during diagnosis; an unavailable optional link does not block its page. Follow the returned recovery step. Fresh contexts need fresh reading. For uncertain effects or interrupted work, see → [[sys_recovery-help]].
