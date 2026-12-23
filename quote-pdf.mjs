// Builds the quote PDF (quote summary, terms, acceptance record, and a move-day
// inventory sheet for reconciliation). Pure JavaScript, no dependencies, so it runs
// inside the Worker. Standard Helvetica fonts only.

import { QUOTE_CONFIG as Q } from "./quote-config.mjs";
import { money, formatDateLong, formatDateTimeToronto, BOX_SIZES, boxTotals, inventoryCounts } from "./quote-logic.mjs";

const REG = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];
const PW = 612, PH = 792, M = 46, FOOT = 40;
const GREEN = [0.016, 0.314, 0.239], DEEP = [0.012, 0.188, 0.145], BRONZE = [0.576, 0.408, 0.224], INK = [0.086, 0.145, 0.122], MUTED = [0.337, 0.384, 0.357], LINE = [0.85, 0.86, 0.84], PALE = [0.973, 0.969, 0.949];

const CP1252 = { "\u2019": "'", "\u2018": "'", "\u201C": '"', "\u201D": '"', "\u2013": "-", "\u2014": "-", "\u2026": "...", "\u2022": "\x95", "\u00A0": " ", "\u2192": ">" };
function enc(s) {
  let out = "";
  for (const ch of String(s == null ? "" : s)) {
    const c = ch.charCodeAt(0);
    if (CP1252[ch] != null) out += CP1252[ch];
    else if (c >= 32 && c <= 255) out += ch;
    else if (c === 9 || c === 10 || c === 13) out += " ";
    else out += "?";
  }
  return out;
}
const esc = (s) => s.replace(/[\\()]/g, (m) => "\\" + m);
const f2 = (n) => (Math.round(n * 100) / 100).toString();

function width(str, size, bold) {
  const t = bold ? BOLD : REG;
  let w = 0;
  for (const ch of enc(str)) { const c = ch.charCodeAt(0); w += c >= 32 && c <= 126 ? t[c - 32] : 556; }
  return (w * size) / 1000;
}
function wrap(str, maxW, size, bold) {
  const out = [];
  for (const para of enc(str).split("\n")) {
    let line = "";
    for (const word of para.split(" ")) {
      const test = line ? line + " " + word : word;
      if (width(test, size, bold) <= maxW || !line) line = test; else { out.push(line); line = word; }
    }
    out.push(line);
  }
  return out;
}
function fit(str, maxW, size, bold) {
  let s = enc(str);
  if (width(s, size, bold) <= maxW) return s;
  while (s.length > 1 && width(s + "...", size, bold) > maxW) s = s.slice(0, -1);
  return s + "...";
}

class Doc {
  constructor() { this.pages = []; this.newPage(); }
  newPage() { this.cur = []; this.pages.push(this.cur); this.y = PH - M; }
  ensure(h) { if (this.y - h < FOOT + 14) this.newPage(); }
  color(c, stroke) { return `${f2(c[0])} ${f2(c[1])} ${f2(c[2])} ${stroke ? "RG" : "rg"}`; }
  text(s, x, y, { size = 10, bold = false, color = INK, align = "left" } = {}) {
    const t = enc(s);
    let px = x;
    if (align === "right") px = x - width(t, size, bold); else if (align === "center") px = x - width(t, size, bold) / 2;
    this.cur.push(`BT ${this.color(color)} /${bold ? "F2" : "F1"} ${size} Tf ${f2(px)} ${f2(y)} Td (${esc(t)}) Tj ET`);
  }
  rect(x, y, w, h, fill) { this.cur.push(`${this.color(fill)} ${f2(x)} ${f2(y)} ${f2(w)} ${f2(h)} re f`); }
  box(x, y, w, h, c = LINE) { this.cur.push(`${this.color(c, true)} 0.8 w ${f2(x)} ${f2(y)} ${f2(w)} ${f2(h)} re S`); }
  line(x1, y1, x2, y2, c = LINE, wd = 0.7) { this.cur.push(`${this.color(c, true)} ${wd} w ${f2(x1)} ${f2(y1)} m ${f2(x2)} ${f2(y2)} l S`); }
  para(s, { x = M, w = PW - 2 * M, size = 10, bold = false, color = INK, lead, after = 4 } = {}) {
    const L = lead || size * 1.35;
    for (const ln of wrap(s, w, size, bold)) { this.ensure(L); this.y -= L; this.text(ln, x, this.y + L * 0.28, { size, bold, color }); }
    this.y -= after;
  }
  heading(s) { this.ensure(64); this.y -= 18; this.text(s.toUpperCase(), M, this.y, { size: 8.5, bold: true, color: BRONZE }); this.y -= 6; this.line(M, this.y, PW - M, this.y); this.y -= 4; }
  bullets(items, { size = 9.5 } = {}) {
    for (const it of items) {
      const lines = wrap(it, PW - 2 * M - 14, size, false);
      this.ensure(lines.length * size * 1.35);
      this.y -= size * 1.35; this.text("\x95", M + 2, this.y + 1.5, { size, color: GREEN, bold: true });
      lines.forEach((ln, i) => { if (i) this.y -= size * 1.35; this.text(ln, M + 14, this.y + 1.5, { size }); });
      this.y -= 1.5;
    }
    this.y -= 3;
  }
  kv(label, value, { bold = false, size = 10 } = {}) {
    this.ensure(15); this.y -= 14;
    this.text(label, M, this.y, { size, color: MUTED });
    this.text(value, PW - M, this.y, { size, bold, align: "right" });
  }

  finish(footerLeft) {
    const n = this.pages.length;
    this.pages.forEach((p, i) => {
      this.cur = p;
      this.line(M, FOOT, PW - M, FOOT, LINE);
      this.text(footerLeft, M, FOOT - 13, { size: 8, color: MUTED });
      this.text(`Page ${i + 1} of ${n}`, PW - M, FOOT - 13, { size: 8, color: MUTED, align: "right" });
    });
    const objs = [];
    const add = (body) => { objs.push(body); return objs.length; };
    const catalogId = add(null), pagesId = add(null);
    const f1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    const f2id = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    const kids = [];
    for (const p of this.pages) {
      const stream = p.join("\n");
      const cid = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
      const pid = add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2id} 0 R >> >> /Contents ${cid} 0 R >>`);
      kids.push(pid);
    }
    objs[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
    objs[pagesId - 1] = `<< /Type /Pages /Kids [${kids.map((k) => k + " 0 R").join(" ")}] /Count ${kids.length} >>`;
    let out = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
    const offsets = [];
    objs.forEach((b, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${b}\nendobj\n`; });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("");
    out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalogId} 0 R /Info << /Title (${esc(enc(footerLeft))}) /Producer (GTAH Movers) >> >>\nstartxref\n${xref}\n%%EOF\n`;
    const bytes = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 255;
    return bytes;
  }
}

export function pdfToBase64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

const sizeLabel = Object.fromEntries(BOX_SIZES);

// accepted: { name, at, ip, hash, terms_version } or null. declaration: normalized customer declaration or null.
export function buildQuotePdf({ id, version = 1, content: c, totals: t, terms = null, accepted = null, declaration = null }) {
  const d = new Doc();
  const B = Q.business;

  // Header band
  d.rect(0, PH - 92, PW, 92, DEEP);
  d.text(B.name, M, PH - 44, { size: 24, bold: true, color: [1, 1, 1] });
  d.text(B.tagline, M, PH - 62, { size: 10.5, color: [0.84, 0.9, 0.87] });
  d.text(accepted ? "ACCEPTED QUOTE" : "QUOTE", PW - M, PH - 40, { size: 10, bold: true, color: [0.85, 0.72, 0.5], align: "right" });
  d.text(`${id}${version > 1 ? "  v" + version : ""}`, PW - M, PH - 58, { size: 13, bold: true, color: [1, 1, 1], align: "right" });
  d.text(B.phones.join("  |  ") + "  |  " + B.email, PW - M, PH - 76, { size: 8.5, color: [0.84, 0.9, 0.87], align: "right" });
  d.y = PH - 92 - 10;

  // Prepared for / move
  d.heading("Prepared for");
  d.para(c.customer.name, { bold: true, size: 12, after: 1 });
  d.para([c.customer.email, c.customer.phone].filter(Boolean).join("   "), { color: MUTED, after: 2 });

  d.heading("Your move");
  const place = (p) => [p.address, p.city].filter(Boolean).join(", ") + (p.type ? "  (" + p.type + ")" : "");
  d.kv("From", place(c.move.from)); d.kv("To", place(c.move.to));
  d.kv("Move date", formatDateLong(c.move.date) + (c.move.window ? ", " + c.move.window : ""), { bold: true });
  if (c.crew) d.kv("Crew", `${c.crew} movers`);
  if (c.truck) d.kv("Truck", c.truck);
  if (c.move.distance_km) d.kv("Distance", `about ${c.move.distance_km} km`);
  d.kv("Price type", t.type === "flat" ? "Flat price, binding for the scope listed" : "Hourly estimate with a not-to-exceed cap");

  // Price
  d.heading("Price");
  d.ensure(20);
  const colQ = PW - M - 120, colA = PW - M;
  d.y -= 13; d.text("ITEM", M, d.y, { size: 8, bold: true, color: MUTED }); d.text("QTY", colQ, d.y, { size: 8, bold: true, color: MUTED, align: "right" }); d.text("AMOUNT", colA, d.y, { size: 8, bold: true, color: MUTED, align: "right" });
  d.y -= 3; d.line(M, d.y, PW - M, d.y);
  for (const l of t.lines || []) {
    const lab = wrap(l.label + (l.detail ? "  -  " + l.detail : ""), colQ - M - 50, 9.5, false);
    d.ensure(lab.length * 13 + 4);
    lab.forEach((ln, i) => { d.y -= 13; d.text(ln, M, d.y, { size: 9.5 }); if (i === 0) { d.text(String(l.qty), colQ, d.y, { size: 9.5, align: "right" }); d.text(money(l.line_cents), colA, d.y, { size: 9.5, align: "right" }); } });
    d.y -= 2; d.line(M, d.y, PW - M, d.y, [0.92, 0.93, 0.91], 0.5);
  }
  if (t.type === "flat") {
    d.kv("Subtotal", money(t.subtotal_cents)); d.kv(`HST (${Math.round(t.hst_rate * 100)}%)`, money(t.hst_cents));
    d.ensure(34); d.y -= 8; d.rect(M, d.y - 8, PW - 2 * M, 26, GREEN); d.text("Flat price total", M + 10, d.y, { size: 11, bold: true, color: [1, 1, 1] }); d.text(money(t.total_cents), PW - M - 10, d.y, { size: 13, bold: true, color: [1, 1, 1], align: "right" }); d.y -= 14;
  } else {
    d.kv("Crew labour, low estimate", money(t.labour_low_cents)); d.kv("Crew labour, high estimate", money(t.labour_high_cents));
    d.kv("Estimated total (incl. HST)", `${money(t.total_low_cents)} to ${money(t.total_high_cents)}`, { bold: true });
    d.ensure(34); d.y -= 8; d.rect(M, d.y - 8, PW - 2 * M, 26, GREEN); d.text("Not-to-exceed total", M + 10, d.y, { size: 11, bold: true, color: [1, 1, 1] }); d.text(money(t.cap_total_cents), PW - M - 10, d.y, { size: 13, bold: true, color: [1, 1, 1], align: "right" }); d.y -= 14;
  }
  d.kv(`Deposit to hold the date (${Math.round(t.deposit_pct * 100)}%)`, money(t.deposit_cents), { bold: true });
  d.kv(t.type === "flat" ? "Balance, due before unloading" : "Balance, after the move", money(t.balance_cents));

  if (c.inclusions.length) { d.heading("Included"); d.bullets(c.inclusions); }
  if (c.access.length) { d.heading("Access and handling we have planned for"); d.bullets(c.access); }
  if (c.special_items.length) { d.heading("Special items"); d.bullets(c.special_items); }
  if (c.extras.length) { d.heading("What could change the price"); d.bullets(c.extras); }
  if (c.message) { d.heading("A note from us"); d.para(c.message, { size: 9.5 }); }

  // Inventory and packing
  const hasInv = c.inventory.length || (c.boxes && c.boxes.length);
  if (hasInv) {
    d.heading("Inventory we planned for");
    const cnt = inventoryCounts(c.inventory);
    if (c.inventory.length) d.para(`${cnt.items} items in ${cnt.rooms} room${cnt.rooms === 1 ? "" : "s"}${cnt.you_items ? `, of which ${cnt.you_items} will be packed by you` : ""}.`, { color: MUTED, size: 9, after: 3 });
    for (const r of c.inventory) {
      d.para(r.room, { bold: true, size: 9.5, after: 0 });
      d.para(r.items.map((i) => i.name + (i.qty > 1 ? " x" + i.qty : "") + (i.by === "you" ? " (you pack)" : "")).join(", "), { size: 9, color: [0.2, 0.26, 0.23], after: 4, x: M + 8, w: PW - 2 * M - 8 });
    }
    if (c.boxes && c.boxes.length) {
      const bt = boxTotals(c.boxes);
      d.para("Boxes", { bold: true, size: 9.5, after: 0 });
      d.para(c.boxes.map((b) => `${sizeLabel[b.size]}: ${b.we ? b.we + " packed by us" : ""}${b.we && b.you ? ", " : ""}${b.you ? b.you + " packed by you" : ""}`).join("   |   ") + `   (total ${bt.we + bt.you})`, { size: 9, color: [0.2, 0.26, 0.23], x: M + 8, w: PW - 2 * M - 8 });
    }
  }
  const hasDecl = declaration && (declaration.rooms.length || declaration.valuables.length || declaration.items.length || Object.values(declaration.boxes).some(Boolean) || declaration.note);
  if (hasDecl) {
    const it = (i) => i.name + (i.qty > 1 ? " x" + i.qty : "");
    d.heading(`Inventory declared by the customer${declaration.declared_at ? " (" + formatDateTimeToronto(declaration.declared_at) + ")" : ""}`);
    if (declaration.rooms.length) {
      const n = declaration.rooms.reduce((a, r) => a + r.items.reduce((m, i) => m + i.qty, 0), 0);
      d.para(`${n} items in ${declaration.rooms.length} room${declaration.rooms.length === 1 ? "" : "s"}, listed by the customer on the quote page.`, { size: 9, color: MUTED, after: 3 });
      for (const r of declaration.rooms) { d.para(r.room, { bold: true, size: 9.5, after: 0 }); d.para(r.items.map(it).join(", "), { size: 9, color: [0.2, 0.26, 0.23], after: 4, x: M + 8, w: PW - 2 * M - 8 }); }
    }
    if (declaration.valuables.length) { d.para("Valuable, fragile or irreplaceable items", { bold: true, size: 9.5, after: 0 }); d.para(declaration.valuables.map((v) => v.name + (v.value ? " ($" + v.value.toLocaleString("en-CA") + ")" : "")).join(", "), { size: 9, color: [0.2, 0.26, 0.23], x: M + 8, w: PW - 2 * M - 8 }); }
    const bx = BOX_SIZES.filter(([k]) => declaration.boxes[k]).map(([k, lab]) => `${declaration.boxes[k]} ${lab.toLowerCase()}`);
    if (bx.length) d.para("Boxes the customer will pack: " + bx.join(", "), { size: 9.5 });
    if (declaration.items.length) d.para("Items the customer will pack or carry: " + declaration.items.map(it).join(", "), { size: 9.5 });
    if (declaration.note) d.para("Note: " + declaration.note, { size: 9.5 });
  }

  // Terms
  const tp = (terms && terms.points) || Q.terms.points.map((p) => ({ title: p.title, body: p.body.replace("{refundHours}", String(Q.deposit.refundableUntilHours)) }));
  d.heading(`Terms${terms && terms.version ? " (version " + terms.version + ")" : ""}`);
  for (const p of tp) { d.para(p.title, { bold: true, size: 9, after: 0 }); d.para(p.body, { size: 8.5, color: [0.2, 0.26, 0.23], after: 5 }); }

  // Acceptance record
  d.heading("Acceptance");
  if (accepted) {
    d.ensure(70); d.y -= 4;
    const top = d.y; d.rect(M, top - 62, PW - 2 * M, 66, [0.91, 0.957, 0.925]);
    d.text(`Accepted by ${accepted.name}`, M + 12, top - 16, { size: 11, bold: true, color: [0.08, 0.35, 0.22] });
    d.text(formatDateTimeToronto(accepted.at) + " (Toronto time)", M + 12, top - 31, { size: 9.5 });
    d.text(`Terms version ${accepted.terms_version || "n/a"}   |   IP ${accepted.ip || "n/a"}`, M + 12, top - 44, { size: 8.5, color: MUTED });
    d.text(`Record ${String(accepted.hash || "").slice(0, 32)}`, M + 12, top - 56, { size: 8, color: MUTED });
    d.y = top - 70;
    d.para("The customer typed their full name and ticked the acceptance box on the quote page. Your date and crew are held once the deposit is received.", { size: 8.5, color: MUTED });
  } else {
    d.para("Not yet accepted.", { size: 9.5, color: MUTED });
  }

  // Move-day sheet
  d.newPage();
  d.text("Move-day inventory and reconciliation", M, d.y - 14, { size: 15, bold: true, color: GREEN }); d.y -= 26;
  d.para(`${c.customer.name}   |   ${c.move.from.city} to ${c.move.to.city}   |   ${formatDateLong(c.move.date)}   |   ${id}`, { size: 9, color: MUTED, after: 2 });
  d.para("Count everything at pickup and again at delivery. Mark each line when it is loaded and unloaded. Note any damage before signing.", { size: 9, after: 6 });

  const rows = [];
  for (const r of c.inventory) for (const i of r.items) rows.push([r.room, i.name, i.qty, i.by === "you" ? "You" : "Us"]);
  for (const b of c.boxes || []) { if (b.we) rows.push(["Boxes", sizeLabel[b.size] + " boxes", b.we, "Us"]); if (b.you) rows.push(["Boxes", sizeLabel[b.size] + " boxes", b.you, "You"]); }
  if (declaration) {
    const have = new Set(rows.map((r) => String(r[1]).toLowerCase()));
    for (const rm of declaration.rooms) for (const i of rm.items) if (!have.has(i.name.toLowerCase())) { rows.push([rm.room, i.name, i.qty, "Us"]); have.add(i.name.toLowerCase()); }
    for (const v of declaration.valuables) rows.push(["Valuable", v.name + (v.value ? " ($" + v.value.toLocaleString("en-CA") + ")" : ""), 1, "Us"]);
    for (const [k, lab] of BOX_SIZES) if (declaration.boxes[k]) rows.push(["You said", lab + " boxes (customer packed)", declaration.boxes[k], "You"]);
    for (const i of declaration.items) rows.push(["You said", i.name, i.qty, "You"]);
  }
  const blanks = Math.max(8, 16 - rows.length);
  for (let i = 0; i < blanks; i++) rows.push(["", "", "", ""]);

  const cx = { room: M, item: M + 92, qty: M + 258, by: M + 286, ld: M + 344, ul: M + 384, note: M + 424 };
  const header = () => {
    d.ensure(30); d.y -= 4; d.rect(M, d.y - 14, PW - 2 * M, 18, PALE);
    const y = d.y - 8; const o = { size: 7.5, bold: true, color: MUTED };
    d.text("ROOM", cx.room + 3, y, o); d.text("ITEM", cx.item, y, o); d.text("QTY", cx.qty, y, o); d.text("PACKED BY", cx.by, y, o); d.text("LOAD", cx.ld, y, o); d.text("UNLOAD", cx.ul - 1, y, o); d.text("CONDITION / NOTES", cx.note, y, o);
    d.y -= 18;
  };
  header();
  for (const r of rows) {
    if (d.y - 20 < FOOT + 150) { d.newPage(); d.y = PH - M; header(); }
    d.y -= 19;
    const y = d.y;
    d.text(fit(r[0], 84, 8.5), cx.room + 3, y + 5, { size: 8.5, color: MUTED }); d.text(fit(r[1], 164, 9.5), cx.item, y + 5, { size: 9.5 });
    if (r[2] !== "") d.text(String(r[2]), cx.qty + 8, y + 5, { size: 9.5, align: "center" });
    d.text(r[3], cx.by, y + 5, { size: 8.5, color: MUTED });
    d.box(cx.ld + 6, y + 2, 11, 11); d.box(cx.ul + 8, y + 2, 11, 11);
    d.line(cx.note, y, PW - M, y, [0.8, 0.82, 0.8], 0.5);
    d.line(M, y - 3, PW - M, y - 3, [0.93, 0.94, 0.92], 0.4);
  }
  d.ensure(150); d.y -= 14;
  d.para("Total pieces loaded: ______     Total pieces unloaded: ______     Missing or damaged: ______________________________", { size: 9, after: 16 });
  const sig = (label) => { d.ensure(34); d.y -= 26; d.line(M, d.y, M + 220, d.y, INK, 0.7); d.line(M + 280, d.y, M + 400, d.y, INK, 0.7); d.text(label, M, d.y - 11, { size: 8, color: MUTED }); d.text("Date", M + 280, d.y - 11, { size: 8, color: MUTED }); };
  sig("Customer signature at pickup"); sig("Crew lead signature at pickup"); sig("Customer signature at delivery"); sig("Crew lead signature at delivery");

  return d.finish(`${B.name}  |  Quote ${id}  |  ${B.phones.join("  |  ")}`);
}
