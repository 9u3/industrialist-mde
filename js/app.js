import { valveLines } from "./valves.js";
import { si } from "./optimize.js";

const $ = (s, root = document) => root.querySelector(s);

// ---------------------------------------------------------------- tabs and links

const TABS = { mde: ["#tab-mde", "#panel-mde"], valves: ["#tab-valves", "#panel-valves"] };

function showTab(name) {
  for (const [key, [tab, panel]] of Object.entries(TABS)) {
    const on = key === name;
    $(tab).setAttribute("aria-selected", on);
    $(tab).tabIndex = on ? 0 : -1;
    $(panel).hidden = !on;
  }
}

for (const [key, [tab]] of Object.entries(TABS)) {
  $(tab).addEventListener("click", () => showTab(key));
  $(tab).addEventListener("keydown", (e) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const next = key === "mde" ? "valves" : "mde";
    showTab(next);
    $(TABS[next][0]).focus();
  });
}

function formToHash(tool, form) {
  const p = new URLSearchParams({ tool });
  for (const el of form.elements) {
    if (!el.name || (el.type === "radio" && !el.checked)) continue;
    if (el.type === "checkbox") { if (el.checked) p.set(el.name, "1"); continue; }
    const initial = el.tagName === "SELECT"
      ? ([...el.options].find((o) => o.defaultSelected) ?? el.options[0]).value : el.defaultValue;
    if (el.value !== initial || (el.type === "radio" && !el.defaultChecked)) p.set(el.name, el.value);
  }
  return "#" + p.toString();
}

function hashToForm(form, p) {
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === "radio") el.checked = p.has(el.name) ? p.get(el.name) === el.value : el.defaultChecked;
    else if (el.type === "checkbox") el.checked = p.get(el.name) === "1";
    else if (p.has(el.name)) el.value = p.get(el.name);
  }
}

async function copyLink(tool, form, status) {
  const url = location.href.split("#")[0] + formToHash(tool, form);
  history.replaceState(null, "", url);
  try {
    await navigator.clipboard.writeText(url);
    status.textContent = "Link copied.";
  } catch {
    status.textContent = "Link is in the address bar.";
  }
}

// ---------------------------------------------------------------- parsing

function mf(text) {
  // "3M", "3MMF", "500k", "1.5G" or "2500" -> MF
  let s = String(text).trim().toLowerCase().replace(/mf(\/s)?$/, "").replace(/,/g, "");
  let scale = 1;
  const k = { k: 1e3, m: 1e6, g: 1e9, t: 1e12 }[s.slice(-1)];
  if (k) { scale = k; s = s.slice(0, -1); }
  const x = Number(s);
  if (s === "" || !Number.isFinite(x)) throw new Error(`"${text}" is not a power like 3M`);
  return x * scale;
}

function range(text, name) {
  const m = String(text).trim().match(/^(\d+)\s*(?:-\s*(\d+))?$/);
  if (!m) throw new Error(`${name}: use a range like 32-95 or one number`);
  return [Number(m[1]), Number(m[2] ?? m[1])];
}

const optional = (v, parse = Number) => (String(v).trim() === "" ? null : parse(v));

function mdeOptions(form) {
  const f = new FormData(form);
  const mode = f.get("mode");
  const num = (name, fallback) => {
    const v = optional(f.get(name));
    if (v !== null && !Number.isFinite(v)) throw new Error(`${name} must be a number`);
    return v ?? fallback;
  };
  const o = {
    fuel: f.get("fuel"),
    cyl: range(f.get("cyl"), "Cylinders"), throttle: range(f.get("throttle"), "Throttle"), afr: range(f.get("afr"), "Air:Fuel"),
    minPower: optional(f.get("minPower"), mf) ?? 0, maxPower: optional(f.get("maxPower"), mf) ?? Infinity,
    maxFuel: num("maxFuel", Infinity), maxParts: num("maxParts", Infinity), maxPollution: num("maxPollution", Infinity),
    minMfl: optional(f.get("minMfl"), mf) ?? 0,
    need: mode === "need" ? optional(f.get("need"), mf) : null,
    supply: mode === "supply" ? num("supply", null) : null,
    engines: num("engines", null), maxEngines: num("maxEngines", 16),
    weights: { power: num("w_power", 0), fuel: num("w_fuel", 0), parts: num("w_parts", 0), pollution: num("w_pollution", 0) },
    sort: f.get("sort"), layout: f.get("layout"), pareto: f.get("pareto") === "on", top: Math.min(500, Math.max(1, num("top", 20))),
  };
  if (mode === "need" && !o.need) throw new Error("Enter a target power, e.g. 30M");
  if (mode === "supply" && !(o.supply > 0)) throw new Error("Enter a fuel supply above 0 L/s");
  if (o.engines !== null && !(o.engines >= 1 && Number.isInteger(o.engines))) throw new Error("Engines must be a whole number, 1 or more");
  if (!(o.maxEngines >= 1)) throw new Error("Most engines must be 1 or more");
  o.sort = o.sort || (o.supply ? "power" : "score");
  return o;
}

// ---------------------------------------------------------------- MDE optimizer

const mdeForm = $("#mde-form");
const mdeStatus = $("#mde-status");
const mdeOut = $("#mde-out");
const csvButton = $("#mde-csv");
const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
let job = 0;
const pending = new Map();

worker.onmessage = ({ data }) => {
  const p = pending.get(data.id);
  if (!p) return;
  if ("progress" in data) { p.progress(data.progress); return; }
  pending.delete(data.id);
  if (data.error) p.reject(new Error(data.error)); else p.resolve(data);
};

function ask(kind, opts, progress = () => {}) {
  const id = ++job;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, progress });
    worker.postMessage({ id, kind, opts });
  });
}

function syncModeFields() {
  const mode = new FormData(mdeForm).get("mode");
  for (const el of mdeForm.querySelectorAll("[data-mode]")) el.hidden = !el.dataset.mode.split(" ").includes(mode);
}
mdeForm.addEventListener("change", (e) => { if (e.target.name === "mode") syncModeFields(); });

const dedent = (lines) => {
  const pad = Math.min(...lines.map((l) => l.match(/^ */)[0].length));
  return lines.map((l) => l.slice(pad));
};
// a flat list (a manifold) can wrap; a tree keeps its indents and scrolls sideways
const planClass = (lines) => (lines.some((l) => l.startsWith(" ")) ? "plan" : "plan wrap");
const fmtNum = (x, d = 4) => Number(x.toPrecision(d)).toLocaleString("en-US", { maximumFractionDigits: 6 });
const money = (x) => "$" + Math.round(x).toLocaleString("en-US");

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  for (const k of kids) e.append(k);
  return e;
}

function renderMde(r) {
  mdeOut.replaceChildren();
  if (r.error) { mdeOut.append(el("p", { class: "error" }, r.error)); return; }
  mdeOut.append(el("p", { class: "summary" },
    `${r.count.toLocaleString("en-US")} distinct builds match (${r.paretoCount.toLocaleString("en-US")} Pareto-optimal), ` +
    `${r.mode}, sorted by ${r.sort}${r.weights ? `, weights ${r.weights}` : ""}.`));
  const cols = [["#", ""], ["Build", "cylinders, throttle, air:fuel"], ["n", "engines"], ["Power", "MF/s, whole fleet"],
    ["Fuel/s", "L/s, whole fleet"], ["MF/L", "MF per L of fuel"], ["Parts", "whole fleet"], ["MF/part", ""],
    ["Pollution", "%/h, whole fleet"], ["Score", ""], ["P", "Pareto-optimal"]];
  const head = el("tr", {}, ...cols.map(([c, t]) => el("th", t ? { scope: "col", title: t } : { scope: "col" }, c)));
  const body = el("tbody");
  r.rows.forEach((x, k) => body.append(el("tr", {},
    el("td", {}, String(k + 1)), el("td", {}, x.name), el("td", {}, String(x.n)), el("td", {}, si(x.power)),
    el("td", {}, fmtNum(x.fuel)), el("td", {}, si(x.mfl)), el("td", {}, String(x.parts)), el("td", {}, si(x.mfp)),
    el("td", {}, x.pollution.toFixed(3)), el("td", {}, x.score.toFixed(2)), el("td", {}, x.pareto ? "*" : ""))));
  mdeOut.append(el("div", { class: "table-wrap", tabindex: "0", role: "region", "aria-label": "Ranked builds" },
    el("table", {}, el("thead", {}, head), body)));
  const b = r.best;
  if (!b) return;
  const times = b.count > 1 ? ` (x${b.count})` : "";
  const lines = [
    `Build: ${b.name} on ${b.fuel}, ${fmtNum(b.fuelEach, 6)} L/s each`,
    `Parts per engine${times}: ` + b.parts.map(([n, c]) => `${n} ${c}`).join(", "),
    `Cost: ${money(b.each)} per engine` + (b.count > 1 ? `, ${money(b.each * b.count)} for all ${b.count}` : ""),
  ];
  mdeOut.append(el("h2", {}, "#1 in detail"), el("pre", { class: "plan wrap", tabindex: "0" }, lines.join("\n")));
  if (b.valves) {
    const [note, ...tree] = b.valves;
    mdeOut.append(el("h2", {}, `Valve Controls feeding all ${b.count} engines from one ${b.fuel} pipe${b.valveNote}`),
      el("p", { class: "plan-note" }, note.trim() + "."),
      el("pre", { class: planClass(dedent(tree)), tabindex: "0", "aria-label": "Valve plan" }, dedent(tree).join("\n")));
  }
}

mdeForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  let o;
  try { o = mdeOptions(mdeForm); } catch (err) { mdeStatus.textContent = err.message; mdeStatus.className = "error"; return; }
  mdeStatus.className = "";
  mdeStatus.textContent = "Ranking...";
  csvButton.disabled = true;
  const submit = mdeForm.querySelector("[type=submit]");
  submit.disabled = true;
  const t0 = performance.now();
  try {
    const { result } = await ask("rank", o, (p) => { mdeStatus.textContent = `Generating ${o.fuel} builds (once per fuel): ${Math.round(p * 100)}%`; });
    renderMde(result);
    mdeStatus.textContent = result.error ? "" : `Done in ${((performance.now() - t0) / 1000).toFixed(1)} s.`;
    csvButton.disabled = !!result.error;
    history.replaceState(null, "", formToHash("mde", mdeForm));
  } catch (err) {
    mdeStatus.textContent = `Something went wrong: ${err.message.split("\n")[0]}`;
    mdeStatus.className = "error";
  } finally {
    submit.disabled = false;
  }
});

csvButton.addEventListener("click", async () => {
  mdeStatus.textContent = "Writing CSV...";
  const { csv } = await ask("csv");
  const a = el("a", { href: URL.createObjectURL(new Blob([csv], { type: "text/csv" })), download: "mde_builds.csv" });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  mdeStatus.textContent = "CSV saved.";
});

$("#mde-share").addEventListener("click", () => copyLink("mde", mdeForm, mdeStatus));

// ---------------------------------------------------------------- valve splitter

const valveForm = $("#valve-form");
const valveStatus = $("#valve-status");
const valveOut = $("#valve-out");
const valveNote = $("#valve-note");

function planValves() {
  valveStatus.className = "";
  valveStatus.textContent = "";
  valveOut.textContent = "";
  valveNote.textContent = "";
  const f = new FormData(valveForm);
  const total = Number(f.get("total"));
  const text = String(f.get("outputs")).trim();
  let outs;
  if (/^\d+$/.test(text)) {
    const n = Number(text);
    if (n < 1 || n > 400) return fail("Use 1 to 400 equal outputs.");
    outs = Array(n).fill(total / n);
  } else {
    outs = text.split(/[,\s]+/).filter(Boolean).map(Number);
    if (!outs.length || outs.some((x) => !(x > 0))) return fail("Outputs: a count, or flows above 0 split by commas.");
    if (outs.length > 64) return fail("Use at most 64 listed flows.");
  }
  if (!(total > 0)) return fail("Total flow must be above 0 L/s.");
  const sum = outs.reduce((a, b) => a + b, 0);
  if (sum > total * (1 + 1e-9)) return fail(`The outputs add up to ${fmtNum(sum, 6)} L/s, more than the total.`);
  const surplus = total - sum > 1e-9 * total ? ` (${fmtNum(total - sum, 6)} L/s surplus)` : "";
  const [note, ...tree] = valveLines(outs, outs.map((_, k) => `output #${k + 1}`), total, "  ", f.get("layout"));
  valveNote.textContent = `Splitting ${fmtNum(total, 6)} L/s into ${outs.length} output${outs.length === 1 ? "" : "s"}${surplus}: ` +
    (tree.length ? note.trim() + "." : note.trim());
  const body = dedent(tree.length ? tree : [""]);
  valveOut.className = planClass(body);
  valveOut.textContent = body.join("\n");
  history.replaceState(null, "", formToHash("valves", valveForm));

  function fail(msg) {
    valveStatus.textContent = msg;
    valveStatus.className = "error";
  }
}

valveForm.addEventListener("submit", (e) => { e.preventDefault(); planValves(); });
$("#valve-share").addEventListener("click", () => copyLink("valves", valveForm, valveStatus));

// ---------------------------------------------------------------- start: restore a shared link

const p = new URLSearchParams(location.hash.slice(1));
syncModeFields();
if (p.get("tool") === "valves") {
  hashToForm(valveForm, p);
  showTab("valves");
  planValves();
} else if (p.get("tool") === "mde") {
  hashToForm(mdeForm, p);
  syncModeFields();
  mdeForm.requestSubmit();
}
