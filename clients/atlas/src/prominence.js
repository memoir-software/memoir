/** Size follows the focused subtree. Color and the separate gauge express
 * conditional readership on a fixed 0–100% scale, with no sibling partition. */
export function prominence(items) {
  const root = items.find(item => item.root)?.node;
  const total = node => Math.max(1, Number(node.descendantCount || 0) + 1);
  const rootTotal = root ? total(root) : 1;
  const cold = [77, 145, 158], warm = [248, 179, 92];
  return item => {
    const pages = total(item.node);
    const value = item.node.readership;
    const activity = Number.isFinite(value?.score) ? value.score : null;
    const reach = Number.isFinite(value?.reach) ? Math.max(0, Math.min(1, value.reach)) : null;
    // A log area scale keeps small branches legible without equating them to
    // the center. A focused leaf still has the same 56px center.
    const diameter = item.root ? 56 : pages === 1 ? 10 :
      20 + 36 * Math.sqrt(Math.min(1, Math.log(pages) / Math.log(Math.max(2, rootTotal))));
    const intensity = reach ?? 0;
    const color = cold.map((v, i) => Math.round(v + (warm[i] - v) * intensity));
    return {total: pages, diameter, activity, reach, color: reach === null ? '#77857d' : `rgb(${color.join(',')})`};
  };
}

export function formatActivity(score) {
  if (score === 0) return '0';
  if (score < 0.01) return score.toExponential(1);
  return Intl.NumberFormat('en', {maximumFractionDigits: 2}).format(score);
}
