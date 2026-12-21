/* Modular Diesel Engine model: power, fuel, parts and pollution for any build.
 *
 * JavaScript port (via a Python port) of src/data/versions/1.0/special_recipes/modular_diesel_engine.ts from
 * https://github.com/Pollywrath/Industrialist-Production-Calculator
 *
 * MIT License, Copyright (c) 2026 Pollywrath. Permission is hereby granted, free of charge, to any person
 * obtaining a copy of this software and associated documentation files (the "Software"), to deal in the
 * Software without restriction, including without limitation the rights to use, copy, modify, merge, publish,
 * distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions: The above copyright notice and this permission
 * notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED
 * "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED.
 *
 * Differences from the original: no flywheels (the wiki calls them cosmetic), and the generator count is
 * always the best one for the torque, as the calculator's autocomplete picks it.
 */

// liters of fuel per 13.5 units of cylinder work: better diesel burns slower, power is the same
export const FUEL_RATE = { "Refined Diesel": 690, "Diesel": 540, "Poor Quality Diesel": 420, "Crude Diesel": 300 };
export const POLLUTION_PER_EXHAUST = 0.648; // %/h
export const PARTS = ["controller", "cylinders", "generators", "exhausts", "fuel_inputs", "air_inputs",
  "crankshafts", "sideways"];
export const PART_NAME = {
  controller: "Diesel Engine Controller", cylinders: "Diesel Engine Cylinder",
  generators: "Diesel Engine Generator", exhausts: "Diesel Engine Exhaust",
  fuel_inputs: "Diesel Engine Fuel Input", air_inputs: "Diesel Engine Air Input",
  crankshafts: "Diesel Engine Crankshaft", sideways: "Diesel Engine Crankshaft Sideways",
};
// money, from the Industrialist wiki's machine pages
export const PART_COST = {
  controller: 9000, cylinders: 4000, generators: 6000, exhausts: 4500, fuel_inputs: 4500, air_inputs: 4500,
  crankshafts: 4000, sideways: 600,
};

const sumInt = (n) => n * (n + 1) / 2;
const sumSq = (n) => n * (n + 1) * (2 * n + 1) / 6;

export function cylMap(cyl) {
  // base torque of `cyl` cylinders: each of the first 12 adds less, the rest add 20
  const n = Math.max(0, Math.floor(cyl));
  const low = Math.min(n, 12);
  return 40 * low - 2 * sumSq(low) / 15 + Math.max(0, n - 12) * 20;
}

export function sinFactor(cyl) {
  return Math.abs(Math.sin(0.1 * cyl)) + 0.5 + 0.005 * cyl;
}

const effCache = new Map();
export function efficiency(crankshafts) {
  const n = Math.max(0, Math.floor(crankshafts));
  let v = effCache.get(n);
  if (v === undefined) {
    let base = 99.0;
    v = null;
    for (let i = 1; i <= n; i++) {
      base -= 1 / Math.sqrt(i);
      if (base <= 10) { v = 10.0; break; }
    }
    if (v === null) v = Math.min(99.0, Math.max(10.0, base));
    effCache.set(n, v);
  }
  return v;
}

function torqueMapSum(n) {
  // generator output curve: sum of per-torque-unit power for torque 1..n on one generator
  n = Math.max(0, Math.floor(n));
  let s = Math.min(n, 22) * 5;
  if (n > 22) s += (sumSq(Math.min(n, 90)) - sumSq(22)) / 100;
  if (n > 90) {
    const e = Math.min(n, 125);
    s += 2 * (sumInt(e) - sumInt(90)) - 100 * (e - 90);
  }
  if (n > 125) s += Math.max(0, Math.min(n, 170) - 125) * 150;
  if (n > 170) {
    const e = Math.min(n, 249);
    s += (e - 170) * 200 - (sumSq(e - 100) - sumSq(70)) / 100;
  }
  if (n > 249) s -= (n - 249) * 25;
  return s;
}

const unitCache = new Map();
function unitPower(torque) {
  let v = unitCache.get(torque);
  if (v === undefined) {
    v = Math.max(0, Math.floor(torqueMapSum(torque) * 2.6)) * 30;
    unitCache.set(torque, v);
  }
  return v;
}

function generatorPower(torque, gens) {
  const t = Math.max(0, Math.ceil(torque));
  const per = Math.floor(t / gens);
  const rem = t - per * gens;
  return (gens - rem) * unitPower(per) + rem * unitPower(per + 1);
}

const genCache = new Map();
function bestGenerators(torque, maxTorque) {
  // generator count giving the most power (the calculator's interval search); only rounded-up torques matter
  const t = Math.max(0, Math.ceil(torque));
  const most = Math.max(1, Math.ceil(maxTorque));
  const key = t * 100000 + most;
  let best = genCache.get(key);
  if (best !== undefined) return best;
  let g = 1, bestP = generatorPower(t, 1);
  best = 1;
  while (g <= most) {
    const per = Math.floor(t / g);
    let end = per <= 0 ? most : Math.min(most, Math.floor(t / per));
    end = Math.max(g, end);
    const slope = (per + 1) * unitPower(per) - per * unitPower(per + 1);
    const cand = slope > 0 ? end : g;
    const p = generatorPower(t, cand);
    if (p > bestP) { best = cand; bestP = p; }
    g = end + 1;
  }
  genCache.set(key, best);
  return best;
}

/** One engine: power MF/s, fuel L/s, pollution %/h and the minimum parts for it to run. */
export function engine(cylinders, throttle, afr, fuel = "Refined Diesel") {
  const base = cylMap(cylinders);
  const maxT = base * 14 / afr;
  const torque = maxT * throttle / 100;
  const load = base ? Math.min(1.0, Math.max(0.0, torque * torque / (base * base))) : 0.0;
  const ratio = (torque + 1) / (base + 1);
  const sf = sinFactor(cylinders);
  const fuelUse = cylinders * ratio * sf * load * 13.5 / FUEL_RATE[fuel];
  const air = cylinders * sf * ratio * 30 * load;
  const gens = bestGenerators(torque, maxT);
  const airIn = Math.max(1, Math.ceil(air / 200));
  const fuelIn = Math.max(1, Math.ceil(fuelUse / 0.7));
  const side = Math.max(0, Math.ceil((gens - 2) / 2));
  const minExhausts = (cranks) => {
    const total = cylinders * ratio * sf * 30 * load * load * (1 - efficiency(cranks) / 100);
    return Math.max(1, Math.ceil(total / 200));
  };
  let cranks = 1, exh = minExhausts(1);
  for (let i = 0; i < 32; i++) { // crankshafts hold every side part; more crankshafts cut exhaust, so iterate
    const nc = Math.max(1, Math.ceil((cylinders + exh + airIn + fuelIn + side - 2) / 2) + side);
    const ne = minExhausts(nc);
    if (nc === cranks && ne === exh) break;
    cranks = nc; exh = ne;
  }
  return {
    cylinders, throttle, afr, fuel, torque,
    power: generatorPower(torque, gens), fuelUse,
    pollution: POLLUTION_PER_EXHAUST * exh,
    parts: { controller: 1, cylinders, generators: gens, exhausts: exh, fuel_inputs: fuelIn, air_inputs: airIn,
      crankshafts: cranks, sideways: side },
  };
}
