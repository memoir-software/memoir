import test from 'node:test';
import assert from 'node:assert/strict';
import { layoutConstellation } from '../src/constellation-layout.js';

function fixture(count, shape, narrow = false) {
  return Array.from({length: count}, (_, i) => ({
    id: `n${i}`, parent: i ? `n${shape === 'deep' ? i - 1 : shape === 'asymmetric' && i > 25 ? Math.max(1, Math.floor((i - 26) / 50)) : 0}` : null,
    width: narrow ? 124 : 148,
    height: shape === 'long' ? 90 + (i % 5) * 95 : 76 + (i % 4) * 16,
    expanded: shape === 'deep' || (shape === 'asymmetric' && i < 26),
  }));
}
function valid(result, count) {
  assert.equal(result.nodes.length, count);
  assert.equal(new Set(result.nodes.map(n => n.id)).size, count);
  for (const n of result.nodes) {
    assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y));
    assert.ok(n.x - n.width / 2 >= 0 && n.x + n.width / 2 <= result.width + .01);
    assert.ok(n.y - n.height / 2 >= 0 && n.y + n.height / 2 <= result.height + .01);
  }
  for (let i = 0; i < count; i++) for (let j = i + 1; j < count; j++) {
    const a = result.nodes[i], b = result.nodes[j];
    assert.ok(Math.abs(a.x - b.x) >= (a.width + b.width) / 2 ||
      Math.abs(a.y - b.y) >= (a.height + b.height) / 2, `${a.id} overlaps ${b.id}`);
  }
}
test('finite collision-free placement: empty, leaf, broad, deep, long and asymmetric shapes', () => {
  for (const width of [280, 390, 768, 1280])
    for (const [count, shape] of [[0, 'empty'], [1, 'leaf'], [26, 'wide'], [51, 'wide'], [51, 'long'], [150, 'deep'], [601, 'asymmetric']]) {
      const input = fixture(count, shape, width < 600);
      const result = layoutConstellation(input, width);
      valid(result, count);
      // Full rectangle placement is bounded even when the canvas must grow.
      assert.ok(result.probes <= Math.max(1, count) * 2300);
      if (count === 601) console.log(`layout ${width}px / 601 nodes: ${result.probes} probes; ${result.checks} nearby rectangle checks`);
    }
});
test('existing positions survive unchanged topology; branch expansion leaves the root stable', () => {
  const initial = fixture(26, 'wide');
  const first = layoutConstellation(initial, 1200);
  const previous = new Map(first.nodes.map(n => [n.id, n]));
  const second = layoutConstellation(initial, 1200, previous);
  assert.deepEqual(second.nodes, first.nodes);
  const expanded = initial.map(n => ({...n, expanded: n.id === 'n1'}));
  expanded.push(...Array.from({length: 3}, (_, i) => ({id: `new${i}`, parent: 'n1', width: 148, height: 110})));
  const third = layoutConstellation(expanded, 1200, previous);
  valid(third, 29);
  assert.equal(third.nodes[0].x, first.nodes[0].x);
  assert.equal(third.nodes[0].y, first.nodes[0].y);
});
