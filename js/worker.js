// Builds and ranks MDE tables off the page's thread. Tables are kept per fuel for the session.
import { buildTable, rank } from "./optimize.js";

const tables = {};
let last = null;

const csvCell = (x) => (typeof x === "string" && /[",\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x);

onmessage = ({ data: { id, kind, opts } }) => {
  try {
    if (kind === "rank") {
      if (!tables[opts.fuel]) {
        tables[opts.fuel] = buildTable(opts.fuel, (p) => postMessage({ id, progress: p }));
      }
      const r = rank(tables[opts.fuel], opts);
      last = r;
      const { all, ...plain } = r;
      postMessage({ id, result: plain });
    } else if (kind === "csv") {
      const head = ["build", "cylinders", "throttle", "afr", "engines", "power", "fuel", "mf_per_l", "parts",
        "mf_per_part", "pollution", "score", "pareto"];
      const lines = [head.join(",")];
      for (const x of last ? last.all() : []) {
        lines.push([x.name, x.cyl, x.throttle, x.afr, x.n, x.power, x.fuel, x.mfl, x.parts, x.mfp, x.pollution,
          x.score, x.pareto ? "True" : "False"].map(csvCell).join(","));
      }
      postMessage({ id, csv: lines.join("\n") + "\n" });
    }
  } catch (e) {
    postMessage({ id, error: String(e && e.stack || e) });
  }
};
