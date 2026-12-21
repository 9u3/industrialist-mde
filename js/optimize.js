/* Rank Modular Diesel Engine builds for a trade-off: a port of the bot's testing/optimize.py (MDE part).
 *
 * Every build (cylinders 1-400, throttle 0-100 %, AFR 10-16) is generated once per fuel. Filters cut the table
 * down, the Pareto frontier marks builds nothing beats on every stat at once, and a weighted score ranks what
 * is left: power^w_power / (fuel^w_fuel * parts^w_parts * pollution^w_pollution).
 *
 * Fleet modes rank n copies of each build by the fleet's totals:
 *   need P     n = ceil(P / power); power leaves the score, Pareto is over fuel, parts, pollution.
 *   supply F   n = floor(F / fuel), at most maxEngines; fuel leaves the score, Pareto is over power, parts,
 *              pollution.
 *   engines N  exactly N. With supply, each fleet must fit the fuel; with need, together they must reach P. */
import { engine, PARTS, PART_COST, PART_NAME } from "./mde.js";
import { paretoMask } from "./pareto.js";
import { valveLines } from "./valves.js";

export const CYLINDERS = [1, 400];
export const THROTTLES = [0, 100];
export const AFRS = [10, 16];
export const SORTS = { // name: [key, higher is better]
  score: ["score", true], power: ["power", true], fuel: ["fuel", false], parts: ["parts", false],
  pollution: ["pollution", false], mfl: ["mfl", true], mfp: ["mfp", true],
};

/** Every build that makes power and burns fuel, in cylinder, throttle, AFR order. */
export function buildTable(fuel, progress = () => {}) {
  const cap = (CYLINDERS[1] - CYLINDERS[0] + 1) * (THROTTLES[1] - THROTTLES[0] + 1) * (AFRS[1] - AFRS[0] + 1);
  const t = {
    cyl: new Int16Array(cap), throttle: new Int16Array(cap), afr: new Int8Array(cap),
    power: new Float64Array(cap), fuel: new Float64Array(cap), parts: new Int32Array(cap),
    pollution: new Float64Array(cap), partCounts: new Int32Array(cap * PARTS.length),
  };
  let n = 0;
  for (let c = CYLINDERS[0]; c <= CYLINDERS[1]; c++) {
    for (let th = THROTTLES[0]; th <= THROTTLES[1]; th++) {
      for (let a = AFRS[0]; a <= AFRS[1]; a++) {
        const e = engine(c, th, a, fuel);
        if (e.power > 0 && e.fuelUse > 0) {
          t.cyl[n] = c; t.throttle[n] = th; t.afr[n] = a;
          t.power[n] = e.power; t.fuel[n] = e.fuelUse; t.pollution[n] = e.pollution;
          let total = 0;
          PARTS.forEach((k, j) => { t.partCounts[n * PARTS.length + j] = e.parts[k]; total += e.parts[k]; });
          t.parts[n] = total;
          n++;
        }
      }
    }
    if (c % 20 === 0) progress(c / CYLINDERS[1]);
  }
  for (const k of Object.keys(t)) t[k] = t[k].slice(0, k === "partCounts" ? n * PARTS.length : n);
  t.length = n;
  return t;
}

const within = (x, lohi) => x >= lohi[0] && x <= lohi[1];
const gcd = (a, b) => { while (b) [a, b] = [b, a % b]; return a; };

export function buildName(t, i) {
  return `${t.cyl[i]}c_${t.throttle[i]}%_${t.afr[i]}A:F`;
}

export const SI = [["T", 1e12], ["G", 1e9], ["M", 1e6], ["k", 1e3]];
export function si(x) {
  for (const [s, scale] of SI) if (Math.abs(x) >= scale) return `${(x / scale).toFixed(2)}${s}`;
  return x.toFixed(2);
}

/** Rank the table. o: fuel, cyl, throttle, afr ([lo, hi]), minPower, maxPower, maxFuel, maxParts, maxPollution,
 * minMfl, need | supply, engines, maxEngines, weights {power, fuel, parts, pollution}, sort, pareto, top.
 * Returns the summary, the top rows and the #1 build's details, or {error}. */
export function rank(t, o) {
  const N = t.length;
  const n = new Float64Array(N).fill(1);
  for (let i = 0; i < N; i++) {
    if (o.engines) n[i] = o.engines;
    else if (o.need) n[i] = Math.ceil(o.need / t.power[i] - 1e-9);
    else if (o.supply) n[i] = Math.min(Math.floor(o.supply / t.fuel[i] + 1e-9), o.maxEngines);
  }
  let sel = [];
  for (let i = 0; i < N; i++) {
    const fuel = n[i] * t.fuel[i], parts = n[i] * t.parts[i], poll = n[i] * t.pollution[i];
    let ok = within(t.cyl[i], o.cyl) && within(t.throttle[i], o.throttle) && within(t.afr[i], o.afr)
      && t.power[i] >= o.minPower && t.power[i] <= o.maxPower && fuel <= o.maxFuel && parts <= o.maxParts
      && poll <= o.maxPollution && t.power[i] / t.fuel[i] >= o.minMfl;
    if (o.need && o.engines) ok &&= n[i] * t.power[i] >= o.need * (1 - 1e-9);
    else if (o.need) ok &&= n[i] <= o.maxEngines;
    if (o.supply) ok &&= n[i] >= 1 && fuel <= o.supply * (1 + 1e-9);
    if (ok) sel.push(i);
  }
  if (!sel.length) return { error: "No build matches those filters." };
  // torque depends on throttle / AFR only, so builds with the same cylinders and reduced ratio are the same
  // engine (their floats differ in the last bits); keep the first: the lowest throttle
  const seen = new Set();
  sel = sel.filter((i) => {
    const g = Math.max(gcd(t.throttle[i], t.afr[i]), 1);
    const key = `${t.cyl[i]},${t.throttle[i] / g},${t.afr[i] / g}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const M = sel.length;
  const r = {
    n: new Float64Array(M), power: new Float64Array(M), fuel: new Float64Array(M), parts: new Float64Array(M),
    pollution: new Float64Array(M), mfl: new Float64Array(M), mfp: new Float64Array(M),
  };
  sel.forEach((i, j) => {
    r.n[j] = n[i]; r.power[j] = n[i] * t.power[i]; r.fuel[j] = n[i] * t.fuel[i];
    r.parts[j] = n[i] * t.parts[i]; r.pollution[j] = n[i] * t.pollution[i];
    r.mfl[j] = t.power[i] / t.fuel[i]; r.mfp[j] = t.power[i] / t.parts[i];
  });
  const w = { ...o.weights };
  const neg = (a) => a.map((x) => -x);
  if (o.need) {
    r.pareto = paretoMask([r.fuel, r.parts, r.pollution]);
    w.power = 0;
  } else if (o.supply) {
    r.pareto = paretoMask([neg(r.power), r.parts, r.pollution]);
    w.fuel = 0;
  } else {
    r.pareto = paretoMask([neg(r.power), r.fuel, r.parts, r.pollution]);
  }
  // a build with no pollution scores as if it had the least of any build listed
  let floor = Infinity;
  for (const p of r.pollution) if (p > 0 && p < floor) floor = p;
  if (floor === Infinity) floor = 1.0;
  r.score = new Float64Array(M);
  for (let j = 0; j < M; j++) {
    r.score[j] = w.power * Math.log(r.power[j]) - w.fuel * Math.log(r.fuel[j])
      - w.parts * Math.log(r.parts[j]) - w.pollution * Math.log(Math.max(r.pollution[j], floor));
  }

  const [key, high] = SORTS[o.sort];
  let order = Array.from({ length: M }, (_, j) => j);
  order.sort((a, b) => ((high ? r[key][b] - r[key][a] : r[key][a] - r[key][b])
    || r.score[b] - r.score[a] || r.power[b] - r.power[a] || r.fuel[a] - r.fuel[b]));
  if (o.pareto) order = order.filter((j) => r.pareto[j]);

  let mode;
  const unit = "engines";
  if (o.need) mode = `${o.engines ? `${o.engines} ${unit}` : "fleets"} reaching ${si(o.need)}MF`;
  else if (o.supply) mode = `${o.engines ? `${o.engines} ${unit}` : `fleets of up to ${o.maxEngines}`} on ${o.supply} L/s of fuel`;
  else if (o.engines) mode = `fleets of ${o.engines} ${unit}`;
  else mode = `single ${unit.slice(0, -1)}`;
  let paretoCount = 0;
  for (const p of r.pareto) paretoCount += p;
  const row = (j) => ({
    name: buildName(t, sel[j]), n: r.n[j], power: r.power[j], fuel: r.fuel[j], mfl: r.mfl[j], parts: r.parts[j],
    mfp: r.mfp[j], pollution: r.pollution[j], score: r.score[j], pareto: !!r.pareto[j],
    cyl: t.cyl[sel[j]], throttle: t.throttle[sel[j]], afr: t.afr[sel[j]],
  });
  const out = {
    count: M, paretoCount, mode, sort: o.sort,
    weights: Object.entries(w).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join(","),
    rows: order.slice(0, o.top).map(row),
    all: () => order.map(row),
  };
  if (order.length) out.best = details(t, sel[order[0]], n[sel[order[0]]], o);
  return out;
}

/** The #1 build: its parts, cost and the Valve Controls that feed its fleet from one fuel pipe. */
function details(t, i, count, o) {
  const parts = PARTS.map((k, j) => [k, t.partCounts[i * PARTS.length + j]]).filter(([, c]) => c);
  const each = parts.reduce((s, [k, c]) => s + c * PART_COST[k], 0);
  const fuel = t.fuel[i];
  let valves = null, valveNote = "";
  if (count > 1) {
    let flows = Array(count).fill(fuel);
    if (o.supply) {
      // the whole supply, shared equally: each engine burns its setting and the rest backs up
      valveNote = ` (the ${o.supply} L/s supply shared equally; each burns ${Number(fuel.toPrecision(6))} L/s)`;
      flows = Array(count).fill(o.supply / count);
    }
    valves = valveLines(flows, flows.map((_, k) => `engine #${k + 1}`), null, "  ", o.layout);
  }
  return {
    name: buildName(t, i), count, fuel: o.fuel, fuelEach: fuel,
    parts: parts.map(([k, c]) => [PART_NAME[k].replace(/^Diesel Engine /, ""), c]),
    each, valves, valveNote,
  };
}
