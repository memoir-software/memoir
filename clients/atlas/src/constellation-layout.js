// Pure, deterministic rectangle placement. No simulation or work between updates.
// The spatial index keeps collision queries local, including on large canvases.
const GAP = 16, MARGIN = 20, CELL = 160;
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

class Occupancy {
  cells = new Map();
  checks = 0;
  keys(n) {
    const keys = [];
    for (let x = Math.floor((n.x - n.width / 2 - GAP) / CELL);
      x <= Math.floor((n.x + n.width / 2 + GAP) / CELL); x++)
      for (let y = Math.floor((n.y - n.height / 2 - GAP) / CELL);
        y <= Math.floor((n.y + n.height / 2 + GAP) / CELL); y++) keys.push(`${x}:${y}`);
    return keys;
  }
  add(n) {
    for (const key of this.keys(n)) {
      if (!this.cells.has(key)) this.cells.set(key, []);
      this.cells.get(key).push(n);
    }
  }
  free(n) {
    const seen = new Set();
    for (const key of this.keys(n)) for (const p of this.cells.get(key) || []) {
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      this.checks++;
      if (Math.abs(n.x - p.x) < (n.width + p.width) / 2 + GAP &&
        Math.abs(n.y - p.y) < (n.height + p.height) / 2 + GAP) return false;
    }
    return true;
  }
}

/** Nodes are in parent-before-child order, with measured full control rectangles. */
export function layoutConstellation(input, viewportWidth, previous = new Map()) {
  if (!input.length) return { nodes: [], width: viewportWidth, height: 0, probes: 0, checks: 0 };
  const width = Math.max(viewportWidth, ...input.map(n => n.width + MARGIN * 2));
  const root = input[0], direct = input.filter(n => n.parent === root.id);
  const area = input.reduce((sum, n) => sum + (n.width + GAP) * (n.height + GAP), 0);
  let height = Math.max(width < 600 ? 620 : 640, area / (width * .55));
  const oldRoot = previous.get(root.id);
  const center = oldRoot || { x: width / 2, y: height / 2 };
  const homes = new Map([[root.id, center]]);
  // Phyllotaxis spreads named pages across two dimensions without dense rings.
  direct.forEach((n, i) => {
    const angle = i * 2.399963229728653 - Math.PI / 2;
    const radius = Math.sqrt((i + 1) / Math.max(1, direct.length));
    homes.set(n.id, {
      x: width / 2 + Math.cos(angle) * radius * Math.max(50, width / 2 - 100),
      y: height / 2 + Math.sin(angle) * radius * Math.max(80, height / 2 - 70),
    });
  });
  const children = new Map();
  for (const n of input.slice(1)) {
    if (!children.has(n.parent)) children.set(n.parent, []);
    children.get(n.parent).push(n);
  }
  // Make room for the explored branches first; unchanged neighbors keep their
  // positions unless that space is needed. Parents always precede descendants.
  const order = [root];
  const visit = n => { order.push(n); for (const c of children.get(n.id) || []) visit(c); };
  for (const n of direct.filter(n => n.expanded)) visit(n);
  for (const n of direct.filter(n => !n.expanded)) visit(n);
  const placed = new Map(), occupancy = new Occupancy();
  let bottom = 0, probes = 0;
  for (const n of order) {
    const parent = placed.get(n.parent);
    let home = previous.get(n.id) || homes.get(n.id);
    if (!home) {
      const siblings = children.get(n.parent), i = siblings.indexOf(n);
      const outward = Math.atan2(parent.y - center.y, parent.x - center.x);
      const angle = outward + (i - (siblings.length - 1) / 2) * Math.min(.85, 3.8 / siblings.length);
      home = { x: parent.x + Math.cos(angle) * (n.width + GAP + 30),
        y: parent.y + Math.sin(angle) * (n.height + GAP + 60) };
    }
    const minX = MARGIN + n.width / 2, maxX = width - minX;
    const minY = MARGIN + n.height / 2;
    const x0 = clamp(home.x, minX, maxX), y0 = Math.max(minY, home.y);
    let found = null;
    const tryAt = (x, y) => {
      probes++;
      if (x < minX || x > maxX || y < minY || y + n.height / 2 + MARGIN > height) return false;
      const candidate = { ...n, x, y };
      if (!occupancy.free(candidate)) return false;
      found = candidate;
      return true;
    };
    tryAt(x0, y0);
    // A bounded nearest-free search; no all-pairs relaxation and no overlap
    // fallback. If crowded, extend the scrollable canvas rather than drop labels.
    for (let ring = 1; !found && ring <= 32; ring++) {
      const radius = ring * 22, samples = Math.min(72, ring * 8);
      for (let j = 0; j < samples; j++) {
        const a = j * Math.PI * 2 / samples;
        if (tryAt(x0 + Math.cos(a) * radius, y0 + Math.sin(a) * radius)) break;
      }
    }
    if (!found) {
      const y = bottom + GAP + n.height / 2 + MARGIN;
      found = { ...n, x: x0, y };
      height = Math.max(height, y + n.height / 2 + MARGIN);
    }
    occupancy.add(found);
    placed.set(n.id, found);
    bottom = Math.max(bottom, found.y + n.height / 2);
  }
  return { nodes: input.map(n => placed.get(n.id)), width,
    height: Math.ceil(Math.max(height, bottom + MARGIN)), probes, checks: occupancy.checks };
}
