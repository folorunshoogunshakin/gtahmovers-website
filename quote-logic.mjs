// Pure logic for final quotes: ids, tokens, validation, totals, status.
// No network, no database, no HTML. Everything here is unit tested.

import { QUOTE_CONFIG as Q } from "./quote-config.mjs";

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

// ---------- ids and tokens ----------
const ID_CHARS = "abcdefghijklmnopqrstuvwxyz0123456789";
const TOKEN_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

// Unbiased random string (rejection sampling), from the platform CSPRNG.
export function randomString(chars, length, getRandomValues = (a) => crypto.getRandomValues(a)) {
  const limit = 256 - (256 % chars.length);
  let out = "";
  while (out.length < length) {
    const bytes = getRandomValues(new Uint8Array(length * 2));
    for (const b of bytes) {
      if (b >= limit) continue;
      out += chars[b % chars.length];
      if (out.length === length) break;
    }
  }
  return out;
}
export const newQuoteId = (rnd) => "qt_" + randomString(ID_CHARS, 10, rnd);
export const newToken = (rnd) => randomString(TOKEN_CHARS, 32, rnd); // about 190 bits

export async function sha256Hex(text) {
  return hex(await crypto.subtle.digest("SHA-256", enc.encode(text)));
}
export const hashToken = (token) => sha256Hex("gtah-quote-token:" + token);

export function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export const ID_RE = /^qt_[a-z0-9]{10}$/;
export const TOKEN_RE = /^[A-Za-z0-9]{32}$/;

// Stable JSON so the same content always gives the same fingerprint.
export function canonicalJson(v) {
  if (Array.isArray(v)) return "[" + v.map(canonicalJson).join(",") + "]";
  if (v && typeof v === "object") {
    return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + canonicalJson(v[k])).join(",") + "}";
  }
  return JSON.stringify(v);
}
export const contentFingerprint = (content) => sha256Hex(canonicalJson(content));

// ---------- dates (America/Toronto) ----------
const TZ = "America/Toronto";
function torontoParts(date) {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
  const o = {};
  for (const p of f.formatToParts(date)) o[p.type] = p.value;
  return { y: +o.year, m: +o.month, d: +o.day, hh: +o.hour, mm: +o.minute, ss: +o.second };
}
export function torontoToday(now) {
  const p = torontoParts(now);
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}
export const isDateStr = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T12:00:00Z")) && new Date(s + "T12:00:00Z").toISOString().startsWith(s);

// The instant a "valid until" date ends: 23:59:59 Toronto time that day.
export function endOfDayToronto(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  for (const off of [4, 5]) {
    const t = new Date(Date.UTC(y, m - 1, d, 23 + off, 59, 59));
    const p = torontoParts(t);
    if (p.y === y && p.m === m && p.d === d && p.hh === 23 && p.mm === 59) return t;
  }
  return new Date(Date.UTC(y, m - 1, d, 28, 59, 59));
}
export function daysBetween(fromStr, toStr) {
  return Math.round((Date.parse(toStr + "T12:00:00Z") - Date.parse(fromStr + "T12:00:00Z")) / 86400000);
}
export function addDays(dateStr, n) {
  const t = new Date(Date.parse(dateStr + "T12:00:00Z") + n * 86400000);
  return t.toISOString().slice(0, 10);
}
export function formatDateLong(dateStr) {
  if (!isDateStr(dateStr)) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", weekday: "long", year: "numeric", month: "long", day: "numeric" }).format(new Date(dateStr + "T12:00:00Z"));
}
export function formatDateShort(dateStr) {
  if (!isDateStr(dateStr)) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }).format(new Date(dateStr + "T12:00:00Z"));
}
export function formatDateTimeToronto(iso) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
}

// ---------- money ----------
export const dollarsToCents = (d) => Math.round(Number(d) * 100);
export function money(cents, { cents: showCents = true } = {}) {
  const v = (cents || 0) / 100;
  return new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD", currencyDisplay: "narrowSymbol", minimumFractionDigits: showCents ? 2 : 0, maximumFractionDigits: showCents ? 2 : 0 }).format(v);
}

// ---------- totals ----------
export function isPeakMonth(dateStr) {
  if (!isDateStr(dateStr)) return false;
  return Q.deposit.peakMonths.includes(Number(dateStr.slice(5, 7)));
}

export function depositPctFor(moveDate, override) {
  if (typeof override === "number" && override > 0 && override <= 1) return override;
  return isPeakMonth(moveDate) ? Q.deposit.peakPct : Q.deposit.pct;
}

// pricing: { type: "flat" | "hourly", lines: [{label, detail, qty, unit_cents}],
//            hourly: { rate_cents, hours_low, hours_high } }
export function computeTotals(pricing, moveDate, depositPctOverride) {
  const lines = (pricing.lines || []).map((l) => ({ ...l, line_cents: Math.round(l.qty * l.unit_cents) }));
  const linesCents = lines.reduce((s, l) => s + l.line_cents, 0);
  const hstOf = (n) => Math.round(n * Q.hstRate);
  const pct = depositPctFor(moveDate, depositPctOverride);
  const out = { type: pricing.type, lines, lines_cents: linesCents, deposit_pct: pct, hst_rate: Q.hstRate };

  if (pricing.type === "hourly") {
    const h = pricing.hourly;
    const labourLow = Math.round(h.rate_cents * h.hours_low);
    const labourHigh = Math.round(h.rate_cents * h.hours_high);
    const subLow = linesCents + labourLow;
    const subHigh = linesCents + labourHigh;
    const cap = Math.round(subHigh * Q.notToExceedFactor);
    Object.assign(out, {
      labour_low_cents: labourLow, labour_high_cents: labourHigh,
      subtotal_low_cents: subLow, subtotal_high_cents: subHigh,
      hst_low_cents: hstOf(subLow), hst_high_cents: hstOf(subHigh),
      total_low_cents: subLow + hstOf(subLow), total_high_cents: subHigh + hstOf(subHigh),
      cap_subtotal_cents: cap, cap_hst_cents: hstOf(cap), cap_total_cents: cap + hstOf(cap),
    });
    out.headline_cents = out.total_high_cents; // deposit is a share of the high estimate
  } else {
    out.subtotal_cents = linesCents;
    out.hst_cents = hstOf(linesCents);
    out.total_cents = linesCents + out.hst_cents;
    out.headline_cents = out.total_cents;
  }
  out.deposit_cents = Math.round(out.headline_cents * pct);
  out.balance_cents = out.headline_cents - out.deposit_cents;
  return out;
}

// ---------- validation ----------
const str = (v, max) => (typeof v === "string" ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max) : "");
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function list(v, maxItems, maxLen) {
  if (!Array.isArray(v)) return [];
  return v.map((x) => str(x, maxLen)).filter(Boolean).slice(0, maxItems);
}

export function normalizeQuoteInput(raw, { now = new Date() } = {}) {
  const errors = [];
  const r = raw && typeof raw === "object" ? raw : {};
  const c = r.customer || {};
  const tidyName = (n) => (n && (n === n.toUpperCase() || n === n.toLowerCase()) ? n.toLowerCase().replace(/(^|[\s\-'])([a-z])/g, (m, a, b) => a + b.toUpperCase()) : n);
  const customer = { name: tidyName(str(c.name, 120)), email: str(c.email, 200).toLowerCase(), phone: str(c.phone, 40) };
  if (!customer.name) errors.push("Customer name is required.");
  if (!EMAIL_RE.test(customer.email)) errors.push("A valid customer email is required.");

  const mv = r.move || {};
  const place = (p) => ({ city: str(p && p.city, 80), address: str(p && p.address, 200), type: str(p && p.type, 60), notes: str(p && p.notes, 400) });
  const move = { from: place(mv.from), to: place(mv.to), date: str(mv.date, 10), window: str(mv.window, 60), distance_km: Number.isFinite(+mv.distance_km) && +mv.distance_km > 0 ? Math.round(+mv.distance_km) : null };
  if (!move.from.city) errors.push("Origin city is required.");
  if (!move.to.city) errors.push("Destination city is required.");
  if (!isDateStr(move.date)) errors.push("Move date must be a valid date.");
  else if (move.date < torontoToday(now)) errors.push("Move date is in the past. Check the date.");

  const p = r.pricing || {};
  const type = p.type === "hourly" ? "hourly" : "flat";
  const lines = [];
  for (const l of Array.isArray(p.lines) ? p.lines.slice(0, 30) : []) {
    const label = str(l && l.label, 120);
    if (!label) continue;
    const qty = Number(l.qty);
    const unit = Math.round(Number(l.unit_cents));
    if (!Number.isFinite(qty) || qty <= 0 || qty > 1000) { errors.push(`Line "${label}": quantity must be between 0 and 1000.`); continue; }
    if (!Number.isFinite(unit) || unit < -5_000_000 || unit > 5_000_000) { errors.push(`Line "${label}": price is out of range.`); continue; }
    lines.push({ label, detail: str(l.detail, 240), qty, unit_cents: unit });
  }
  const pricing = { type, lines };
  if (type === "hourly") {
    const h = p.hourly || {};
    const rate = Math.round(Number(h.rate_cents));
    const lo = Number(h.hours_low);
    const hi = Number(h.hours_high);
    if (!(rate > 0 && rate <= 100_000)) errors.push("Hourly rate must be between $0 and $1,000.");
    if (!(lo > 0 && hi >= lo && hi <= 100)) errors.push("Hours must be positive and the high estimate must be at least the low estimate.");
    pricing.hourly = { rate_cents: rate, hours_low: lo, hours_high: hi };
    if (!lines.length && !(rate > 0)) errors.push("Add at least one price line.");
  } else if (!lines.length) {
    errors.push("Add at least one price line.");
  }
  if (type === "flat" && lines.reduce((s, l) => s + Math.round(l.qty * l.unit_cents), 0) <= 0) errors.push("The flat total must be above $0.");

  const inventory = [];
  for (const room of Array.isArray(r.inventory) ? r.inventory.slice(0, 25) : []) {
    const name = str(room && room.room, 60);
    const items = normalizeItems(room && room.items, 120);
    if (name && items.length) inventory.push({ room: name, items });
  }
  const boxes = normalizeBoxes(r.boxes);

  let validUntil = str(r.valid_until, 10);
  if (!validUntil) validUntil = addDays(torontoToday(now), Q.defaultValidDays);
  if (!isDateStr(validUntil)) errors.push("Valid-until must be a valid date.");
  else if (validUntil < torontoToday(now)) errors.push("Valid-until cannot be in the past.");

  let depositPct = r.deposit_pct == null || r.deposit_pct === "" ? null : Number(r.deposit_pct);
  if (depositPct != null && !(depositPct > 0 && depositPct <= 1)) { errors.push("Deposit percent must be between 1 and 100."); depositPct = null; }

  const content = {
    customer,
    lead_id: Number.isInteger(+r.lead_id) && +r.lead_id > 0 ? +r.lead_id : null,
    service: str(r.service, 80) || "Residential move",
    move,
    crew: Number.isInteger(+r.crew) && +r.crew > 0 && +r.crew <= 12 ? +r.crew : null,
    truck: str(r.truck, 60),
    pricing,
    deposit_pct: depositPct,
    inclusions: list(r.inclusions, 20, 160),
    access: list(r.access, 20, 200),
    special_items: list(r.special_items, 30, 120),
    extras: list(r.extras, 20, 200),
    inventory,
    boxes,
    require_inventory: r.require_inventory !== false,
    baseline: normalizeBaselineRecord(r.baseline),
    message: str(r.message, 1200),
    valid_until: validUntil,
  };
  if (!content.inclusions.length) content.inclusions = [...Q.defaultInclusions];

  if (errors.length) return { ok: false, errors };
  const totals = computeTotals(content.pricing, content.move.date, content.deposit_pct);
  if (totals.headline_cents <= 0) return { ok: false, errors: ["The quote total must be above $0."] };
  return { ok: true, content, totals };
}

// ---------- status ----------
// Stored status: draft | sent | viewed | accepted | withdrawn | superseded
// Shown status adds "expired" for open quotes past their date.

// ---------- inventory, boxes and the customer's packing declaration ----------
export const BOX_SIZES = [["small", "Small"], ["medium", "Medium"], ["large", "Large"], ["wardrobe", "Wardrobe"]];
const cleanInt = (v, max) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n > 0 ? Math.min(n, max) : 0; };

// "Lamp x2" or "Lamp ×2" -> { name: "Lamp", qty: 2 }. Anything else is one item.
export function parseItemToken(text) {
  const t = str(text, 120);
  if (!t) return null;
  const m = t.match(/^(.*?)\s*[x\u00D7]\s*(\d{1,3})$/i);
  const name = str(m ? m[1] : t, 80);
  return name ? { name, qty: m ? Math.max(1, +m[2]) : 1 } : null;
}

// Accepts strings or { name, qty, by }. by is "us" (we pack) or "you" (customer packs).
export function normalizeItems(v, maxItems = 120) {
  const out = [];
  for (const it of Array.isArray(v) ? v.slice(0, maxItems) : []) {
    if (typeof it === "string") { const p = parseItemToken(it); if (p) out.push({ ...p, by: "us" }); continue; }
    const name = str(it && it.name, 80);
    if (name) out.push({ name, qty: cleanInt(it.qty, 999) || 1, by: it.by === "you" ? "you" : "us" });
  }
  return out;
}

// [{ size, we, you }] for sizes with a non-zero count. we = boxes we pack, you = boxes the customer packs.
export function normalizeBoxes(v) {
  const out = [];
  for (const [key] of BOX_SIZES) {
    const row = (Array.isArray(v) ? v : []).find((b) => b && b.size === key);
    const we = cleanInt(row && row.we, 999), you = cleanInt(row && row.you, 999);
    if (we || you) out.push({ size: key, we, you });
  }
  return out;
}

export function inventoryCounts(inventory = []) {
  let items = 0, you = 0;
  for (const r of inventory) for (const i of r.items) { const q = typeof i === "string" ? 1 : i.qty || 1; items += q; if (i && i.by === "you") you += q; }
  return { rooms: inventory.length, items, you_items: you, we_items: items - you };
}

export function boxTotals(boxes = []) {
  return boxes.reduce((a, b) => ({ we: a.we + (b.we || 0), you: a.you + (b.you || 0) }), { we: 0, you: 0 });
}

// What the customer tells us on the page: boxes and items they pack themselves,
// their inventory by room, and valuables. Accepts the form shape (items_text,
// rooms[].items_text, valuables_text) and the stored shape (items arrays).
function itemsFrom(arr, text, max) {
  const out = [];
  const pieces = Array.isArray(arr) ? arr.map((i) => (typeof i === "string" ? i : i && i.name ? i.name + (i.qty > 1 ? " x" + i.qty : "") : "")) : String(typeof text === "string" ? text.slice(0, 4000) : "").split(/[\n,;]+/);
  for (const piece of pieces) { const it = parseItemToken(piece); if (it) out.push(it); if (out.length >= max) break; }
  return out;
}
export function parseValuable(text) {
  const t = str(text, 160);
  if (!t) return null;
  if (/\s[x\u00D7]\s*\d{1,3}$/i.test(t)) return { name: str(t, 100), value: null }; // "Treadmill x2" is a quantity, not a price
  const m = t.match(/^(.*?)(?:\s*[\-\u2013:,]\s*\$?\s*|\s*\$\s*|\s+)(\d[\d,]*(?:\.\d{1,2})?)\s*$/);
  let name = str(m ? m[1] : t, 100), value = null;
  if (m) {
    const n = Math.round(Number(m[2].replace(/,/g, "")));
    const hadMark = /[\-\u2013:,$]/.test(t.slice(m[1].length));
    if (Number.isFinite(n) && (hadMark || n >= 50)) value = Math.min(10_000_000, n); else name = str(t, 100);
  }
  return name ? { name, value } : null;
}
export function normalizeDeclaration(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const boxes = {};
  for (const [key] of BOX_SIZES) boxes[key] = cleanInt(r.boxes && r.boxes[key], 500);
  const rooms = [];
  for (const rm of Array.isArray(r.rooms) ? r.rooms.slice(0, 25) : []) {
    const name = str(rm && rm.room, 60);
    const items = itemsFrom(rm && rm.items, rm && rm.items_text, 80);
    if (name && items.length) rooms.push({ room: name, items });
  }
  let valuables = [];
  if (Array.isArray(r.valuables)) valuables = r.valuables.map((v) => (v && typeof v === "object" ? parseValuable(v.name + (v.value != null ? " " + v.value : "")) : parseValuable(String(v)))).filter(Boolean).slice(0, 30);
  else valuables = String(typeof r.valuables_text === "string" ? r.valuables_text.slice(0, 3000) : "").split(/\n+/).map(parseValuable).filter(Boolean).slice(0, 30);
  return { boxes, items: itemsFrom(r.items, r.items_text, 80), rooms, valuables, note: str(r.note, 500) };
}
export const declarationIsEmpty = (d) => !d || (!d.items.length && !d.rooms.length && !d.valuables.length && !Object.values(d.boxes).some(Boolean) && !d.note);
export const declaredItemCount = (d) => (d ? d.rooms.reduce((n, r) => n + r.items.reduce((m, i) => m + i.qty, 0), 0) + d.items.reduce((m, i) => m + i.qty, 0) : 0);

// Internal record of how a firm quote started from the website estimator. Never shown to the customer.
function normalizeBaselineRecord(b) {
  if (!b || typeof b !== "object" || !b.job_type || !Array.isArray(b.steps)) return null;
  const n = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0);
  const i = b.inputs || {};
  return {
    basis: b.basis === "high" ? "high" : "low", job_type: str(b.job_type, 20), target_cents: n(b.target_cents),
    estimate: { low_cents: n(b.estimate && b.estimate.low_cents), high_cents: n(b.estimate && b.estimate.high_cents), display_low: n(b.estimate && b.estimate.display_low), display_high: n(b.estimate && b.estimate.display_high) },
    inputs: { homeSize: str(i.homeSize, 20), distanceKm: n(i.distanceKm), stairsFlights: n(i.stairsFlights), elevatorStatus: str(i.elevatorStatus, 20), packingRequired: !!i.packingRequired, heavyItems: n(i.heavyItems), moveDate: str(i.moveDate, 10) || null },
    steps: (Array.isArray(b.steps) ? b.steps : []).slice(0, 24).map((x) => ({ label: str(x && x.label, 80), formula: str(x && x.formula, 220), amount_cents: x && x.amount_cents != null && Number.isFinite(Number(x.amount_cents)) ? Math.round(Number(x.amount_cents)) : null })),
  };
}

export function effectiveStatus(row, now = new Date()) {
  if (row.status === "sent" || row.status === "viewed") {
    if (now > endOfDayToronto(row.valid_until)) return "expired";
  }
  return row.status;
}

export const STATUS_LABEL = {
  draft: "Draft", sent: "Sent", viewed: "Viewed", accepted: "Accepted",
  expired: "Expired", withdrawn: "Withdrawn", superseded: "Replaced",
};

export function firstName(name) {
  const f = (name || "").trim().split(/\s+/)[0] || "there";
  return f.length > 40 ? f.slice(0, 40) : f;
}

export function termsPoints() {
  return Q.terms.points.map((p) => ({ title: p.title, body: p.body.replace("{refundHours}", String(Q.deposit.refundableUntilHours)) }));
}
