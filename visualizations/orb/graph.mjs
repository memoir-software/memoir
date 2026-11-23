// Seb Boyer’s original Orb graph projection and fictional demo.
// Characters Obsidian cannot use in a file name, for the optional "Open in Obsidian" link.
const safeName = (name) => name.replace(/[\/\\:#^|\[\]]/g, '-').replace(/^\.+/, '_').slice(0, 180) || 'untitled';

const plain = (body, titleOf) => body
  .replace(/```[\s\S]*?```/g, ' ')
  .replace(/^\[\^[^\]]+\]:.*$/gm, '')
  .replace(/\[\^[^\]]+\]/g, '')
  .replace(/\[\[([^\]|\n]+)\|([^\]\n]+)\]\]/g, '$2')
  .replace(/\[\[([^\]\n]+)\]\]/g, (_, t) => titleOf(t))
  .replace(/\[([^\]\n]+)\]\([^)\n]+\)/g, '$1')
  .replace(/^#+\s.*$/gm, '')
  .replace(/[*_`]/g, '');

// The card's reading text: from the first real paragraph on, several paragraphs (list items
// kept as their own lines, tables dropped) up to about 1,800 characters, cut at a word.
const EXCERPT = 1800;
function excerpt(body, titleOf) {
  const paragraphs = plain(body, titleOf).split(/\n\s*\n|\n(?=\s*[-*] )/)
    .map((p) => p.replace(/^\s*[-*]\s+/, '· ').replace(/\s+/g, ' ').trim())
    .filter((p) => p && !/^[|>]/.test(p));
  const first = Math.max(0, paragraphs.findIndex((p) => p.length > 60 && !p.startsWith('·')));
  const out = [];
  let size = 0;
  for (const p of paragraphs.slice(first)) {
    if (size + p.length <= EXCERPT) { out.push(p); size += p.length; continue; }
    const room = EXCERPT - size;
    if (room > 200 || !out.length) {
      const cut = p.slice(0, Math.max(room, 400));
      out.push(`${cut.slice(0, Math.max(cut.lastIndexOf(' '), cut.length - 80))}…`);
    } else out[out.length - 1] += ' …';
    break;
  }
  return out.join('\n\n');
}

function orbGraph(result, vault, reads) {
  const byId = new Map(result.pages.map((p) => [p.id, p]));
  const byName = new Map(result.pages.map((p) => [p.name, p]));
  const titleOf = (target) => {
    const name = target.includes(':') ? target.slice(target.indexOf(':') + 1) : target;
    return (byId.get(target) ?? byName.get(name))?.title ?? name;
  };
  return {
    name: result.memoir.name, index: result.memoir.index, vault: vault ?? null,
    contentRevision: result.contentRevision,
    reads: reads && {asOf: reads.activity.asOf, since: reads.activity.earliestIncludedContext,
      halfLifeDays: reads.activity.decay?.halfLifeDays ?? 30},
    pages: result.pages.map((p) => ({
      ...(reads?.pages.has(p.id) && {rc: reads.pages.get(p.id).contexts,
        rs: Math.round(reads.pages.get(p.id).score * 1000) / 1000}),
      // nm: the page name an AI reads it by, so Orb live can light the pages a run receives.
      id: p.id, t: p.title, nm: p.name, f: safeName(p.name), p: p.parent ?? null, u: p.updated,
      len: p.body.length,
      src: new Set(p.body.match(/^\[\^[^\]]+\]:/gm) ?? []).size,
      l: (p.links ?? []).map((l) => [l.target, l.door ? 1 : 0]),
      r: p.requires ?? [],
      x: excerpt(p.body, titleOf),
    })),
    // Cross-memoir links written as [[personal:name]] / [[shared:name]].
    named: [...new Set(result.pages.flatMap((p) => [...p.body.matchAll(/\[\[(personal|shared):([^\]|\n]+)/g)]
      .map((m) => JSON.stringify([p.id, m[1], m[2]]))))].map((s) => JSON.parse(s)),
  };
}

// Links from a page in one memoir to a page in the other, by page id or by prefixed name.
function crossLinks(raw, memoirs) {
  const cross = [];
  const owner = new Map(Object.entries(raw).flatMap(([c, r]) => r.pages.map((p) => [p.id, c])));
  for (const [c, r] of Object.entries(raw)) {
    for (const p of r.pages) for (const l of p.links ?? []) {
      const other = owner.get(l.target);
      if (other && other !== c) cross.push({from: [c, p.id], to: [other, l.target]});
    }
  }
  for (const [c, m] of Object.entries(memoirs)) {
    for (const [from, other, name] of m.named) {
      const target = raw[other]?.pages.find((p) => p.name === name);
      if (other !== c && target) cross.push({from: [c, from], to: [other, target.id]});
    }
    delete m.named;
  }
  return cross;
}

// ---------- fictional demo ----------

// Two entirely fictional memoirs (a person and a small studio), deterministic, with bodies,
// footnotes, links, one cross-memoir link and readership on the personal one.
function demo() {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const words = 'garden river studio lantern harbor orchard compass atlas ledger meadow archive signal workshop canvas journal field bridge summit'.split(' ');
  const sentence = () => {
    const n = 10 + Math.floor(rnd() * 14);
    const s = Array.from({length: n}, () => pick(words)).join(' ');
    return s[0].toUpperCase() + s.slice(1) + '.';
  };
  const now = Date.now();
  const build = (memoirName, sections, idPrefix, readsOn) => {
    const pages = [];
    const add = (title, parent, depth) => {
      const id = `${idPrefix}${pages.length}`;
      const name = title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const paragraphs = Array.from({length: 1 + Math.floor(rnd() * 5)}, () => Array.from({length: 2 + Math.floor(rnd() * 4)}, sentence).join(' '));
      const notes = Math.floor(rnd() * 4);
      const body = `# ${title}\n\n${paragraphs.join('\n\n')}${Array.from({length: notes}, (_, i) => `[^s${i}]`).join('')}\n\n${Array.from({length: notes}, (_, i) => `[^s${i}]: Fictional source ${i + 1}.`).join('\n')}`;
      const age = depth === 0 ? 0 : rnd() ** 2 * 6 * 24 * 3600e3;
      pages.push({id, name, title, parent, updated: new Date(now - age).toISOString(), body, links: [], requires: []});
      return id;
    };
    const index = add(`${memoirName} index`, null, 0);
    for (const [section, topics] of sections) {
      const s = add(section, index, 1);
      for (const topic of topics) {
        const t = add(`${section} — ${topic}`, s, 2);
        const leaves = Math.floor(rnd() * 6);
        for (let i = 0; i < leaves; i++) add(`${topic} — ${pick(words)} ${i + 1}`, t, 3);
      }
    }
    for (const p of pages) if (p.parent && rnd() < 0.25) {
      const other = pick(pages);
      if (other.id !== p.id) p.links.push({target: other.id, door: rnd() < 0.3});
    }
    const reads = !readsOn ? null : {activity: {asOf: new Date(now).toISOString(), earliestIncludedContext: new Date(now - 14 * 24 * 3600e3).toISOString(), decay: {halfLifeDays: 30}},
      pages: new Map(pages.map((p) => { const c = p.parent ? Math.floor(rnd() ** 2 * 40) : 60; return [p.id, {contexts: c, score: c * (0.6 + rnd() * 0.4)}]; }))};
    return {result: {format: 'memoir-current-pages-1', memoir: {name: memoirName, index}, contentRevision: 1, pages}, reads};
  };
  const personal = build('Alex Rivera', [
    ['Garden', ['Watering schedule', 'Seed swaps', 'Compost']],
    ['Running', ['Training plan', 'Races', 'Injuries']],
    ['Home', ['Renovation', 'Insurance', 'Neighbours']],
    ['Reading', ['Novels', 'History', 'Notes']],
    ['Travel', ['Lisbon trip', 'Packing list']],
    ['Working procedures', ['Writing', 'Weekly review', 'Tools']],
  ], 'p_demo_personal_', true);
  const shared = build('Northstar Studio', [
    ['Clients', ['Harbor Books', 'Meadow Foods', 'Summit Bikes', 'Orchard Labs']],
    ['Design system', ['Colour', 'Type', 'Motion', 'Icons']],
    ['Engineering', ['Architecture', 'Releases', 'Incidents', 'Testing']],
    ['Team', ['Hiring', 'Onboarding', 'Rituals']],
    ['Strategy', ['Pricing', 'Competitors', 'Roadmap history']],
    ['Operations', ['Finance', 'Legal', 'Office']],
  ], 'p_demo_shared_', false);
  personal.result.pages[1].body += `\n\nSee also [[shared:${shared.result.pages[1].name}]].`;
  return {personal, shared};
}

export { orbGraph, crossLinks, demo };
