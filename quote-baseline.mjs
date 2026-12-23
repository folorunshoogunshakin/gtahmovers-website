// Quote baseline: re-runs the website estimator (engine.mjs + config.mjs) on a
// lead's answers and explains every step, then turns the result into editable
// price lines. Basis "low" is the minimum of the range the customer saw.
// Pure functions, no network.

import { CONFIG } from "./config.mjs";
import { estimate, accessFactor, isPeakDate } from "./engine.mjs";

const r2 = (n) => Math.round(n * 100) / 100;
const cents = (n) => Math.round(n * 100);
const $ = (n) => "$" + r2(n).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (n) => Math.round(n * 1000) / 10 + "%";

export const HOME_SIZES = Object.entries(CONFIG.homeSizes).map(([key, v]) => ({ key, label: v.label, manual: !!v.manual }));

export function normalizeBaselineInput(raw = {}) {
  const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
  return {
    homeSize: typeof raw.homeSize === "string" ? raw.homeSize : "",
    distanceKm: Math.max(0, num(raw.distanceKm)),
    stairsFlights: Math.max(0, Math.floor(num(raw.stairsFlights))),
    elevatorStatus: ["not_needed", "booked", "none", "shared"].includes(raw.elevatorStatus) ? raw.elevatorStatus : "not_needed",
    packingRequired: raw.packingRequired === true || raw.packingRequired === "true" || raw.packingRequired === 1,
    heavyItems: Math.max(0, Math.floor(num(raw.heavyItems))),
    moveDate: typeof raw.moveDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.moveDate) ? raw.moveDate : null,
  };
}

function accessParts(input, cfg) {
  const a = cfg.access, parts = [];
  if (input.elevatorStatus === "none") parts.push(["No elevator", a.elevatorNone]);
  if (input.elevatorStatus === "shared") parts.push(["Shared elevator", a.elevatorShared]);
  if (input.stairsFlights > 1) parts.push([`${input.stairsFlights - 1} extra flight${input.stairsFlights > 2 ? "s" : ""} of stairs`, a.perExtraFlight * (input.stairsFlights - 1)]);
  if (input.packingRequired) parts.push(["Packing service", a.packing]);
  return parts;
}

// basis: "low" (minimum of the range, default) or "high".
export function buildBaseline(rawInput, { basis = "low", cfg = CONFIG } = {}) {
  basis = basis === "high" ? "high" : "low";
  const input = normalizeBaselineInput(rawInput);
  const est = estimate(input, cfg);
  if (est.status !== "ok") return { status: est.status, reason: est.reason || null, errors: est.errors || null, message: est.message || (est.errors || []).join(". ") };

  const home = cfg.homeSizes[input.homeSize];
  const factor = accessFactor(input, cfg);
  const parts = accessParts(input, cfg);
  const peak = isPeakDate(input.moveDate, cfg);
  const pm = peak ? 1 + cfg.peak.surcharge : 1;
  const heavyEach = (cfg.heavyItem.low + cfg.heavyItem.high) / 2;
  const heavy = input.heavyItems * heavyEach;
  const target = basis === "high" ? est.high : est.low;
  const steps = [], lines = [], notes = [], assumptions = [];
  const step = (label, formula, amount) => steps.push({ label, formula, amount_cents: amount == null ? null : cents(amount) });

  const accessText = parts.length ? parts.map(([n, v]) => `${n} +${pct(v)}`).join(", ") : "no adjustments";
  const jt = est.jobType;

  if (jt === "local") {
    const spanMode = cfg.rangeMode === "scenarioSpan";
    const idx = basis === "high" ? 1 : 0;
    const baseHours = spanMode ? home.hours[idx] : (home.hours[0] + home.hours[1]) / 2;
    const crew = spanMode ? home.crew[idx] : null;
    const rate = spanMode ? cfg.crewRates[crew] : (cfg.crewRates[home.crew[0]] + cfg.crewRates[home.crew[1]]) / 2;
    const minH = spanMode ? cfg.minHours[crew] : Math.max(...home.crew.map((c) => cfg.minHours[c]));
    const k = spanMode ? 1 : (basis === "high" ? cfg.range.high : cfg.range.low);
    const adj = r2(Math.max(baseHours * factor, minH));
    const labour = adj * rate, travel = cfg.travelHours * rate;
    step("Home size", `${home.label}: typical ${home.hours[0]} to ${home.hours[1]} hours`, null);
    step(basis === "high" ? "Hours used (top of range)" : "Hours used (bottom of range)", `${baseHours} hours${crew ? ", " + crew + " movers" : ""}`, null);
    step("Access factor", `1.00 + ${accessText} = ${factor.toFixed(2)}`, null);
    step("Adjusted hours", `max(${baseHours} x ${factor.toFixed(2)}, minimum ${minH} h) = ${adj} hours`, null);
    step("Crew labour", `${adj} h x ${$(rate)}/h`, labour);
    step("Travel and truck fee", `${cfg.travelHours} h x ${$(rate)}/h, charged once`, travel);
    if (heavy) step("Heavy or specialty items", `${input.heavyItems} x ${$(heavyEach)} (midpoint of ${$(cfg.heavyItem.low)} to ${$(cfg.heavyItem.high)})`, heavy);
    if (peak) step("Peak-date surcharge", `+${pct(cfg.peak.surcharge)} on the last 3 and first 2 days of May to September`, (labour + travel + heavy) * cfg.peak.surcharge);
    if (k !== 1) step(basis === "high" ? "Top of range" : "Bottom of range", `x ${k}`, null);
    lines.push({ label: `Crew labour, ${crew || "3"} movers`, detail: `${adj} hours at ${$(rate)} per hour${parts.length ? ", includes access allowance" : ""}`, qty: adj, unit_cents: cents(rate * k * pm) });
    lines.push({ label: "Travel and truck fee", detail: "One hour at the crew rate", qty: 1, unit_cents: cents(travel * k * pm) });
    if (heavy) lines.push({ label: "Heavy or specialty items", detail: "Extra handling and equipment", qty: input.heavyItems, unit_cents: cents(heavyEach * k * pm) });
    assumptions.push("Local moves are priced by the hour. The minimum uses the lowest hours and smallest crew in the blueprint table for this home size.");
  } else if (jt === "corridor") {
    const flat = cfg.corridorTiers[home.corridorTier];
    const k = basis === "high" ? cfg.range.high : cfg.range.low;
    const base = cfg.corridorUsesAccessFactor ? flat * factor : flat;
    step("Home size", `${home.label}: corridor tier ${home.corridorTier}`, null);
    step("Corridor flat rate", `${$(flat)} (tier ${home.corridorTier})`, flat);
    step("Access factor", `1.00 + ${accessText} = ${factor.toFixed(2)}${cfg.corridorUsesAccessFactor ? "" : " (not applied to corridor rates)"}`, base - flat);
    if (heavy) step("Heavy or specialty items", `${input.heavyItems} x ${$(heavyEach)}`, heavy);
    if (peak) step("Peak-date surcharge", `+${pct(cfg.peak.surcharge)}`, (base + heavy) * cfg.peak.surcharge);
    step(basis === "high" ? "Top of range" : "Bottom of range", `subtotal x ${k}`, null);
    lines.push({ label: "Moving service, corridor rate", detail: `${home.label}${parts.length ? ", includes access allowance" : ""}`, qty: 1, unit_cents: cents(base * pm * k) });
    if (heavy) lines.push({ label: "Heavy or specialty items", detail: "Extra handling and equipment", qty: input.heavyItems, unit_cents: cents(heavyEach * pm * k) });
  } else {
    const ld = cfg.longDistance, k = basis === "high" ? cfg.range.high : cfg.range.low;
    const b = { ...est.breakdown, loadHours: r2(est.breakdown.loadHours), unloadHours: r2(est.breakdown.unloadHours), returnHours: r2(est.breakdown.returnHours) };
    const sc = (x) => x * pm * k;
    step("Home size", `${home.label}: typical ${home.hours[0]} to ${home.hours[1]} hours`, null);
    step("Access factor", `1.00 + ${accessText} = ${factor.toFixed(2)}`, null);
    step("Load labour", `${b.loadHours} h x ${$(b.loadLabour / est.breakdown.loadHours)}/h`, b.loadLabour);
    step("Line haul", `${input.distanceKm} km x ${$(ld.lineHaulPerKm)}/km`, b.lineHaul);
    step("Driver return", `${b.returnHours} h x ${$(ld.driverReturnRate)}/h`, b.driverReturn);
    step("Unload labour", `${b.unloadHours} h (${pct(ld.unloadShareOfLoad)} of load hours) x crew rate`, b.unloadLabour);
    step("Fuel surcharge", `${pct(ld.fuelSurchargePct)} of line haul`, b.fuelSurcharge);
    step("Accommodation", `${b.overnights} overnight${b.overnights > 1 ? "s" : ""} x ${$(ld.overnightCost)}`, b.accommodation);
    step("Materials", `allowance for ${home.label.toLowerCase()}, cost plus ${pct(cfg.materialsMarkup)}`, b.materials);
    if (b.contingency) step("Contingency", `${pct(ld.contingencyPct)} of the subtotal`, b.contingency);
    if (heavy) step("Heavy or specialty items", `${input.heavyItems} x ${$(heavyEach)}`, heavy);
    if (peak) step("Peak-date surcharge", `+${pct(cfg.peak.surcharge)}`, (b.total + heavy) * cfg.peak.surcharge);
    step(basis === "high" ? "Top of range" : "Bottom of range", `subtotal x ${k}`, null);
    lines.push({ label: "Load labour", detail: `${b.loadHours} hours`, qty: 1, unit_cents: cents(sc(b.loadLabour)) });
    lines.push({ label: "Line haul", detail: `${input.distanceKm} km`, qty: 1, unit_cents: cents(sc(b.lineHaul)) });
    lines.push({ label: "Driver return trip", detail: `${b.returnHours} hours`, qty: 1, unit_cents: cents(sc(b.driverReturn)) });
    lines.push({ label: "Unload labour", detail: `${b.unloadHours} hours`, qty: 1, unit_cents: cents(sc(b.unloadLabour)) });
    lines.push({ label: "Fuel surcharge", detail: "", qty: 1, unit_cents: cents(sc(b.fuelSurcharge)) });
    lines.push({ label: "Accommodation for the crew", detail: `${b.overnights} overnight${b.overnights > 1 ? "s" : ""}`, qty: 1, unit_cents: cents(sc(b.accommodation)) });
    lines.push({ label: "Packing materials and supplies", detail: "", qty: 1, unit_cents: cents(sc(b.materials)) });
    if (b.contingency) lines.push({ label: "Long-distance allowance", detail: "Covers road, weather and delivery-day variables", qty: 1, unit_cents: cents(sc(b.contingency)) });
    if (heavy) lines.push({ label: "Heavy or specialty items", detail: "Extra handling and equipment", qty: input.heavyItems, unit_cents: cents(sc(heavyEach)) });
    assumptions.push("Long-distance moves are priced from a documented inventory. The website range is indicative, so confirm the inventory before you lock a price.");
    if (est.breakdown && cfg.longDistance.contingencyFromKm < 800) assumptions.push(`Contingency is applied from ${cfg.longDistance.contingencyFromKm} km (a settings choice in config.mjs).`);
  }
  if (input.packingRequired) notes.push("The customer asked for packing. The access factor covers the extra time, but materials are separate: add a line for boxes and supplies (cost plus 45 percent).");
  if (input.heavyItems) notes.push("Heavy or specialty items are estimated at the midpoint. Ask for photos before you firm up the price.");
  if (jt === "long_distance") notes.push("Get a documented inventory (the customer can list it on their quote page) before confirming a long-distance price.");
  if (peak) notes.push("The move date falls on a peak date, so a 10 percent surcharge is included.");

  const lineSum = lines.reduce((s, l) => s + Math.round(l.qty * l.unit_cents), 0);
  return {
    status: "ok", basis, job_type: jt, inputs: input, suggested_crew: jt === "local" && cfg.rangeMode === "scenarioSpan" ? home.crew[basis === "high" ? 1 : 0] : (home.crew ? home.crew[basis === "high" ? 1 : 0] : null),
    estimate: { low_cents: cents(est.low), high_cents: cents(est.high), display_low: est.display.low, display_high: est.display.high },
    target_cents: cents(target), lines_cents: lineSum, steps, lines, notes, assumptions,
  };
}
