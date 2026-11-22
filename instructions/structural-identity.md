---
name: structural-identity
title: Rename or retire a page
requires: [reorganization-work]
readers: [editor]
---
# Rename or retire a page

Pages keep their identity through a rename or move: links follow them.

`page_rename({page,title})` requires reading/protecting the target. A refusal naming incoming pages requires reading/protecting them before retrying. The result lists updated link drafts. Check their surrounding prose: a spelling update cannot repair an inaccurate opener. Bound links keep their target when another page reuses its old name; one to a retired page reads `[[name (retired)]]`: link `[[name]]` for the live page so named, or remove it. Mechanical link spelling changes do not force otherwise unchanged referring pages to be reread; a changed title does.

`page_retire` marks a read/protected published page for retirement; the index cannot retire. Preserve useful knowledge in reachable current memory, including appropriate history; old revisions alone are insufficient. If its body has a draft, preserve useful additions elsewhere and revert that draft first. The retirement result lists incoming references and children, but does not move children or fix links. Protect and repair affected local canonical links, doors and recommendations, and read resulting canonical preparation. Publication refuses broken local connections.

`draft_revert` cancels the retirement; `reorganization_abandon` cancels the whole stage. Published retirement retains identity/history and creates no redirect. Another memoir’s door or recommendation can become unavailable without blocking its containing page; your powers remain local. Independent review reads the old retired page and checks its surviving useful meaning before publication.
