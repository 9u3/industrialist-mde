/** True (1) for each row that no other row dominates. cols: 3 or 4 equal-length number arrays, every column
 * minimized. A row is dominated by a different row that is <= on every column.
 *
 * Distinct rows are walked in lexicographic order, so a row can only be dominated by an earlier one. The
 * column (after the first) with the most distinct values is the value; the other one or two index a Fenwick
 * tree holding the prefix-min of that value over the rows already walked. */
export function paretoMask(cols) {
  const n = cols[0].length;
  const k = cols.length;
  const keep = new Uint8Array(n);
  if (!n) return keep;
  const order = Array.from({ length: n }, (_, i) => i);
  order.sort((a, b) => {
    for (let c = 0; c < k; c++) {
      const d = cols[c][a] - cols[c][b];
      if (d) return d;
    }
    return 0;
  });
  const ranks = cols.map((col) => rank(col));
  const rest = [];
  for (let c = 1; c < k; c++) rest.push(c);
  const v = rest.reduce((m, c) => (ranks[c].count > ranks[m].count ? c : m), rest[0]);
  const idx = rest.filter((c) => c !== v);
  const sizes = idx.map((c) => ranks[c].count);
  const tree = new Float64Array(sizes.reduce((a, b) => a * b, 1)).fill(Infinity);
  const same = (a, b) => cols.every((col) => col[a] === col[b]);

  let i = 0;
  while (i < n) {
    let j = i + 1;
    while (j < n && same(order[i], order[j])) j++; // identical rows share one verdict
    const r = order[i];
    const pos = idx.map((c) => ranks[c].of[r]);
    const val = cols[v][r];
    const dominated = query(tree, sizes, pos) <= val;
    for (let q = i; q < j; q++) keep[order[q]] = dominated ? 0 : 1;
    update(tree, sizes, pos, val);
    i = j;
  }
  return keep;
}

function rank(col) {
  const vals = Float64Array.from(new Set(col)).sort();
  const of = new Int32Array(col.length);
  const at = new Map();
  vals.forEach((x, i) => at.set(x, i));
  for (let i = 0; i < col.length; i++) of[i] = at.get(col[i]);
  return { of, count: vals.length };
}

function query(tree, sizes, pos) {
  let best = Infinity;
  if (sizes.length === 1) {
    for (let x = pos[0]; x >= 0; x = (x & (x + 1)) - 1) best = Math.min(best, tree[x]);
  } else {
    const w = sizes[1];
    for (let x = pos[0]; x >= 0; x = (x & (x + 1)) - 1)
      for (let y = pos[1]; y >= 0; y = (y & (y + 1)) - 1) best = Math.min(best, tree[x * w + y]);
  }
  return best;
}

function update(tree, sizes, pos, val) {
  if (sizes.length === 1) {
    for (let x = pos[0]; x < sizes[0]; x |= x + 1) if (val < tree[x]) tree[x] = val;
  } else {
    const w = sizes[1];
    for (let x = pos[0]; x < sizes[0]; x |= x + 1)
      for (let y = pos[1]; y < w; y |= y + 1) if (val < tree[x * w + y]) tree[x * w + y] = val;
  }
}
