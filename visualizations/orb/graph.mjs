// Seb Boyer’s original Orb graph projection and fictional demo.
// Older snapshots may keep the Markdown title at the beginning of the body.
function pageText(page) {
  const heading = /^# ([^\n]+)\r?\n/.exec(page.body);
  const body = heading?.[1].trim() === page.title ? page.body.slice(heading[0].length).trimStart() : page.body;
  return {body, narrative: body.trim().split(/\n\s*\n/, 1)[0]};
}

// A sample is confined to one signed-in account. Older servers return the
// membership of a subtree without order. Keep those pages as one visual step.
export async function sessionSamples(readSample) {
  const samples = [], seen = new Set();
  for (let attempt = 0; attempt < 6; attempt++) {
    let sample;
    try { sample = await readSample(); } catch { break; }
    if (sample?.format !== 'memoir-reading-sample-1' || sample.scope !== 'mine' || !Array.isArray(sample.nodes)) break;
    const pages = sample.nodes.filter(page => page.delivered);
    if (!pages.length) break;
    const ordered = pages.every(page => Number.isInteger(page.firstVisit));
    if (ordered) pages.sort((a, b) => a.firstVisit - b.firstVisit);
    const ids = pages.map(page => page.id);
    const identity = JSON.stringify([ordered, ordered ? ids : [...ids].sort()]);
    if (!seen.has(identity)) samples.push({ordered, pages: ids});
    seen.add(identity);
  }
  return samples;
}

const safeName = (name) => name.replace(/[\/\\:#^|\[\]]/g, '-').replace(/^\.+/, '_').slice(0, 180) || 'untitled';

function orbGraph(result, vault, reads) {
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
      ...pageText(p),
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
    const sessions = sections.slice(0, 3).map(([title]) => {
      const branch = pages.find(p => p.title === title);
      return {ordered: true, pages: [index, branch.id, ...pages.filter(p => p.parent === branch.id).map(p => p.id)]};
    });
    return {sessions, result: {format: 'memoir-current-pages-1', memoir: {name: memoirName, index}, contentRevision: 1, pages}, reads};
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
