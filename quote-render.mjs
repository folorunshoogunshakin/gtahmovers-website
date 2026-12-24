// Server side HTML for the customer quote page. Pure functions, no network.
// All customer supplied text goes through h() before it touches the page.

import { QUOTE_CONFIG as Q } from "./quote-config.mjs";
import { money, formatDateLong, formatDateShort, formatDateTimeToronto, daysBetween, firstName, termsPoints, BOX_SIZES, inventoryCounts } from "./quote-logic.mjs";

export const h = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const ICON = {
  check: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10.5l4 4 8-9" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  alert: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3.2l7.6 13.2H2.4L10 3.2z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M10 8.2v3.8M10 14.2v.1" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  truck: '<svg viewBox="0 0 28 20" aria-hidden="true"><path d="M1 3h16v11H1zM17 7h5l4 4v3h-9z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><circle cx="7" cy="15.5" r="2.2" fill="#fff" stroke="currentColor" stroke-width="1.7"/><circle cx="21" cy="15.5" r="2.2" fill="#fff" stroke="currentColor" stroke-width="1.7"/></svg>',
  phone: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 2.5h3l1.2 3.6-1.8 1.2a9 9 0 004.3 4.3l1.2-1.8 3.6 1.2v3a1.7 1.7 0 01-1.8 1.7A13 13 0 013.3 4.3 1.7 1.7 0 015 2.5z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  print: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 7V2.5h10V7M5 14H3V7h14v7h-2M5 11h10v6.5H5z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
};

const CSS = `
:root{--green:#04503D;--deep:#033025;--bronze:#936839;--bronze-soft:#F4ECDF;--bg:#F8F7F2;--card:#fff;--line:#E4E4DE;--muted:#56625B;--ok:#1E7A4F;--ok-soft:#E8F4EC;--warn:#7A4B00;--warn-soft:#FFF6E3;--warn-line:#EBCF8F;--r:14px}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:#16251F;font:16px/1.6 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;font-variant-numeric:tabular-nums}
h1,h2,h3{font-weight:750;letter-spacing:-.015em;line-height:1.15;margin:0}
a{color:var(--green)}
.skip{position:absolute;left:-999px;top:8px;background:#fff;padding:8px 12px;border-radius:8px;z-index:50}.skip:focus{left:8px}
:focus-visible{outline:3px solid #C48B4C;outline-offset:2px;border-radius:6px}
.top{background:#fff;border-bottom:1px solid var(--line)}
.top-in{max-width:1120px;margin:0 auto;padding:10px 24px;display:flex;align-items:center;justify-content:space-between;gap:16px}
.top img{height:46px;width:auto;display:block}
.top-meta{font-size:13px;color:var(--muted);text-align:right;line-height:1.35}
.top-meta b{display:block;color:var(--green);font-size:14px;letter-spacing:.02em}
.hero{background:var(--deep);background-image:radial-gradient(rgba(255,255,255,.07) 1.5px,transparent 1.6px);background-size:26px 26px;color:#fff;padding:44px 0 112px}
.hero-in{max-width:1120px;margin:0 auto;padding:0 24px}
.eyebrow{font-size:12.5px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#D9B98A;margin:0 0 14px}
.hero h1{font-size:clamp(30px,5.2vw,52px);max-width:22ch}
.hero p.sub{margin:14px 0 0;font-size:clamp(16px,2.2vw,19px);color:#C9DAD1;max-width:52ch}
.chips{display:flex;flex-wrap:wrap;gap:10px;margin-top:22px}
.chip{display:inline-flex;align-items:center;gap:8px;border:1px solid rgba(255,255,255,.28);border-radius:999px;padding:6px 14px;font-size:14px;font-weight:600;color:#fff}
.chip.gold{border-color:#D9B98A;color:#F3DDB9}
.chip.ok{border-color:#7FD2A6;color:#B8F0D0}
.wrap{max-width:1120px;margin:-84px auto 0;padding:0 24px 72px}
.route{background:var(--card);border:1px solid var(--line);border-radius:var(--r);box-shadow:0 18px 40px -18px rgba(3,48,37,.35);padding:26px 28px;display:grid;grid-template-columns:1fr auto 1fr;gap:20px;align-items:center}
.place small{display:block;font-size:12px;font-weight:700;letter-spacing:.13em;text-transform:uppercase;color:var(--bronze)}
.place strong{display:block;font-size:clamp(22px,3vw,30px);letter-spacing:-.02em;margin:2px 0}
.place span{display:block;color:var(--muted);font-size:14.5px}
.place.to{text-align:right}
.link{display:flex;flex-direction:column;align-items:center;gap:6px;color:var(--green);min-width:150px}
.link svg{width:34px;height:24px}
.link .line{width:100%;height:0;border-top:2.5px dotted #B9C9C1;position:relative}
.link .line:before,.link .line:after{content:"";position:absolute;top:-7px;width:11px;height:11px;border-radius:50%;background:var(--green)}
.link .line:before{left:-2px}.link .line:after{right:-2px;background:var(--bronze)}
.link em{font-style:normal;font-size:13px;color:var(--muted)}
.grid{display:grid;grid-template-columns:minmax(0,1fr) 380px;gap:28px;margin-top:28px;align-items:start}
.card{background:var(--card);border:1px solid var(--line);border-radius:var(--r);padding:26px}
.stack>*+*{margin-top:22px}
.sec-eyebrow{font-size:12.5px;font-weight:700;letter-spacing:.13em;text-transform:uppercase;color:var(--bronze);margin:0 0 6px}
.card h2{font-size:clamp(22px,2.6vw,28px);margin-bottom:6px}
.lede{color:var(--muted);margin:0 0 18px;max-width:60ch}
.tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
.tile{background:var(--bg);border-radius:12px;padding:16px}
.tile small{display:block;font-size:12px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:var(--muted)}
.tile b{display:block;font-size:18px;margin-top:4px;line-height:1.25}
.tile span{display:block;font-size:13.5px;color:var(--muted);margin-top:2px}
.ticks{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:1fr 1fr;gap:10px 24px}
.ticks li{display:flex;gap:10px;align-items:flex-start}
.ticks svg{flex:0 0 20px;width:20px;height:20px;color:var(--ok);margin-top:3px}
.ticks.warn svg{color:#B7791F}
table.price{width:100%;border-collapse:collapse}
.price th{font-size:12px;text-transform:uppercase;letter-spacing:.1em;color:var(--muted);text-align:left;padding:0 0 8px;border-bottom:1px solid var(--line)}
.price th:last-child,.price td:last-child{text-align:right}
.price td{padding:13px 0;border-bottom:1px solid var(--line);vertical-align:top}
.price td small{display:block;color:var(--muted);font-size:13.5px}
.price tr.sum td{border-bottom:0;padding:9px 0}
.price tr.total td{border-top:2px solid var(--green);padding-top:16px;font-size:20px;font-weight:800;color:var(--green)}
.callout{border-radius:12px;padding:14px 16px;margin-top:16px;font-size:15px}
.callout.warn{background:var(--warn-soft);border:1px solid var(--warn-line);color:var(--warn)}
.callout.ok{background:var(--ok-soft);border:1px solid #BFE0CC;color:#145A39}
.callout b{display:block}
.two{display:grid;grid-template-columns:1fr 1fr;gap:22px}
.two h3{font-size:16px;margin-bottom:10px}
details.rooms{margin-top:18px;border:1px solid var(--line);border-radius:12px;overflow:hidden}
details.rooms>summary{cursor:pointer;padding:14px 16px;font-weight:700;background:var(--bg);list-style:none;display:flex;justify-content:space-between;gap:12px}
details.rooms>summary::-webkit-details-marker{display:none}
details.rooms>summary:after{content:"+";font-weight:700;color:var(--bronze)}
details.rooms[open]>summary:after{content:"\\2212"}
.room{padding:14px 16px;border-top:1px solid var(--line)}
.room h4{margin:0 0 6px;font-size:15px}
.room p{margin:0;color:var(--muted);font-size:14.5px;line-height:1.5}
.steps{list-style:none;padding:0;margin:0;display:grid;grid-template-columns:repeat(3,1fr);gap:14px;counter-reset:s}
.steps li{background:var(--bg);border-radius:12px;padding:16px;counter-increment:s}
.steps li:before{content:counter(s);display:inline-grid;place-items:center;width:26px;height:26px;border-radius:50%;background:var(--green);color:#fff;font-weight:700;font-size:14px;margin-bottom:8px}
.steps b{display:block}
.steps .amt{font-size:22px;font-weight:800;color:var(--green);margin:2px 0}
.steps span{color:var(--muted);font-size:14.5px}
.terms dt{font-weight:700;margin-top:14px}.terms dd{margin:2px 0 0;color:#33433B}
.side{position:sticky;top:16px}
.sum{padding:0;overflow:hidden;box-shadow:0 18px 40px -22px rgba(3,48,37,.45)}
.sum-top{background:var(--green);color:#fff;padding:24px 26px}
.sum-top small{font-size:12.5px;font-weight:700;letter-spacing:.13em;text-transform:uppercase;color:#D9B98A}
.sum-top .big{font-size:clamp(34px,4vw,44px);font-weight:800;letter-spacing:-.025em;line-height:1.1;margin-top:6px}
.sum-top .big.range{font-size:clamp(26px,3vw,32px)}
.sum-top p{margin:6px 0 0;color:#C9DAD1;font-size:14.5px}
.sum-body{padding:20px 26px 26px}
.kv{display:flex;justify-content:space-between;gap:12px;padding:8px 0;border-bottom:1px dashed var(--line);font-size:15.5px}
.kv span{color:var(--muted)}.kv b{font-weight:700}
.valid{display:inline-block;margin:14px 0 4px;background:var(--bronze-soft);color:#6B4A25;border-radius:999px;padding:4px 12px;font-size:13.5px;font-weight:700}
form.accept{margin-top:14px}
label.f{display:block;font-weight:700;font-size:14.5px;margin:12px 0 6px}
input[type=text],textarea{width:100%;font:inherit;padding:12px 14px;border:1.5px solid #C9D2CC;border-radius:10px;background:#fff;color:inherit}
textarea{min-height:96px;resize:vertical}
input[type=text]:focus,textarea:focus{border-color:var(--green)}
.agree{display:flex;gap:10px;align-items:flex-start;margin:14px 0;font-size:14.5px;line-height:1.45}
.agree input{width:22px;height:22px;margin-top:1px;accent-color:var(--green);flex:0 0 22px}
.btn{display:block;width:100%;border:0;border-radius:12px;padding:15px 18px;font:inherit;font-weight:800;font-size:17px;cursor:pointer;background:var(--bronze);color:#fff;text-align:center;text-decoration:none}
.btn:hover{background:#7E5830}.btn[disabled]{opacity:.55;cursor:not-allowed}
.btn.ghost{background:#fff;color:var(--green);border:1.5px solid var(--green);font-size:15px;padding:11px 14px}
.fine{font-size:13.5px;color:var(--muted);margin:10px 0 0}
.msg{margin-top:10px;font-size:14.5px;min-height:1.2em}.msg.err{color:#A32020;font-weight:600}.msg.ok{color:var(--ok);font-weight:700}
.contact a{white-space:nowrap}.contact{margin-top:16px;padding-top:14px;border-top:1px solid var(--line);font-size:14.5px;display:flex;gap:10px;align-items:center;color:var(--muted)}
.contact svg{width:18px;height:18px;color:var(--green);flex:0 0 18px}
.banner{border-radius:var(--r);padding:16px 20px;font-weight:600;margin-bottom:22px}
.banner.bad{background:#FDECEC;border:1px solid #F1B8B8;color:#7C1D1D}
.banner.info{background:var(--bronze-soft);border:1px solid #E5D2B4;color:#5F4220}
.banner.ok{background:var(--ok-soft);border:1px solid #BFE0CC;color:#145A39}
.foot{max-width:1120px;margin:0 auto;padding:28px 24px 100px;color:var(--muted);font-size:14px;display:flex;justify-content:space-between;gap:18px;flex-wrap:wrap}
.mbar{display:none}
.msg-from{font-size:17px;line-height:1.55;border-left:4px solid var(--bronze);padding:2px 0 2px 16px;margin:0;color:#24362E}
@media(max-width:940px){.grid{grid-template-columns:1fr}.side{position:static}.tiles{grid-template-columns:repeat(2,1fr)}}
@media(max-width:700px){.hero{padding:32px 0 104px}.hero-in{padding:0 18px}.wrap{padding:0 14px 40px}.route{grid-template-columns:1fr;gap:14px;padding:20px}.place.to{text-align:left}.link{flex-direction:row;min-width:0}.link .line{width:44px;transform:rotate(90deg);margin:22px -4px}.card{padding:20px}.ticks,.two,.steps{grid-template-columns:1fr}.top-in{padding:8px 16px}.top img{height:40px}.sum-top,.sum-body{padding-left:20px;padding-right:20px}
.mbar{display:flex;position:fixed;left:0;right:0;bottom:0;z-index:30;background:#fff;border-top:1px solid var(--line);padding:10px 14px calc(10px + env(safe-area-inset-bottom));gap:12px;align-items:center;box-shadow:0 -10px 30px -18px rgba(0,0,0,.35)}
.mbar div{flex:1;line-height:1.2}.mbar small{display:block;color:var(--muted);font-size:12.5px}.mbar b{font-size:19px}.mbar .btn{width:auto;padding:13px 20px;font-size:16px}}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
.noticewrap{max-width:620px;margin:56px auto;padding:0 20px}.noticeh{font-size:30px;margin-bottom:12px}.mw280{max-width:280px}.mt14{margin-top:14px}.mt12{margin-top:12px}.mw260{max-width:260px}.termsdl{padding:4px 16px 16px;margin:0}.g1{grid-template-columns:1fr}.btn svg{width:16px;height:16px;vertical-align:-3px;margin-right:6px}
.subh{font-size:15px;margin:20px 0 6px;color:var(--deep)}.rm{margin-top:12px}.rm-name{font-weight:700;margin-bottom:6px}.rm-items{min-height:70px}input.rm-name{width:100%;font:inherit;padding:10px 14px;border:1.5px solid #C9D2CC;border-radius:10px}.pk{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}.pk label.f{margin-top:0}input[type=number]{width:100%;font:inherit;padding:12px 14px;border:1.5px solid #C9D2CC;border-radius:10px;background:#fff;color:inherit}input[type=number]:focus{border-color:var(--green);outline:none}.it{display:inline-block;margin:0 14px 4px 0}.it b{color:var(--deep)}.it em{font-style:normal;font-size:12px;font-weight:700;color:var(--bronze);background:#F4ECE0;border-radius:999px;padding:1px 8px;margin-left:4px}@media(max-width:520px){.pk{grid-template-columns:repeat(2,1fr)}}
@media print{.mbar,.top-meta .noprint,form,.noprint{display:none!important}body{background:#fff}.hero{background:#fff;color:#000;padding:10px 0}.hero h1,.hero p.sub,.eyebrow{color:#000}.chip{color:#000;border-color:#999}.wrap{margin:0;padding:0}.route,.card{box-shadow:none}.grid{grid-template-columns:1fr}.side{position:static;order:0}details.rooms>*{display:block!important}}
`;

const tick = (t) => `<li>${ICON.check}<span>${h(t)}</span></li>`;
const warn = (t) => `<li>${ICON.alert}<span>${h(t)}</span></li>`;

function priceTable(c, t) {
  const rows = t.lines.map((l) => `<tr><td>${h(l.label)}${l.detail ? `<small>${h(l.detail)}</small>` : ""}</td><td>${l.qty === 1 ? "" : h(String(l.qty))}</td><td>${money(l.line_cents)}</td></tr>`);
  if (t.type === "hourly") {
    const hr = c.pricing.hourly;
    const lab = `<tr><td>Crew labour<small>${c.crew ? h(c.crew) + " movers" : "Crew"} at ${money(hr.rate_cents)} per hour, estimated ${h(hr.hours_low)} to ${h(hr.hours_high)} hours</small></td><td></td><td>${money(t.labour_low_cents)} to ${money(t.labour_high_cents)}</td></tr>`;
    return `<table class="price"><thead><tr><th>Item</th><th>Qty</th><th>Amount</th></tr></thead><tbody>${lab}${rows.join("")}
      <tr class="sum"><td>Subtotal</td><td></td><td>${money(t.subtotal_low_cents)} to ${money(t.subtotal_high_cents)}</td></tr>
      <tr class="sum"><td>HST (${Math.round(t.hst_rate * 100)}%)</td><td></td><td>${money(t.hst_low_cents)} to ${money(t.hst_high_cents)}</td></tr>
      <tr class="total"><td>Estimated total</td><td></td><td>${money(t.total_low_cents)} to ${money(t.total_high_cents)}</td></tr></tbody></table>
      <div class="callout warn"><b>Not-to-exceed: ${money(t.cap_total_cents)} including HST</b>This is an hourly estimate, not a fixed price. You pay for actual time, and the total will not go above this figure unless you ask us to add work.</div>`;
  }
  return `<table class="price"><thead><tr><th>Item</th><th>Qty</th><th>Amount</th></tr></thead><tbody>${rows.join("")}
    <tr class="sum"><td>Subtotal</td><td></td><td>${money(t.subtotal_cents)}</td></tr>
    <tr class="sum"><td>HST (${Math.round(t.hst_rate * 100)}%)</td><td></td><td>${money(t.hst_cents)}</td></tr>
    <tr class="total"><td>Flat price total</td><td></td><td>${money(t.total_cents)}</td></tr></tbody></table>
    <div class="callout ok"><b>Flat price</b>This price is fixed for the inventory, access and services on this page.</div>`;
}

const itemOf = (i) => (typeof i === "string" ? { name: i, qty: 1, by: "us" } : i);
const itemHtml = (raw) => { const i = itemOf(raw); return `<span class="it">${h(i.name)}${i.qty > 1 ? ` <b>x${i.qty}</b>` : ""}${i.by === "you" ? ' <em>you pack</em>' : ""}</span>`; };
function inventoryBlock(inv, boxes = []) {
  if (!inv.length && !boxes.length) return "";
  const cnt = inventoryCounts(inv);
  const label = inv.length ? `Inventory we planned for: ${cnt.items} items in ${cnt.rooms} ${cnt.rooms === 1 ? "room" : "rooms"}` : "Boxes we planned for";
  const boxRow = boxes.length
    ? `<div class="room"><h4>Boxes</h4><p>${boxes.map((b) => { const lab = (BOX_SIZES.find(([k]) => k === b.size) || [0, b.size])[1]; return `<span class="it">${h(lab)}: ${[b.we ? b.we + " packed by us" : "", b.you ? b.you + " packed by you" : ""].filter(Boolean).join(", ")}</span>`; }).join("")}</p></div>`
    : "";
  return `<details class="rooms"><summary><span>${h(label)}</span></summary>${inv.map((r) => `<div class="room"><h4>${h(r.room)}</h4><p>${r.items.map(itemHtml).join("")}</p></div>`).join("")}${boxRow}</details>`;
}

const itemsText = (items) => (items || []).map((i) => (typeof i === "string" ? i : i.name + (i.qty > 1 ? " x" + i.qty : ""))).join("\n");
function roomBlock(name, text, dis) {
  return `<div class="rm"><input class="rm-name" type="text" maxlength="60" value="${h(name)}" aria-label="Room name"${dis}><textarea class="rm-items" maxlength="3000" aria-label="Items in ${h(name)}" placeholder="One item per line, or separated by commas. Use x2 for quantity, like: Sofa, Lamp x2"${dis}>${h(text)}</textarea></div>`;
}
function packingCard(v) {
  const c = v.content, d = v.declaration || null;
  const dis = v.preview ? " disabled" : "";
  const need = c.require_inventory === true;
  let rooms;
  if (d && d.rooms.length) rooms = d.rooms.map((r) => [r.room, itemsText(r.items)]);
  else if (c.inventory.length) rooms = c.inventory.map((r) => [r.room, itemsText(r.items)]);
  else rooms = ["Living room", "Kitchen", "Bedroom 1", "Bedroom 2", "Basement or storage", "Garage or outdoor"].map((n) => [n, ""]);
  const dd = d || { boxes: {}, items: [], valuables: [], note: "" };
  const boxes = BOX_SIZES.map(([k, lab]) => `<div><label class="f" for="pk-${k}">${lab}</label><input id="pk-${k}" name="${k}" type="number" min="0" max="500" inputmode="numeric" placeholder="0" value="${dd.boxes && dd.boxes[k] ? h(dd.boxes[k]) : ""}"${dis}></div>`).join("");
  const val = (dd.valuables || []).map((x) => x.name + (x.value ? " - $" + x.value : "")).join("\n");
  return `<section class="card noprint" id="packing" aria-labelledby="h-pack"><p class="sec-eyebrow">Inventory${need ? ", required to accept" : ""}</p><h2 id="h-pack">Your inventory</h2>
    <p class="lede">List what is moving, room by room. It protects you and us: our crew counts against this list at pickup and again at delivery, and your price is based on it.${c.inventory.length && !(d && d.rooms.length) ? " We have started it from what we discussed. Please correct it." : ""}</p>
    <form data-quote-form="packing" id="packing-form" novalidate>
    <h3 class="subh">1. Your items, room by room</h3>
    <div class="rooms-list" id="rooms-list">${rooms.map(([n, t]) => roomBlock(n, t, dis)).join("")}</div>
    <div class="mt12 mw260"><button class="btn ghost" type="button" data-add-room${dis}>Add a room</button></div>
    <h3 class="subh">2. Valuable, fragile or irreplaceable items</h3>
    <p class="fine">Art, jewellery, electronics, instruments, antiques. One per line with its approximate value, like: Painting - $2,500</p>
    <textarea id="pk-val" name="valuables_text" maxlength="3000" aria-label="Valuable items"${dis}>${h(val)}</textarea>
    <h3 class="subh">3. Packing some of it yourself?</h3>
    <p class="fine">How many boxes will you pack, and which items are you handling yourself?</p>
    <div class="pk">${boxes}</div>
    <label class="f" for="pk-items">Items you will pack or carry yourself</label><textarea id="pk-items" name="items_text" maxlength="3000" placeholder="For example: Books x6, Lamp x2, Garage tools"${dis}>${h(itemsText(dd.items))}</textarea>
    <label class="f" for="pk-note">Anything else we should know</label><input id="pk-note" name="note" type="text" maxlength="500" value="${h(dd.note || "")}"${dis}>
    <div class="mt12 mw260"><button class="btn ghost" type="submit"${dis}>Save inventory</button></div><div class="msg" role="status" aria-live="polite"></div></form></section>`;
}

function sidePanel(v) {
  const { content: c, totals: t, status } = v;
  const flat = t.type === "flat";
  const head = flat
    ? `<small>Your total</small><div class="big">${money(t.total_cents)}</div><p>Flat price, including ${money(t.hst_cents)} HST</p>`
    : `<small>Estimated total</small><div class="big range">${money(t.total_low_cents, { cents: false })} to ${money(t.total_high_cents, { cents: false })}</div><p>Capped at ${money(t.cap_total_cents)} including HST</p>`;
  const kv = `<div class="kv"><span>Deposit to hold your date (${Math.round(t.deposit_pct * 100)}%)</span><b>${money(t.deposit_cents)}</b></div><div class="kv"><span>${flat ? "Balance before unloading" : "Balance after the move"}</span><b>${money(t.balance_cents)}${flat ? "" : "*"}</b></div>`;
  const today = v.today;
  const left = daysBetween(today, c.valid_until);
  const validTxt = left > 1 ? `Open until ${formatDateShort(c.valid_until)} (${left} days)` : left === 1 ? `Open until tomorrow, ${formatDateShort(c.valid_until)}` : `Open until today, ${formatDateShort(c.valid_until)}`;
  let body;
  if (status === "accepted") {
    const pay = v.payment;
    let payBlock;
    if (pay) {
      payBlock = `<div class="callout ok mt14"><b>Deposit received: ${money(pay.amount_cents)}</b>${h(formatDateTimeToronto(pay.paid_at))}. Your date and crew are held.</div>`;
    } else if (v.paidReturn === "1") {
      payBlock = `<div class="callout mt14 pending" data-pending><b>Thank you. We are confirming your payment.</b>This takes a few seconds. This page will update by itself.</div>`;
    } else {
      const note = v.paidReturn === "0" ? `<div class="callout warn mt14"><b>Payment was not completed</b>Nothing was charged. You can try again below.</div>` : "";
      const alt = v.depositInstructions ? h(v.depositInstructions) : "Prefer Interac e-Transfer? Call or email us and we will send the details.";
      payBlock = v.payEnabled && !v.preview
        ? `${note}<div class="noprint mt14"><button class="btn" type="button" data-pay>Pay ${money(t.deposit_cents)} deposit by card</button><div class="msg" role="status" aria-live="polite" data-pay-msg></div></div>
      <p class="fine">Secure card payment by Stripe. We never see or store your card number. ${alt}</p>`
        : `<p class="fine">${v.depositInstructions ? h(v.depositInstructions) : "We will email you payment details for the deposit. Your date and crew are held once it is received."}</p>`;
    }
    body = `<div class="callout ok mt14"><b>Accepted by ${h(v.acceptedName)}</b>${h(formatDateTimeToronto(v.acceptedAt))}</div>
      ${payBlock}
      <p class="noprint mt12">${v.pdfUrl ? `<a class="btn" href="${h(v.pdfUrl)}">Download PDF copy</a>` : ""}</p><p class="noprint mt12"><button class="btn ghost" type="button" data-print>${ICON.print}Print this page</button></p>`;
  } else if (status === "sent" || status === "viewed") {
    const dis = v.preview ? " disabled" : "";
    body = `<span class="valid">${h(validTxt)}</span>
      <form class="accept" id="accept" data-quote-form="accept" novalidate>
        <label class="f" for="acc-name">Type your full name to accept</label>
        <input id="acc-name" name="name" type="text" autocomplete="name" maxlength="120" required${dis} value="">
        <label class="agree"><input type="checkbox" name="agree" required${dis}><span>${h(v.terms ? v.terms.acceptanceText : Q.terms.acceptanceText)}</span></label>
        ${c.require_inventory === true ? `<label class="agree"><input type="checkbox" name="inv_ok" required${dis}><span>${h((v.terms && v.terms.inventoryConfirmText) || Q.terms.inventoryConfirmText)}</span></label>` : ""}
        <button class="btn" type="submit"${dis}>${v.preview ? "Preview only" : "Accept this quote"}</button>
        <div class="msg" role="status" aria-live="polite"></div>
        <p class="fine">Accepting confirms the price and scope. Your date is held when the deposit is received.</p>
      </form>${v.pdfUrl && !v.preview ? `<p class="noprint fine"><a href="${h(v.pdfUrl)}">Download a PDF of this quote</a></p>` : ""}`;
  } else {
    body = `<div class="callout warn mt14"><b>This quote can no longer be accepted online</b>Call us and we will sort it out.</div>`;
  }
  return `<aside class="side" aria-label="Quote summary and acceptance"><div class="card sum"><div class="sum-top">${head}</div><div class="sum-body">${kv}${flat ? "" : '<p class="fine">*Based on the high estimate. Your final bill reflects actual time.</p>'}${body}
    <div class="contact">${ICON.phone}<span>Questions? Call or text ${Q.business.phones.map((p) => `<a href="tel:${p.replace(/\D/g, "")}"><b>${h(p)}</b></a>`).join(" or ")}</span></div></div></div></aside>`;
}

function banner(v) {
  const s = v.status;
  if (s === "accepted") return `<div class="banner ok" role="status">Quote accepted. Thank you, ${h(firstName(v.content.customer.name))}.</div>`;
  if (s === "expired") return `<div class="banner bad" role="alert">This quote expired on ${h(formatDateShort(v.content.valid_until))}. Call us and we will refresh it for you.</div>`;
  if (s === "withdrawn") return `<div class="banner bad" role="alert">This quote has been withdrawn. Please contact us.</div>`;
  if (s === "superseded") return `<div class="banner info" role="alert">This quote has been replaced by an updated one. Check your email for the new link, or call us.</div>`;
  if (v.preview) return `<div class="banner info">Preview. This is how your customer will see the quote. Nothing can be accepted here.</div>`;
  return "";
}

export function renderQuotePage(v, { nonce = "" } = {}) {
  const c = v.content, t = v.totals, st = v.status;
  const fn = firstName(c.customer.name);
  const open = st === "sent" || st === "viewed";
  const title = st === "accepted" ? `Thanks, ${fn}. Your quote is accepted.` : open || v.preview ? `Hi ${fn}, your move is quoted.` : `Your GTAH Movers quote`;
  const chips = [
    `<span class="chip">${h(c.service)}</span>`,
    `<span class="chip gold">${t.type === "flat" ? "Flat price" : "Hourly estimate with a cap"}</span>`,
    st === "accepted" ? `<span class="chip ok">Accepted</span>` : "",
  ].join("");
  const days = daysBetween(v.today, c.move.date);
  const countdown = days > 1 ? `${days} days to go` : days === 1 ? "Tomorrow" : days === 0 ? "Today" : "";

  const tiles = [
    `<div class="tile"><small>Move date</small><b>${h(formatDateShort(c.move.date))}</b><span>${h(c.move.window || (countdown ? countdown : ""))}</span></div>`,
    `<div class="tile"><small>Crew</small><b>${c.crew ? h(c.crew) + " movers" : "Professional crew"}</b><span>WSIB registered</span></div>`,
    `<div class="tile"><small>Truck</small><b>${h(c.truck || "Included")}</b><span>${c.move.distance_km ? "About " + h(c.move.distance_km) + " km" : "Rented and sized for your move"}</span></div>`,
    `<div class="tile"><small>Price type</small><b>${t.type === "flat" ? "Flat price" : "Hourly estimate"}</b><span>${t.type === "flat" ? "Binding for this scope" : "Capped, never above " + money(t.cap_total_cents, { cents: false })}</span></div>`,
  ].join("");

  const placeHtml = (p, label, cls) => `<div class="place ${cls}"><small>${label}</small><strong>${h(p.city)}</strong><span>${h(p.address || p.type || "")}</span></div>`;
  const route = `<div class="route">${placeHtml(c.move.from, "Moving from", "from")}<div class="link" aria-hidden="true">${ICON.truck}<div class="line"></div><em>${c.move.distance_km ? "about " + h(c.move.distance_km) + " km" : h(c.service)}</em></div>${placeHtml(c.move.to, "Moving to", "to")}</div>`;

  const confirmed = [...c.access, ...c.special_items.map((s) => "Special handling planned: " + s)];
  const based = (confirmed.length || c.extras.length || c.inventory.length || (c.boxes && c.boxes.length))
    ? `<section class="card" aria-labelledby="h-based"><p class="sec-eyebrow">Scope</p><h2 id="h-based">What this price is based on</h2><p class="lede">We list this before your move, so nothing surprises you on the day. If anything below is wrong, tell us now.</p>
       <div class="two">${confirmed.length ? `<div><h3>Planned and included</h3><ul class="ticks g1">${confirmed.map(tick).join("")}</ul></div>` : ""}
       ${c.extras.length ? `<div><h3>Could change the price</h3><ul class="ticks warn g1">${c.extras.map(warn).join("")}</ul></div>` : ""}</div>${inventoryBlock(c.inventory, c.boxes || [])}</section>` : "";
  const packingSection = open || st === "accepted" ? packingCard(v) : "";

  const pay = `<section class="card" aria-labelledby="h-pay"><p class="sec-eyebrow">Payment</p><h2 id="h-pay">How payment works</h2><p class="lede">Here is exactly what is paid, and when. The deposit is refundable until ${Q.deposit.refundableUntilHours} hours before your move.</p>
    <ol class="steps"><li><b>Accept this quote</b><span>Confirms the price and scope. Takes a minute.</span></li><li><b>Pay the deposit</b><div class="amt">${money(t.deposit_cents)}</div><span>Holds your date and crew. Credited to your total.</span></li><li><b>Move day</b><div class="amt">${money(t.balance_cents)}${t.type === "flat" ? "" : "*"}</div><span>${t.type === "flat" ? "Balance paid before the truck is unloaded, by card or Interac e-Transfer." : "Balance after the move, based on actual time and never above the cap."}</span></li></ol></section>`;

  const T = v.terms || null;
  const tp = T ? T.points : termsPoints();
  const terms = `<section class="card" aria-labelledby="h-terms"><p class="sec-eyebrow">The fine print, in plain language</p><h2 id="h-terms">Terms</h2><details class="rooms mt14"><summary><span>Read the ${tp.length} points you are agreeing to</span></summary><dl class="terms termsdl">${tp.map((p) => `<dt>${h(p.title)}</dt><dd>${h(p.body)}</dd>`).join("")}</dl></details></section>`;

  const ask = open || st === "accepted" ? `<section class="card noprint" aria-labelledby="h-ask"><p class="sec-eyebrow">Need a change?</p><h2 id="h-ask">Ask us anything</h2><p class="lede">Different date, extra items, a building rule we should know about. Send us a note and we will reply during business hours (${h(Q.business.hours)}).</p>
      <form data-quote-form="change" novalidate><label class="f" for="chg">Your message</label><textarea id="chg" name="message" maxlength="1500" required${v.preview ? " disabled" : ""}></textarea><div class="mt12 mw260"><button class="btn ghost" type="submit"${v.preview ? " disabled" : ""}>Send message</button></div><div class="msg" role="status" aria-live="polite"></div></form></section>` : "";

  const msg = c.message ? `<section class="card"><p class="sec-eyebrow">A note from GTAH Movers</p><p class="msg-from">${h(c.message).replace(/\n/g, "<br>")}</p></section>` : "";

  return `<!doctype html><html lang="en-CA"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow,noarchive"><meta name="referrer" content="no-referrer"><meta name="color-scheme" content="light"><title>Your move quote | GTAH Movers</title><link rel="icon" href="/favicon.ico"><style nonce="${nonce}">${CSS}</style></head><body>
<a class="skip" href="#main">Skip to your quote</a>
<header class="top"><div class="top-in"><img src="/gtah-logo.png" alt="GTAH Movers" width="140" height="46"><div class="top-meta"><b>Quote ${h(v.id)}</b>${v.version > 1 ? `Version ${v.version}<br>` : ""}<span class="noprint">${h(Q.business.tagline)}</span></div></div></header>
<div class="hero"><div class="hero-in"><p class="eyebrow">Moving quote for ${h(c.customer.name)}</p><h1>${h(title)}</h1><p class="sub">${h(formatDateLong(c.move.date))} · ${h(c.move.from.city)} to ${h(c.move.to.city)}${countdown && open ? " · " + h(countdown) : ""}</p><div class="chips">${chips}</div></div></div>
<main class="wrap" id="main">${route}
<div class="grid"><div class="stack">${banner(v)}${msg}
<section class="card" aria-labelledby="h-glance"><p class="sec-eyebrow">At a glance</p><h2 id="h-glance">Your move, summarized</h2><div class="tiles mt14">${tiles}</div></section>
<section class="card" aria-labelledby="h-inc"><p class="sec-eyebrow">Included</p><h2 id="h-inc">What you get</h2><ul class="ticks mt14">${c.inclusions.map(tick).join("")}</ul></section>
<section class="card" aria-labelledby="h-price"><p class="sec-eyebrow">Price</p><h2 id="h-price">Your itemized price</h2><p class="lede">Every charge, in one place.</p>${priceTable(c, t)}</section>
${based}${packingSection}${pay}${terms}${ask}</div>${sidePanel(v)}</div></main>
<footer class="foot"><span>${h(Q.business.name)} · ${h(Q.business.tagline)}</span><span>${Q.business.phones.map(h).join(" · ")} · <a href="mailto:${h(Q.business.email)}">${h(Q.business.email)}</a></span></footer>
${open && !v.preview ? `<div class="mbar"><div><small>${t.type === "flat" ? "Flat price total" : "Estimated total (capped)"}</small><b>${t.type === "flat" ? money(t.total_cents) : money(t.total_low_cents, { cents: false }) + " to " + money(t.total_high_cents, { cents: false })}</b></div><a class="btn" href="#accept">Review and accept</a></div>` : ""}
<script nonce="${nonce}">${CLIENT_JS}</script></body></html>`;
}

const CLIENT_JS = `(function(){
var q=new URLSearchParams(location.search),id=q.get('id')||'',tok=q.get('token')||'';
function post(url,body){return fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).then(function(r){return r.json().catch(function(){return{}}).then(function(j){return{ok:r.ok,j:j}})})}
function packingBody(){var pf=document.getElementById('packing-form');if(!pf)return null;var b={boxes:{},rooms:[]};['small','medium','large','wardrobe'].forEach(function(k){b.boxes[k]=pf.elements[k].value});
 pf.querySelectorAll('.rm').forEach(function(r){b.rooms.push({room:r.querySelector('.rm-name').value,items_text:r.querySelector('.rm-items').value})});
 b.valuables_text=pf.elements.valuables_text.value;b.items_text=pf.elements.items_text.value;b.note=pf.elements.note.value;return b}
function grow(t){t.style.height='auto';t.style.height=Math.max(90,t.scrollHeight+4)+'px'}
document.querySelectorAll('.rm-items').forEach(grow);document.addEventListener('input',function(e){if(e.target.classList&&e.target.classList.contains('rm-items'))grow(e.target)});
document.querySelectorAll('[data-add-room]').forEach(function(btn){btn.addEventListener('click',function(){var d=document.createElement('div');d.className='rm';var i=document.createElement('input');i.type='text';i.className='rm-name';i.maxLength=60;i.placeholder='Room name';var t=document.createElement('textarea');t.className='rm-items';t.maxLength=3000;t.placeholder='One item per line, or separated by commas. Use x2 for quantity';d.appendChild(i);d.appendChild(t);document.getElementById('rooms-list').appendChild(d);i.focus()})});
document.querySelectorAll('[data-quote-form]').forEach(function(f){
 f.addEventListener('submit',function(e){e.preventDefault();
  var kind=f.getAttribute('data-quote-form'),msg=f.querySelector('.msg'),btn=f.querySelector('button[type=submit]');
  msg.className='msg';msg.textContent='';
  var body={id:id,token:tok};
  if(kind==='accept'){body.name=f.name.value.trim();body.agree=f.agree.checked;
   if(body.name.length<3||body.name.indexOf(' ')<1){msg.className='msg err';msg.textContent='Please type your full name, first and last.';f.name.focus();return}
   if(!body.agree){msg.className='msg err';msg.textContent='Please tick the box to confirm you have read the quote and terms.';return}
   if(f.inv_ok){body.inventory_confirmed=f.inv_ok.checked;if(!f.inv_ok.checked){msg.className='msg err';msg.textContent='Please tick the box to confirm your inventory is complete.';return}}}
  else if(kind==='packing'){Object.assign(body,packingBody())}
  else{body.message=f.message.value.trim();if(body.message.length<3){msg.className='msg err';msg.textContent='Please type your message.';return}}
  btn.disabled=true;
  var go=function(){return post(kind==='accept'?'/api/quote/accept':kind==='packing'?'/api/quote/packing':'/api/quote/message',body).then(function(r){
   if(r.ok){ if(kind==='accept'){location.reload();return} msg.className='msg ok';if(kind==='packing'){msg.textContent='Saved. Thank you. This is on your move-day inventory.'}else{msg.textContent='Thanks. We have your message and will reply during business hours.';f.message.value=''}btn.disabled=false}
   else{msg.className='msg err';msg.textContent=(r.j&&r.j.message)||'Something went wrong. Please call us.';btn.disabled=false}
  }).catch(function(){msg.className='msg err';msg.textContent='We could not reach the server. Please try again or call us.';btn.disabled=false})};
  var pb=kind==='accept'?packingBody():null;
  if(pb){post('/api/quote/packing',Object.assign({id:id,token:tok},pb)).then(function(r){if(!r.ok){msg.className='msg err';msg.textContent=(r.j&&r.j.message)||'We could not save your inventory. Please try again.';btn.disabled=false;return}go()}).catch(function(){msg.className='msg err';msg.textContent='We could not reach the server. Please try again or call us.';btn.disabled=false})}
  else go();
 })});
document.querySelectorAll('[data-pay]').forEach(function(b){b.addEventListener('click',function(){var m=document.querySelector('[data-pay-msg]');b.disabled=true;m.className='msg';m.textContent='Opening the secure payment page...';
 post('/api/quote/pay',{id:id,token:tok}).then(function(r){if(r.ok&&r.j.url){location.href=r.j.url}else if(r.ok&&r.j.already_paid){location.reload()}else{m.className='msg err';m.textContent=(r.j&&r.j.message)||'Something went wrong. Please call us.';b.disabled=false}}).catch(function(){m.className='msg err';m.textContent='We could not reach the server. Please try again.';b.disabled=false})})});
if(document.querySelector('[data-pending]')){var n=0;try{n=+sessionStorage.getItem('gtah_pay_n')||0}catch(e){}
 if(n<12){try{sessionStorage.setItem('gtah_pay_n',String(n+1))}catch(e){}setTimeout(function(){location.reload()},5000)}}
document.querySelectorAll('[data-print]').forEach(function(b){b.addEventListener('click',function(){window.print()})});
window.addEventListener('beforeprint',function(){document.querySelectorAll('details').forEach(function(d){d.open=true})});
})();`;

export function renderNoticePage({ heading, body, nonce = "" }) {
  return `<!doctype html><html lang="en-CA"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><title>${h(heading)} | GTAH Movers</title><style nonce="${nonce}">${CSS}</style></head><body><header class="top"><div class="top-in"><img src="/gtah-logo.png" alt="GTAH Movers" width="140" height="46"></div></header><main class="noticewrap"><div class="card"><p class="sec-eyebrow">Your quote</p><h1 class="noticeh">${h(heading)}</h1><p class="lede">${h(body)}</p><p><a class="btn mw280" href="tel:${Q.business.phones[0].replace(/\D/g, "")}">Call ${h(Q.business.phones[0])}</a></p><p class="fine">Or email <a href="mailto:${h(Q.business.email)}">${h(Q.business.email)}</a>. ${h(Q.business.hours)}.</p></div></main></body></html>`;
}
