/* Valve Control splits: the valves that split one pipe into set flows. A Valve Control sends a set percent of
 * what reaches it to its bypass output; the rest goes straight on. */

export const VALVE_LS = 120; // most a Valve Control passes (wiki Pipes page)
export const LARGE_VALVE_LS = 12000; // most a Large Fluid Valve Control passes

const isWhole = (pct) => Math.abs(pct - Math.round(pct)) < 1e-6;

/** A binary tree of flows.length - 1 valves over the flows sorted largest first: of all such trees, the one
 * with the fewest settings that are not whole percents, then the fewest levels. A node is a leaf index into
 * flows, or [percent, bypass node, straight node]. */
export function valveTree(flows) {
  const order = flows.map((_, i) => i).sort((a, b) => flows[b] - flows[a] || a - b);
  const memo = new Map();
  const shift = (nd, k) => (Array.isArray(nd) ? [nd[0], shift(nd[1], k), shift(nd[2], k)] : nd + k);
  const solve = (seg) => { // -> [non-whole settings, depth, node with leaves as offsets into seg]
    if (seg.length === 1) return [0, 0, 0];
    const key = seg.join(",");
    let out = memo.get(key);
    if (out) return out;
    const total = seg.reduce((a, b) => a + b, 0);
    let run = 0;
    for (let k = 1; k < seg.length; k++) {
      run += seg[k - 1];
      const pct = 100 * run / total;
      const a = solve(seg.slice(0, k)), b = solve(seg.slice(k));
      const cand = [a[0] + b[0] + (isWhole(pct) ? 0 : 1), 1 + Math.max(a[1], b[1]), [pct, a[2], shift(b[2], k)]];
      if (!out || cand[0] < out[0] || (cand[0] === out[0] && cand[1] < out[1])) out = cand;
    }
    memo.set(key, out);
    return out;
  };
  const leaves = (nd) => (Array.isArray(nd) ? [nd[0], leaves(nd[1]), leaves(nd[2])] : order[nd]);
  return leaves(solve(order.map((i) => flows[i]))[2]);
}

function runTree(nd, flow, out, whole) {
  if (!Array.isArray(nd)) {
    out[nd] = (out[nd] || 0) + flow;
    return out;
  }
  const pct = whole ? Math.round(nd[0]) : nd[0];
  runTree(nd[1], flow * pct / 100, out, whole);
  runTree(nd[2], flow * (1 - pct / 100), out, whole);
  return out;
}

const fmt = (x) => Number(x.toPrecision(6)).toString();

/** Lines describing the valves that split `total` L/s (default the sum of flows) into flows[i] for
 * labels[i]. A surplus is one more output, so the valves place it too. Equal outputs under one label stem
 * (the part before " #") are drawn once. */
export function valveLines(flows, labels, total = null, indent = "  ") {
  flows = flows.map(Number);
  labels = [...labels];
  const real = flows.length;
  const sum = flows.reduce((a, b) => a + b, 0);
  total = total === null ? sum : Number(total);
  if (total - sum > 1e-9 * total) {
    flows.push(total - sum);
    labels.push("surplus: pipe it elsewhere, or let it back up");
  }
  if (flows.length === 1) return [`${indent}one output: no valves needed`];
  const tree = valveTree(flows);
  const depth = (nd) => (Array.isArray(nd) ? 1 + Math.max(depth(nd[1]), depth(nd[2])) : 0);
  const count = (nd) => (Array.isArray(nd) ? count(nd[1]) + count(nd[2]) : 1);
  const pcts = (nd) => (Array.isArray(nd) ? [nd[0], ...pcts(nd[1]), ...pcts(nd[2])] : []);
  const stem = (i) => labels[i].split(" #")[0];
  const lines = [`${indent}${flows.length - 1} valves, ${depth(tree)} deep; the percent is the share of what ` +
    `reaches a valve that it sends to its bypass, the rest goes straight on (a Valve Control passes up to ` +
    `${VALVE_LS} L/s, a Large Fluid Valve Control ${LARGE_VALVE_LS.toLocaleString("en-US")})`];
  const same = (a, b) => {
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    if (!Array.isArray(a)) return Math.abs(flows[a] - flows[b]) <= 1e-12 * total && stem(a) === stem(b);
    return Math.abs(a[0] - b[0]) < 1e-9 && same(a[1], b[1]) && same(a[2], b[2]);
  };
  const desc = (nd, flow, pad) => {
    if (!Array.isArray(nd)) {
      lines.push(`${pad}${fmt(flow)} L/s -> ${stem(nd)}`);
      return;
    }
    const mark = isWhole(nd[0]) ? "" : "  (not a whole percent)";
    const kind = flow <= VALVE_LS * (1 + 1e-9) ? "Valve Control"
      : flow <= LARGE_VALVE_LS * (1 + 1e-9) ? "Large Fluid Valve Control"
        : `over ${LARGE_VALVE_LS.toLocaleString("en-US")} L/s: split it before this`;
    lines.push(`${pad}${fmt(flow)} L/s -> ${kind} ${Number(nd[0].toPrecision(4))}%${mark}`);
    if (same(nd[1], nd[2])) {
      const n = count(nd[1]);
      lines.push(`${pad}  bypass and straight alike, ${n} output${n === 1 ? "" : "s"} each:`);
      desc(nd[1], flow * nd[0] / 100, pad + "    ");
    } else {
      lines.push(`${pad}  bypass:`);
      desc(nd[1], flow * nd[0] / 100, pad + "    ");
      lines.push(`${pad}  straight:`);
      desc(nd[2], flow * (1 - nd[0] / 100), pad + "    ");
    }
  };
  desc(tree, total, indent);
  if (!pcts(tree).every(isWhole)) {
    const got = runTree(tree, total, {}, true);
    let worst = 0;
    for (let i = 0; i < real; i++) worst = Math.max(worst, Math.abs(got[i] - flows[i]) / flows[i]);
    lines.push(`${indent}if the box takes whole percents only, rounding every setting leaves an output up to ` +
      `${(100 * worst).toFixed(2)}% off its share`);
  }
  return lines;
}
