import { layoutConstellation } from './constellation-layout.js';
import { prominence, formatActivity } from './prominence.js';

const NS = 'http://www.w3.org/2000/svg';
const make = (tag, className, text) => {
  const el = document.createElement(tag);
  el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
};
const control = (text, className) => {
  const el = make('button', className, text);
  el.type = 'button';
  return el;
};

/** Keyed native controls, measured labels, and one finite transition per layout. */
export function createConstellation(container, actions) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('connections');
  const layer = make('div', 'constellation-nodes');
  container.append(svg, layer);
  const elements = new Map(), paths = new Map();
  let items = [], positions = new Map(), signature = '', lastWidth = 0, frame = 0;
  let lastRoot = null, lastCount = 0;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  function nodeElement(item, visual) {
    const { node, level, branch, root } = item;
    let record = elements.get(node.id);
    if (!record) {
      const el = make('div', 'graph-node');
      el.dataset.page = node.id;
      el.setAttribute('role', 'group');
      const main = control('', 'node-main');
      const dot = make('span', 'node-dot');
      dot.setAttribute('aria-hidden', 'true');
      const count = make('span', 'node-count');
      count.setAttribute('aria-hidden', 'true');
      const gauge = make('span', 'node-gauge');
      const fill = make('span', 'gauge-fill');
      gauge.append(fill);
      const toggle = make('span', 'node-toggle');
      dot.append(count, toggle, gauge);
      const label = make('span', 'node-label');
      main.append(dot, label);
      const row = make('div', 'node-actions');
      const read = control('Read', 'read-page'), focus = control('Focus ↗', 'focus-page');
      row.append(read, focus);
      const state = make('div', 'node-state');
      el.append(main, row, state);
      record = { el, main, dot, label, count, toggle, gauge, fill, read, focus, state, stateKey: null };
      elements.set(node.id, record);
      layer.append(el);
    }
    const { el, main, dot, label, count, toggle, gauge, fill, read, focus, state } = record;
    el.dataset.level = level;
    el.classList.toggle('root-node', !!root);
    el.classList.toggle('expanded', !!branch && !root);
    el.classList.toggle('selected', item.selected);
    el.setAttribute('aria-label', `${node.title}${item.parentTitle ? ` — child of ${item.parentTitle}` : ''}`);
    label.textContent = node.title;
    const expandable = !root && !!node.childCount;
    main.onclick = () => expandable ? actions.toggle(node) : actions.read(node.id);
    main.setAttribute('aria-label', `${expandable ? branch ? 'Collapse' : 'Expand' : 'Open'} ${node.title}`);
    main.dataset.key = `${expandable ? 'expand' : 'read-main'}:${node.id}`;
    if (expandable) main.setAttribute('aria-expanded', String(!!branch));
    else main.removeAttribute('aria-expanded');
    const { total, diameter, activity, reach, color } = visual;
    el.style.setProperty('--node-size', `${diameter}px`);
    count.textContent = total > 1 || root ? (total < 10000 ? total.toLocaleString() :
      Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(total)) : '';
    toggle.textContent = expandable ? branch ? '−' : '+' : '';
    el.style.setProperty('--node-fill', color);
    el.dataset.readScore = activity === null ? '' : String(activity);
    el.dataset.readReach = reach === null ? '' : String(reach);
    gauge.classList.toggle('unknown', reach === null);
    fill.style.height = `${(reach ?? 0) * 100}%`;
    dot.title = `${total.toLocaleString()} ${total === 1 ? 'page' : 'pages'} in this subtree, including this page. ` +
      (activity === null ? 'Context readership unavailable.' : `${formatActivity(activity)} weighted AI contexts. ` +
        (reach === null ? 'No measured contexts for the center; percentage unavailable.' : `${formatActivity(reach * 100)}% of the center’s weighted contexts also read this page. `) +
        '30-day half-life from context start; includes preparation, counts each page once per context.');
    main.title = dot.title;
    read.setAttribute('aria-label', `Read ${node.title}`);
    read.setAttribute('aria-current', item.selected ? 'page' : 'false');
    read.dataset.key = `read:${node.id}`;
    read.onclick = () => actions.read(node.id);
    focus.setAttribute('aria-label', `Focus on ${node.title}`);
    focus.dataset.key = `focus:${node.id}`;
    focus.onclick = () => actions.focus(node.id);
    focus.hidden = root;
    // Preserve state controls and focus when unrelated branches load.
    const stateKey = JSON.stringify([branch?.loading, branch?.error?.error?.message,
      branch?.error?.error?.code, branch?.offset, branch?.next, branch?.history?.length,
      branch?.children?.length, node.titleTruncated]);
    if (record.stateKey !== stateKey) {
      const focusedKey = state.contains(document.activeElement) ? document.activeElement.dataset.key : null;
      if (focusedKey) record.pendingFocus = focusedKey;
      record.stateKey = stateKey;
      state.replaceChildren();
      if (node.titleTruncated) state.append(make('span', 'metadata-note', 'Shortened title'));
      if (branch?.error) {
        const error = make('div', 'branch-error', actions.describeError(branch.error.error));
        const retry = control('Try again', 'text-button');
        retry.dataset.key = `retry:${node.id}`;
        retry.onclick = () => actions.retry(branch);
        error.append(retry);
        state.append(error);
      } else if (branch?.loading) state.append(make('div', 'loading', 'Loading children…'));
      if (branch?.children.length && (branch.next || branch.history.length))
        state.append(actions.pagination(branch));
      if (focusedKey || (record.pendingFocus && document.activeElement === main)) {
        const key = focusedKey || record.pendingFocus;
        const alternate = key.startsWith('next:') ? key.replace('next:', 'previous:') : key.replace('previous:', 'next:');
        const target = state.querySelector(`[data-key="${CSS.escape(key)}"]`) ||
          state.querySelector(`[data-key="${CSS.escape(alternate)}"]`);
        (target && !target.disabled ? target : main).focus({ preventScroll: true });
      }
      if (!branch?.loading) record.pendingFocus = null;
    }
    el.setAttribute('aria-busy', String(!!branch?.loading));
    return record;
  }
  function paint(nodes) {
    positions = new Map(nodes.map(n => [n.id, n]));
    for (const n of nodes) {
      const el = elements.get(n.id)?.el;
      if (!el) continue;
      el.style.transform = `translate(${n.x - n.width / 2}px, ${n.y - n.height / 2}px)`;
      const parent = positions.get(n.parent), path = paths.get(n.id);
      if (parent && path) {
        // Connect the visible stars, not the text rectangles' centers.
        const py = parent.y - parent.height / 2 + parent.port, cy = n.y - n.height / 2 + n.port;
        path.setAttribute('d', `M ${parent.x} ${py} Q ${(parent.x + n.x) / 2} ${(py + cy) / 2 - 18} ${n.x} ${cy}`);
      }
    }
  }
  function layout() {
    const width = container.clientWidth;
    if (!width || !items.length) return;
    const measured = items.map(({ node, level, branch, root }) => {
      const el = elements.get(node.id).el;
      return { id: node.id, parent: root ? null : node.parent, depth: level,
        expanded: !!branch, width: el.offsetWidth || 144, height: el.offsetHeight || 90,
        port: 8 + (elements.get(node.id).dot.offsetHeight || 10) / 2 };
    });
    const key = JSON.stringify([width, measured]);
    if (key === signature) return;
    signature = key;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    // Removing branches should recover the compact overview, not preserve the
    // large canvas left by the expanded graph. Animate back from old positions.
    const retained = Math.abs(width - lastWidth) < 2 && measured.length >= lastCount
      ? positions : new Map();
    lastCount = measured.length;
    const result = layoutConstellation(measured, width, retained);
    lastWidth = width;
    container.style.height = `${result.height}px`;
    svg.setAttribute('viewBox', `0 0 ${result.width} ${result.height}`);
    svg.setAttribute('width', result.width);
    svg.setAttribute('height', result.height);
    const starts = result.nodes.map(n => positions.get(n.id) || positions.get(n.parent) || n);
    const targets = result.nodes;
    if (!positions.size || reduced.matches) {
      paint(targets);
      container.dataset.settled = 'true';
      return;
    }
    container.dataset.settled = 'false';
    const start = performance.now();
    function step(now) {
      const t = Math.min(1, (now - start) / 650), ease = 1 - (1 - t) ** 3;
      paint(targets.map((n, i) => ({ ...n, x: starts[i].x + (n.x - starts[i].x) * ease,
        y: starts[i].y + (n.y - starts[i].y) * ease })));
      if (t < 1) frame = requestAnimationFrame(step);
      else { frame = 0; container.dataset.settled = 'true'; }
    }
    frame = requestAnimationFrame(step);
  }
  function update(next) {
    items = next;
    const root = items[0]?.node.id;
    if (root !== lastRoot) {
      if (frame) cancelAnimationFrame(frame);
      frame = 0; positions.clear(); signature = ''; lastRoot = root; lastCount = 0;
    }
    const ids = new Set(items.map(n => n.node.id));
    for (const [id, { el }] of elements) if (!ids.has(id)) {
      el.remove(); elements.delete(id); positions.delete(id);
      paths.get(id)?.remove(); paths.delete(id);
    }
    const visual = prominence(items);
    items.forEach(item => {
      nodeElement(item, visual(item));
      if (!item.root && !paths.has(item.node.id)) {
        const path = document.createElementNS(NS, 'path');
        path.classList.add('connection');
        svg.append(path); paths.set(item.node.id, path);
      }
      paths.get(item.node.id)?.classList.toggle('detail', item.level > 1);
    });
    if (!items.length) { container.style.height = '0px'; container.dataset.settled = 'true'; }
    layout();
  }
  // ResizeObserver is event driven. Selection changes don't restart the layout.
  const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(layout) : null;
  observer?.observe(container);
  return { update };
}
