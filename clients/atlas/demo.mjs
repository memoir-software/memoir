const demoForeign = {
  p_partner_roadmap: {
    id: "p_partner_roadmap",
    name: "partner-roadmap",
    title: "Partner roadmap",
    memoir: { id: "fictional-partner", name: "Harbor Labs (fictional)" },
  },
};
const demoSources = {
  s_plan: { id: "s_plan", title: "Strategy offsite notes", captured: "2026-09-14T09:00:00.000Z" },
  s_review: { id: "s_review", title: "Spring review summary", captured: "2026-05-02T16:30:00.000Z" },
  s_slides: { id: "s_slides", title: "Offsite slide deck link", captured: "2026-09-15T08:10:00.000Z" },
};

/** Entirely fictional, local demo data. Never shares a cache with live content. */
export function createDemo(shape = "company") {
  const pages = new Map();
  let serial = 0;
  function add(title, parent = null, body) {
    const page = {
      id: `${shape === "editor" ? "e" : "p"}${serial++}`,
      name: title.toLowerCase().replaceAll(" ", "-"),
      title,
      parent,
      revision: 1,
      updated: "2026-10-01T12:00:00.000Z",
      childCount: 0,
      descendantCount: 0,
    };
    pages.set(page.id, {
      ...page,
      body:
        body ||
        (shape !== "life"
          ? `Fictional working notes for **${title}**.\n\n## Findings\n\nRecord what was observed, how the team interpreted it, and what remains uncertain.`
          : `A place for the stories, discoveries, and small details that make **${title.toLowerCase()}** part of this life.\n\n## What I want to remember\n\nThe people who were there. How it felt at the time. What became clearer later.\n\n> Some things become meaningful because we take the time to notice them.`),
    });
    return page.id;
  }
  const company = shape !== "life";
  const root = add(
    shape === "editor" ? "Editor’s memoir" : company ? "Northstar Studio" : "Alex",
    null,
    company
      ? "Northstar Studio is a fictional design and engineering company. This memoir records its decisions, research, methods and working practices.\n\nBegin with [[Company strategy]], [[Product research]] or [[Engineering]]."
      : "This is a life made of people, places, and small discoveries. These pages hold what matters, and make room for what comes next.\n\n## The shape of a life\n\nStart anywhere. Follow what catches your eye.",
  );
  const defs = [
    [
      "People & belonging",
      ["Family", "Sunday lunches", "Family stories"],
      ["Friendships", "Old friends", "New circles"],
      ["Love", "Small rituals", "Life together"],
    ],
    [
      "Work & purpose",
      ["Craft", "Good questions", "Making things"],
      ["Projects", "The studio", "A new chapter"],
      ["Principles", "Meaningful work", "Ways of working"],
    ],
    [
      "Places & journeys",
      ["Near home", "Favorite places", "Neighborhood walks"],
      ["Elsewhere", "Japan", "The coast"],
      ["Ways to travel", "Slow journeys", "Travel rituals"],
    ],
    [
      "Ideas & curiosity",
      ["Learning", "Books that stay", "Questions to keep"],
      ["Creative life", "Photography", "Writing"],
      ["Big ideas", "Time & attention", "A good life"],
    ],
    [
      "Everyday life",
      ["Home", "The kitchen", "Our garden"],
      ["Wellbeing", "Rest", "Movement"],
      ["Rituals", "Morning light", "Seasonal traditions"],
    ],
    [
      "Chapters & milestones",
      ["Beginnings", "First apartment", "A new city"],
      ["Turning points", "Starting again", "Taking a chance"],
      ["What stays", "Lessons learned", "Things to remember"],
    ],
  ];
  if (shape === "company") {
    const sections = [
      "Company strategy",
      "Product research",
      "Engineering",
      "Design",
      "Customer insights",
      "Sales",
      "Marketing",
      "Brand guidelines",
      "Operations",
      "Finance",
      "People & culture",
      "Recruiting",
      "Onboarding",
      "Partnerships",
      "Security",
      "Legal",
      "Data & analytics",
      "Quality assurance",
      "Customer support",
      "Delivery",
      "Internal tools",
      "Knowledge practices",
      "Accessibility",
      "Internationalization",
      "Company history",
    ];
    for (const title of sections) {
      const id = add(
        title,
        root,
        `**${title}** records the team's methods, decisions and what it learned. This is fictional demo content.\n\n## Working knowledge\n\n- Keep decisions with their reasons.\n- Distinguish observations from assumptions.\n- Revisit methods when evidence changes.\n\nRelated: [[Company strategy]] and [[Engineering]].`,
      );
      for (const suffix of ["Principles", "Decisions", "Research"]) {
        const child = add(
          `${title} — ${suffix.toLowerCase()}`,
          id,
          `# ${suffix}\n\nFictional notes for **${title.toLowerCase()}**.\n\n| Topic | Observation |\n| --- | --- |\n| Documentation | Short examples help new colleagues. |\n| Review | Record the evidence behind a change. |\n\nSee [[${title}]].`,
        );
        if (suffix === "Research")
          add(
            `${title} — onboarding study`,
            child,
            "A fictional study comparing two onboarding guides.\n\n## Findings\n\nParticipants found worked examples easier to follow than lists of rules. This small study is exploratory.\n\nSee [[Onboarding]].",
          );
      }
    }
    // Stored shapes seen in real pages: ID-spelled links, a connected-memoir
    // link, repeated and adjacent citations, and a marker right after a URL.
    const strategy = [...pages.values()].find((p) => p.title === "Company strategy"),
      engineering = [...pages.values()].find((p) => p.title === "Engineering");
    strategy.body = `Northstar's strategy pairs careful research with small, reversible bets.[^plan] It was revisited after the spring review.[^plan][^review]\n\n## Inputs\n\n- Delivery capacity comes from [[${engineering.id}]].[^plan]\n- The partner roadmap lives in [[p_partner_roadmap]].[^review]\n- Workshop slides: https://example.com/northstar/offsite.[^slides]\n\nAn older link to [[p_retired_note]] no longer resolves.\n\n[^plan]: s_plan\n[^review]: s_review\n[^slides]: s_slides\n`;
  } else if (shape === "editor") {
    pages.get(root).body = "Working notes for the editor of Northstar Studio. Start with [[Editorial decisions]].";
    const decisions = add("Editorial decisions", root, "Keep the reason for each enduring editorial choice with the page it governs.");
    add("Naming research pages", decisions, "Use the customer’s question in the title when it helps a reader choose between studies.");
    add("Recent observations", root, "Readers often arrive through Product research. Check whether its child-page names explain which study answers their question.");
  } else if (shape === "wide") {
    for (let i = 0; i < 1000; i++) {
      const n = add(`Team ${String(i + 1).padStart(4, "0")}`, root);
      for (let j = 0; j < 4; j++) add(`Research note ${i + 1}.${j + 1}`, n);
    }
  } else if (shape === "deep") {
    let p = root;
    for (let i = 0; i < 150; i++)
      p = add(
        `Topic ${i + 1} — design and engineering research with a deliberately long title`,
        p,
      );
  } else if (shape !== "empty") {
    for (const [bi, def] of defs.entries()) {
      const branch = add(def[0], root);
      for (const [gi, group] of def.slice(1).entries()) {
        const parent = add(group[0], branch);
        for (const [li, title] of group.slice(1).entries()) {
          const leaf = add(title, parent);
          for (let k = 0; k < 3 + ((bi * 7 + gi * 3 + li) % 7); k++) {
            const child = add(
              [
                "The beginning",
                "People who shaped it",
                "What I learned",
                "A moment to keep",
                "Small details",
                "What changed",
                "Looking back",
                "A favorite memory",
                "Why it matters",
              ][k],
              leaf,
            );
            if (k % 3 === 0) add("The story behind it", child);
          }
        }
      }
    }
  }
  const specials = {
    "Sunday lunches":
      "The table was rarely set for the same number twice. Someone always brought a friend, and there was always room.\n\n## The ritual\n\n**Cooking together** mattered more than getting the recipe right. Music in the kitchen, bread torn by hand, lunch drifting into the afternoon.\n\n> What I want to remember is how ordinary it felt to be that happy.\n\nThese afternoons belong beside [[Small rituals]] and [[The kitchen]].",
    "People & belonging":
      "A life takes its shape from the people in it. Family, friendships, and the little rituals that keep us close.\n\n## The things that matter\n\n**Belonging** is made in ordinary moments: a long conversation, an open door, a meal that lasts all afternoon.\n\nThe stories here return often to [[Family]], [[Friendships]], and [[Small rituals]].",
    Family:
      "Family is the thread that runs through the changing places and seasons of this life.\n\n## What holds us together\n\n- Unhurried meals and familiar stories\n- Showing up for the small things\n- Traditions that make a place feel like home\n\nSome of the clearest memories begin with [[Sunday lunches]].",
    "The kitchen":
      "The most lived-in room in the house. A place for experiments, conversation, and recipes with penciled-in changes.\n\n## A few constants\n\n- Coffee before the rest of the house wakes\n- Something seasonal on the counter\n- Enough food for one more person\n\nEspecially on [[Sunday lunches]].",
    Japan:
      "An autumn journey shaped by quiet streets, early trains, and the pleasure of getting a little lost.\n\n## What stayed with me\n\nThe attention given to ordinary things: a garden path, a bowl of soup, the way a room opens toward the light.\n\n> Travel changes what I notice when I come home.\n\nPart of a growing love for [[Slow journeys]].",
  };
  const children = new Map();
  for (const p of pages.values()) {
    if (specials[p.title]) p.body = specials[p.title];
    const cs = children.get(p.parent) || [];
    cs.push(p.id);
    children.set(p.parent, cs);
  }
  const count = (id) => {
    const p = pages.get(id),
      cs = children.get(id) || [];
    p.childCount = cs.length;
    p.descendantCount = cs.reduce((n, c) => n + 1 + count(c), 0);
    return p.descendantCount;
  };
  count(root);
  const node = (id, reference = root) => {
    const { body, ...rest } = pages.get(id);
    // Synthetic overlapping readership, explicitly labelled as fictional.
    const reach = id === reference ? 1 : ((Number(id.slice(1)) * 37 + Number(reference.slice(1)) * 13) % 101) / 100;
    return { ...rest, readership: { contexts: Math.round(100 * reach), score: 80 * reach,
      sharedContexts: Math.round(100 * reach), sharedScore: 80 * reach, reach } };
  };
  const path = (id) => {
    const a = [];
    id = pages.get(id).parent;
    while (id) {
      a.unshift(node(id));
      id = pages.get(id).parent;
    }
    return a;
  };
  const meta = {
    contentRevision: 1,
    memoir: {
      id: shape === "editor" ? "fictional-editor" : company ? "fictional-northstar" : "fictional-alex",
      name: shape === "editor" ? "Editor’s memoir" : company ? "Northstar Studio" : "Alex’s memoir",
      index: root,
    },
  };
  return {
    pages,
    call(command, args = {}) {
      if (command === "structure") {
        const id = args.root || root, reference = args.reference || id;
        if (!pages.has(id))
          return { error: "unavailable", message: "This page is unavailable." };
        const depth = args.depth ?? 2,
          limit = args.limit ?? 120,
          queue = [{ ...node(id, reference), depth: 0 }],
          list = [];
        for (let i = 0; i < queue.length; i++) {
          const n = queue[i];
          list.push(n);
          if (n.depth < depth)
            for (const c of children.get(n.id) || [])
              queue.push({ ...node(c, reference), depth: n.depth + 1 });
        }
        const offset = Number(args.cursor || 0),
          next = offset + limit < list.length ? String(offset + limit) : null;
        return {
          format: "memoir-structure-1",
          ...meta,
          root: node(id, reference),
          readActivity: {
            metric: 'external_ai_contexts', reference, referenceScore: 80, timestamp: 'context_started',
            decay: { kind: 'exponential', halfLifeDays: 30 }, asOf: '2026-10-21T12:00:00.000Z',
            available: true, history: 'retained_local_page_credits', undatedContexts: 0,
            coverageSince: '2026-10-01T00:00:00Z', includesRequiredPreparation: true,
            humanPageViewsRecorded: false, fictional: true,
          },
          breadcrumbs: path(id),
          breadcrumbsTruncated: false,
          nodes: list.slice(offset, offset + limit),
          truncated: {
            nodeBudget: next !== null,
            depth: list.some((p) => p.depth === depth && p.childCount > 0),
          },
          next,
        };
      }
      if (command === "page_view") {
        const p = pages.get(args.page);
        if (!p)
          return { error: "unavailable", message: "This page is unavailable." };
        const markdown = `# ${p.title}\n\n${p.body}\n`,
          links = [];
        for (const m of markdown.matchAll(/\[\[([^\]]+)\]\]/g)) {
          const target = [...pages.values()].find(
            (p) => p.title === m[1] || p.id === m[1],
          );
          links.push({
            start: m.index,
            end: m.index + m[0].length,
            text: m[1],
            target: target
              ? { id: target.id, name: target.name, title: target.title }
              : (demoForeign[m[1]] ?? null),
            door: false,
          });
        }
        const citations = [
          ...markdown.matchAll(/^\[\^([^\]]+)\]:[ \t]+(s_[a-zA-Z0-9_-]+)/gm),
        ].map((m) => ({ label: m[1], source: demoSources[m[2]] ?? null }));
        return {
          format: "memoir-page-view-1",
          ...meta,
          page: node(p.id),
          markdown,
          breadcrumbs: path(p.id),
          breadcrumbsTruncated: false,
          links,
          citations,
        };
      }
      return {
        error: "unknown_command",
        message: "This command is unavailable.",
      };
    },
  };
}
