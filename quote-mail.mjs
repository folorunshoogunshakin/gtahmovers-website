// Emails for the quote flow. Customer and owner messages, via Resend.
// If RESEND_API_KEY is missing or Resend fails, sending reports failure so the
// admin page can show the link to copy by hand. Nothing is silently dropped.

import { QUOTE_CONFIG as Q } from "./quote-config.mjs";
import { money, formatDateLong, formatDateShort, formatDateTimeToronto, firstName } from "./quote-logic.mjs";
import { h } from "./quote-render.mjs";

const btn = (href, label) => `<a href="${h(href)}" style="display:inline-block;background:#936839;color:#ffffff;text-decoration:none;font-weight:700;font-size:17px;padding:14px 28px;border-radius:10px">${h(label)}</a>`;

function shell(inner, preheader) {
  return `<!doctype html><html><body style="margin:0;background:#F8F7F2;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#16251F">
<span style="display:none;max-height:0;overflow:hidden">${h(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border:1px solid #E4E4DE;border-radius:14px;overflow:hidden">
<tr><td style="background:#033025;padding:22px 28px;color:#ffffff;font-size:20px;font-weight:800;letter-spacing:-.01em">${h(Q.business.name)}<div style="font-size:13px;font-weight:400;color:#C9DAD1;margin-top:2px">${h(Q.business.tagline)}</div></td></tr>
<tr><td style="padding:28px">${inner}</td></tr>
<tr><td style="padding:18px 28px;background:#F8F7F2;font-size:13px;color:#56625B">${Q.business.phones.map(h).join(" · ")} · ${h(Q.business.email)}<br>${h(Q.business.hours)}</td></tr>
</table></td></tr></table></body></html>`;
}


export function describeDeclaration(d) {
  if (!d) return "";
  const bx = Object.entries(d.boxes || {}).filter(([, n]) => n).map(([k, n]) => `${n} ${k}`).join(", ");
  const it = (i) => i.name + (i.qty > 1 ? " x" + i.qty : "");
  const out = [];
  if (d.rooms && d.rooms.length) out.push("Inventory by room:\n" + d.rooms.map((r) => `  ${r.room}: ${r.items.map(it).join(", ")}`).join("\n"));
  if (d.valuables && d.valuables.length) out.push("Valuables declared: " + d.valuables.map((v) => v.name + (v.value ? " ($" + v.value.toLocaleString("en-CA") + ")" : "")).join(", "));
  if (bx) out.push("Boxes they will pack: " + bx);
  if (d.items && d.items.length) out.push("Items they will pack: " + d.items.map(it).join(", "));
  if (d.note) out.push("Note: " + d.note);
  return out.join("\n");
}

export function quoteSentEmail({ content: c, totals: t, id, link, version }) {
  const fn = firstName(c.customer.name);
  const total = t.type === "flat" ? `${money(t.total_cents)} flat price, including HST` : `${money(t.total_low_cents, { cents: false })} to ${money(t.total_high_cents, { cents: false })} estimated, never above ${money(t.cap_total_cents, { cents: false })}, including HST`;
  const subject = version > 1 ? `Updated quote for your move on ${formatDateShort(c.move.date)}` : `Your GTAH Movers quote for ${formatDateShort(c.move.date)}`;
  const text = [
    `Hi ${fn},`, "",
    version > 1 ? "Here is your updated quote. It replaces the earlier one." : "Thanks for the details. Your quote is ready.", "",
    `${c.move.from.city} to ${c.move.to.city}, ${formatDateLong(c.move.date)}`,
    `Total: ${total}`,
    `Deposit to hold your date: ${money(t.deposit_cents)}`, "",
    "View the full quote and accept it online:", link, "",
    `This quote is open until ${formatDateLong(c.valid_until)}.`, "",
    `Questions? Call or text ${Q.business.phones.join(" or ")}, or just reply to this email.`, "", `${Q.business.name}`,
  ].join("\n");
  const html = shell(`<p style="font-size:18px;margin:0 0 12px"><b>Hi ${h(fn)},</b></p>
<p style="margin:0 0 18px;line-height:1.55">${version > 1 ? "Here is your <b>updated</b> quote. It replaces the earlier one." : "Thanks for the details. Your quote is ready."}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F8F7F2;border-radius:12px"><tr><td style="padding:18px 20px">
<div style="font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:#936839;font-weight:700">${h(c.move.from.city)} to ${h(c.move.to.city)}</div>
<div style="font-size:15px;color:#56625B;margin:2px 0 10px">${h(formatDateLong(c.move.date))}</div>
<div style="font-size:${t.type === "flat" ? "30" : "22"}px;font-weight:800;color:#04503D;letter-spacing:-.02em">${t.type === "flat" ? h(money(t.total_cents)) : h(money(t.total_low_cents, { cents: false }) + " to " + money(t.total_high_cents, { cents: false }))}</div>
<div style="font-size:14px;color:#56625B">${t.type === "flat" ? "Flat price, including HST" : "Estimated, never above " + h(money(t.cap_total_cents, { cents: false })) + ", including HST"}</div>
<div style="font-size:14px;margin-top:10px">Deposit to hold your date: <b>${h(money(t.deposit_cents))}</b></div></td></tr></table>
<p style="margin:24px 0">${btn(link, "View and accept your quote")}</p>
<p style="margin:0 0 6px;font-size:14px;color:#56625B">Open until ${h(formatDateLong(c.valid_until))}. The page lists everything included, what could change the price, and how payment works.</p>
<p style="margin:14px 0 0;font-size:14px;color:#56625B">Questions? Reply to this email or call or text ${Q.business.phones.map(h).join(" or ")}.</p>`, `Your quote: ${total}`);
  return { subject, text, html };
}

export function acceptedCustomerEmail({ content: c, totals: t, id, link, acceptedName, acceptedAt, depositInstructions }) {
  const fn = firstName(c.customer.name);
  const next = depositInstructions || "We will email you payment details for the deposit. Your date and crew are held once it is received.";
  const text = [
    `Hi ${fn},`, "",
    `Thank you. We received your acceptance on ${formatDateTimeToronto(acceptedAt)}.`, "",
    `${c.move.from.city} to ${c.move.to.city}, ${formatDateLong(c.move.date)}`,
    `${t.type === "flat" ? "Flat price total" : "Estimate, capped at"}: ${money(t.type === "flat" ? t.total_cents : t.cap_total_cents)} including HST`,
    `Deposit: ${money(t.deposit_cents)}`, "",
    "Next step:", next, "",
    "Your quote, anytime:", link, "",
    `Questions? ${Q.business.phones.join(" or ")}`, "", Q.business.name,
  ].join("\n");
  const html = shell(`<p style="font-size:18px;margin:0 0 12px"><b>Thank you, ${h(fn)}.</b></p>
<p style="margin:0 0 16px;line-height:1.55">We received your acceptance on ${h(formatDateTimeToronto(acceptedAt))}, signed by <b>${h(acceptedName)}</b>.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#E8F4EC;border-radius:12px"><tr><td style="padding:16px 20px;color:#145A39">
<b>${h(c.move.from.city)} to ${h(c.move.to.city)}</b><br>${h(formatDateLong(c.move.date))}<br>
${t.type === "flat" ? "Flat price total" : "Estimate, capped at"}: <b>${h(money(t.type === "flat" ? t.total_cents : t.cap_total_cents))}</b> including HST<br>Deposit: <b>${h(money(t.deposit_cents))}</b></td></tr></table>
<p style="margin:16px 0 0;line-height:1.55;color:#56625B;font-size:14px">A PDF copy of your accepted quote is attached. It includes the inventory and a move-day sheet your crew will use to count everything at pickup and delivery.</p>
<p style="margin:20px 0 6px"><b>Next step</b></p><p style="margin:0 0 20px;line-height:1.55">${h(next)}</p>
<p style="margin:0 0 6px">${btn(link, "Open your quote")}</p>`, "We received your acceptance");
  return { subject: `Quote accepted for ${formatDateShort(c.move.date)}. Next step inside`, text, html };
}

export function ownerAcceptedEmail({ content: c, totals: t, id, acceptedName, acceptedAt, ip, adminUrl, declaration }) {
  const dec = describeDeclaration(declaration) ? "Customer inventory and packing:\n" + describeDeclaration(declaration) : "";
  const text = [
    `QUOTE ACCEPTED: ${id}`, "",
    `Customer: ${c.customer.name}  ${c.customer.phone}  ${c.customer.email}`,
    `Signed as: ${acceptedName}  (${formatDateTimeToronto(acceptedAt)}, IP ${ip || "n/a"})`,
    `Move: ${c.move.from.city} to ${c.move.to.city} on ${c.move.date}`,
    `Total: ${t.type === "flat" ? money(t.total_cents) : money(t.total_low_cents) + " to " + money(t.total_high_cents) + " (cap " + money(t.cap_total_cents) + ")"}`,
    `Deposit to collect: ${money(t.deposit_cents)}`, dec, "PDF copy with the move-day inventory sheet is attached.", "",
    "Next: send deposit details, then hold the date and book the truck and crew.", adminUrl,
  ].join("\n");
  return { subject: `ACCEPTED ${id}: ${c.customer.name}, ${c.move.date}, deposit ${money(t.deposit_cents)}`, text };
}

export function ownerMessageEmail({ content: c, id, message, adminUrl }) {
  const text = [`Change request on ${id}`, "", `From: ${c.customer.name}  ${c.customer.phone}  ${c.customer.email}`, `Move: ${c.move.from.city} to ${c.move.to.city} on ${c.move.date}`, "", "Message:", message, "", adminUrl].join("\n");
  return { subject: `Quote message ${id}: ${c.customer.name}`, text };
}

export function makeQuoteMailer(env, fetchFn = fetch) {
  return async function send({ to, subject, text, html, replyTo, bcc, attachments }) {
    if (!env.RESEND_API_KEY) return { ok: false, reason: "no_resend_key" };
    try {
      const res = await fetchFn("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: env.QUOTE_FROM || "GTAH Movers <quotes@gtahmovers.ca>",
          to: [to], ...(bcc ? { bcc: [bcc] } : {}),
          reply_to: replyTo || env.NOTIFY_TO || Q.business.email,
          subject, text, ...(html ? { html } : {}), ...(attachments && attachments.length ? { attachments } : {}),
        }),
      });
      return res.ok ? { ok: true } : { ok: false, reason: "resend_" + res.status };
    } catch (e) {
      return { ok: false, reason: "network" };
    }
  };
}

export function ownerPackingEmail({ content: c, id, declaration: d, adminUrl }) {
  const text = [`Inventory or packing details updated on ${id}`, "", `Customer: ${c.customer.name}  ${c.customer.phone}  ${c.customer.email}`, `Move: ${c.move.from.city} to ${c.move.to.city} on ${c.move.date}`, "", describeDeclaration(d), "", adminUrl].join("\n");
  return { subject: `Inventory updated ${id}: ${c.customer.name}`, text };
}

export function depositReceiptEmail({ content: c, totals: t, id, payment }) {
  const fn = firstName(c.customer.name);
  const paid = money(payment.amount_cents);
  const how = payment.method === "interac" ? "Interac e-Transfer" : "card";
  const text = [
    `Hi ${fn},`, "",
    `We received your deposit of ${paid} by ${how}. Your date is held.`, "",
    `${c.move.from.city} to ${c.move.to.city}, ${formatDateLong(c.move.date)}`,
    `Deposit received: ${paid}`,
    `${t.type === "flat" ? "Balance due before unloading" : "Estimated balance after the move"}: ${money(Math.max(0, (t.type === "flat" ? t.total_cents : t.cap_total_cents) - payment.amount_cents))}`, "",
    `The deposit is refundable until ${Q.deposit.refundableUntilHours} hours before your move.`, "",
    "Your quote link is in the email we sent when you received the quote.", "",
    `Questions? ${Q.business.phones.join(" or ")}`, "", Q.business.name,
  ].join("\n");
  const html = shell(`<p style="font-size:18px;margin:0 0 12px"><b>Deposit received, ${h(fn)}. Your date is held.</b></p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#E8F4EC;border-radius:12px"><tr><td style="padding:16px 20px;color:#145A39">
<b>${h(c.move.from.city)} to ${h(c.move.to.city)}</b><br>${h(formatDateLong(c.move.date))}<br>Deposit received: <b>${h(paid)}</b> by ${h(how)}</td></tr></table>
<p style="margin:16px 0 0;line-height:1.55;color:#56625B;font-size:14px">The deposit is credited to your total and is refundable until ${Q.deposit.refundableUntilHours} hours before your move. ${payment.method === "interac" ? "" : "Stripe will also email you a card receipt."}</p>
<p style="margin:16px 0 0;color:#56625B;font-size:14px">Questions? Reply to this email or call ${Q.business.phones.map(h).join(" or ")}.</p>`, "Deposit received");
  return { subject: `Deposit received. Your move on ${formatDateShort(c.move.date)} is held`, text, html };
}

export function ownerDepositEmail({ content: c, totals: t, id, payment, adminUrl }) {
  const text = [
    `DEPOSIT PAID: ${id}`, "",
    `Customer: ${c.customer.name}  ${c.customer.phone}  ${c.customer.email}`,
    `Move: ${c.move.from.city} to ${c.move.to.city} on ${c.move.date}`,
    `Received: ${money(payment.amount_cents)} by ${payment.method === "interac" ? "Interac e-Transfer" : "card (Stripe)"}${payment.reference ? "  ref " + payment.reference : ""}`,
    `Deposit expected: ${money(t.deposit_cents)}`,
    payment.amount_ok === false ? "WARNING: the amount received is different from the deposit on the quote. Check it in Stripe." : "",
    "", "Next: hold the date and book the truck and crew.", adminUrl,
  ].filter((x) => x !== "").join("\n");
  return { subject: `DEPOSIT PAID ${id}: ${c.customer.name}, ${c.move.date}, ${money(payment.amount_cents)}`, text };
}
