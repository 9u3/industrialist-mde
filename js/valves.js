/* Valve Control splits: the valves that split one pipe into set flows. A Valve Control sends a set percent of
 * what reaches it to its bypass output; the rest goes straight on. */

export const VALVE_LS = 120; // most a Valve Control passes (wiki Pipes page)
export const LARGE_VALVE_LS = 12000; // most a Large Fluid Valve Control passes

const isWhole = (pct) => Math.abs(pct - Math.round(pct)) < 1e-6;

/** A binary tree of flows.length - 1 valves over the flows sorted largest first: of all such trees, the one
 * with the fewest settings that are not whole percents (the easiest to type), then the fewest levels. A node is a leaf index into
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

const fmt = (x) => Number(x.toPrecision(6)).toString();
/** A setting as typed into the box: up to 4 decimals (33.3333). */
const pctText = (pct) => pct.toFixed(4).replace(/\.?0+$/, "");
const big = LARGE_VALVE_LS.toLocaleString("en-US");
const valveKind = (flow) => (flow <= VALVE_LS * (1 + 1e-9) ? "Valve Control"
  : flow <= LARGE_VALVE_LS * (1 + 1e-9) ? "Large Fluid Valve Control" : `over ${big} L/s: split it before this`);

function withSurplus(flows, labels, total) {
  flows = flows.map(Number);
  labels = [...labels];
  const sum = flows.reduce((a, b) => a + b, 0);
  total = total === null ? sum : Number(total);
  if (total - sum > 1e-9 * total) {
    flows.push(total - sum);
    labels.push("surplus: pipe it elsewhere, or let it back up");
  }
  return [flows, labels, total];
}

/** A manifold: valves in a row, each sending its share of what reaches it to its bypass, which feeds one
 * output, and the rest straight on to the next valve; the last valve's straight side feeds the last output.
 * Valve k gets flows[k] / (what is left): for n equal outputs 100/n, 100/(n-1), ..., 50 %. */
function manifoldLines(flows, labels, total, indent) {
  const n = flows.length;
  const lines = [`${indent}${n - 1} valves in a row (a manifold); each sends the percent shown of what reaches ` +
    `it to its bypass, which feeds one output, and the rest straight on to the next valve (a Valve Control ` +
    `passes up to ${VALVE_LS} L/s, a Large Fluid Valve Control ${big})`];
  let left = total;
  for (let k = 0; k < n - 1; k++) {
    const next = k < n - 2 ? `valve ${k + 2}` : labels[n - 1];
    lines.push(`${indent}valve ${k + 1}: ${valveKind(left)} ${pctText(100 * flows[k] / left)}% of ${fmt(left)} ` +
      `L/s; bypass ${fmt(flows[k])} L/s -> ${labels[k]}; straight ${fmt(left - flows[k])} L/s -> ${next}`);
    left -= flows[k];
  }
  return lines;
}

/** Lines describing the valves that split `total` L/s (default the sum of flows) into flows[i] for
 * labels[i]: a manifold (valves in a row) or a tree. In a tree, equal outputs under one label stem (the part
 * before " #") are drawn once. A surplus is one more output, so the valves place it too. */
export function valveLines(flows, labels, total = null, indent = "  ", layout = "manifold") {
  [flows, labels, total] = withSurplus(flows, labels, total);
  if (flows.length === 1) return [`${indent}one output: no valves needed`];
  if (layout === "manifold") return manifoldLines(flows, labels, total, indent);
  const tree = valveTree(flows);
  const depth = (nd) => (Array.isArray(nd) ? 1 + Math.max(depth(nd[1]), depth(nd[2])) : 0);
  const count = (nd) => (Array.isArray(nd) ? count(nd[1]) + count(nd[2]) : 1);
  const stem = (i) => labels[i].split(" #")[0];
  const lines = [`${indent}${flows.length - 1} valves, ${depth(tree)} deep; the percent is the share of what ` +
    `reaches a valve that it sends to its bypass, the rest goes straight on (a Valve Control passes up to ` +
    `${VALVE_LS} L/s, a Large Fluid Valve Control ${big})`];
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
    lines.push(`${pad}${fmt(flow)} L/s -> ${valveKind(flow)} ${pctText(nd[0])}%`);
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
  return lines;
}
